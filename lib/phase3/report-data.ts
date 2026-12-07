// MediMatch 报告 v3 输出类型（ReportData）。
// 从后端 lib/report_v3_*.py 迁移，字段命名严格 snake_case，
// 章节结构对齐黄金标准 en_sample_report.json（15 个内容章节 + chapter_status）。
//
// 说明：后端最新版 report_v3_data.py 额外产出 allergies/surgeries/
// family_history/social_history 四个病史章节，但黄金标准样例（en_sample_report.json）
// 与任务给定字段清单均不含这四个章节，因此本类型严格对齐样例的 15 章节结构。

/** 报告语言（默认 en；en 为主力，zh 供审阅）。 */
export type ReportLanguage = "zh" | "en";

/** 章节完成状态。 */
export type ChapterStatus = "complete" | "insufficient_data" | "not_applicable";

/** 治疗阶段疗效枚举。 */
export type TreatmentOutcome = "improved" | "worsened" | "stable" | "adjusted";

/** 15 个内容章节名（与 en_sample_report.json 顺序一致）。 */
export type ChapterName =
  | "patient_info"
  | "chief_complaint"
  | "timeline"
  | "lab_trends"
  | "imaging"
  | "treatment_phases"
  | "medications"
  | "assessment"
  | "local_doctor_conclusion"
  | "subspecialty_analysis"
  | "matched_doctors"
  | "selection_advice"
  | "visit_preparation"
  | "travel_checklist"
  | "references_boundary";

export type ChapterStatusMap = Record<ChapterName, ChapterStatus>;

/** 第 1 章：患者基本信息（纯数据章节，缺失字段回退 not_provided 文案）。 */
export interface PatientInfoChapter {
  name: string;
  gender_age: string;
  occupation: string;
  residence: string;
  diagnosis: string;
  disease_course: string;
  current_hospital: string;
}

/** 第 2 章：主诉（模型章节）。 */
export interface ChiefComplaintChapter {
  chief: string;
  core_problem: string;
}

/** 第 3 章：可信时间线行（date/visit_type/findings/treatment）。 */
export interface TimelineRow {
  date: string;
  visit_type: string;
  findings: string;
  treatment: string;
}

/** 第 4 章：检验趋势 —— 检验项目列定义。 */
export interface LabTestColumn {
  name: string;
  unit: string;
  ref_range: string;
}

/** 第 4 章：检验趋势 —— 单次就诊行（values/flags 的键为检验项目名）。 */
export interface LabTrendRow {
  date: string;
  values: Record<string, string>;
  flags: Record<string, string>;
}

/** 第 4 章：检验趋势。 */
export interface LabTrendsChapter {
  tests: LabTestColumn[];
  rows: LabTrendRow[];
  note: string;
}

/** 第 5 章：影像检查行。 */
export interface ImagingRow {
  type: string;
  date: string;
  findings: string;
  clinical_significance: string;
}

/** 循证引用（组装后含逐字 text；模型输出阶段仅含 source_id）。 */
export interface EbmNote {
  source_id: string;
  text: string;
}

/** 第 6 章：治疗阶段。 */
export interface TreatmentPhase {
  title: string;
  period: string;
  outcome: TreatmentOutcome;
  description: string;
  reason: string;
  ebm_note: EbmNote | null;
}

/** 第 7 章：用药行。 */
export interface MedicationRow {
  drug: string;
  dose: string;
  route: string;
  note: string;
}

/** 第 8 章：综合评估。 */
export interface AssessmentChapter {
  info_box: string[];
  alert_box: string[];
}

/** 第 10 章：亚专科分析要点。 */
export interface SubspecialtyPoint {
  title: string;
  content: string;
  ebm_note: EbmNote | null;
}

/** 第 10 章：亚专科分析。 */
export interface SubspecialtyAnalysisChapter {
  direction: string;
  points: SubspecialtyPoint[];
}

/** 第 11 章：匹配医生条目。 */
export interface MatchedDoctorEntry {
  rank: number;
  name: string;
  title: string;
  hospital: string;
  department: string;
  specialties: string;
  fudan_rank: string | null;
  hospital_website: string | null;
  match_reason: string;
}

/** 第 12 章：选择建议。 */
export interface SelectionAdviceChapter {
  priority: string;
  dimensions: string;
  continuity: string;
}

/** 第 13 章：就诊准备。 */
export interface VisitPreparationChapter {
  materials: string[];
  to_supplement: string[];
}

/** 第 14 章：旅行清单（固定模板）。 */
export interface TravelChecklistChapter {
  documents: string[];
  pre_trip: string[];
  on_site: string[];
}

/** 第 15 章：引用边界。 */
export interface ReferencesBoundaryChapter {
  guideline_notes: string;
  disclaimer: string;
}

/** 报告 v3 顶层结构（对齐 en_sample_report.json）。 */
export interface ReportData {
  language: ReportLanguage;
  generated_at: string;
  version: "v3";
  patient_info: PatientInfoChapter;
  chief_complaint: ChiefComplaintChapter;
  timeline: TimelineRow[];
  lab_trends: LabTrendsChapter;
  imaging: ImagingRow[];
  treatment_phases: TreatmentPhase[];
  medications: MedicationRow[];
  assessment: AssessmentChapter;
  local_doctor_conclusion: string;
  subspecialty_analysis: SubspecialtyAnalysisChapter;
  matched_doctors: MatchedDoctorEntry[];
  selection_advice: SelectionAdviceChapter;
  visit_preparation: VisitPreparationChapter;
  travel_checklist: TravelChecklistChapter;
  references_boundary: ReferencesBoundaryChapter;
  chapter_status: ChapterStatusMap;
}

// ---------------------------------------------------------------------------
// 证据库（EBM）类型
// ---------------------------------------------------------------------------

/** 循证条目的 source_type 枚举。 */
export type EvidenceSourceType = "practice_guideline" | "systematic_review";

/** 循证库单条记录（对齐 report_v3_evidence_data/*.json 的 entries[]）。 */
export interface EvidenceEntry {
  source_id: string;
  domain: string;
  diagnosis_groups: string[];
  diagnosis_keywords: string[];
  treatment_stages: string[];
  source_type: EvidenceSourceType;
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

/** 循证库文档（单个域）。 */
export interface EvidenceDocument {
  schema_version: string;
  domain: string;
  entries: EvidenceEntry[];
}

/** 一次证据检索查询（domain/diagnosis/treatment_stage）。 */
export interface EvidenceQuery {
  domain: string;
  diagnosis: string;
  treatment_stage: string;
}

// ---------------------------------------------------------------------------
// 确定性中间产物
// ---------------------------------------------------------------------------

/** 可信时间线行（build_trusted_timeline 输出，event/details 语义见 Python 源）。 */
export interface TrustedTimelineRow {
  date: string;
  event: string;
  details: string;
  treatment: string;
}

/** 审计通过回执（audit_report_v3 输出）。 */
export interface ReportV3AuditReceipt {
  version: string;
  status: "passed";
  checks: string[];
  report_sha256: string;
}

/** 带审计回执的完整结果（复用/去重模块消费）。 */
export interface AuditedReportResult {
  report_v3: ReportData;
  report_v3_audit: ReportV3AuditReceipt;
  [key: string]: unknown;
}
