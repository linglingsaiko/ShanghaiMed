// EBM 证据库静态注册表 —— 从后端 report_v3_evidence_data/*.json 迁移。
// 仅 3 个证据域（骨科/针灸/牙科），构建期静态打包，避免运行时文件系统依赖。
// 与 doctor-data/index.ts 同一模式：TS 直接 import JSON（需 tsconfig resolveJsonModule）。

import orthopedics from "./orthopedics.json";
import acupuncture from "./acupuncture.json";
import dental from "./dental.json";

export interface EvidenceEntryJson {
  source_id: string;
  domain: string;
  diagnosis_groups: string[];
  diagnosis_keywords: string[];
  treatment_stages: string[];
  source_type: string;
  title: string;
  citation: string;
  url: string;
  published: string;
  pmid: string;
  source_locator: string;
  evidence_text: string;
  applicability_note: string;
  evidence_sha256: string;
}

export interface EvidenceDocumentJson {
  schema_version: string;
  domain: string;
  entries: EvidenceEntryJson[];
}

const EVIDENCE_DOCS: Record<string, EvidenceDocumentJson> = {
  orthopedics: orthopedics as unknown as EvidenceDocumentJson,
  acupuncture: acupuncture as unknown as EvidenceDocumentJson,
  dental: dental as unknown as EvidenceDocumentJson,
};

export function loadEvidenceDocument(domain: string): EvidenceDocumentJson | null {
  return EVIDENCE_DOCS[domain] ?? null;
}

export function listEvidenceDomains(): string[] {
  return Object.keys(EVIDENCE_DOCS);
}
