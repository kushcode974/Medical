import { validateCandidatePayload } from "@/lib/validations/document-intelligence";
import type { DocumentCategory, NormalizedBoundingBox } from "@/types/database";
import type {
  ClassificationInput,
  DocumentClassificationResult,
  DocumentClassifier,
  OcrExtractionOutput,
  OcrInput,
  OcrTableRow,
  OcrTextBlock,
  OcrTextExtractor,
  RawExtractionCandidateItem,
  StructuredExtractionInput,
  StructuredExtractionOutput,
  StructuredMedicalExtractor,
} from "../types";

function makeBox(
  x: number,
  y: number,
  width: number,
  height: number
): NormalizedBoundingBox {
  return {
    x: Number(Math.min(0.99, Math.max(0, x)).toFixed(4)),
    y: Number(Math.min(0.99, Math.max(0, y)).toFixed(4)),
    width: Number(Math.min(1, Math.max(0.01, width)).toFixed(4)),
    height: Number(Math.min(1, Math.max(0.01, height)).toFixed(4)),
  };
}

/**
 * Extracts readable ASCII/UTF-8 clinical lines from synthetic PDF/image test buffers
 * without invoking remote cloud OCR APIs. Never reads unvalidated external paths.
 */
function extractReadableSyntheticText(bytes: Uint8Array): {
  text: string;
  pageCount: number;
  isUnreadable: boolean;
} {
  if (bytes.byteLength < 12) {
    return { text: "", pageCount: 1, isUnreadable: true };
  }

  const decoder = new TextDecoder("utf-8", { fatal: false });
  const raw = decoder.decode(bytes);

  const pageMatches = raw.match(/\/Type\s*\/Page\b|---\s*PAGE\s+\d+\s*---/gi);
  const estimatedPages = Math.min(
    500,
    Math.max(1, pageMatches ? pageMatches.length : 1)
  );

  // Pull parenthesized PDF text operators if present, otherwise inspect printable lines.
  const pdfLiterals: string[] = [];
  const pdfRegex = /\(((?:\\.|[^()]){3,300})\)\s*Tj/g;
  let match: RegExpExecArray | null = pdfRegex.exec(raw);
  while (match !== null) {
    const cleaned = match[1]?.replace(/\\([()\\])/g, "$1").trim() ?? "";
    if (cleaned.length >= 2) {
      pdfLiterals.push(cleaned);
    }
    match = pdfRegex.exec(raw);
  }

  const candidateText =
    pdfLiterals.length > 0
      ? pdfLiterals.join("\n")
      : raw
          .split(/\r?\n/)
          .map((line) => line.replace(/[^\x20-\x7E]/g, " ").trim())
          .filter((line) => line.length >= 3 && /[A-Za-z0-9]/.test(line))
          .filter(
            (line) =>
              !/^(%PDF-|xref|trailer|startxref|endobj|endstream|\d+\s+\d+\s+obj|<<|>>)/.test(
                line
              )
          )
          .join("\n");

  const normalized = candidateText.trim();
  const lower = normalized.toLowerCase();
  const flaggedUnreadable =
    normalized.length < 15 ||
    /\b(unreadable|corrupted|illegible scan|blurry image|blank page)\b/.test(
      lower
    );

  return {
    text: normalized,
    pageCount: estimatedPages,
    isUnreadable: flaggedUnreadable,
  };
}

function buildSyntheticTextFromFilenameHint(
  filename: string,
  hintTitle?: string | null
): string | null {
  const source = `${filename} ${hintTitle ?? ""}`.toLowerCase();
  if (/unreadable|blurry|corrupt|blank/.test(source)) {
    return null;
  }
  if (/lab|cbc|lipid|hba1c|thyroid|blood/.test(source)) {
    return [
      "SYNTHETIC MOCK OCR LAB REPORT (Local Dev Placeholder)",
      "Note: Binary image/PDF did not contain embedded plain text; simulated synthetic sample generated from filename hint.",
      "Patient Test Date: 2026-11-15",
      "Laboratory: MedPass Synthetic Diagnostic Lab",
      "Hemoglobin | 13.8 | g/dL | 13.0 - 17.0 | Normal",
      "Fasting Blood Glucose | 104 | mg/dL | 70 - 99 | High",
    ].join("\n");
  }
  if (/rx|prescrip|medication/.test(source)) {
    return [
      "SYNTHETIC MOCK OCR PRESCRIPTION (Local Dev Placeholder)",
      "Date: 2026-11-20",
      "Clinic: Community Health Clinic",
      "Rx: Metformin 500 mg tablet | 1 tablet twice daily oral after food",
    ].join("\n");
  }
  return null;
}

export class MockOcrTextExtractor implements OcrTextExtractor {
  readonly providerId = "google_document_ai" as const;
  readonly label = "MedPass Mock OCR Extractor (Local Dev / Test)";

  async extractTextAndLayout(input: OcrInput): Promise<OcrExtractionOutput> {
    const parsed = extractReadableSyntheticText(input.bytes);
    let fullText = parsed.text;
    let isUnreadable = parsed.isUnreadable;
    let qualityWarning: string | null = null;

    if (!fullText && !isUnreadable) {
      isUnreadable = true;
    }

    // If a real scanned image/PDF binary has no plain UTF-8 text in local mock mode,
    // allow a clearly labeled synthetic fallback only when the filename explicitly matches
    // lab/prescription test fixtures; otherwise report unreadable cleanly.
    if (fullText.length === 0) {
      const syntheticHintText = buildSyntheticTextFromFilenameHint(
        input.originalFilename,
        input.patientHintTitle
      );
      if (syntheticHintText) {
        fullText = syntheticHintText;
        isUnreadable = false;
        qualityWarning =
          "Processed with local mock OCR adapter; configure Google Document AI or PaddleOCR for real scanned pixel OCR.";
      } else {
        qualityWarning =
          "Document pixels could not be read reliably. Please enter details manually or enable a configured OCR provider.";
      }
    } else if (isUnreadable) {
      qualityWarning =
        "Low document legibility detected. Automatic values are withheld or marked uncertain for manual review.";
    }

    const lines = fullText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    const blocks: OcrTextBlock[] = [];
    const tables: OcrTableRow[] = [];

    let currentPage = 1;
    lines.forEach((line, idx) => {
      const pageMarker = /^---\s*PAGE\s+(\d+)\s*---$/i.exec(line);
      if (pageMarker) {
        currentPage = Math.min(500, Math.max(1, Number(pageMarker[1])));
        return;
      }

      const yOffset = Math.min(0.92, 0.06 + (idx % 18) * 0.048);
      const box = makeBox(0.05, yOffset, 0.9, 0.04);
      const lowConfidenceLine = /\?{2,}|\[unclear\]|illegible|blur/i.test(line);

      blocks.push({
        pageNumber: currentPage,
        text: line,
        confidence: lowConfidenceLine ? 0.42 : isUnreadable ? 0.35 : 0.94,
        boundingBox: box,
      });

      if (line.includes("|")) {
        const cells = line
          .split("|")
          .map((c) => c.trim())
          .filter((c) => c.length > 0);
        if (cells.length >= 2) {
          tables.push({
            pageNumber: currentPage,
            cells,
            boundingBox: box,
          });
        }
      }
    });

    return {
      provider: this.providerId,
      pageCount: Math.max(parsed.pageCount, currentPage),
      fullText,
      blocks,
      tables,
      isUnreadableOrBlank: isUnreadable,
      qualityWarning,
      detectedLanguage: "en-IN",
    };
  }
}

export class HeuristicDocumentClassifier implements DocumentClassifier {
  readonly label = "MedPass Rule & Layout Document Classifier";

  async classifyDocument(
    input: ClassificationInput
  ): Promise<DocumentClassificationResult> {
    const combined = `${input.originalFilename}\n${input.fullText}`.toLowerCase();
    const matches: { category: DocumentCategory; keywords: string[] }[] = [];

    const check = (category: DocumentCategory, patterns: [RegExp, string][]) => {
      const found = patterns
        .filter(([re]) => re.test(combined))
        .map(([, kw]) => kw);
      if (found.length > 0) {
        matches.push({ category, keywords: found });
      }
    };

    check("discharge_summaries", [
      [/discharge\s+summary/i, "discharge summary"],
      [/(?:date\s+of\s+admission|admission\s+date)/i, "date of admission"],
      [/(?:date\s+of\s+discharge|discharge\s+date)/i, "date of discharge"],
      [/hospital\s+course/i, "hospital course"],
      [/inpatient\s+discharge/i, "inpatient discharge"],
    ]);

    check("laboratory_reports", [
      [/hemoglobin|hba1c|cbc|complete\s+blood\s+count|\bwbc\b|platelet/i, "hematology"],
      [/lipid\s+profile|cholesterol|triglyceride|glucose/i, "lipid"],
      [/reference\s+range|\bref:|mg\/dl|mmol\/l|g\/dl|iu\/l|10\^3\/ul/i, "reference range"],
      [/pathology|laboratory\s+report|specimen/i, "laboratory report"],
    ]);

    check("prescriptions", [
      [/\brx\b|prescription/i, "prescription"],
      [/twice\s+daily|once\s+daily|\bbd\b|\bod\b|\btds\b|at\s+bedtime/i, "dosing frequency"],
      [/tablet|capsule|syrup|after\s+food|before\s+food|after\s+meals/i, "medication form"],
    ]);

    check("imaging_reports", [
      [/x-?ray|mri|ct\s+scan|ultrasound|sonography|radiology/i, "radiology"],
      [/impression:|findings:/i, "imaging findings"],
    ]);

    check("diagnostic_reports", [
      [/\becg\b|\bekg\b|electrocardiogram|echocardiogram|pft/i, "diagnostic"],
    ]);

    check("consultation_reports", [
      [/consultation(?:\s+summary|\s+note)?|outpatient|opd|chief\s+complaint|date\s+of\s+visit/i, "consultation"],
    ]);

    check("medical_history_documents", [
      [/medical\s+certificate|fitness\s+certificate|unfit\s+for\s+duty/i, "medical certificate"],
    ]);

    matches.sort((a, b) => b.keywords.length - a.keywords.length);

    const primary = matches[0];
    if (!primary) {
      const fallbackCategory = input.patientSelectedCategory ?? "other";
      return {
        category: fallbackCategory,
        confidence: input.fullText.trim().length > 0 ? 0.55 : 0.25,
        detectedKeywords: [],
        multiTopicCategories: [],
        classifierLabel: this.label,
      };
    }

    const confidence = Math.min(0.98, 0.65 + primary.keywords.length * 0.1);
    return {
      category: primary.category,
      confidence: Number(confidence.toFixed(3)),
      detectedKeywords: matches.flatMap((m) => m.keywords).slice(0, 12),
      multiTopicCategories: matches.map((m) => m.category),
      classifierLabel: this.label,
    };
  }
}

function inferLabCategory(testName: string): string {
  const lower = testName.toLowerCase();
  if (/hemoglobin|hb\b|wbc|rbc|platelet|cbc|hematocrit|mcv|neutrophil|lymphocyte/.test(lower)) {
    return "hematology";
  }
  if (/cholesterol|ldl|hdl|triglyceride|lipid/.test(lower)) {
    return "lipid_panel";
  }
  if (/glucose|hba1c|insulin|sugar/.test(lower)) {
    return "metabolic_endocrine";
  }
  if (/tsh|t3|t4|thyroid/.test(lower)) {
    return "thyroid";
  }
  if (/creatinine|urea|bun|egfr|uric\s+acid/.test(lower)) {
    return "renal_function";
  }
  if (/sgot|sgpt|ast|alt|bilirubin|alp|albumin/.test(lower)) {
    return "liver_function";
  }
  return "other";
}

function normalizeExtractedAbnormalFlag(rawFlag?: string): string {
  if (!rawFlag) return "not_specified";
  const lower = rawFlag.trim().toLowerCase();
  if (lower === "normal") return "normal";
  if (lower === "low" || lower === "l") return "low";
  if (lower === "high" || lower === "h") return "high";
  if (lower === "critical_low" || lower === "critical low") return "critical_low";
  if (lower === "critical_high" || lower === "critical high") return "critical_high";
  if (lower === "abnormal") return "abnormal";
  return "not_specified";
}

function parseRangeBounds(rangeText?: string | null): {
  low: number | null;
  high: number | null;
} {
  if (!rangeText) return { low: null, high: null };
  const match =
    /([+-]?\d+(?:\.\d+)?)\s*(?:-|to|–)\s*([+-]?\d+(?:\.\d+)?)/i.exec(
      rangeText
    );
  if (!match) return { low: null, high: null };
  const low = Number(match[1]);
  const high = Number(match[2]);
  if (!Number.isFinite(low) || !Number.isFinite(high) || high < low) {
    return { low: null, high: null };
  }
  return { low, high };
}

function findIsoDateInLines(text: string): string | null {
  const match = /\b((?:19|20)\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))\b/.exec(
    text
  );
  return match?.[1] ?? null;
}

function extractIssuingOrg(text: string): string | null {
  const match =
    /^(?:Laboratory|Hospital|Clinic|Center|Medical\s+Center|Facility)\s*:\s*(.+)$/im.exec(
      text
    );
  return match?.[1]?.trim().slice(0, 160) ?? null;
}

function extractClinician(text: string): string | null {
  const match = /^(?:Doctor|Clinician|Consultant|Physician|Prescribed\s+by)\s*:\s*(.+)$/im.exec(
    text
  );
  return match?.[1]?.trim().slice(0, 120) ?? null;
}

export class MockStructuredMedicalExtractor
  implements StructuredMedicalExtractor
{
  readonly label = "MedPass Deterministic Structured Extractor (Local)";

  async extractStructuredCandidates(
    input: StructuredExtractionInput
  ): Promise<StructuredExtractionOutput> {
    const warnings: string[] = [];
    const candidates: RawExtractionCandidateItem[] = [];
    const { ocr, classifiedCategory } = input;

    if (ocr.isUnreadableOrBlank || ocr.blocks.length === 0) {
      return {
        extractorLabel: this.label,
        candidates: [],
        warnings: [
          ocr.qualityWarning ??
            "Document text was unreadable; no structured candidates extracted.",
        ],
      };
    }

    const docDate = findIsoDateInLines(ocr.fullText);
    const issuingOrg = extractIssuingOrg(ocr.fullText);
    const clinicianName = extractClinician(ocr.fullText);

    const provenanceSource =
      classifiedCategory === "laboratory_reports"
        ? "laboratory_report"
        : classifiedCategory === "discharge_summaries" ||
            classifiedCategory === "hospital_records"
          ? "hospital_record"
          : "imported_document";

    // 1. Document Metadata Candidate (only explicit observed metadata)
    const metaPayload: Record<string, unknown> = {
      category: classifiedCategory,
      ...(docDate ? { document_date: docDate } : {}),
      ...(issuingOrg ? { issuing_organization: issuingOrg } : {}),
      ...(clinicianName ? { issuing_authority: clinicianName } : {}),
    };
    const metaCheck = validateCandidatePayload("document_metadata", metaPayload, {
      mode: "extracted",
      fallbackDocumentDate: docDate,
    });
    if (metaCheck.ok) {
      candidates.push({
        candidateType: "document_metadata",
        payload: metaCheck.normalizedPayload,
        sourcePageNumber: 1,
        sourceBoundingBox: ocr.blocks[0]?.boundingBox ?? null,
        sourceExcerpt: ocr.blocks
          .slice(0, 2)
          .map((b) => b.text)
          .join(" ")
          .slice(0, 500),
        extractionConfidence: ocr.blocks[0]?.confidence ?? 0.85,
        uncertaintyReason: null,
        suggestedProvenanceSource: provenanceSource,
      });
    }

    // 2. Parse pipe-separated table rows for lab results / prescriptions
    for (const row of ocr.tables) {
      const cells = row.cells;
      const lineJoined = cells.join(" | ").slice(0, 500);
      const uncertainRow = /\?{2,}|unclear|illegible|approx/i.test(lineJoined);

      // Lab row pattern: Test Name | Value | Unit | Reference Range [| Flag]
      if (cells.length >= 3 && /^[+-]?\d+(?:\.\d+)?$/.test(cells[1] ?? "")) {
        const testName = cells[0]!;
        const numericVal = Number(cells[1]!);
        const unit = cells[2] ?? null;
        const refText = cells[3] ?? null;
        const flag = normalizeExtractedAbnormalFlag(cells[4]);
        const bounds = parseRangeBounds(refText);

        candidates.push({
          candidateType: "lab_result",
          payload: {
            test_name: testName,
            test_category: inferLabCategory(testName),
            result_type: "numeric",
            numeric_value: numericVal,
            ...(unit ? { unit } : {}),
            ...(refText ? { reference_range_text: refText } : {}),
            ...(bounds.low !== null ? { reference_range_low: bounds.low } : {}),
            ...(bounds.high !== null ? { reference_range_high: bounds.high } : {}),
            abnormal_flag: flag,
            ...(docDate ? { test_date: docDate } : {}),
            ...(issuingOrg ? { performing_laboratory: issuingOrg } : {}),
            ...(clinicianName ? { ordering_clinician: clinicianName } : {}),
          },
          sourcePageNumber: row.pageNumber,
          sourceBoundingBox: row.boundingBox,
          sourceExcerpt: lineJoined,
          extractionConfidence: uncertainRow ? 0.52 : 0.91,
          uncertaintyReason:
            uncertainRow
              ? "Row contains illegible characters or uncertain symbols."
              : !docDate
                ? "Test date was not clearly detected in the document."
                : null,
          suggestedProvenanceSource: provenanceSource,
        });
        continue;
      }
    }

    // 3. Inspect line blocks for Measurements, Medications, Conditions, Allergies, Encounters
    const encounterSummaryLines: string[] = [];
    let firstEncounterBlock: OcrTextBlock | null = null;

    for (const block of ocr.blocks) {
      const line = block.text;
      const lineUncertain =
        /\?{2,}|unclear|illegible|\[unclear\]|blur/i.test(line) ||
        (block.confidence !== null && block.confidence < 0.6);

      // Blood pressure measurement: e.g., "BP: 128/82 mmHg"
      const bpMatch =
        /\b(?:BP|Blood\s+Pressure)\s*:\s*(\d{2,3})\s*\/\s*(\d{2,3})\s*(mmHg)?/i.exec(
          line
        );
      if (bpMatch) {
        const sys = Number(bpMatch[1]);
        const dia = Number(bpMatch[2]);
        if (sys > dia && dia > 0) {
          candidates.push({
            candidateType: "measurement",
            payload: {
              measurement_category: "vital_signs",
              measurement_type: "blood_pressure",
              numeric_value: sys,
              secondary_value: dia,
              unit: "mmHg",
              ...(docDate ? { measured_at: `${docDate}T09:00:00Z` } : {}),
            },
            sourcePageNumber: block.pageNumber,
            sourceBoundingBox: block.boundingBox,
            sourceExcerpt: line.slice(0, 500),
            extractionConfidence: lineUncertain ? 0.55 : 0.9,
            uncertaintyReason: lineUncertain
              ? "Low OCR confidence on blood pressure reading."
              : !docDate
                ? "Measurement date was not present in the document."
                : null,
            suggestedProvenanceSource: provenanceSource,
          });
        }
      }

      // Heart rate: e.g., "Heart Rate: 76 bpm" or "Pulse: 76 bpm"
      const hrMatch = /\b(?:Heart\s+Rate|Pulse|HR)\s*:\s*(\d{2,3})\s*(bpm)?/i.exec(
        line
      );
      if (hrMatch) {
        candidates.push({
          candidateType: "measurement",
          payload: {
            measurement_category: "vital_signs",
            measurement_type: "heart_rate",
            numeric_value: Number(hrMatch[1]),
            unit: "bpm",
            ...(docDate ? { measured_at: `${docDate}T09:00:00Z` } : {}),
          },
          sourcePageNumber: block.pageNumber,
          sourceBoundingBox: block.boundingBox,
          sourceExcerpt: line.slice(0, 500),
          extractionConfidence: lineUncertain ? 0.55 : 0.89,
          uncertaintyReason: !docDate
            ? "Measurement date was not present in the document."
            : null,
          suggestedProvenanceSource: provenanceSource,
        });
      }

      // Medication Rx line: e.g., "Rx: Metformin 500 mg | 1 tablet twice daily..." or "Rx: Metformin 500 mg once daily"
      const rxMatch =
        /^(?:Rx\s*:\s*|Rx\s+|(?:Medication|Medicine)\s*:\s*)(.+)$/i.exec(line);
      if (rxMatch) {
        const rawRx = rxMatch[1]!.trim();
        const [mainPart, ...restParts] = rawRx.split("|").map((p) => p.trim());
        const strengthMatch =
          /^([A-Za-z][A-Za-z0-9\s-]{1,80}?)\s+(\d+(?:\.\d+)?)\s*(mg|mcg|g|mL|IU|units|%)\b(.*)$/i.exec(
            mainPart ?? ""
          );

        const trailingSchedule =
          restParts.length > 0
            ? restParts.join(" — ").trim()
            : strengthMatch?.[4]?.trim() || "";

        const medName = (
          strengthMatch?.[1] ??
          mainPart ??
          rawRx
        )
          .replace(/\[unclear\]|\?+/gi, "")
          .replace(/\b(tablet|capsule|syrup|unclear|illegible|frequency|dosage|mg|mcg)\b/gi, "")
          .replace(/\s{2,}/g, " ")
          .trim();

        if (medName.length >= 2) {
          const hasMissingRegimen = trailingSchedule.length < 3;
          candidates.push({
            candidateType: "medication",
            payload: {
              medication_name: medName.slice(0, 160),
              medication_type: "prescription",
              ...(strengthMatch
                ? {
                    strength: strengthMatch[2],
                    strength_unit: strengthMatch[3],
                  }
                : {}),
              ...(trailingSchedule.length > 0 && !/\?{2,}|unclear/i.test(trailingSchedule)
                ? { frequency: trailingSchedule.slice(0, 120) }
                : {}),
              ...(docDate ? { start_date: docDate } : {}),
              ...(clinicianName ? { prescribing_clinician: clinicianName } : {}),
              ...(issuingOrg ? { prescribing_organization: issuingOrg } : {}),
              status: "prescribed",
            },
            sourcePageNumber: block.pageNumber,
            sourceBoundingBox: block.boundingBox,
            sourceExcerpt: line.slice(0, 500),
            extractionConfidence: lineUncertain ? 0.45 : 0.84,
            uncertaintyReason: lineUncertain
              ? "Handwriting or prescription wording is partially unclear; verify medicine name, strength, and dosage."
              : hasMissingRegimen
                ? "Dosage or frequency details were not fully specified; verify against the original prescription."
                : null,
            suggestedProvenanceSource: provenanceSource,
          });
        }
        continue;
      }

      // Colon-formatted lab lines (skip pipe rows already extracted via ocr.tables)
      if (!line.includes("|")) {
        const plainLabMatch =
          /^([A-Za-z][A-Za-z0-9\s/()-]{2,80}?)\s*:\s*([+-]?\d+(?:\.\d+)?|\?{2,}|unclear)\s*([A-Za-z0-9^/%µ.-]{1,24})?(?:\s+(?:Reference\s+Range|Ref\.?\s*Range|Ref)\s*:\s*([0-9.+\-–to\s]*[0-9]))?(?:\s+(Normal|High|Low|Critical\s+High|Critical\s+Low|Abnormal))?/i.exec(
            line
          );
        const testCandidateName = plainLabMatch?.[1]?.trim() ?? "";
        const isClinicalHeaderLine =
          /^(?:Date|Test\s+Date|Collection\s+Date|Admission\s+Date|Discharge\s+Date|Patient|Age|Sex|Gender|Laboratory|Hospital|Clinic|Center|Medical\s+Center|Facility|Doctor|Clinician|Consultant|Physician|Prescribed\s+by|BP|Blood\s+Pressure|Heart\s+Rate|Pulse|HR|Diagnosis|Condition|Assessment|Allergy|Allergic\s+to|Adverse\s+Reaction|Hospital\s+Course|Chief\s+Complaint|Impression|Note)$/i.test(
            testCandidateName
          );

        if (plainLabMatch && !isClinicalHeaderLine) {
          const rawVal = plainLabMatch[2]!.trim();
          const unit = plainLabMatch[3]?.trim() ?? null;
          const refText = plainLabMatch[4]?.trim() ?? null;
          const flag = normalizeExtractedAbnormalFlag(plainLabMatch[5]);
          const numericVal = /^[+-]?\d+(?:\.\d+)?$/.test(rawVal)
            ? Number(rawVal)
            : null;
          const bounds = parseRangeBounds(refText);

          if (numericVal !== null || lineUncertain || rawVal === "unclear" || /\?{2,}/.test(rawVal)) {
            candidates.push({
              candidateType: "lab_result",
              payload: {
                test_name: testCandidateName.slice(0, 160),
                test_category: inferLabCategory(testCandidateName),
                result_type: "numeric",
                ...(numericVal !== null ? { numeric_value: numericVal } : {}),
                ...(unit && !/^(?:Reference|Ref)$/i.test(unit) ? { unit } : {}),
                ...(refText ? { reference_range_text: refText } : {}),
                ...(bounds.low !== null ? { reference_range_low: bounds.low } : {}),
                ...(bounds.high !== null ? { reference_range_high: bounds.high } : {}),
                abnormal_flag: flag,
                ...(docDate ? { test_date: docDate } : {}),
                ...(issuingOrg ? { performing_laboratory: issuingOrg } : {}),
                ...(clinicianName ? { ordering_clinician: clinicianName } : {}),
              },
              sourcePageNumber: block.pageNumber,
              sourceBoundingBox: block.boundingBox,
              sourceExcerpt: line.slice(0, 500),
              extractionConfidence: numericVal === null || lineUncertain ? 0.45 : 0.89,
              uncertaintyReason:
                numericVal === null || lineUncertain
                  ? "Test value is missing or illegible; enter the exact laboratory value before confirming."
                  : !docDate
                    ? "Test date was not clearly detected in the document."
                    : null,
              suggestedProvenanceSource: provenanceSource,
            });
          }
        }
      }

      // Diagnosis / Condition line: e.g., "Diagnosis: Type 2 Diabetes Mellitus"
      const diagMatch = /^(?:Diagnosis|Condition|Assessment)\s*:\s*(.+)$/i.exec(
        line
      );
      if (diagMatch) {
        const condName = diagMatch[1]!.replace(/\[unclear\]|\?+/gi, "").trim();
        if (condName.length >= 2) {
          candidates.push({
            candidateType: "condition",
            payload: {
              condition_name: condName.slice(0, 160),
              category: /diabet|thyroid|lipid|metabolic/.test(condName.toLowerCase())
                ? "endocrine_metabolic"
                : /hypertens|cardio|coronary/.test(condName.toLowerCase())
                  ? "cardiovascular"
                  : /asthma|copd|bronch/.test(condName.toLowerCase())
                    ? "respiratory"
                    : "other",
              status: "under_investigation",
              severity: "unknown",
              ...(docDate ? { diagnosis_date: docDate } : {}),
              ...(clinicianName ? { diagnosing_clinician: clinicianName } : {}),
              ...(issuingOrg ? { healthcare_organization: issuingOrg } : {}),
            },
            sourcePageNumber: block.pageNumber,
            sourceBoundingBox: block.boundingBox,
            sourceExcerpt: line.slice(0, 500),
            extractionConfidence: lineUncertain ? 0.5 : 0.82,
            uncertaintyReason:
              "Extracted diagnosis mention requires patient review; remains unverified until clinically confirmed.",
            suggestedProvenanceSource: provenanceSource,
          });
        }
      }

      // Allergy mention line: e.g., "Allergy: Penicillin (Rash)"
      const allergyMatch = /^(?:Allergy|Allergic\s+to|Adverse\s+Reaction)\s*:\s*(.+)$/i.exec(
        line
      );
      if (allergyMatch) {
        const rawAllergy = allergyMatch[1]!.trim();
        const parenMatch = /^([^(]+?)(?:\(([^)]+)\))?$/.exec(rawAllergy);
        const allergen = (parenMatch?.[1] ?? rawAllergy)
          .replace(/\[unclear\]|\?+/gi, "")
          .trim();
        const symptom = parenMatch?.[2]?.trim() ?? null;
        if (allergen.length >= 2) {
          candidates.push({
            candidateType: "allergy",
            payload: {
              allergen_name: allergen.slice(0, 160),
              allergen_category: /penicillin|sulfa|aspirin|ibuprofen|nsaid|drug/i.test(
                allergen
              )
                ? "medication"
                : "unknown",
              reaction_type: "suspected_allergy",
              severity: "unknown",
              status: "under_investigation",
              ...(symptom ? { symptoms: symptom.slice(0, 1000) } : {}),
            },
            sourcePageNumber: block.pageNumber,
            sourceBoundingBox: block.boundingBox,
            sourceExcerpt: line.slice(0, 500),
            extractionConfidence: lineUncertain ? 0.5 : 0.83,
            uncertaintyReason:
              "Allergy mention captured from document as suspected reaction; confirm substance and severity before saving.",
            suggestedProvenanceSource: provenanceSource,
          });
        }
      }

      if (
        /^(?:Discharge\s+Summary|Consultation|Visit|Follow-?up|Hospital\s+Course|Impression)/i.test(
          line
        )
      ) {
        if (!firstEncounterBlock) firstEncounterBlock = block;
        encounterSummaryLines.push(line);
      }
    }

    // 4. Encounter candidate for clinical/discharge/consultation/imaging summaries
    if (
      classifiedCategory === "discharge_summaries" ||
      classifiedCategory === "consultation_reports" ||
      classifiedCategory === "hospital_records" ||
      classifiedCategory === "imaging_reports" ||
      encounterSummaryLines.length > 0
    ) {
      const encounterType =
        classifiedCategory === "discharge_summaries"
          ? "hospital_discharge"
          : classifiedCategory === "imaging_reports"
            ? "diagnostic_investigation"
            : "clinic_consultation";

      const title =
        classifiedCategory === "discharge_summaries"
          ? issuingOrg
            ? `Hospital Discharge — ${issuingOrg}`
            : "Hospital Discharge Summary"
          : classifiedCategory === "imaging_reports"
            ? "Diagnostic Imaging Visit"
            : issuingOrg
              ? `Consultation — ${issuingOrg}`
              : "Clinical Consultation Visit";

      candidates.push({
        candidateType: "encounter",
        payload: {
          title: title.slice(0, 160),
          encounter_type: encounterType,
          status: "completed",
          ...(docDate ? { encounter_date: docDate } : {}),
          ...(issuingOrg ? { facility_name: issuingOrg } : {}),
          ...(clinicianName ? { clinician_name: clinicianName } : {}),
          ...(encounterSummaryLines.length > 0
            ? {
                clinical_summary: encounterSummaryLines
                  .join("\n")
                  .slice(0, 4000),
              }
            : {}),
        },
        sourcePageNumber: firstEncounterBlock?.pageNumber ?? 1,
        sourceBoundingBox: firstEncounterBlock?.boundingBox ?? null,
        sourceExcerpt: (
          encounterSummaryLines[0] ??
          ocr.blocks[0]?.text ??
          title
        ).slice(0, 500),
        extractionConfidence: docDate ? 0.85 : 0.62,
        uncertaintyReason: !docDate
          ? "Visit or discharge date was not clearly detected; add the date before confirming."
          : null,
        suggestedProvenanceSource: provenanceSource,
      });
    }

    return {
      extractorLabel: this.label,
      candidates,
      warnings,
    };
  }
}
