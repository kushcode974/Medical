import type {
  DocumentIntelligenceConfig,
  OcrExtractionOutput,
  OcrInput,
  OcrTextExtractor,
} from "../types";

/**
 * Self-hosted PaddleOCR (PP-StructureV3) HTTP sidecar fallback adapter.
 * Connects only to an internal PADDLEOCR_SERVICE_URL authenticated via PADDLEOCR_SERVICE_TOKEN.
 */
export class PaddleOcrHttpExtractor implements OcrTextExtractor {
  readonly providerId = "paddleocr" as const;
  readonly label = "PaddleOCR PP-StructureV3 Worker (Self-Hosted HTTP)";

  constructor(private readonly config: DocumentIntelligenceConfig) {}

  async extractTextAndLayout(input: OcrInput): Promise<OcrExtractionOutput> {
    const baseUrl = this.config.paddleOcr.serviceUrl;
    const token = process.env.PADDLEOCR_SERVICE_TOKEN?.trim();
    if (!baseUrl || !token) {
      throw new Error(
        "PaddleOCR service URL or auth token is not configured."
      );
    }

    const timeoutMs = input.timeoutMs ?? this.config.processingTimeoutMs;
    const endpoint = `${baseUrl.replace(/\/+$/, "")}/v1/extract`;

    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        documentId: input.documentId,
        mimeType: input.mimeType,
        originalFilename: input.originalFilename,
        contentBase64: Buffer.from(input.bytes).toString("base64"),
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      throw new Error(`PaddleOCR sidecar failed with HTTP ${response.status}.`);
    }

    const body = (await response.json()) as Partial<OcrExtractionOutput>;
    const fullText = typeof body.fullText === "string" ? body.fullText : "";

    return {
      provider: this.providerId,
      pageCount: typeof body.pageCount === "number" ? body.pageCount : 1,
      fullText,
      blocks: Array.isArray(body.blocks) ? body.blocks : [],
      tables: Array.isArray(body.tables) ? body.tables : [],
      isUnreadableOrBlank: fullText.trim().length < 10,
      qualityWarning: body.qualityWarning ?? null,
      detectedLanguage: body.detectedLanguage ?? null,
    };
  }
}
