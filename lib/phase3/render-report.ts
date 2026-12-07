// MediMatch 报告渲染层 —— ReportData → 完整 HTML 单文件字符串。
//
// 忠实还原后端 api/report_pdf.py + api/templates/full_report_{en,zh}.html.j2 的
// 章节排版、配色与样式（内联 CSS），并把 v3 ReportData 的 15 个内容章节渲染为
// 可直接打开阅读的完整 HTML 文档。本模块零 process 依赖、不涉及任何 AI 调用。
//
// PDF 方案：Vercel serverless 无法运行 WeasyPrint（Python/Pango/cairo 原生依赖），
// 故采用「浏览器端打印」路径 —— 本函数输出的 HTML 自带 @page（A4）与打印 CSS，
// 前端拿到字符串后在新窗口打开并调用 window.print()，由浏览器「另存为 PDF」产出
// 付费报告的 PDF 文件。详见 REPORT.md「PDF 方案选型」。

import type {
  LabTestColumn,
  LabTrendRow,
  MatchedDoctorEntry,
  ReportData,
  TreatmentPhase,
} from "./report-data";
import { normalizeLanguage, outcomeLabel } from "./i18n";

// ---------------------------------------------------------------------------
// HTML 安全工具（对齐 Jinja2 autoescape；所有内容字符串一律转义，URL 仅放行 http/https）
// ---------------------------------------------------------------------------
function escapeHtml(value: unknown): string {
  const s = value == null ? "" : String(value);
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeAttr(value: string): string {
  return escapeHtml(value).replace(/"/g, "&quot;");
}

/** 仅放行安全的 http/https URL；其余（相对路径、javascript: 等）返回 null。 */
function safeUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const v = String(value).trim();
  return /^https?:\/\//i.test(v) ? v : null;
}

// ---------------------------------------------------------------------------
// 内联样式（忠实复制 Jinja2 模板 CSS；CJK 字体用系统字体栈等价替代 WeasyPrint 的 OFL 内嵌字体）
// ---------------------------------------------------------------------------
const STYLE = `
  /* CJK 字体：WeasyPrint 原用 assets/fonts/NotoSansCJKsc-{Regular,Bold}.otf 内嵌子集。
     serverless 浏览器端无本地字体文件，改用系统字体栈等价替代（打印时由浏览器取本机 CJK 字体）。
     若后续要完全复刻 OFL 内嵌，可将 NotoSansCJKsc-Regular/Bold.otf 放入 public/fonts/ 并解开下方 @font-face。 */
  /* @font-face { font-family: "Noto Sans CJK SC"; src: url("fonts/NotoSansCJKsc-Regular.otf"); font-weight: 400; }
     @font-face { font-family: "Noto Sans CJK SC"; src: url("fonts/NotoSansCJKsc-Bold.otf"); font-weight: 700; } */
  @page {
    size: A4;
    margin: 15mm 14mm 17mm;
    @bottom-left { content: "MediMatch · REPORT_ID"; color: #64748b; font-family: "Noto Sans CJK SC"; font-size: 7pt; }
    @bottom-right { content: "Page " counter(page) " / " counter(pages); color: #64748b; font-family: "Noto Sans CJK SC"; font-size: 7pt; }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    color: #172033;
    font-family: "Noto Sans CJK SC", "Source Han Sans SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif;
    font-size: 9.2pt;
    line-height: 1.65;
  }
  a { color: #0f766e; text-decoration: none; }
  .cover {
    padding: 8mm 7mm 7mm;
    border-radius: 5mm;
    color: #fff;
    background: linear-gradient(135deg, #0f766e, #155e75);
    margin-bottom: 6mm;
  }
  .brand { font-size: 20pt; font-weight: 700; letter-spacing: .02em; }
  .subtitle { margin-top: 1mm; font-size: 12pt; font-weight: 700; }
  .cover-note { margin: 3mm 0 0; color: #e6fffa; font-size: 8.2pt; }
  .report-code { margin-top: 3mm; font-size: 8pt; color: #ccfbf1; }
  .section { margin: 0 0 6mm; break-inside: auto; }
  .section-title {
    display: flex;
    align-items: baseline;
    gap: 2.5mm;
    margin: 0 0 3mm;
    padding-bottom: 1.8mm;
    border-bottom: .45mm solid #0f766e;
    color: #115e59;
    font-size: 13pt;
    font-weight: 700;
  }
  .section-number { color: #0d9488; font-size: 9pt; letter-spacing: .08em; }
  .subheading { margin: 3mm 0 1mm; color: #155e75; font-size: 10pt; }
  .prose { white-space: pre-wrap; overflow-wrap: anywhere; }
  .note {
    margin: 2.5mm 0;
    padding: 2.5mm 3mm;
    border-left: .8mm solid #14b8a6;
    background: #f0fdfa;
    color: #334155;
  }
  .warning {
    margin: 2.5mm 0;
    padding: 2.5mm 3mm;
    border-left: .8mm solid #d97706;
    background: #fffbeb;
    color: #78350f;
  }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  th {
    padding: 2mm;
    border: .25mm solid #99f6e4;
    background: #ccfbf1;
    color: #134e4a;
    text-align: left;
    font-size: 8pt;
    font-weight: 700;
    vertical-align: top;
  }
  td {
    padding: 2mm;
    border: .25mm solid #d7e3e8;
    vertical-align: top;
    overflow-wrap: anywhere;
    font-size: 8.2pt;
  }
  tr { break-inside: avoid; }
  .info-table td:first-child { width: 19%; color: #475569; font-weight: 700; }
  .info-table td:nth-child(2) { width: 51%; }
  .info-table td:last-child { width: 30%; color: #64748b; font-size: 7.4pt; }
  /* v3 ReportData.patient_info 为扁平键值对，无逐字段来源列，退化为两列；宽度独立覆写。 */
  .patient-table td:first-child { width: 24%; color: #475569; font-weight: 700; }
  .patient-table td:last-child { width: 76%; color: #172033; font-size: 8.2pt; }
  .timeline-item {
    position: relative;
    margin: 0 0 3mm;
    padding: 2.5mm 3mm;
    border-left: .8mm solid #2dd4bf;
    background: #f8fafc;
    break-inside: avoid-page;
  }
  .timeline-date { color: #0f766e; font-size: 8pt; font-weight: 700; }
  .timeline-event { margin: .8mm 0; color: #1e3a5f; font-size: 10pt; font-weight: 700; }
  .timeline-item p { margin: 0; white-space: pre-wrap; }
  .lab-table { font-size: 7pt; }
  .lab-table th, .lab-table td { padding: 1.4mm; font-size: 7pt; }
  .lab-table th:last-child, .lab-table td:last-child { width: 27%; }
  .doctor-card {
    margin: 0 0 3.5mm;
    padding: 3mm;
    border: .3mm solid #99f6e4;
    border-radius: 3mm;
    background: #f8fffe;
    break-inside: avoid-page;
  }
  .doctor-rank { color: #0d9488; font-size: 8pt; font-weight: 700; }
  .doctor-name { margin: 0; color: #155e75; font-size: 13pt; }
  .doctor-title { color: #475569; font-size: 8.5pt; }
  .doctor-meta { margin: 1.5mm 0; color: #334155; }
  .doctor-reason { margin: 2mm 0; padding: 2mm; background: #ecfdf5; }
  .fee { margin-top: 2mm; padding-top: 2mm; border-top: .25mm solid #d7e3e8; color: #115e59; font-weight: 700; }
  .schedule { color: #475569; font-size: 8pt; }
  .links { margin-top: 1.5mm; font-size: 7.8pt; }
  .comparison th, .comparison td { padding: 1.5mm; font-size: 7.2pt; }
  .checklist-group { margin-bottom: 3mm; break-inside: avoid-page; }
  .checklist-group h3 { margin: 0 0 1mm; color: #155e75; font-size: 10pt; }
  ul { margin: 1mm 0 0 5mm; padding: 0; }
  li { margin: 0 0 1mm; padding-left: 1mm; }
  .disclaimer {
    margin-top: 5mm;
    padding: 3mm;
    border: .3mm solid #cbd5e1;
    border-radius: 2mm;
    color: #475569;
    background: #f8fafc;
    font-size: 7.8pt;
  }
  .legacy { white-space: pre-wrap; overflow-wrap: anywhere; }
  .muted { color: #64748b; }

  /* Structured outline and print-safe headings; mirrors the Chinese report. */
  .section-title, .subheading, .block-title, .doctor-name, .checklist-group h3 {
    break-after: avoid;
    page-break-after: avoid;
    white-space: nowrap;
    word-break: keep-all;
    overflow-wrap: normal;
  }
  .section-title { font-size: 12pt; }
  .content-blocks { margin: 1.5mm 0 0; }
  .content-block {
    margin: 0 0 2.6mm;
    padding: 2.2mm 2.8mm;
    border: .25mm solid #d7e3e8;
    border-left: .8mm solid #2dd4bf;
    border-radius: 1.5mm;
    background: #fbfefe;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .block-title {
    margin: 0 0 1.2mm;
    color: #155e75;
    font-size: 9.6pt;
    font-weight: 700;
    line-height: 1.35;
  }
  .point-list { margin: 0 0 0 4.5mm; padding: 0; }
  .point-list li {
    margin: 0 0 1.2mm;
    padding-left: .8mm;
    line-height: 1.5;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .point-list li:last-child { margin-bottom: 0; }
  .logic-list { margin-left: 0; list-style: none; }
  .logic-list li {
    margin-bottom: 1.5mm;
    padding: 1.8mm 2.2mm;
    border-left: .6mm solid #5eead4;
    background: #f0fdfa;
  }
  .note, .warning, .doctor-reason, .official-link, tr {
    break-inside: avoid;
    page-break-inside: avoid;
  }
  thead { display: table-header-group; }
  .official-links { margin-top: 1.8mm; font-size: 7.5pt; line-height: 1.45; }
  .official-link { margin-top: 1mm; }
  .link-label { color: #334155; font-weight: 700; white-space: nowrap; }
  .url-text { color: #0f766e; overflow-wrap: anywhere; word-break: break-all; }
  .fallback-text { white-space: pre-wrap; overflow-wrap: anywhere; }
`;

// ---------------------------------------------------------------------------
// 界面文案（zh / en 两套；渲染层仅这两语，其余回退 en）
// ---------------------------------------------------------------------------
interface UiText {
  documentTitle: string;
  tagline: string;
  reportIdLabel: string;
  patientLabel: string;
  sectionTitles: string[];
  // 各小节内标签
  focusVisit: string;
  coreProblem: string;
  timelineIntro: string;
  timelineEmpty: string;
  labIndicator: string;
  labEmpty: string;
  labNote: string;
  imagingEmpty: string;
  phasesEmpty: string;
  medEmpty: string;
  alertPrefix: string;
  conclusionEmpty: string;
  recommendedDirection: string;
  subspecialtyEmpty: string;
  doctorsIntro: string;
  caseMatch: string;
  doctorsEmpty: string;
  fudanLabel: string;
  specialtiesLabel: string;
  matchRationaleLabel: string;
  hospitalWebsiteLabel: string;
  verifyOfficial: string;
  selectionPriority: string;
  selectionDimensions: string;
  selectionContinuity: string;
  selectionEmpty: string;
  materialsGroup: string;
  supplementGroup: string;
  visitEmpty: string;
  travelDocuments: string;
  travelPreTrip: string;
  travelOnSite: string;
  referencesEmpty: string;
  disclaimerPrefix: string;
  notProvided: string;
}

const UI: Record<"zh" | "en", UiText> = {
  en: {
    documentTitle: "Medical Record Review & Specialist Match Report",
    tagline:
      "Organized from your provided records · Specialist-match reference · Not a substitute for in-person care",
    reportIdLabel: "Report ID: ",
    patientLabel: "Patient: ",
    sectionTitles: [
      "Patient Information",
      "Chief Concern & Core Clinical Problem",
      "Clinical Timeline",
      "Lab Trends",
      "Imaging Studies",
      "Treatment Phases",
      "Medications",
      "Assessment",
      "Local Physician's Conclusion",
      "Subspecialty Analysis",
      "Top 3 Matched Specialists",
      "Specialist Comparison & Selection Guidance",
      "Visit Preparation",
      "Travel Checklist for Care in China",
      "Sources & Evidence Boundaries",
    ],
    focusVisit: "Focus of this visit: ",
    coreProblem: "Core Clinical Problem",
    timelineIntro:
      "Organized as \"symptom onset → findings → intervention → outcome\". Dates and events not present in the source records are not invented.",
    timelineEmpty:
      "Insufficient structured timeline data; please have a medical advisor verify against the original records.",
    labIndicator: "Indicator (reference)",
    labEmpty:
      "No multi-date lab values could be extracted to build a trend table. Please check the original lab reports; values are not invented from narrative text.",
    labNote:
      "\u2014 means the same indicator was not extracted for that date; it does not mean the test was not done. Arrows are marked against the extracted reference range only.",
    imagingEmpty:
      "No imaging studies could be extracted; please refer to the original imaging reports.",
    phasesEmpty:
      "No treatment phases could be extracted from the provided records.",
    medEmpty: "No structured medication records could be extracted.",
    alertPrefix: "Alert: ",
    conclusionEmpty:
      "The provided records do not include a local physician's conclusion.",
    recommendedDirection: "Recommended direction: ",
    subspecialtyEmpty:
      "Current records are insufficient; a subspecialty assessment by the treating physician is needed based on the original tests.",
    doctorsIntro:
      "Matched by case details and departmental focus, not ranked by skill; booking preferences do not reflect real-time availability.",
    caseMatch: "Case match",
    doctorsEmpty:
      "No named, verifiable match candidates in the current doctor database; we recommend a human medical advisor review. No fictitious doctors were added to fill the Top 3.",
    fudanLabel: "Fudan ranking: ",
    specialtiesLabel: "Specialties: ",
    matchRationaleLabel: "Match rationale: ",
    hospitalWebsiteLabel: "Hospital website: ",
    verifyOfficial: "Verify via official hospital channels",
    selectionPriority: "Visit Priority",
    selectionDimensions: "Selection Criteria",
    selectionContinuity: "Continuity of Care",
    selectionEmpty: "Selection guidance was not provided.",
    materialsGroup: "Documents to Bring",
    supplementGroup: "Missing Information",
    visitEmpty: "Visit preparation details were not provided.",
    travelDocuments: "Records & Documents",
    travelPreTrip: "Before You Travel",
    travelOnSite: "What to Bring",
    referencesEmpty:
      "This version does not cite guideline references item by item, and general educational statements are not marked as verified guidelines. Diagnosis, doctors' scope of practice, fees and schedules are subject to the original records and official hospital confirmation.",
    disclaimerPrefix: "Disclaimer: ",
    notProvided: "Not provided",
  },
  zh: {
    documentTitle: "中文病历解读与病例匹配报告",
    tagline: "基于所提供病历整理 · 重点病例匹配参考 · 不替代医生面诊",
    reportIdLabel: "报告编号：",
    patientLabel: "患者：",
    sectionTitles: [
      "患者基本信息",
      "主诉与核心临床问题",
      "病程时间线",
      "检验趋势",
      "影像检查",
      "治疗阶段",
      "用药",
      "综合评估",
      "当地医生结论",
      "亚专科分析",
      "TOP3 病例匹配专家",
      "专家对比与选择建议",
      "就诊准备清单",
      "来华就医 Travel Checklist",
      "引用与事实边界",
    ],
    focusVisit: "本次重点：",
    coreProblem: "核心临床问题",
    timelineIntro: "按“症状出现 → 检查发现 → 干预 → 转归”整理；未在原文出现的日期和事件不补写。",
    timelineEmpty: "现有结构化时间线不足，请结合原始病历由人工医学顾问核实。",
    labIndicator: "指标（参考范围）",
    labEmpty: "未从可识别文本中提取到可组成多日期趋势表的检验数值；请回查原始检验单，不根据叙述补造数值。",
    labNote: "“—”表示该日期未从可识别文本中提取到同一指标，不代表未做检查。箭头仅按所提取参考范围标记。",
    imagingEmpty: "未从可识别文本中提取到影像检查记录，请回查原始影像报告。",
    phasesEmpty: "未从所提供病历中提取到治疗阶段。",
    medEmpty: "未提取到结构化用药记录。",
    alertPrefix: "警示：",
    conclusionEmpty: "现有资料未提供当地医生结论。",
    recommendedDirection: "推荐方向：",
    subspecialtyEmpty: "现有资料不足，需由接诊医生结合原始检查进行亚专科评估。",
    doctorsIntro: "按病例资料与科室方向匹配，非按医生水平排名；预约偏好规则不代表实时号源。",
    caseMatch: "病例匹配",
    doctorsEmpty: "当前医生库没有可列名的真实匹配候选，建议转人工医学顾问核实；未使用虚构医生补足 TOP3。",
    fudanLabel: "复旦榜排名：",
    specialtiesLabel: "公开擅长：",
    matchRationaleLabel: "匹配理由：",
    hospitalWebsiteLabel: "医院官网：",
    verifyOfficial: "以医院官方渠道核实",
    selectionPriority: "就诊优先级",
    selectionDimensions: "选择维度",
    selectionContinuity: "就诊连续性",
    selectionEmpty: "未提供选择建议。",
    materialsGroup: "资料清单",
    supplementGroup: "待补充信息",
    visitEmpty: "未提供就诊准备细节。",
    travelDocuments: "病历与证件",
    travelPreTrip: "行前确认",
    travelOnSite: "到院携带",
    referencesEmpty:
      "本版未附逐条医学指南文献编号，不将一般科普表述标为已核实指南；病情结论、医生接诊方向、费用和出诊信息均以原始病历及医院官方核实为准。",
    disclaimerPrefix: "免责声明：",
    notProvided: "未提供",
  },
};

// ---------------------------------------------------------------------------
// 渲染辅助
// ---------------------------------------------------------------------------
function sectionHtml(num: number, title: string, body: string): string {
  return (
    `<section class="section">\n` +
    `  <h2 class="section-title"><span class="section-number">${String(num).padStart(2, "0")}</span>${escapeHtml(title)}</h2>\n` +
    body +
    `</section>\n`
  );
}

function note(text: string): string {
  return `<div class="note">${escapeHtml(text)}</div>\n`;
}

function contentBlock(title: string | null, body: string): string {
  const heading = title ? `<h4 class="block-title">${escapeHtml(title)}</h4>\n` : "";
  return `<section class="content-block">\n${heading}${body}</section>\n`;
}

function checklistGroup(title: string, items: string[]): string {
  if (!items.length) return "";
  const lis = items.map((item) => `<li>${escapeHtml(item)}</li>`).join("\n");
  return `<div class="checklist-group"><h3>${escapeHtml(title)}</h3><ul>\n${lis}\n</ul></div>\n`;
}

function formatIndicator(test: LabTestColumn): string {
  const meta: string[] = [];
  if (test.unit) meta.push(test.unit);
  if (test.ref_range) meta.push(`ref ${test.ref_range}`);
  const name = test.name || "—";
  return meta.length ? `${name} (${meta.join(", ")})` : name;
}

function cellValue(row: LabTrendRow, name: string): string {
  const value = row.values && typeof row.values === "object" ? row.values[name] : undefined;
  const flag = row.flags && typeof row.flags === "object" ? row.flags[name] : undefined;
  const v = value ? String(value) : "";
  const f = flag ? String(flag) : "";
  const joined = `${v}${f}`.trim();
  return joined || "—";
}

function ebmNoteHtml(noteVal: { text?: string } | null | undefined): string {
  if (!noteVal || !noteVal.text) return "";
  return `<div class="note">${escapeHtml(noteVal.text)}</div>\n`;
}

function renderTreatmentPhases(phases: TreatmentPhase[], t: UiText, lang: "zh" | "en"): string {
  if (!phases.length) return note(t.phasesEmpty);
  const blocks = phases
    .map((phase) => {
      const outcome = phase.outcome ? ` · ${outcomeLabel(lang, phase.outcome)}` : "";
      const title = phase.title ? `${phase.title}${outcome}` : outcome.trim();
      const parts: string[] = [];
      if (phase.period) parts.push(`<div class="muted">${escapeHtml(phase.period)}</div>\n`);
      if (phase.description) parts.push(`<p class="prose">${escapeHtml(phase.description)}</p>\n`);
      if (phase.reason) parts.push(`<p class="prose muted">${escapeHtml(phase.reason)}</p>\n`);
      parts.push(ebmNoteHtml(phase.ebm_note));
      return contentBlock(title || null, parts.join(""));
    })
    .join("");
  return blocks;
}

function renderDoctorCard(d: MatchedDoctorEntry, t: UiText): string {
  const website = safeUrl(d.hospital_website);
  const parts: string[] = [];
  parts.push(`<div class="doctor-rank">TOP ${d.rank} · ${escapeHtml(t.caseMatch)}</div>\n`);
  parts.push(`<h3 class="doctor-name">${escapeHtml(d.name)}</h3>\n`);
  const titleDept = [d.title, d.department].filter(Boolean).join(" · ");
  if (titleDept) parts.push(`<div class="doctor-title">${escapeHtml(titleDept)}</div>\n`);
  if (d.hospital) parts.push(`<div class="doctor-meta"><strong>${escapeHtml(d.hospital)}</strong></div>\n`);
  if (d.fudan_rank) parts.push(`<div class="doctor-meta"><strong>${escapeHtml(t.fudanLabel)}</strong>${escapeHtml(d.fudan_rank)}</div>\n`);
  if (d.specialties) parts.push(`<div class="doctor-meta"><strong>${escapeHtml(t.specialtiesLabel)}</strong>${escapeHtml(d.specialties)}</div>\n`);
  if (d.match_reason) parts.push(`<div class="doctor-reason"><strong>${escapeHtml(t.matchRationaleLabel)}</strong>${escapeHtml(d.match_reason)}</div>\n`);
  if (website) {
    parts.push(
      `<div class="official-links"><div class="official-link"><span class="link-label">${escapeHtml(t.hospitalWebsiteLabel)}</span><a class="url-text" href="${escapeAttr(website)}">${escapeHtml(website)}</a></div></div>\n`
    );
  } else if (d.hospital_website) {
    parts.push(
      `<div class="official-links"><div class="official-link"><span class="link-label">${escapeHtml(t.hospitalWebsiteLabel)}</span>${escapeHtml(t.verifyOfficial)}</div></div>\n`
    );
  }
  return `<article class="doctor-card">\n${parts.join("")}</article>\n`;
}

// ---------------------------------------------------------------------------
// 顶层渲染
// ---------------------------------------------------------------------------
export interface RenderReportOptions {
  /** 报告编号（用于封面 / 页脚）；缺省时从 generated_at 派生。 */
  reportId?: string;
}

/** 将 ReportData 渲染为完整 HTML 单文件字符串（内联 CSS，可直接打开阅读并打印为 PDF）。 */
export function renderReportHtml(data: ReportData, options: RenderReportOptions = {}): string {
  const lang = normalizeLanguage(data.language);
  const t = UI[lang];

  const reportId =
    options.reportId && options.reportId.trim()
      ? options.reportId.trim()
      : `R-${String(data.generated_at || "").replace(/[^0-9A-Za-z]/g, "").slice(0, 16) || "report"}`;

  const generated = data.generated_at ? ` · ${escapeHtml(data.generated_at)}` : "";
  const patientName = data.patient_info && data.patient_info.name && data.patient_info.name !== t.notProvided
    ? `<div class="cover-note">${escapeHtml(t.patientLabel)}${escapeHtml(data.patient_info.name)}</div>`
    : "";

  // 替换样式占位 REPORT_ID（@page 页脚无法用 JS 模板变量注入）。
  const style = STYLE.replace(/REPORT_ID/g, escapeHtml(reportId));

  const body: string[] = [];

  // 封面
  body.push(
    `<header class="cover">\n` +
      `  <div class="brand">MediMatch</div>\n` +
      `  <div class="subtitle">${escapeHtml(t.documentTitle)}</div>\n` +
      patientName +
      `  <div class="cover-note">${escapeHtml(t.tagline)}</div>\n` +
      `  <div class="report-code">${escapeHtml(t.reportIdLabel)}${escapeHtml(reportId)}${generated}</div>\n` +
      `</header>\n`
  );

  // 01 患者基本信息
  {
    const p = data.patient_info ?? ({} as ReportData["patient_info"]);
    const rows: Array<[string, string]> = [
      [lang === "zh" ? "姓名" : "Name", p.name],
      [lang === "zh" ? "性别 / 年龄" : "Gender / Age", p.gender_age],
      [lang === "zh" ? "职业" : "Occupation", p.occupation],
      [lang === "zh" ? "居住地" : "Residence", p.residence],
      [lang === "zh" ? "诊断" : "Diagnosis", p.diagnosis],
      [lang === "zh" ? "病程" : "Disease course", p.disease_course],
      [lang === "zh" ? "当前医院" : "Current hospital", p.current_hospital],
    ];
    const trs = rows
      .map(([label, value]) => {
        const v = value ? value : t.notProvided;
        return `<tr><td>${escapeHtml(label)}</td><td>${escapeHtml(v)}</td></tr>`;
      })
      .join("\n");
    const table =
      `<table class="patient-table">\n<thead><tr><th>${lang === "zh" ? "项目" : "Item"}</th><th>${lang === "zh" ? "内容" : "Detail"}</th></tr></thead>\n<tbody>\n${trs}\n</tbody>\n</table>\n`;
    body.push(sectionHtml(1, t.sectionTitles[0], table));
  }

  // 02 主诉与核心临床问题
  {
    const c = data.chief_complaint ?? ({} as ReportData["chief_complaint"]);
    const parts: string[] = [];
    if (c.chief) parts.push(`<div class="note"><strong>${escapeHtml(t.focusVisit)}</strong>${escapeHtml(c.chief)}</div>\n`);
    parts.push(`<h3 class="subheading">${escapeHtml(t.coreProblem)}</h3>\n`);
    parts.push(`<div class="prose">${escapeHtml(c.core_problem || t.notProvided)}</div>\n`);
    body.push(sectionHtml(2, t.sectionTitles[1], parts.join("")));
  }

  // 03 病程时间线
  {
    const timeline = data.timeline ?? [];
    let inner = `<p class="muted">${escapeHtml(t.timelineIntro)}</p>\n`;
    if (timeline.length) {
      inner += timeline
        .map((row) => {
          const event = row.visit_type || (lang === "zh" ? "病程记录" : "Clinical record");
          const parts: string[] = [];
          parts.push(`<div class="timeline-date">${escapeHtml(row.date || "")}</div>\n`);
          parts.push(`<div class="timeline-event">${escapeHtml(event)}</div>\n`);
          if (row.findings) parts.push(`<p>${escapeHtml(row.findings)}</p>\n`);
          if (row.treatment) parts.push(`<p class="muted">${escapeHtml(row.treatment)}</p>\n`);
          return `<article class="timeline-item">\n${parts.join("")}</article>\n`;
        })
        .join("");
    } else {
      inner += note(t.timelineEmpty);
    }
    body.push(sectionHtml(3, t.sectionTitles[2], inner));
  }

  // 04 检验趋势
  {
    const lab = data.lab_trends ?? { tests: [], rows: [], note: "" };
    let inner = "";
    if (lab.tests && lab.tests.length && lab.rows && lab.rows.length) {
      const dateHead = lab.rows.map((row) => `<th>${escapeHtml(row.date || "")}</th>`).join("\n");
      const testRows = lab.tests
        .map((test) => {
          const name = test.name || "—";
          const cells = lab.rows.map((row) => `<td>${escapeHtml(cellValue(row, name))}</td>`).join("\n");
          return `<tr><td>${escapeHtml(formatIndicator(test))}</td>\n${cells}\n</tr>`;
        })
        .join("\n");
      inner +=
        `<table class="lab-table">\n<thead>\n<tr><th>${escapeHtml(t.labIndicator)}</th>\n${dateHead}\n</tr>\n</thead>\n<tbody>\n${testRows}\n</tbody>\n</table>\n`;
      if (lab.note) inner += `<p class="muted">${escapeHtml(lab.note)}</p>\n`;
      inner += `<p class="muted">${escapeHtml(t.labNote)}</p>\n`;
    } else {
      inner += note(t.labEmpty);
    }
    body.push(sectionHtml(4, t.sectionTitles[3], inner));
  }

  // 05 影像检查
  {
    const imaging = data.imaging ?? [];
    let inner = "";
    if (imaging.length) {
      inner += imaging
        .map((row) => {
          const parts: string[] = [];
          parts.push(`<div class="timeline-date">${escapeHtml(row.date || "")}</div>\n`);
          parts.push(`<div class="timeline-event">${escapeHtml(row.type || "")}</div>\n`);
          if (row.findings) parts.push(`<p>${escapeHtml(row.findings)}</p>\n`);
          if (row.clinical_significance) parts.push(`<p class="muted">${escapeHtml(row.clinical_significance)}</p>\n`);
          return `<article class="timeline-item">\n${parts.join("")}</article>\n`;
        })
        .join("");
    } else {
      inner = note(t.imagingEmpty);
    }
    body.push(sectionHtml(5, t.sectionTitles[4], inner));
  }

  // 06 治疗阶段
  body.push(sectionHtml(6, t.sectionTitles[5], renderTreatmentPhases(data.treatment_phases ?? [], t, lang)));

  // 07 用药
  {
    const meds = data.medications ?? [];
    let inner = "";
    if (meds.length) {
      const head = lang === "zh"
        ? ["药品", "剂量", "途径", "备注"]
        : ["Medication", "Dose", "Route", "Note"];
      const trs = meds
        .map(
          (m) =>
            `<tr><td>${escapeHtml(m.drug || "")}</td><td>${escapeHtml(m.dose || "")}</td><td>${escapeHtml(m.route || "")}</td><td>${escapeHtml(m.note || "")}</td></tr>`
        )
        .join("\n");
      inner = `<table>\n<thead><tr>${head.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead>\n<tbody>\n${trs}\n</tbody>\n</table>\n`;
    } else {
      inner = note(t.medEmpty);
    }
    body.push(sectionHtml(7, t.sectionTitles[6], inner));
  }

  // 08 综合评估
  {
    const a = data.assessment ?? { info_box: [], alert_box: [] };
    const parts: string[] = [];
    (a.info_box ?? []).forEach((item) => {
      if (item) parts.push(`<div class="note">${escapeHtml(item)}</div>\n`);
    });
    (a.alert_box ?? []).forEach((item) => {
      if (item) parts.push(`<div class="warning"><strong>${escapeHtml(t.alertPrefix)}</strong>${escapeHtml(item)}</div>\n`);
    });
    body.push(sectionHtml(8, t.sectionTitles[7], parts.join("") || note(t.notProvided)));
  }

  // 09 当地医生结论
  {
    const conclusion = data.local_doctor_conclusion;
    const inner = conclusion ? `<div class="note">${escapeHtml(conclusion)}</div>\n` : note(t.conclusionEmpty);
    body.push(sectionHtml(9, t.sectionTitles[8], inner));
  }

  // 10 亚专科分析
  {
    const s = data.subspecialty_analysis ?? { direction: "", points: [] };
    const parts: string[] = [];
    if (s.direction) parts.push(`<div class="note"><strong>${escapeHtml(t.recommendedDirection)}</strong>${escapeHtml(s.direction)}</div>\n`);
    const points = s.points ?? [];
    if (points.length) {
      parts.push(
        points
          .map((p) => {
            const bodyParts: string[] = [];
            if (p.content) bodyParts.push(`<p class="prose">${escapeHtml(p.content)}</p>\n`);
            bodyParts.push(ebmNoteHtml(p.ebm_note));
            return contentBlock(p.title || null, bodyParts.join(""));
          })
          .join("")
      );
    } else if (!s.direction) {
      parts.push(note(t.subspecialtyEmpty));
    }
    body.push(sectionHtml(10, t.sectionTitles[9], parts.join("")));
  }

  // 11 TOP3 匹配专家
  {
    const doctors = data.matched_doctors ?? [];
    let inner = `<p class="muted">${escapeHtml(t.doctorsIntro)}</p>\n`;
    if (doctors.length) {
      inner += doctors.slice(0, 3).map((d) => renderDoctorCard(d, t)).join("");
    } else {
      inner += note(t.doctorsEmpty);
    }
    body.push(sectionHtml(11, t.sectionTitles[10], inner));
  }

  // 12 选择建议
  {
    const s = data.selection_advice ?? { priority: "", dimensions: "", continuity: "" };
    const parts: string[] = [];
    if (s.priority) parts.push(contentBlock(t.selectionPriority, `<p class="prose">${escapeHtml(s.priority)}</p>\n`));
    if (s.dimensions) parts.push(contentBlock(t.selectionDimensions, `<p class="prose">${escapeHtml(s.dimensions)}</p>\n`));
    if (s.continuity) parts.push(contentBlock(t.selectionContinuity, `<p class="prose">${escapeHtml(s.continuity)}</p>\n`));
    body.push(sectionHtml(12, t.sectionTitles[11], parts.join("") || note(t.selectionEmpty)));
  }

  // 13 就诊准备清单
  {
    const v = data.visit_preparation ?? { materials: [], to_supplement: [] };
    const parts: string[] = [];
    parts.push(checklistGroup(t.materialsGroup, v.materials ?? []));
    parts.push(checklistGroup(t.supplementGroup, v.to_supplement ?? []));
    body.push(sectionHtml(13, t.sectionTitles[12], parts.join("") || note(t.visitEmpty)));
  }

  // 14 旅行清单
  {
    const tc = data.travel_checklist ?? { documents: [], pre_trip: [], on_site: [] };
    const parts: string[] = [];
    parts.push(checklistGroup(t.travelDocuments, tc.documents ?? []));
    parts.push(checklistGroup(t.travelPreTrip, tc.pre_trip ?? []));
    parts.push(checklistGroup(t.travelOnSite, tc.on_site ?? []));
    body.push(sectionHtml(14, t.sectionTitles[13], parts.join("")));
  }

  // 15 引用与事实边界
  {
    const rb = data.references_boundary ?? { guideline_notes: "", disclaimer: "" };
    let inner = "";
    if (rb.guideline_notes) {
      inner += `<div class="prose fallback-text">${escapeHtml(rb.guideline_notes)}</div>\n`;
    } else {
      inner += `<p class="muted">${escapeHtml(t.referencesEmpty)}</p>\n`;
    }
    body.push(sectionHtml(15, t.sectionTitles[14], inner));
  }

  // 免责声明页脚
  const disclaimerText = (data.references_boundary && data.references_boundary.disclaimer) || "";
  if (disclaimerText) {
    body.push(`<footer class="disclaimer"><strong>${escapeHtml(t.disclaimerPrefix)}</strong>${escapeHtml(disclaimerText)}</footer>\n`);
  }

  const langAttr = lang === "zh" ? "zh-CN" : "en";
  const description = lang === "zh" ? "中文病历解读与病例匹配报告" : "Medical Record Review & Specialist Match Report";

  return (
    `<!doctype html>\n` +
    `<html lang="${langAttr}">\n` +
    `<head>\n` +
    `  <meta charset="utf-8">\n` +
    `  <meta name="viewport" content="width=device-width, initial-scale=1">\n` +
    `  <meta name="author" content="MediMatch by ShanghaiMed">\n` +
    `  <meta name="description" content="${escapeAttr(description)}">\n` +
    `  <title>MediMatch ${escapeHtml(t.documentTitle)} · ${escapeHtml(reportId)}</title>\n` +
    `  <style>\n${style}\n  </style>\n` +
    `</head>\n` +
    `<body>\n` +
    body.join("") +
    `</body>\n` +
    `</html>\n`
  );
}
