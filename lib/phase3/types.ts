// MediMatch 核心链路共享类型定义。
// 与后端 Python（ai_pipeline.py / department_matcher.py / matching-engine/matcher.py）
// 的输出结构对齐，供后续「报告生成」模块直接消费。字段命名保持 snake_case，
// 与病历库 JSON 及既有 API 返回一致，避免下游做二次映射。

/** 主诉 + 诊断 + 关键发现等核心摘要（medical_summary）。 */
export interface MedicalSummary {
  chief_complaint: string;
  diagnosis: string;
  key_findings: string[];
  current_symptoms: string[];
  medications: string[];
}

/** AI 推荐的科室与亚专科方向（recommended_specialty）。 */
export interface RecommendedSpecialty {
  department: string;
  sub_specialty: string;
}

/** 患者基本信息（识别自病历原文，缺失字段为空字符串）。 */
export interface PatientInfo {
  gender: string;
  age: string;
  occupation: string;
  residence: string;
  disease_course: string;
  allergies: string;
  surgeries: string;
  family_history: string;
  social_history: string;
}

/** 检验记录（lab_tests）。 */
export interface LabTest {
  name: string;
  date: string;
  value: string;
  unit: string;
  ref_range: string;
  flag: string;
}

/** 影像检查记录（imaging_studies）。 */
export interface ImagingStudy {
  type: string;
  body_part: string;
  date: string;
  findings: string;
  clinical_significance: string;
}

/** 结构化用药记录（medications_structured）。 */
export interface MedicationRecord {
  drug: string;
  dose: string;
  frequency: string;
  route: string;
  note: string;
}

/** 临床评分（clinical_scores）。 */
export interface ClinicalScore {
  name: string;
  value: string;
  date: string;
  source_text: string;
}

/**
 * 识别层输出：结构化病历。
 * 对应 ai_pipeline._normalize_analysis 的返回值，是时间线整理与医生匹配的输入。
 */
export interface MedicalAnalysis {
  recognized_text: string;
  medical_summary: MedicalSummary;
  recommended_specialty: RecommendedSpecialty;
  patient_info: PatientInfo;
  lab_tests: LabTest[];
  imaging_studies: ImagingStudy[];
  medications_structured: MedicationRecord[];
  clinical_scores: ClinicalScore[];
  doctor_conclusion: string;
  uncertainties: string[];
}

/** 就医时间线条目（timeline）。 */
export interface TimelineEvent {
  date: string;
  event: string;
  details: string;
}

/** 医生库原始条目（doctor-data/*.json 中 doctors[] 元素）。 */
export interface DoctorRecord {
  doctor_id: string;
  name: string;
  title: string;
  department: string;
  hospital: string;
  hospital_level?: string | null;
  hospital_website?: string | null;
  registration_fee?: number | null;
  academic_titles?: string[];
  fudan_rank?: string | null;
  specialties: string;
  consult_fee_text?: string | null;
  consult_fee_phone?: string | null;
  doctor_url?: string | null;
  source_url?: string | null;
  source_urls?: string[];
  keyword_tags?: string[];
  source_categories?: string[];
}

/** 医生库文件结构（doctor-data/*.json）。 */
export interface DoctorDatabase {
  metadata?: Record<string, unknown>;
  doctors: DoctorRecord[];
}

/** 匹配后的医生：原始字段 + 匹配依据。 */
export interface MatchedDoctor extends DoctorRecord {
  match_reasons: string[];
  matched_keywords: string[];
  match_reason: string;
}

/** 医生匹配结果（对应 department_matcher.match_by_specialty / _empty_result）。 */
export interface DoctorMatchResult {
  status: "success" | "no_match";
  match_status:
    | "matched"
    | "no_match"
    | "missing_department"
    | "unknown_department";
  emergency_message: string | null;
  department: string;
  sub_specialty: string;
  doctors: MatchedDoctor[];
  message: string;
  safety_notes: string[];
  matched_categories: string[];
  matched_category_ids?: string[];
  match_source?: "local_db" | "realtime_search";
  disclaimer?: string;
  debug_keywords?: string[];
}

/** 医生匹配入参：识别摘要 + 时间线 + 推荐科室。 */
export interface DoctorMatchInput {
  medical_summary: MedicalSummary;
  timeline: TimelineEvent[];
  recommended_specialty: RecommendedSpecialty;
}

/** 完整链路中间产物，供报告生成模块消费。 */
export interface Phase3ChainResult {
  analysis: MedicalAnalysis;
  timeline: TimelineEvent[];
  specialty: RecommendedSpecialty;
  match: DoctorMatchResult;
  /** 经过科室方向一致性校验后的最终医生列表（≤3）。 */
  matched_doctors: MatchedDoctor[];
}
