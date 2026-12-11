import crypto from "node:crypto";
import type {
  DocumentIntelligenceConfig,
  OcrExtractionOutput,
  OcrInput,
  OcrTextExtractor,
  StructuredExtractionInput,
  StructuredExtractionOutput,
  StructuredMedicalExtractor,
} from "../types";

interface GoogleServiceAccountJson {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

function base64UrlEncode(value: string | Uint8Array): string {
  return Buffer.from(value)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function parseServiceAccountCredentials(): GoogleServiceAccountJson {
  const raw = process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON?.trim();
  if (!raw) {
    throw new Error("GOOGLE_APPLICATION_CREDENTIALS_JSON is not configured.");
  }
  const parsed = JSON.parse(raw) as Partial<GoogleServiceAccountJson>;
  if (!parsed.client_email || !parsed.private_key) {
    throw new Error("Invalid Google service account credentials payload.");
  }
  return {
    client_email: parsed.client_email,
    private_key: parsed.private_key,
    token_uri: parsed.token_uri ?? "https://oauth2.googleapis.com/token",
  };
}

async function fetchGoogleAccessToken(
  scope: string,
  timeoutMs: number
): Promise<string> {
  const creds = parseServiceAccountCredentials();
  const tokenUri = creds.token_uri ?? "https://oauth2.googleapis.com/token";
  const nowSec = Math.floor(Date.now() / 1000);

  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claimSet = base64UrlEncode(
    JSON.stringify({
      iss: creds.client_email,
      scope,
      aud: tokenUri,
      exp: nowSec + 3600,
      iat: nowSec,
    })
  );

  const signingInput = `${header}.${claimSet}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(signingInput);
  signer.end();
  const signature = signer.sign(creds.private_key);
  const assertion = `${signingInput}.${base64UrlEncode(signature)}`;

  const res = await fetch(tokenUri, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }).toString(),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    throw new Error(`Google OAuth token exchange failed (${res.status}).`);
  }

  const body = (await res.json()) as { access_token?: string };
  if (!body.access_token) {
    throw new Error("Google OAuth token response did not include access_token.");
  }
  return body.access_token;
}

/**
 * Server-side Google Cloud Document AI adapter (regionalized to asia-south1 by default).
 * Blocked from sending external payloads unless MEDPASS_ALLOW_CLOUD_OCR=true and credentials exist.
 */
export class GoogleDocumentAiOcrExtractor implements OcrTextExtractor {
  readonly providerId = "google_document_ai" as const;
  readonly label = "Google Cloud Document AI (Enterprise OCR)";

  constructor(private readonly config: DocumentIntelligenceConfig) {}

  async extractTextAndLayout(input: OcrInput): Promise<OcrExtractionOutput> {
    if (!this.config.allowCloudProcessing) {
      throw new Error(
        "Cloud OCR is disabled. Set MEDPASS_ALLOW_CLOUD_OCR=true after privacy/BAA approval."
      );
    }
    const { projectId, location, processorId } = this.config.googleCloud;
    if (!projectId || !processorId) {
      throw new Error(
        "Google Document AI projectId or processorId is missing."
      );
    }

    const timeoutMs = input.timeoutMs ?? this.config.processingTimeoutMs;
    const accessToken = await fetchGoogleAccessToken(
      "https://www.googleapis.com/auth/cloud-platform",
      timeoutMs
    );

    const endpoint = `https://${location}-documentai.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/locations/${encodeURIComponent(location)}/processors/${encodeURIComponent(processorId)}:process`;

    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        rawDocument: {
          content: Buffer.from(input.bytes).toString("base64"),
          mimeType: input.mimeType,
        },
        processOptions: {
          ocrConfig: {
            enableNativePdfParsing: true,
            enableImageQualityScores: true,
          },
        },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      throw new Error(`Document AI request failed with HTTP ${response.status}.`);
    }

    const payload = (await response.json()) as {
      document?: {
        text?: string;
        pages?: Array<{
          pageNumber?: number;
          lines?: Array<{
            layout?: {
              confidence?: number;
              textAnchor?: { textSegments?: Array<{ startIndex?: string; endIndex?: string }> };
              boundingPoly?: { normalizedVertices?: Array<{ x?: number; y?: number }> };
            };
          }>;
        }>;
      };
    };

    const fullText = payload.document?.text ?? "";
    const pages = payload.document?.pages ?? [];
    const blocks = pages.flatMap((page, pageIdx) => {
      const pageNumber = page.pageNumber ?? pageIdx + 1;
      return (page.lines ?? []).map((line) => {
        const seg = line.layout?.textAnchor?.textSegments?.[0];
        const start = Number(seg?.startIndex ?? 0);
        const end = Number(seg?.endIndex ?? 0);
        const text =
          end > start ? fullText.slice(start, end).trim() : "";
        const verts = line.layout?.boundingPoly?.normalizedVertices ?? [];
        const xs = verts.map((v) => v.x ?? 0);
        const ys = verts.map((v) => v.y ?? 0);
        const minX = xs.length > 0 ? Math.max(0, Math.min(...xs)) : 0;
        const minY = ys.length > 0 ? Math.max(0, Math.min(...ys)) : 0;
        const maxX = xs.length > 0 ? Math.min(1, Math.max(...xs)) : 1;
        const maxY = ys.length > 0 ? Math.min(1, Math.max(...ys)) : 1;

        return {
          pageNumber,
          text,
          confidence: line.layout?.confidence ?? null,
          boundingBox:
            maxX > minX && maxY > minY
              ? {
                  x: minX,
                  y: minY,
                  width: maxX - minX,
                  height: maxY - minY,
                }
              : null,
        };
      });
    });

    return {
      provider: this.providerId,
      pageCount: Math.max(1, pages.length),
      fullText,
      blocks: blocks.filter((b) => b.text.length > 0),
      tables: [],
      isUnreadableOrBlank: fullText.trim().length < 10,
      qualityWarning:
        fullText.trim().length < 10
          ? "No readable text detected by Document AI."
          : null,
      detectedLanguage: null,
    };
  }
}

/**
 * Server-side Vertex AI Gemini structured clinical extractor (regional BAA endpoint).
 */
export class VertexAiGeminiStructuredExtractor
  implements StructuredMedicalExtractor
{
  readonly label: string;

  constructor(private readonly config: DocumentIntelligenceConfig) {
    this.label = `Vertex AI Structured Extractor (${config.googleCloud.geminiModel})`;
  }

  async extractStructuredCandidates(
    input: StructuredExtractionInput
  ): Promise<StructuredExtractionOutput> {
    if (!this.config.allowCloudProcessing) {
      throw new Error(
        "Vertex AI extraction disabled. Set MEDPASS_ALLOW_CLOUD_OCR=true after GCP BAA approval."
      );
    }
    const { projectId, location, geminiModel } = this.config.googleCloud;
    if (!projectId) {
      throw new Error("GOOGLE_CLOUD_PROJECT_ID is missing.");
    }

    const timeoutMs = input.timeoutMs ?? this.config.processingTimeoutMs;
    const accessToken = await fetchGoogleAccessToken(
      "https://www.googleapis.com/auth/cloud-platform",
      timeoutMs
    );

    const endpoint = `https://${location}-aiplatform.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/locations/${encodeURIComponent(location)}/publishers/google/models/${encodeURIComponent(geminiModel)}:generateContent`;

    const prompt = [
      "Extract strictly grounded medical candidates as a JSON array from the OCR text below.",
      "Rules: Never invent dates, values, reference ranges, diagnoses, or clinician names. Flag ambiguity with uncertaintyReason.",
      `Classified document category hint: ${input.classifiedCategory}`,
      "OCR TEXT:",
      input.ocr.fullText.slice(0, 30_000),
    ].join("\n\n");

    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0,
          responseMimeType: "application/json",
        },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      throw new Error(`Vertex AI request failed with HTTP ${response.status}.`);
    }

    const body = (await response.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };

    const jsonText = body.candidates?.[0]?.content?.parts?.[0]?.text ?? "[]";
    const parsed = JSON.parse(jsonText) as unknown;
    return {
      extractorLabel: this.label,
      candidates: Array.isArray(parsed) ? parsed : [],
      warnings: [],
    };
  }
}
