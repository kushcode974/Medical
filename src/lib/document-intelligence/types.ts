import type {
  DocumentCategory,
  DocumentMimeType,
  DocumentProcessingProvider,
  ExtractionCandidateType,
  NormalizedBoundingBox,
  SuggestedProvenanceSource,
} from "@/types/database";

export type DocumentIntelligenceMode =
  | "mock"
  | "google_cloud"
  | "paddleocr_http";

export interface DocumentIntelligenceConfig {
  mode: DocumentIntelligenceMode;
  pipelineVersion: string;
  allowCloudProcessing: boolean;
  processingTimeoutMs: number;
  maxAttempts: number;
  googleCloud: {
    projectId: string | null;
    location: string;
    processorId: string | null;
    geminiModel: string;
    hasServiceAccountCredentials: boolean;
  };
  paddleOcr: {
    serviceUrl: string | null;
    hasAuthToken: boolean;
  };
}

export interface DocumentIntelligenceSafeStatus {
  mode: DocumentIntelligenceMode;
  pipelineVersion: string;
  persistenceSetting: "auto" | "sandbox" | "persistent";
  workerConfigured: boolean;
  usesMockProviders: boolean;
  cloudProcessingApproved: boolean;
  activeOcrProvider: DocumentProcessingProvider;
  activeClassifierLabel: string;
  activeExtractorLabel: string;
  missingRequirements: string[];
}

export interface OcrInput {
  documentId: string;
  documentVersionId?: string | null;
  originalFilename: string;
  mimeType: DocumentMimeType;
  bytes: Uint8Array;
  fileSha256: string;
  patientHintTitle?: string | null;
  patientHintCategory?: DocumentCategory | null;
  timeoutMs?: number;
}

export interface OcrTextBlock {
  pageNumber: number;
  text: string;
  confidence: number | null;
  boundingBox: NormalizedBoundingBox | null;
}

export interface OcrTableRow {
  pageNumber: number;
  cells: string[];
  boundingBox: NormalizedBoundingBox | null;
}

export interface OcrExtractionOutput {
  provider: DocumentProcessingProvider;
  pageCount: number;
  fullText: string;
  blocks: OcrTextBlock[];
  tables: OcrTableRow[];
  isUnreadableOrBlank: boolean;
  qualityWarning: string | null;
  detectedLanguage: string | null;
}

export interface ClassificationInput {
  originalFilename: string;
  fullText: string;
  blocks: OcrTextBlock[];
  patientSelectedCategory?: DocumentCategory | null;
  qualityWarning?: string | null;
}

export interface DocumentClassificationResult {
  category: DocumentCategory;
  confidence: number;
  detectedKeywords: string[];
  multiTopicCategories: DocumentCategory[];
  classifierLabel: string;
}

export interface StructuredExtractionInput {
  documentId: string;
  originalFilename: string;
  classifiedCategory: DocumentCategory;
  ocr: OcrExtractionOutput;
  timeoutMs?: number;
}

export interface RawExtractionCandidateItem {
  candidateType: ExtractionCandidateType;
  payload: Record<string, unknown>;
  sourcePageNumber: number | null;
  sourceBoundingBox: NormalizedBoundingBox | null;
  sourceExcerpt: string | null;
  extractionConfidence: number | null;
  uncertaintyReason: string | null;
  suggestedProvenanceSource: SuggestedProvenanceSource;
}

export interface StructuredExtractionOutput {
  extractorLabel: string;
  candidates: RawExtractionCandidateItem[];
  warnings: string[];
}

export interface OcrTextExtractor {
  readonly providerId: DocumentProcessingProvider;
  readonly label: string;
  extractTextAndLayout(input: OcrInput): Promise<OcrExtractionOutput>;
}

export interface DocumentClassifier {
  readonly label: string;
  classifyDocument(
    input: ClassificationInput
  ): Promise<DocumentClassificationResult>;
}

export interface StructuredMedicalExtractor {
  readonly label: string;
  extractStructuredCandidates(
    input: StructuredExtractionInput
  ): Promise<StructuredExtractionOutput>;
}
