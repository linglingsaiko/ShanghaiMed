// ===========================================================================
// MediMatch 多患者分组（阶段2 迁移）：确定性页面身份提取 + 分组/继承/冲突判定
// ===========================================================================
//
// 忠实对齐后端 lib/patient_split.py：只用显式「Patient Name / 姓名」与
// 「Patient MRN / 病历号」字段标签建立患者身份，绝不用 AI 推断身份或页码归属。
// 含冲突身份的页面永不自动可分配；无身份字段的页面仅为临时续页，必须人工确认。
//
// 文本提取（PDF 字节 -> 每页文本）不在本模块内实现：由前端 pdf.js 负责，
// 后端复用 orchestrator 的 extractTextFromUpload。本模块只接收每页文本
// （PageText[]），做纯确定性逻辑。
// ---------------------------------------------------------------------------

export interface PageText {
  page_number: number;
  text: string;
  skipped_image?: boolean;
}

export interface PdfTextExtraction {
  text: string;
  page_count: number;
  pages: PageText[];
  skipped_image_pages: number;
}

export interface PageIdentity {
  names: Set<string>;
  mrns: Set<string>;
}

export interface PatientSlot {
  patient_id: string;
  key: string;
  name: string | null;
  mrn: string | null;
  explicit_pages: number[];
  inherited_pages: number[];
  conflict_pages: number[];
}

export interface PatientSplitPreview {
  file_id: string;
  page_count: number;
  patients: PatientSlot[];
  pages: Record<string, unknown>[];
  text_by_page: Map<number, string>;
  skipped_image_pages: number;
  source_file_by_page: Map<number, string>;
  source_label_by_page: Map<number, string>;
  source_page_by_page: Map<number, number>;
}

// ---------------------------------------------------------------------------
// 正则（逐字对齐 patient_split.py）
// ---------------------------------------------------------------------------
// Node.js（Vercel runtime）支持 lookbehind；此处 (?:^|(?<=[\s|])) 与 Python 一致。
const NAME_LABEL = "(?:Patient\\s*Name|患者姓名|病人姓名|病患姓名|姓名|Name)";
const MRN_LABEL =
  "(?:Patient\\s*MRN|Medical\\s*Record\\s*(?:Number|No\\.?)|Record\\s*(?:Number|No\\.?)|" +
  "MRN|病历号|病案号|患者编号|门诊号|住院号|就诊号|档案号|登记号)";
const OTHER_LABEL =
  "(?:Date\\s*of\\s*Birth|DOB|Age|Gender|Sex|出生日期|年龄|性别|Date|日期|Department|科室)";
const BOUNDARY = "(?:^|(?<=[\\s|]))";
const FIELD_SEPARATOR = "(?:\\s*[:：#]\\s*|\\s+)";

const NAME_RE = new RegExp(`${BOUNDARY}${NAME_LABEL}${FIELD_SEPARATOR}`, "i");
const MRN_RE = new RegExp(`${BOUNDARY}${MRN_LABEL}${FIELD_SEPARATOR}`, "i");
const ANY_LABEL_RE = new RegExp(
  `${BOUNDARY}(?:${NAME_LABEL}|${MRN_LABEL}|${OTHER_LABEL})${FIELD_SEPARATOR}`,
  "i",
);
const LABEL_ONLY_RE = new RegExp(`^\\s*(?:${NAME_LABEL}|${MRN_LABEL})\\s*[:：#]?\\s*$`, "i");
const TRAILING_LABEL_RE = new RegExp(
  `\\s+(?:${NAME_LABEL}|${MRN_LABEL}|${OTHER_LABEL})${FIELD_SEPARATOR}.*$`,
  "i",
);

// 逐字对齐 _clean_field / _identity_key / _identity_lines 的占位词表。
const PLACEHOLDER_VALUES = new Set(["unknown", "n/a", "na", "none", "不详", "未知", "无"]);

// 用 g 标志新建一个可迭代副本（finditer 等价物）。
function findAll(re: RegExp, input: string): RegExpExecArray[] {
  const flags = re.flags.includes("g") ? re.flags : re.flags + "g";
  const global = new RegExp(re.source, flags);
  const out: RegExpExecArray[] = [];
  let m: RegExpExecArray | null;
  while ((m = global.exec(input)) !== null) {
    out.push(m);
    if (m.index === global.lastIndex) global.lastIndex += 1; // 防御零宽死循环
  }
  return out;
}

// Python re.search(re, s, pos)：从 pos 起在原串中搜索，'^' 仍锚定原串起点（pos>0 时
// '^' 分支永不命中，仅 lookbehind 生效）。这里用 lastIndex 在原串上推进，避免切片后
// '^' 语义漂移。
function searchFrom(re: RegExp, input: string, pos: number): RegExpExecArray | null {
  const flags = re.flags.includes("g") ? re.flags : re.flags + "g";
  const global = new RegExp(re.source, flags);
  global.lastIndex = pos;
  return global.exec(input);
}

// Python re.match(re, s)：仅当匹配从位置 0 开始时为真。
function matchAtStart(re: RegExp, input: string): boolean {
  const m = re.exec(input);
  return m !== null && m.index === 0;
}

function cleanField(value: string, mrn = false): string {
  let v = value;
  if (TRAILING_LABEL_RE.test(v)) {
    v = v.replace(TRAILING_LABEL_RE, "");
  }
  // Python .strip(" \t,;，；|")：去掉两端这些字符的任意组合。
  v = v.replace(/^[ \t,;，；|]+/, "").replace(/[ \t,;，；|]+$/, "");
  v = v.replace(/\s+/g, " ");
  if (mrn) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_.\/-]{0,63}$/.test(v)) return "";
    return v.toUpperCase();
  }
  if (!v || v.length > 100 || /\d/.test(v)) return "";
  if (PLACEHOLDER_VALUES.has(v.toLowerCase())) return "";
  if (!/[A-Za-z\u3400-\u9fff]/.test(v)) return "";
  return v;
}

function identityKey(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
}

// 把「仅标签」行与其紧邻的值行合并，但不跨字段合并。
function identityLines(text: string): string[] {
  const physicalLines = (text || "").split(/\r\n|\n|\r/);
  const logicalLines: string[] = [];
  let index = 0;
  while (index < physicalLines.length) {
    const line = physicalLines[index];
    if (LABEL_ONLY_RE.test(line) && index + 1 < physicalLines.length) {
      const nextLine = physicalLines[index + 1];
      if (nextLine.trim() && !matchAtStart(ANY_LABEL_RE, nextLine)) {
        logicalLines.push(`${line.trim().replace(/[:：#]+$/, "")}: ${nextLine.trim()}`);
        index += 2;
        continue;
      }
    }
    logicalLines.push(line);
    index += 1;
  }
  return logicalLines;
}

/** 从单页文本提取显式 (names, mrns)。 */
export function extractPageIdentity(text: string): PageIdentity {
  const names = new Set<string>();
  const mrns = new Set<string>();
  for (const line of identityLines(text)) {
    for (const match of findAll(NAME_RE, line)) {
      const start = match.index + match[0].length;
      const nextLabel = searchFrom(ANY_LABEL_RE, line, start);
      const end = nextLabel ? nextLabel.index : line.length;
      const value = cleanField(line.slice(start, end), false);
      if (value) names.add(value);
    }
    for (const match of findAll(MRN_RE, line)) {
      const start = match.index + match[0].length;
      const nextLabel = searchFrom(ANY_LABEL_RE, line, start);
      const end = nextLabel ? nextLabel.index : line.length;
      const value = cleanField(line.slice(start, end), true);
      if (value) mrns.add(value);
    }
  }
  return { names, mrns };
}

// ---------------------------------------------------------------------------
// 分组预览（逐字对齐 _new_preview）
// ---------------------------------------------------------------------------

export function buildSplitPreview(fileId: string, extraction: PdfTextExtraction): PatientSplitPreview {
  const pageRecords = extraction.pages;
  const pageCount = extraction.page_count || pageRecords.length;
  const slots: PatientSlot[] = [];
  const slotsByKey = new Map<string, PatientSlot>();

  // 第一遍：只学习显式 Name+MRN 的成对关联，不拿歧义映射合并身份。
  const namesByMrn = new Map<string, Set<string>>();
  const mrnsByName = new Map<string, Set<string>>();
  const evidenceByPage = new Map<number, PageIdentity>();
  for (const page of pageRecords) {
    const { names, mrns } = extractPageIdentity(page.text);
    evidenceByPage.set(page.page_number, { names, mrns });
    if (names.size === 1 && mrns.size === 1) {
      const name = names.values().next().value as string;
      const mrn = mrns.values().next().value as string;
      if (!namesByMrn.has(mrn)) namesByMrn.set(mrn, new Set());
      namesByMrn.get(mrn)!.add(name);
      if (!mrnsByName.has(identityKey(name))) mrnsByName.set(identityKey(name), new Set());
      mrnsByName.get(identityKey(name))!.add(mrn);
    }
  }

  function evidenceKeys(names: Set<string>, mrns: Set<string>): Set<string> {
    const keys = new Set<string>();
    for (const mrn of mrns) keys.add(`mrn:${mrn}`);
    for (const name of names) {
      const mapped = mrnsByName.get(identityKey(name)) ?? new Set<string>();
      if (mapped.size === 1) {
        keys.add(`mrn:${mapped.values().next().value}`);
      } else {
        keys.add(`name:${identityKey(name)}`);
      }
    }
    return keys;
  }

  // 按首次出现顺序登记候选。冲突页也能证明存在多个显式标注的患者，但其内容不可分配。
  for (const page of pageRecords) {
    const { names, mrns } = evidenceByPage.get(page.page_number)!;
    const sortedKeys = Array.from(evidenceKeys(names, mrns)).sort();
    for (const key of sortedKeys) {
      if (slotsByKey.has(key)) continue;
      const slot: PatientSlot = {
        patient_id: `P${slots.length + 1}`,
        key,
        name: null,
        mrn: null,
        explicit_pages: [],
        inherited_pages: [],
        conflict_pages: [],
      };
      if (key.startsWith("mrn:")) {
        slot.mrn = key.slice(4);
        const namesForSlot = namesByMrn.get(slot.mrn) ?? new Set<string>();
        if (namesForSlot.size === 1) {
          slot.name = namesForSlot.values().next().value ?? null;
        }
      } else {
        const wanted = key.slice(5);
        const matchingNames: string[] = [];
        for (const pageNames of evidenceByPage.values()) {
          for (const name of pageNames.names) {
            if (identityKey(name) === wanted) matchingNames.push(name);
          }
        }
        if (matchingNames.length) slot.name = matchingNames[0];
        const mapped = mrnsByName.get(wanted) ?? new Set<string>();
        if (mapped.size === 1) slot.mrn = mapped.values().next().value!;
      }
      slotsByKey.set(key, slot);
      slots.push(slot);
    }
  }

  const pages: Record<string, unknown>[] = [];
  let previousSlot: PatientSlot | null = null;
  for (const page of pageRecords) {
    const number = page.page_number;
    const { names, mrns } = evidenceByPage.get(number)!;
    const keys = evidenceKeys(names, mrns);
    const base: Record<string, unknown> = {
      page_number: number,
      patient_id: null,
      assignment: "unassigned",
      confidence: 0.0,
      needs_confirmation: true,
      assignable: true,
      evidence: {
        has_patient_name: names.size > 0,
        has_patient_mrn: mrns.size > 0,
      },
    };
    if (page.skipped_image || !page.text.trim()) {
      base.assignment = "skipped";
      base.needs_confirmation = false;
      base.assignable = false;
      base.reason = "image_or_empty_page_excluded";
      previousSlot = null;
    } else if (keys.size > 1) {
      base.assignment = "conflict";
      base.assignable = false;
      base.reason = "multiple_patient_identities_on_page";
      for (const key of keys) {
        const slot = slotsByKey.get(key);
        if (slot) slot.conflict_pages.push(number);
      }
      previousSlot = null;
    } else if (keys.size === 1) {
      const slot = slotsByKey.get(keys.values().next().value!)!;
      slot.explicit_pages.push(number);
      base.patient_id = slot.patient_id;
      base.assignment = "explicit";
      base.confidence = 1.0;
      base.needs_confirmation = false;
      base.reason = "explicit_name_or_mrn_match";
      previousSlot = slot;
    } else if (previousSlot !== null) {
      previousSlot.inherited_pages.push(number);
      base.patient_id = previousSlot.patient_id;
      base.assignment = "inherited";
      base.confidence = 0.4;
      base.needs_confirmation = true;
      base.reason = "no_identity_field_provisional_continuation";
    } else {
      base.reason = "no_explicit_patient_identity";
      previousSlot = null;
    }
    pages.push(base);
  }

  const textByPage = new Map<number, string>();
  for (const page of pageRecords) {
    if (page.text) textByPage.set(page.page_number, page.text);
  }

  return {
    file_id: fileId,
    page_count: pageCount,
    patients: slots,
    pages,
    text_by_page: textByPage,
    skipped_image_pages: extraction.skipped_image_pages || 0,
    source_file_by_page: new Map(),
    source_label_by_page: new Map(),
    source_page_by_page: new Map(),
  };
}

// ---------------------------------------------------------------------------
// 预览的公开视图 / 辅助（逐字对齐 PatientSplitPreview.public / patient / text_for_pages）
// ---------------------------------------------------------------------------

export function patientPublic(slot: PatientSlot): Record<string, unknown> {
  return {
    patient_id: slot.patient_id,
    patient_name: slot.name,
    patient_mrn: slot.mrn,
    page_numbers: [...slot.explicit_pages, ...slot.inherited_pages],
    page_count: slot.explicit_pages.length + slot.inherited_pages.length,
    explicit_page_numbers: [...slot.explicit_pages],
    inherited_page_numbers: [...slot.inherited_pages],
    conflict_page_numbers: [...slot.conflict_pages],
    needs_confirmation: Boolean(slot.inherited_pages.length || slot.conflict_pages.length),
  };
}

export function previewNeedsConfirmation(preview: PatientSplitPreview): boolean {
  return preview.pages.some((page) => page["needs_confirmation"] === true);
}

export function previewPublic(preview: PatientSplitPreview): Record<string, unknown> {
  return {
    multi_patient: true,
    status: "awaiting_confirmation",
    file_id: preview.file_id,
    page_count: preview.page_count,
    patient_count: preview.patients.length,
    patients: preview.patients.map(patientPublic),
    pages: preview.pages,
    needs_confirmation: true, // 每一份混合病历拆分都必须人工确认。
    confirmation_required: true,
    unassigned_pages: preview.pages
      .filter((page) => page["assignment"] === "unassigned" || page["assignment"] === "conflict")
      .map((page) => page["page_number"] as number),
  };
}

export function previewPatient(preview: PatientSplitPreview, patientId: string): PatientSlot | undefined {
  return preview.patients.find((item) => item.patient_id === patientId);
}

export function previewTextForPages(preview: PatientSplitPreview, pageNumbers: number[]): string {
  const chunks: string[] = [];
  for (const number of pageNumbers) {
    const text = (preview.text_by_page.get(number) || "").trim();
    if (!text) continue;
    const sourceLabel = preview.source_label_by_page.get(number);
    const sourcePage = preview.source_page_by_page.get(number) ?? number;
    const prefix = sourceLabel ? `[Source ${sourceLabel} page ${sourcePage}; batch page ${number}]` : `[Source PDF page ${number}]`;
    chunks.push(`${prefix}\n${text}`);
  }
  return chunks.join("\n\n").trim();
}

// ---------------------------------------------------------------------------
// 批处理适配器（逐字对齐 inspect_pdf_batch / detect_multi_patient_pdfs）
// ---------------------------------------------------------------------------
// 输入为每份 PDF 的每页文本（PageText[][]），而不是原始字节。跨文件时页码对用户是
// 稳定且全局唯一的批页码，并保留来源文件/页码溯源。

export function buildBatchPreview(fileIds: string[], pageSets: PageText[][]): PatientSplitPreview {
  if (!fileIds.length || fileIds.length !== pageSets.length) {
    throw new Error("PDF batch file IDs and data must be non-empty and aligned");
  }
  const combinedPages: PageText[] = [];
  const sourceFileByPage = new Map<number, string>();
  const sourceLabelByPage = new Map<number, string>();
  const sourcePageByPage = new Map<number, number>();
  let skippedImagePages = 0;
  let seenFiles = 0;
  for (let i = 0; i < fileIds.length; i++) {
    const fileId = fileIds[i];
    const pages = pageSets[i];
    skippedImagePages += pages.reduce((acc, p) => acc + (p.skipped_image ? 1 : 0), 0);
    seenFiles += 1;
    const sourceLabel = `PDF ${seenFiles}`;
    for (const page of pages) {
      const batchPage = combinedPages.length + 1;
      combinedPages.push({ page_number: batchPage, text: page.text, skipped_image: page.skipped_image });
      sourceFileByPage.set(batchPage, fileId);
      sourceLabelByPage.set(batchPage, sourceLabel);
      sourcePageByPage.set(batchPage, page.page_number);
    }
  }
  if (!combinedPages.length) {
    throw new Error("PDF batch does not contain any pages");
  }
  const combined: PdfTextExtraction = {
    text: "",
    page_count: combinedPages.length,
    pages: combinedPages,
    skipped_image_pages: skippedImagePages,
  };
  const preview = buildSplitPreview(fileIds[0], combined);
  preview.source_file_by_page = sourceFileByPage;
  preview.source_label_by_page = sourceLabelByPage;
  preview.source_page_by_page = sourcePageByPage;
  for (const page of preview.pages) {
    const number = page["page_number"] as number;
    page["source_file_id"] = sourceFileByPage.get(number);
    page["source_page_number"] = sourcePageByPage.get(number);
  }
  return preview;
}

export function detectMultiPatientPdfs(
  fileIds: string[],
  pageSets: PageText[][],
): PatientSplitPreview | null {
  const preview = buildBatchPreview(fileIds, pageSets);
  return preview.patients.length > 1 ? preview : null;
}
