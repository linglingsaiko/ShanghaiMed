// MediMatch 报告 i18n 文案层 + 医生英译加载。
//
// 忠实迁移后端两个模块：
// - lib/report_v3_i18n.py   —— 语言归一化、旅行清单、免责声明等框架文案（zh/en 两套）
// - lib/doctor_i18n.py      —— 医生确定性字段英译；name/hospital/specialties 由
//                              独立 JSON 对照表（doctor_names_en.json / hospital_names_en.json /
//                              doctor_specialties_en.json）承载，此处静态 import 加载。
//
// 语言契约：仅支持 zh / en，其余一律回退 en（英文主力）；不得自作主张扩语种。
// 医生译名缺失映射时诚实回退原文，绝不机翻编造。

import type { ReportLanguage, TravelChecklistChapter } from "./report-data";

// ---------------------------------------------------------------------------
// 医生英译对照表（静态 import，随 serverless bundle 一起打包）
// ---------------------------------------------------------------------------
import doctorNamesEnRaw from "./i18n-data/doctor_names_en.json";
import hospitalNamesEnRaw from "./i18n-data/hospital_names_en.json";
import doctorSpecialtiesEnRaw from "./i18n-data/doctor_specialties_en.json";

/** 医生姓名拼音映射表（845 条）。 */
const DOCTOR_NAMES_EN: Record<string, string> =
  (doctorNamesEnRaw.names as Record<string, string>) ?? {};

/** 医院官方英文名（46 家，取 hospitals[*].en）。 */
const HOSPITAL_NAMES_EN: Record<string, string> = (() => {
  const out: Record<string, string> = {};
  const hospitals = hospitalNamesEnRaw.hospitals as Record<
    string,
    { en?: string }
  >;
  for (const [zh, entry] of Object.entries(hospitals ?? {})) {
    if (entry && typeof entry.en === "string" && entry.en) out[zh] = entry.en;
  }
  return out;
})();

/** 医生擅长文本中英映射表（853 条，值为纯字符串）。 */
const DOCTOR_SPECIALTIES_EN: Record<string, string> =
  (doctorSpecialtiesEnRaw.specialties as Record<string, string>) ?? {};

// ---------------------------------------------------------------------------
// 语言归一化
// ---------------------------------------------------------------------------
const SUPPORTED_LANGUAGES: ReadonlySet<string> = new Set(["zh", "en"]);
export const DEFAULT_LANGUAGE: ReportLanguage = "en";

/** 归一化语言标识；非法 / 空值回退默认语言（英文主力）。 */
export function normalizeLanguage(value: unknown): ReportLanguage {
  const v = String(value ?? "").trim().toLowerCase();
  return SUPPORTED_LANGUAGES.has(v) ? (v as ReportLanguage) : DEFAULT_LANGUAGE;
}

// ---------------------------------------------------------------------------
// 医生英译（零宽 / 控制字符先剔除，未命中回退原文）
// ---------------------------------------------------------------------------
const ZERO_WIDTH_RE =
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b\u200c\u200d\u200e\u200f\ufeff\u00ad]/g;

/** 去除零宽 / 控制字符并规整空白。 */
export function cleanText(value: string): string {
  return value.replace(ZERO_WIDTH_RE, "").trim();
}

/** 医生姓名 → 拼音；未命中返回原文（诚实回退）。 */
export function translateDoctorName(name: string): string {
  const cleaned = cleanText(name);
  if (!cleaned) return name;
  return DOCTOR_NAMES_EN[cleaned] ?? cleaned;
}

/** 医院名 → 英文；未命中返回原文（诚实回退）。 */
export function translateHospital(hospital: string): string {
  const cleaned = cleanText(hospital);
  if (!cleaned) return hospital;
  return HOSPITAL_NAMES_EN[cleaned] ?? cleaned;
}

/** 擅长文本 → 英文；未命中返回原文（诚实回退）。 */
export function translateSpecialties(specialties: string): string {
  const cleaned = cleanText(specialties);
  if (!cleaned) return specialties;
  return DOCTOR_SPECIALTIES_EN[cleaned] ?? cleaned;
}

// ---------------------------------------------------------------------------
// 旅行清单（3 组 9 条，zh/en 两套文案，对齐 report_v3_i18n.py）
// ---------------------------------------------------------------------------
const TRAVEL: Record<
  ReportLanguage,
  TravelChecklistChapter
> = {
  zh: {
    documents: [
      "携带有效护照、签证或适用的入境许可，并核对有效期。",
      "整理原始病历、检验与影像资料、当前用药清单及必要的英文或中文翻译件。",
      "准备保险直付或理赔所需材料，并提前向保险方确认适用范围。",
    ],
    pre_trip: [
      "在出行前由接诊医疗机构确认预约、科室、时间及资料是否齐全。",
      "核对行程、住宿、无障碍或翻译需求；不要因出行自行加药、停药或换药。",
      "费用、号源和治疗安排以医院官方渠道及当次确认为准。",
    ],
    on_site: [
      "到院携带原件，主动向医生说明既往史、过敏史和当前用药。",
      "对诊断、检查、治疗及费用有疑问时，在操作前向医院工作人员核实。",
      "保留当次病历、费用票据和随访安排，回国后与原接诊医生保持连续管理。",
    ],
  },
  en: {
    documents: [
      "Carry a valid passport, visa, or applicable entry permit and verify its validity period.",
      "Organize original medical records, lab and imaging results, a current medication list, and any required English or Chinese translations.",
      "Prepare materials for insurance direct billing or reimbursement and confirm coverage with the insurer in advance.",
    ],
    pre_trip: [
      "Before travel, confirm the appointment, department, time, and completeness of documents with the receiving institution.",
      "Verify itinerary, accommodation, accessibility, or interpretation needs; do not add, stop, or change medications on your own because of travel.",
      "Fees, appointment availability, and treatment arrangements are subject to the hospital's official channels and the current confirmation.",
    ],
    on_site: [
      "Bring original documents to the hospital and proactively inform the physician of your medical history, allergies, and current medications.",
      "If you have questions about diagnosis, tests, treatment, or fees, verify with hospital staff before proceeding.",
      "Keep the visit records, receipts, and follow-up plan, and maintain continuity of care with your original physician after returning home.",
    ],
  },
};

/** 旅行清单：返回 zh/en 对应的一组文案（3 组 9 条）。 */
export function travelChecklist(language: string): TravelChecklistChapter {
  return TRAVEL[normalizeLanguage(language)];
}

// ---------------------------------------------------------------------------
// 固定免责声明（zh/en 两套，对齐 report_v3_i18n.py）
// ---------------------------------------------------------------------------
const DISCLAIMER: Record<ReportLanguage, string> = {
  zh:
    "本报告仅基于所提供资料进行信息整理，不构成诊断、治疗或用药建议，" +
    "不能替代具有资质的医生面诊。请勿自行加药、停药、换药。" +
    "如出现胸痛、呼吸困难、意识改变、严重过敏或其他急症表现，" +
    "请立即拨打当地急救电话或前往急诊。" +
    "检验、影像、用药、评分及当地医生结论均须回查原始资料并由医生核验；" +
    "循证条目仅在其适用范围内作为背景信息，未提供、未命中或不确定的内容不得补造为事实。",
  en:
    "This report only organizes information based on the materials provided and does not " +
    "constitute diagnosis, treatment, or medication advice, nor does it replace an in-person " +
    "consultation with a qualified physician. Do not add, stop, or change medications on your own. " +
    "If you experience chest pain, difficulty breathing, altered consciousness, severe allergy, or " +
    "other emergency symptoms, call your local emergency number or go to the emergency department " +
    "immediately. Lab, imaging, medication, score, and local physician conclusions must be re-verified " +
    "against the original records by a physician; evidence entries serve only as background " +
    "information within their applicable scope, and anything not provided, not matched, or uncertain " +
    "must not be fabricated as fact.",
};

/** 固定免责声明（zh/en）。 */
export function disclaimer(language: string): string {
  return DISCLAIMER[normalizeLanguage(language)];
}

// ---------------------------------------------------------------------------
// 字段缺失 / 疗效标签 / 连接符（供渲染层使用）
// ---------------------------------------------------------------------------
const NOT_PROVIDED: Record<ReportLanguage, string> = {
  zh: "未提供",
  en: "Not provided",
};

const OUTCOME_LABELS: Record<
  ReportLanguage,
  Record<string, string>
> = {
  zh: { improved: "好转", worsened: "恶化", stable: "稳定", adjusted: "调整" },
  en: { improved: "Improved", worsened: "Worsened", stable: "Stable", adjusted: "Adjusted" },
};

export function notProvided(language: string): string {
  return NOT_PROVIDED[normalizeLanguage(language)];
}

export function outcomeLabel(language: string, outcome: string): string {
  const lang = normalizeLanguage(language);
  return OUTCOME_LABELS[lang][outcome] ?? outcome;
}
