import {
  getDocumentIntelligenceConfig,
  getSafeDocumentIntelligenceStatus,
} from "./config";
import {
  GoogleDocumentAiOcrExtractor,
  VertexAiGeminiStructuredExtractor,
} from "./providers/google-cloud.adapter";
import {
  HeuristicDocumentClassifier,
  MockOcrTextExtractor,
  MockStructuredMedicalExtractor,
} from "./providers/mock-ocr.adapter";
import { PaddleOcrHttpExtractor } from "./providers/paddleocr.adapter";
import type {
  DocumentClassifier,
  DocumentIntelligenceConfig,
  DocumentIntelligenceSafeStatus,
  OcrTextExtractor,
  StructuredMedicalExtractor,
} from "./types";

export interface DocumentIntelligenceProviderBundle {
  ocrExtractor: OcrTextExtractor;
  classifier: DocumentClassifier;
  structuredExtractor: StructuredMedicalExtractor;
  status: DocumentIntelligenceSafeStatus;
}

/**
 * Resolves server-side OCR, classification, and structured extraction adapters.
 * Automatically keeps external cloud APIs disabled unless explicitly configured and approved.
 */
export function resolveDocumentIntelligenceProviders(
  overrideConfig?: Partial<DocumentIntelligenceConfig>
): DocumentIntelligenceProviderBundle {
  const baseConfig = getDocumentIntelligenceConfig();
  const config: DocumentIntelligenceConfig = {
    ...baseConfig,
    ...overrideConfig,
    googleCloud: {
      ...baseConfig.googleCloud,
      ...(overrideConfig?.googleCloud ?? {}),
    },
    paddleOcr: {
      ...baseConfig.paddleOcr,
      ...(overrideConfig?.paddleOcr ?? {}),
    },
  };

  const status = getSafeDocumentIntelligenceStatus(config);

  const ocrExtractor: OcrTextExtractor =
    config.mode === "google_cloud" && status.missingRequirements.length === 0
      ? new GoogleDocumentAiOcrExtractor(config)
      : config.mode === "paddleocr_http" &&
          status.missingRequirements.length === 0
        ? new PaddleOcrHttpExtractor(config)
        : new MockOcrTextExtractor();

  const classifier: DocumentClassifier = new HeuristicDocumentClassifier();

  const structuredExtractor: StructuredMedicalExtractor =
    config.mode === "google_cloud" && status.missingRequirements.length === 0
      ? new VertexAiGeminiStructuredExtractor(config)
      : new MockStructuredMedicalExtractor();

  return {
    ocrExtractor,
    classifier,
    structuredExtractor,
    status,
  };
}
