import { PIPELINE_VERSION } from "@/lib/validations/document-intelligence";
import { getOcrPersistenceConfig } from "./worker-client";
import type {
  DocumentIntelligenceConfig,
  DocumentIntelligenceMode,
  DocumentIntelligenceSafeStatus,
} from "./types";

const DEFAULT_TIMEOUT_MS = 25_000;
const DEFAULT_MAX_ATTEMPTS = 3;

function readServerEnv(name: string): string | null {
  const raw = process.env[name]?.trim();
  return raw && raw.length > 0 ? raw : null;
}

export function getDocumentIntelligenceConfig(): DocumentIntelligenceConfig {
  const rawMode = readServerEnv("MEDPASS_OCR_MODE");
  const mode: DocumentIntelligenceMode =
    rawMode === "google_cloud" || rawMode === "paddleocr_http"
      ? rawMode
      : "mock";

  const allowCloudProcessing =
    readServerEnv("MEDPASS_ALLOW_CLOUD_OCR") === "true";

  const timeoutParsed = Number(readServerEnv("MEDPASS_OCR_TIMEOUT_MS"));
  const processingTimeoutMs =
    Number.isFinite(timeoutParsed) && timeoutParsed >= 1_000 && timeoutParsed <= 120_000
      ? Math.floor(timeoutParsed)
      : DEFAULT_TIMEOUT_MS;

  const googleProjectId = readServerEnv("GOOGLE_CLOUD_PROJECT_ID");
  const googleLocation = readServerEnv("GOOGLE_CLOUD_LOCATION") ?? "asia-south1";
  const processorId = readServerEnv("DOCUMENT_AI_PROCESSOR_ID");
  const geminiModel =
    readServerEnv("VERTEX_AI_GEMINI_MODEL") ?? "gemini-2.5-flash";
  const hasServiceAccountCredentials = Boolean(
    readServerEnv("GOOGLE_APPLICATION_CREDENTIALS_JSON")
  );

  const paddleUrl = readServerEnv("PADDLEOCR_SERVICE_URL");
  const hasPaddleToken = Boolean(readServerEnv("PADDLEOCR_SERVICE_TOKEN"));

  return {
    mode,
    pipelineVersion: readServerEnv("MEDPASS_OCR_PIPELINE_VERSION") ?? PIPELINE_VERSION,
    allowCloudProcessing,
    processingTimeoutMs,
    maxAttempts: DEFAULT_MAX_ATTEMPTS,
    googleCloud: {
      projectId: googleProjectId,
      location: googleLocation,
      processorId,
      geminiModel,
      hasServiceAccountCredentials,
    },
    paddleOcr: {
      serviceUrl: paddleUrl,
      hasAuthToken: hasPaddleToken,
    },
  };
}

/**
 * Returns non-sensitive readiness metadata safe for server-rendered diagnostics.
 * Never returns API keys, tokens, or credential JSON payloads.
 */
export function getSafeDocumentIntelligenceStatus(
  config: DocumentIntelligenceConfig = getDocumentIntelligenceConfig()
): DocumentIntelligenceSafeStatus {
  const missingRequirements: string[] = [];

  if (config.mode === "google_cloud") {
    if (!config.allowCloudProcessing) {
      missingRequirements.push(
        "Set MEDPASS_ALLOW_CLOUD_OCR=true only after GCP BAA, asia-south1 residency, and zero-retention settings are approved."
      );
    }
    if (!config.googleCloud.projectId) {
      missingRequirements.push("Missing GOOGLE_CLOUD_PROJECT_ID.");
    }
    if (!config.googleCloud.processorId) {
      missingRequirements.push("Missing DOCUMENT_AI_PROCESSOR_ID.");
    }
    if (!config.googleCloud.hasServiceAccountCredentials) {
      missingRequirements.push("Missing GOOGLE_APPLICATION_CREDENTIALS_JSON.");
    }
  } else if (config.mode === "paddleocr_http") {
    if (!config.paddleOcr.serviceUrl) {
      missingRequirements.push("Missing PADDLEOCR_SERVICE_URL.");
    }
    if (!config.paddleOcr.hasAuthToken) {
      missingRequirements.push("Missing PADDLEOCR_SERVICE_TOKEN.");
    }
  }

  const canUseGoogleCloud =
    config.mode === "google_cloud" && missingRequirements.length === 0;
  const canUsePaddle =
    config.mode === "paddleocr_http" && missingRequirements.length === 0;
  const persistenceCfg = getOcrPersistenceConfig();

  return {
    mode: config.mode,
    pipelineVersion: config.pipelineVersion,
    persistenceSetting: persistenceCfg.mode,
    workerConfigured: persistenceCfg.hasWorkerCredential,
    usesMockProviders: !canUseGoogleCloud && !canUsePaddle,
    cloudProcessingApproved: config.allowCloudProcessing,
    activeOcrProvider: canUsePaddle ? "paddleocr" : "google_document_ai",
    activeClassifierLabel: "MedPass Rule & Layout Document Classifier",
    activeExtractorLabel: canUseGoogleCloud
      ? `Vertex AI Structured Extractor (${config.googleCloud.geminiModel})`
      : "MedPass Local Mock Structured Extractor",
    missingRequirements,
  };
}
