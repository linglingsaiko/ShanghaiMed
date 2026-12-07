// 医生匹配：根据识别出的疾病/科室，匹配上海三甲医院对口病情的主任医师。
// 迁移自 department_matcher.py（确定性科室路由 + 关键词评分 + 教授过滤）
// 与 matching-engine/matcher.py（急症安全检测 + 免责声明）。
// 复用医生库 JSON（lib/phase3/doctor-data），只推荐上海三甲、真正对口的主任医师。

import { loadDoctors } from "./doctor-data";
import type {
  DoctorMatchInput,
  DoctorMatchResult,
  DoctorRecord,
  MatchedDoctor,
  MedicalSummary,
  RecommendedSpecialty,
} from "./types";

// ---------------------------------------------------------------------------
// 急症安全检测（对齐 matcher.py EMERGENCY_TERMS / _find_emergency）
// ---------------------------------------------------------------------------

const EMERGENCY_TERMS = [
  "剧烈疼痛", "剧烈胸痛", "呼吸困难", "大出血", "昏迷", "意识不清",
  "意识丧失", "大小便失禁", "尿潴留", "会阴区麻木", "会阴麻木",
  "severe pain", "severe chest pain", "difficulty breathing", "shortness of breath",
  "heavy bleeding", "severe bleeding", "unconscious", "loss of consciousness",
  "saddle anesthesia", "saddle anaesthesia", "loss of bladder control",
];

const EMERGENCY_MESSAGE =
  "检测到可能的紧急症状。请立即拨打120或前往最近的急诊，不要等待线上医生匹配；" +
  "尽量让身边人陪同，不要自行驾车。" +
  "Possible emergency symptoms detected. Call local emergency services or go to the nearest " +
  "emergency department now; do not wait for an online match.";

const DISCLAIMER =
  "本结果仅依据输入文本与医生公开擅长领域进行信息匹配，不构成诊断、治疗或用药建议；" +
  "请由接诊医生结合面诊和检查判断，挂号前请向医院核实出诊、接诊年龄及费用信息。" +
  "This is informational doctor matching only, not a diagnosis or treatment/medication advice. " +
  "Please confirm suitability, availability and fees with the hospital.";

function prefixIsNegated(prefix: string): boolean {
  const chinese = /(?:没有|并无|无|否认|未见|未出现|不伴|除外)(?:有|明显|任何|相关|上述|下述|异常|特殊|\s){0,4}$/;
  const english = /(?:^|[^a-z])(?:no|not|without|denies|denied)(?:\s+(?:any|having|of|the|a|an)){0,3}\s*$/;
  return chinese.test(prefix) || english.test(prefix);
}

function containsUnnegated(text: string, term: string): boolean {
  let start = 0;
  while (true) {
    const index = text.indexOf(term, start);
    if (index < 0) return false;
    const prefix = text.slice(Math.max(0, index - 24), index);
    if (!prefixIsNegated(prefix)) return true;
    start = index + term.length;
  }
}

function findEmergency(text: string): string | null {
  for (const term of EMERGENCY_TERMS) {
    if (containsUnnegated(text, term)) return term;
  }
  const severePain = /\bsevere\s+(?:\w+\s+){0,3}pain\b/.exec(text);
  if (severePain && !prefixIsNegated(text.slice(Math.max(0, severePain.index - 24), severePain.index))) {
    return severePain[0];
  }
  return null;
}

/** 用输入画像拼接、小写化后扫描急症（对齐 legacy matcher 的 patient_input 归一化）。 */
function emergencyScan(input: DoctorMatchInput): string | null {
  const text = JSON.stringify({
    medical_summary: input.medical_summary,
    timeline: input.timeline,
    recommended_specialty: input.recommended_specialty,
  }).toLowerCase();
  return findEmergency(text);
}

// ---------------------------------------------------------------------------
// 科室路由（对齐 department_matcher.py DEPT_MAP，顺序即优先级）
// ---------------------------------------------------------------------------

interface DeptRoute {
  keywords: string[];
  category: string;
  label: string;
}

const DEPT_MAP: DeptRoute[] = [
  { keywords: ["肝胆外", "胆道外", "胰腺外", "hepatobiliary"], category: "hepatobiliary", label: "肝胆外科" },
  { keywords: ["普外", "普通外", "胃肠外", "肠胃外", "甲乳", "general surgery"], category: "general_surgery", label: "普外科" },
  { keywords: ["神经外", "neurosurgery"], category: "neurosurgery", label: "神经外科" },
  { keywords: ["胸外", "thoracic"], category: "thoracic", label: "胸外科" },
  { keywords: ["血管外", "vascular"], category: "vascular", label: "血管外科" },
  { keywords: ["心血管外", "心脏外", "心外", "cardiac surgery", "cardiovascular surgery"], category: "cardiac_surgery", label: "心血管外科" },
  { keywords: ["肿瘤外", "surgical oncology", "oncologic surgery"], category: "oncology_surgery", label: "肿瘤外科" },
  { keywords: ["肝病学", "肝病科", "肝脏病学", "hepatology"], category: "hepatology", label: "肝病科" },
  { keywords: ["消化", "胃肠", "胃食管", "肝病", "肝胆", "胆", "胰腺", "食管", "gastroenterology"], category: "gastroenterology", label: "消化内科" },
  { keywords: ["泌尿", "尿路", "膀胱", "前列腺", "urology"], category: "urology", label: "泌尿外科" },
  { keywords: ["骨科", "脊柱", "关节", "运动医学", "颈椎", "腰椎", "骨伤", "创伤", "orthopedic", "orthopaedic"], category: "orthopedics", label: "骨科/脊柱外科" },
  { keywords: ["中医", "针灸", "推拿", "traditional chinese", "tcm"], category: "tcm", label: "中医/针灸" },
  { keywords: ["牙", "口腔", "dental", "dentistry", "stomatology"], category: "dental", label: "牙科/口腔科" },
  { keywords: ["肾内", "肾病", "肾脏", "nephrology"], category: "nephrology", label: "肾内科" },
  { keywords: ["心内", "心血管内", "心脏", "cardiology"], category: "cardiology", label: "心血管内科" },
  { keywords: ["呼吸", "respiratory", "pulmonology", "pulmonary"], category: "respiratory", label: "呼吸内科" },
  { keywords: ["内分泌", "糖尿病", "甲状腺", "endocrinology"], category: "endocrinology", label: "内分泌科" },
  { keywords: ["神经内", "神经科", "neurology"], category: "neurology", label: "神经内科" },
  { keywords: ["妇科", "妇产", "gynecology", "gynaecology"], category: "gynecology", label: "妇科" },
  { keywords: ["产科", "obstetrics"], category: "obstetrics", label: "产科" },
  { keywords: ["眼", "ophthalmology"], category: "ophthalmology", label: "眼科" },
  { keywords: ["耳鼻", "otolaryngology"], category: "ent", label: "耳鼻喉科" },
  { keywords: ["皮肤", "dermatology"], category: "dermatology", label: "皮肤科" },
  { keywords: ["精神", "心理", "psychiatry"], category: "psychiatry", label: "精神科" },
  { keywords: ["肿瘤内", "medical oncology", "oncology"], category: "oncology_medical", label: "肿瘤内科" },
  { keywords: ["肿瘤"], category: "oncology_surgery", label: "肿瘤外科" },
  { keywords: ["感染", "传染", "infectious"], category: "infectious", label: "感染内科" },
  { keywords: ["风湿", "rheumatology"], category: "rheumatology", label: "风湿免疫科" },
  { keywords: ["血液", "hematology", "haematology"], category: "hematology", label: "血液内科" },
  { keywords: ["儿科", "小儿", "pediatric", "paediatric"], category: "pediatrics", label: "儿科" },
  { keywords: ["康复", "rehabilitation"], category: "rehabilitation", label: "康复医学科" },
];

export function mapCategory(dept: string): { category: string; label: string } | null {
  const lowered = (dept || "").toLowerCase();
  const compact = lowered.replace(/[\s_\-/]+/g, "");
  for (const route of DEPT_MAP) {
    if (compact && compact === route.category.replace(/_/g, "")) {
      return { category: route.category, label: route.label };
    }
  }
  for (const route of DEPT_MAP) {
    if (route.keywords.some((keyword) => lowered.includes(keyword.toLowerCase()))) {
      return { category: route.category, label: route.label };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// 职称过滤（对齐 department_matcher._is_qualified_doctor：只留主任/主任中医师）
// ---------------------------------------------------------------------------

const NON_QUALIFIED_ACADEMIC_TERMS = ["终身教授", "名誉主任", "返聘"];

function isQualifiedDoctor(doc: DoctorRecord): boolean {
  const title = doc.title || "";
  if (title.includes("副主任医师") || title.includes("主治医师") || title.includes("住院医师")) {
    return false;
  }
  if (!title.includes("主任医师") && !title.includes("主任中医师")) return false;

  const academic = Array.isArray(doc.academic_titles)
    ? doc.academic_titles.join(" ")
    : String(doc.academic_titles || "");
  const combined = `${title} ${academic}`.trim();
  for (const term of NON_QUALIFIED_ACADEMIC_TERMS) {
    if (combined.includes(term)) return false;
  }
  if (/(?<!副)教授/.test(combined)) return false;
  return true;
}

// ---------------------------------------------------------------------------
// 评分权重（对齐 department_matcher.py）
// ---------------------------------------------------------------------------

const ROOTS = [
  "结石", "囊肿", "肝炎", "肝病", "肝硬化", "脂肪肝", "肝酶", "黄疸", "肾炎", "肾病", "肾衰",
  "积水", "梗阻", "增生", "溃疡", "出血", "炎症", "感染", "糖尿病", "高血压", "甲亢", "甲状腺",
  "冠心病", "心梗", "心绞痛", "心衰", "心律失常", "肺炎", "哮喘", "慢阻肺", "结核", "肿瘤",
  "癌症", "癌", "瘤", "结节", "息肉", "栓塞", "斑块", "硬化", "功能障碍", "衰竭", "反流",
  "胃炎", "肠炎", "胰腺炎", "胆囊炎", "胆结石", "前列腺", "尿失禁", "血尿", "蛋白尿", "贫血",
  "白血病", "淋巴瘤", "风湿", "类风湿", "红斑狼疮", "强直", "痛风", "白内障", "青光眼",
  "近视", "鼻炎", "鼻窦炎", "中耳炎", "扁桃体炎", "湿疹", "荨麻疹", "银屑病", "痤疮",
  "抑郁", "焦虑", "失眠", "精神分裂", "癫痫", "帕金森", "脑梗", "脑出血", "偏头痛",
];

const SPECIFIC_DISEASES = new Set([
  "自身免疫性肝炎", "自身免疫性肝病", "重叠综合征", "肝纤维化",
  "原发性硬化性胆管炎", "原发性胆汁性胆管炎", "原发性胆汁性肝硬化",
]);

const VERY_BROAD_ROOTS = new Set(["肝炎", "肝病", "瘤"]);

const HOT_HOSPITALS = ["瑞金", "仁济", "第九人民医院", "九院", "中山", "华山", "长征", "长海"];
const APPOINTMENT_DEPRIORITIZED_HOSPITALS = ["瑞金"];

function titleWeight(title: string): number {
  if (title.includes("主任医师")) return 2.0;
  if (title.includes("副主任医师")) return 1.2;
  return 0.3;
}

function fudanWeight(rank: unknown): number {
  const value = String(rank || "");
  if (value.includes("A++++")) return 2.0;
  if (value.includes("A+++")) return 1.2;
  if (value.includes("A++")) return 0.8;
  if (value.includes("A+")) return 0.4;
  return 0.0;
}

function normalizedHospital(hospital: string): string {
  return (hospital || "").replace(/[\x00-\x1f\x7f]/g, "");
}

function hospitalWeight(hospital: string): number {
  const value = normalizedHospital(hospital);
  if (HOT_HOSPITALS.some((k) => value.includes(k))) return -1.5;
  return 0.5;
}

function appointmentPriorityGroup(hospital: string): number {
  const value = normalizedHospital(hospital);
  return APPOINTMENT_DEPRIORITIZED_HOSPITALS.some((k) => value.includes(k)) ? 1 : 0;
}

// ---------------------------------------------------------------------------
// 关键词提取（对齐 department_matcher.extract_keywords）
// ---------------------------------------------------------------------------

const KEYWORD_DROP = new Set(["异常", "偏高", "疾病", "症状", "检查", "治疗", "诊断", "临床", "综合", "患者"]);

function extractKeywords(specialty: RecommendedSpecialty, summary: MedicalSummary): Set<string> {
  const kws = new Set<string>();
  const texts: string[] = [];

  const sub = specialty.sub_specialty || "";
  for (const raw of sub.split(/[/、,，;；\s]+/)) {
    const item = raw.trim();
    const normalized = item.replace(/(?:方向)$/, "");
    if (normalized.length >= 2) kws.add(normalized);
    texts.push(normalized);
  }

  const diag = summary.diagnosis || "";
  for (const raw of diag.split(/[;；,，、。\n]+/)) {
    const piece = raw.trim();
    if (piece.length >= 2 && piece.length <= 30) kws.add(piece);
    texts.push(piece);
  }
  if (summary.chief_complaint) texts.push(summary.chief_complaint);
  for (const finding of summary.key_findings) texts.push(finding);
  for (const symptom of summary.current_symptoms) texts.push(symptom);

  const blob = texts.join(" ");
  for (const root of ROOTS) {
    if (blob.includes(root)) kws.add(root);
  }
  for (const disease of SPECIFIC_DISEASES) {
    if (blob.includes(disease)) kws.add(disease);
  }

  return new Set(Array.from(kws).filter((k) => k.length >= 2 && !KEYWORD_DROP.has(k)));
}

function keywordWeight(keyword: string): number {
  if (SPECIFIC_DISEASES.has(keyword)) return 2.4;
  if (VERY_BROAD_ROOTS.has(keyword)) return 0.15;
  if (ROOTS.includes(keyword)) return 0.55;
  if (keyword.length >= 4) return 1.8;
  return 1.0;
}

// ---------------------------------------------------------------------------
// 评分（对齐 department_matcher._score_with_hits）
// ---------------------------------------------------------------------------

interface ScoreHit {
  keyword: string;
  count: number;
  weight: number;
}

function scoreWithHits(doc: DoctorRecord, keywords: Set<string>): { score: number; hits: ScoreHit[] } {
  const publicSpecialties = doc.specialties || "";
  let score = 0.0;
  const hits: ScoreHit[] = [];
  for (const keyword of keywords) {
    if (!keyword) continue;
    let count = 0;
    let first = -1;
    let searchIndex = 0;
    while (true) {
      const found = publicSpecialties.indexOf(keyword, searchIndex);
      if (found < 0) break;
      count += 1;
      if (first < 0) first = found;
      searchIndex = found + keyword.length;
    }
    if (!count) continue;
    const positionWeight = first >= 0 && first < 60 ? 2.0 : 1.0;
    const weight = keywordWeight(keyword);
    score += keyword.length * 1.5 * count * positionWeight * weight;
    hits.push({ keyword, count, weight });
  }
  score += titleWeight(doc.title || "");
  score += fudanWeight(doc.fudan_rank);
  score += hospitalWeight(doc.hospital || "");
  hits.sort((a, b) => b.weight - a.weight || b.keyword.length - a.keyword.length || a.keyword.localeCompare(b.keyword));
  return { score, hits };
}

function doctorKey(doc: DoctorRecord): string {
  const id = (doc.doctor_id || "").trim();
  if (id) return `id:${id}`;
  return `name:${doc.name}|${doc.hospital}`;
}

function withMatchReasons(doc: DoctorRecord, hits: ScoreHit[]): MatchedDoctor {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(doc)) {
    if (!key.startsWith("_")) clean[key] = value;
  }
  const reasons: string[] = [];
  for (const hit of hits.slice(0, 8)) {
    const suffix = hit.count > 1 ? `（${hit.count}处）` : "";
    reasons.push(`公开擅长命中“${hit.keyword}”${suffix}`);
  }
  const matchReason = reasons.length
    ? reasons.join("；")
    : "按推荐科室、职称及公开医院资料排序；公开擅长未命中具体病情关键词。";
  return {
    ...(clean as unknown as DoctorRecord),
    match_reasons: reasons,
    matched_keywords: hits.map((hit) => hit.keyword),
    match_reason: matchReason,
  };
}

// ---------------------------------------------------------------------------
// 空结果构造（对齐 department_matcher._empty_result）
// ---------------------------------------------------------------------------

function emptyResult(
  deptFull: string,
  sub: string,
  matchStatus: DoctorMatchResult["match_status"],
  message: string,
  labels: string[] = []
): DoctorMatchResult {
  return {
    status: "no_match",
    match_status: matchStatus,
    emergency_message: null,
    department: deptFull,
    sub_specialty: sub,
    doctors: [],
    message,
    safety_notes: [],
    matched_categories: labels.slice(),
    debug_keywords: [],
  };
}

// ---------------------------------------------------------------------------
// 确定性科室匹配（对齐 department_matcher.match_by_specialty）
// ---------------------------------------------------------------------------

const PER_DEPT = 3;

function matchBySpecialty(specialty: RecommendedSpecialty, summary: MedicalSummary): DoctorMatchResult {
  const deptFull = (specialty.department || "").trim();
  const sub = (specialty.sub_specialty || "").trim();
  if (!deptFull && !sub) {
    return emptyResult(deptFull, sub, "missing_department", "未提供可匹配的科室方向。");
  }

  const deptParts = deptFull
    .split(/[/、,，;；]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const routeInputs = deptParts.concat(sub ? [sub] : []);

  const routes: Array<{ category: string; label: string }> = [];
  const seenCategories = new Set<string>();
  let unknownCount = 0;
  routeInputs.forEach((text, index) => {
    const mapped = mapCategory(text);
    if (!mapped) {
      if (index < deptParts.length) unknownCount += 1;
      return;
    }
    if (!seenCategories.has(mapped.category)) {
      seenCategories.add(mapped.category);
      routes.push(mapped);
    }
  });

  const displayDept = deptFull || sub;
  if (!routes.length) {
    return emptyResult(displayDept, sub, "unknown_department", "当前科室方向暂无可用医生库路由。");
  }

  const keywords = extractKeywords(specialty, summary);
  let picked: MatchedDoctor[] = [];
  const pickedByRoute: MatchedDoctor[][] = [];
  const usedDoctors = new Set<string>();
  const usedLabels: string[] = [];
  const emptyCategories: string[] = [];

  for (const route of routes) {
    let docs = loadDoctors(route.category);
    if (!docs.length) {
      emptyCategories.push(route.category);
      continue;
    }
    docs = docs.filter((doc) => isQualifiedDoctor(doc));
    if (!docs.length) {
      emptyCategories.push(route.category);
      continue;
    }

    const scored = docs
      .map((doc) => ({ scoreHit: scoreWithHits(doc, keywords), doc }))
      .sort((a, b) => {
        const prioA = appointmentPriorityGroup(a.doc.hospital || "");
        const prioB = appointmentPriorityGroup(b.doc.hospital || "");
        if (prioA !== prioB) return prioA - prioB;
        return b.scoreHit.score - a.scoreHit.score;
      });

    let selected = 0;
    const routeStart = picked.length;
    for (const { scoreHit, doc } of scored) {
      const key = doctorKey(doc);
      if (usedDoctors.has(key)) continue;
      picked.push(withMatchReasons(doc, scoreHit.hits));
      usedDoctors.add(key);
      selected += 1;
      if (selected >= PER_DEPT) break;
    }
    if (selected) {
      usedLabels.push(route.label);
      pickedByRoute.push(picked.slice(routeStart));
    } else {
      emptyCategories.push(route.category);
    }
  }

  // 按轮次（round-robin）展开，避免单个科室挤占全部 TOP3 名额。
  const maxRouteLen = pickedByRoute.reduce((max, route) => Math.max(max, route.length), 0);
  picked = [];
  for (let rank = 0; rank < maxRouteLen; rank += 1) {
    for (const route of pickedByRoute) {
      if (rank < route.length) picked.push(route[rank]);
    }
  }

  if (!picked.length) {
    const result = emptyResult(
      displayDept,
      sub,
      "no_match",
      "当前推荐科室的医生库中未找到可用候选人，建议转人工医学顾问核实。",
      usedLabels
    );
    result.debug_keywords = Array.from(keywords).sort();
    return result;
  }

  return {
    status: "success",
    match_status: "matched",
    emergency_message: null,
    department: displayDept,
    sub_specialty: sub,
    doctors: picked,
    message: `按AI推荐科室及亚专科（${displayDept}）从公开医生资料匹配到 ${picked.length} 名医生。`,
    safety_notes: [],
    matched_categories: usedLabels,
    matched_category_ids: routes
      .filter((route) => !emptyCategories.includes(route.category))
      .map((route) => route.category),
    match_source: "local_db",
    disclaimer: DISCLAIMER,
    debug_keywords: Array.from(keywords).sort(),
  };
}

// ---------------------------------------------------------------------------
// 科室方向一致性校验（对齐 ai_pipeline._specialty_consistent）
// ---------------------------------------------------------------------------

const DEPT_KEYWORDS: Record<string, string[]> = {
  骨科: ["骨科", "脊柱", "运动医学", "关节", "创伤"],
  中医: ["中医", "针灸", "推拿"],
  牙科: ["牙科", "口腔", "牙体", "牙周"],
};

/**
 * 判断 matcher 返回的科室与 GLM 推荐科室是否同方向。
 * 不一致时（如 GLM 推荐「消化内科」、matcher 因词根命中「骨科」）应丢弃 matcher 的医生列表，
 * 避免有限科室库覆盖 AI 的正确推荐。
 */
export function isSpecialtyConsistent(
  specialty: RecommendedSpecialty,
  result: DoctorMatchResult
): boolean {
  const glmDept = specialty.department || "";
  const matcherDept = result.department || "";
  if (!matcherDept) return false;
  if (!glmDept) return true;

  for (const [key, keywords] of Object.entries(DEPT_KEYWORDS)) {
    if (matcherDept.includes(key)) {
      return keywords.some((keyword) => glmDept.includes(keyword));
    }
  }
  return matcherDept.includes(glmDept) || glmDept.includes(matcherDept);
}

// ---------------------------------------------------------------------------
// 主入口
// ---------------------------------------------------------------------------

/**
 * 医生匹配主入口（对齐 _match_doctors 的确定性路径）：
 * 1. 先做急症安全检测（命中急症词则停止匹配，返回 emergency_message）。
 * 2. 再按 AI 推荐科室 + 亚专科，从本地医生库（上海三甲、主任医师）确定性匹配。
 *
 * 调用方（报告生成/编排层）需再用 isSpecialtyConsistent 校验科室方向一致性，
 * 不一致时丢弃 doctors（对齐 _execute 的处理）。
 */
export function matchDoctors(input: DoctorMatchInput): DoctorMatchResult {
  const emergency = emergencyScan(input);
  if (emergency) {
    return {
      status: "no_match",
      match_status: "no_match",
      emergency_message: EMERGENCY_MESSAGE,
      department: input.recommended_specialty.department || "",
      sub_specialty: input.recommended_specialty.sub_specialty || "",
      doctors: [],
      message: "已停止医生匹配。",
      safety_notes: [`触发安全词：${emergency}`],
      matched_categories: [],
      disclaimer: DISCLAIMER,
    };
  }

  const result = matchBySpecialty(input.recommended_specialty, input.medical_summary);
  result.disclaimer = DISCLAIMER;
  return result;
}

export { DISCLAIMER, EMERGENCY_MESSAGE };
