# 报告 v3 生成核心 · TypeScript 迁移契约与自测

本目录将 MediMatch 后端（Railway，`shanghaimed-api/lib/report_v3_*.py`）的**报告生成核心**迁移到
Vercel 前端（`ShanghaiMed`），用于在浏览器端直接组装并审计 v3 报告，AI 生成部分复用
`ark-client.ts` 的 `chatJSON`。

## 交付物

| 文件 | 说明 |
| --- | --- |
| `report-data.ts` | `ReportData` 类型 + 各章节子类型 + 证据/审计/复用类型 |
| `report.ts` | v3 报告生成核心：编排 + 单文档提取 + 跨文档合并 + 报告生成 + 审计 + 复用 + **降级兜底 `buildFallbackReportV3`** |
| `i18n.ts` | 报告 i18n 文案 + 医生英译加载（`doctor_names_en` / `hospital_names_en` / `doctor_specialties_en` 对照表静态导入） |
| `i18n-data/` | 3 个医生英译 JSON（从后端 `lib/doctor_data/` 原样迁移，469KB specialties 等） |
| `render-report.ts` | 报告渲染层：`ReportData` → 完整 HTML 单文件字符串（内联 CSS，15 章节） |
| `render-selftest.ts` / `render-selftest-run.ts` | 渲染层确定性自测（15 章节完整性 + i18n 对照表 + HTML 转义 + 打印 CSS） |
| `evidence-data/` | 3 个证据 JSON（orthopedics / acupuncture / dental）+ 静态导入 `index.ts` |
| `REPORT.md` | 本文件：输入/输出契约 + 渲染层契约 + PDF 方案 + 自测结果 |
| `selftest.ts` / `selftest-run.ts` | 生成核心确定性自测（不调用 ARK，无需密钥） |
| `orchestrator.ts` | 报告中心编排：storeUploads / startAnalysis / getTaskStatus / listReports / getReportDetail / **claimReport** / **renderReportPdf** |
| `chain-selftest.ts` / `chain-selftest-run.ts` | 阶段1收尾自测：claim（对/错/重复）+ pdf（200/403/404/409）+ renderReportHtml 15 章节（确定性，无需 ARK） |
| `auth.ts` | 认证 OTP：邮箱规范化/掩码、OTP 生成+盐哈希校验、重发节流、过期、最大尝试、`TEST_EMAILS` 白名单、Resend 邮件、`requestOtp`/`verifyOtp`/`logout`/`authMe`/`authConfig` |
| `patient-split.ts` | 多患者分组纯逻辑：确定性身份提取（Name/MRN 字段标签）+ 显式/继承/冲突页判定 + `buildBatchPreview`/`detectMultiPatientPdfs` |
| `multi-patient.ts` | 多患者分组状态 + 确认：`getMultiPatientGroup`/`validateGroupConfirmation`/`confirmMultiPatientGroup`（拆每患者任务/报告 + 指纹 + 两次解读上限 + 免费直通推进） |
| `auth-selftest.ts` / `auth-selftest-run.ts` | 认证 OTP + 多患者分组确定性自测（9 项，无需外部服务/ARK） |
| `payment.ts` | PayPal 支付模块（最后一块迁移，前端彻底脱离 Railway 转发）：`payConfig`/`createPaymentOrder`/`capturePayment`，含 OAuth token、订单创建/捕获、防重复扣款状态机（创建前/后双重检查 + 每报告互斥锁 + PayPal 幂等键）、四者匹配校验、report 归属校验。存储走 `getStore().paymentOrders`（进程内 Map，Upstash 留部署阶段） |
| `payment-selftest.ts` / `payment-selftest-run.ts` | 支付模块确定性自测（mock PayPal，不真实扣款，11 项）：config / orders 创建成功·已解锁 409·已在验证中 409·过期 410·provider I/O 后双重检查 / capture 匹配校验·状态机·幂等不二次 capture·另一订单 409·completed 200+full_report |
| `tsconfig.selftest.json` / `tsconfig.chain-selftest.json` | 自测编译配置（commonjs/node16，仅供本地验证） |

对既有文件的改动：
- `match-doctors.ts` 导出 `mapCategory`（供证据域路由 `departmentDomain` 复用）。
- `report.ts` 的 `translateDoctor` 接入 `i18n.ts` 的 `translateDoctorName/Hospital/Specialties`
  （完成此前「延后到 i18n 任务」的 name/hospital/specialties JSON 映射）。

## 输入 / 输出契约

### 输入（顶层编排 `generateReportV3`）

```ts
interface GenerateReportV3Input {
  analysis: MedicalAnalysis;          // types.ts 的整合分析结果
  recommendedSpecialty: RecommendedSpecialty;
  matchResult: DoctorMatchResult;     // 含 matched_category_ids
  matchedDoctors: MatchedDoctor[];    // match-doctors.ts 的最终匹配列表
  language?: string;                  // "zh" | "en"，默认 en
  generatedAt?: string | null;        // ISO 8601 时间戳，缺省取当前 UTC
}
```

### 输出

```ts
interface GenerateReportV3Result {
  report_v3: ReportData;              // 顶层键序固定（见下）
  report_v3_audit: ReportV3AuditReceipt; // {version, status:"passed", checks, report_sha256}
  evidence_query: EvidenceQuery;      // {domain, diagnosis, treatment_stage}
}
```

### ReportData 章节（15 个内容章节，严格对齐 en_sample_report.json）

顶层键序：`language` → `generated_at` → `version` → 15 个章节 → `chapter_status`。

```
patient_info / chief_complaint / timeline / lab_trends / imaging /
treatment_phases / medications / assessment / local_doctor_conclusion /
subspecialty_analysis / matched_doctors / selection_advice /
visit_preparation / travel_checklist / references_boundary
```

章节来源分类（与 Python v3 一致，**不含** 4 个病史章节）：

- **DATA_CHAPTERS（6，确定性）**：patient_info, timeline, lab_trends, imaging, medications, matched_doctors
- **MODEL_CHAPTERS（7，AI 生成）**：chief_complaint, treatment_phases, assessment, local_doctor_conclusion, subspecialty_analysis, selection_advice, visit_preparation
- **TEMPLATE_CHAPTERS（2，固定模板）**：travel_checklist, references_boundary

`chapter_status` 取值：`complete` | `insufficient_data` | `not_applicable`，键序同 15 章节。

## 三层架构（忠实迁移，未简化）

1. **单文档提取**（`report_v3_data.py` → `assembleReportV3Data`）：从 `analysis` 提取 6 个数据章节；
   `patient_info` 的 `name/diagnosis/current_hospital` 因前端 `PatientInfo` 类型不含而回退为
   `Not provided`（与样本一致）；检验箭头由 `_decimal` 精确比较 `value` vs `ref_range` 计算；
   `matched_doctors` 的 `fudan_rank` 缺失时为 `null`、`hospital_website` 非法时为 `null`。
2. **跨文档合并 + 报告生成**（`report_v3_generation.py` → `parseWithValidatedInputs` /
   `assembleReportV3`）：严格 JSON 解析（重复键拒绝 + NaN/Infinity 拒绝）、结构校验、
   客观边界校验（评分/当地医生结论必须逐字落在来源或白名单）、EBM 引用解析、模板章节注入。
3. **审计 + 复用**（`report_v3_audit.py` / `report_v3_reuse.py` → `auditReportV3` /
   `reconcileCachedReportResult`）：结构、数值一致性（数值/数量词必须逐字来自来源）、
   引用、模板逐字比对四维审计；报告完整性用 `sha256(canonicalJSON(report))`，与 Python
   `hashlib.sha256(json.dumps(sort_keys, ensure_ascii=False, allow_nan=False, separators=(",",":")))` 一致。

## 关键实现决策

- **15 章节而非 19**：任务约束与黄金标准 `en_sample_report.json` 均无 4 个病史章节，故
  `CHAPTER_ORDER`/`OUTER_ORDER` 采用 15 章节；审计与组装内部自洽。
- **SHA-256 纯 TS 实现**：用 `TextEncoder` + `DataView` 手写 SHA-256，不依赖 `node:crypto`，
  规避项目 `@types/node` 未生效的编译问题，且浏览器/Node 双端可用。已与 `node:crypto` 及
  证据库内嵌 `evidence_sha256`（Python 计算）逐条比对一致。
- **医生翻译**：`TITLE_EN` / `HOSPITAL_LEVEL_EN` / `DEPARTMENT_EN` / `_FUDAN_SPECIALTY_EN`
  映射已内联；`name/hospital/specialties` 由 `i18n.ts` 静态导入的三张 JSON 对照表
  （`doctor_names_en.json` 845 条 / `hospital_names_en.json` 46 家取 `en` / `doctor_specialties_en.json`
  853 条）英译，**未命中诚实回退原文，绝不机翻编造**（与 Python `doctor_i18n.translate_doctor` 一致）。
- **i18n 文案**：`travel_checklist` / `disclaimer` / system & user prompt / 检验备注等
  zh+en 文案全部内联，审计对模板做逐字比对。
- **证据检索**：`departmentDomain` 复用 `mapCategory` 做科室→域路由，`retrieveEvidence`
  采用 NFKC 归一化 + casefold 的精确别名匹配 + PMID 校验，`limit=3`。
- **新模块不引用 `process`**：`ARK_API_KEY` 仅在 `ark-client.ts` 内读取，本模块无 Node 专有依赖。

## 渲染层契约（i18n + HTML 导出）

`render-report.ts` 负责把 `ReportData`（`generateReportV3` 的产物，已含译后医生字段）渲染为
**完整 HTML 单文件字符串**，忠实还原后端 `api/templates/full_report_{en,zh}.html.j2` 的章节排版、
配色与内联 CSS。契约：

```ts
renderReportHtml(data: ReportData, options?: { reportId?: string }): string
// 输出：<!doctype html>…，内联 <style>，15 个 <section class="section">，可直接打开阅读/打印
```

- **15 章节完整**：`01 Patient Information` → `15 Sources & Evidence Boundaries`，序号、标题、
  卡片/表格/清单/警示块样式对齐 Jinja2 模板；`patient_info` 为扁平键值对（无逐字段来源列），
  故退化为两列表格（`.patient-table` 单独覆写列宽，不影响模板其它三列 `info-table`）。
- **HTML 安全**：所有内容字符串经 `escapeHtml` 转义（对齐 Jinja2 autoescape），URL 仅放行
  `http/https`（`hospital_website` 非法时退化为「以医院官方渠道核实」文字）。
- **语种**：仅 `zh` / `en`，其余回退 `en`（`normalizeLanguage`）；医生字段译名来自生成阶段的
  `translateDoctor`，渲染层只做呈现、不二次翻译、不机翻补造。

### PDF 方案选型（Vercel serverless）

| 方案 | 结论 | 理由 |
| --- | --- | --- |
| **WeasyPrint（原后端）** | ❌ 不迁移 | 依赖 Python/Pango/cairo 原生二进制，Vercel serverless 无法安装运行 |
| **浏览器端打印（选定）** | ✅ 主路径 | HTML 单文件自带 `@page`（A4 + 15/14/17mm 边距）与打印 CSS；前端拿到字符串后新窗口 `window.print()` 由浏览器「另存为 PDF」，零新增依赖、零冷启动开销 |
| `@react-pdf/renderer` | 备选 | 需 `@fontsource`/内嵌 CJK 字体子集（数百 KB~MB）+ 服务端 React 渲染 + 冷启动成本；仅在需要「服务端直接产出 .pdf 字节流」时启用 |

**CJK 字体等价方案**：WeasyPrint 原用 `assets/fonts/NotoSansCJKsc-{Regular,Bold}.otf` 内嵌子集；
浏览器端无本地字体文件，改用系统字体栈
`"Noto Sans CJK SC" → "Source Han Sans SC" → "PingFang SC" → "Microsoft YaHei" → sans-serif`
（打印时浏览器取本机 CJK 字体）。如需完全复刻 OFL 内嵌，把字体放入 `public/fonts/` 并解开
`render-report.ts` 中已注释的 `@font-face` 即可。

> 说明：`@page` 的 `@bottom-left/@bottom-right` 页脚 margin-box 为 WeasyPrint 专用，Chrome/Firefox
> 打印时忽略（不影响正文与分页）；浏览器打印页码由浏览器自身页脚提供。

## 自测结果（2026-12，无需 ARK_API_KEY）

```
evidence/orthopedics: 12 entries validated
evidence/acupuncture: 19 entries validated
evidence/dental: 11 entries validated
retrieveEvidence: 2 hit(s), first PMID_24462672
retrieveReportV3Evidence: domain=orthopedics, 2 hit(s)
buildTrustedTimeline: 2 rows
assembleReportV3Data: 6 data chapters assembled
buildReportV3Messages: system + user
assembleReportV3 + auditReportV3: passed, sha256=985946c87c790343...
reconcileCachedReportResult: kept cached v3 report
buildFallbackReportV3: passed, html=16547 chars
buildFallbackReportV3(sparse): passed, insufficient_data chapters marked
buildFallbackReportV3(score-marker): passed, no throw
ALL DETERMINISTIC CHECKS PASSED
```

复现方式：

```bash
npx tsc -p tsconfig.selftest.json   # 编译到 .selftest-dist/
node .selftest-dist/selftest-run.js         # 运行生成核心确定性自测
node .selftest-dist/render-selftest-run.js  # 运行渲染层确定性自测（输出 render-en/zh.html）
```

### 渲染层自测结果（2026-12）

```
normalizeLanguage: zh/en + fallback OK
travelChecklist: 3x3 items zh/en OK
disclaimer: zh/en OK
doctor i18n mapping: hit + honest fallback OK
renderReportHtml(en): 15 sections, 17179 chars
renderReportHtml(zh): 15 sections, 14586 chars
HTML escaping: XSS-safe OK
render output ready: en=17179 chars, zh=14586 chars
ALL RENDER CHECKS PASSED
```

渲染产物：`.selftest-dist/render-output/render-en.html` / `render-zh.html`（由外部脚本调用
`renderSampleHtml` 落盘），均 15 章节、内联 CSS、`@page` 打印规则，可直接浏览器打开并「另存为 PDF」。

## 验收对照

1. **`npx tsc --noEmit` 零错误**：`report.ts` / `report-data.ts` / `i18n.ts` / `render-report.ts` /
   `i18n-data/*.json` / `evidence-data/index.ts` / `selftest.ts` / `render-selftest.ts` 均无类型错误
   （项目其余文件 `app/**` 的 `@types/node` / `next` / `lucide-react` 声明为既有环境问题，不在本次范围）。
2. **确定性逻辑无需 ARK 即可运行**：见上两段自测，生成核心 8 项 + 渲染层 8 项全过。
3. **ReportData 对齐 en_sample_report.json**：15 章节 + 顶层键序 + `fudan_rank: null` +
   `diagnosis: "Not provided"` 均与样本一致；AI 生成部分（`chatJSON` stage=`report_v3_generate`）
   编译通过。
4. **渲染层 15 章节完整 + 样式正常**：`renderReportHtml` 实跑产出 en/zh 各 15 章节 HTML，
   章节标题、医生卡片、检验表格、清单、警示块、免责声明均按 Jinja2 模板样式还原。
5. **PDF 至少一条路径打通**：浏览器端打印（HTML 单文件 + `window.print()` 另存为 PDF），
   `@page` A4 打印 CSS 已内联，无需 WeasyPrint，适配 Vercel serverless。

## 阶段1 收尾：claim + pdf（本地逻辑，不再转发 Railway）

后端 `api/main.py` 的 `POST /api/reports/claim`（3370 起）与 `GET /api/reports/{id}/pdf`（3566 起）
两个端点已在前端 `app/api/phase3/reports/claim/route.ts` 与 `reports/[report_id]/pdf/route.ts`
落地为本地 TS 逻辑，对应 `orchestrator.ts` 的 `claimReport` / `renderReportPdf`。

### claimReport（对齐后端 claim 语义）

- **判定**：`report_id` 归一化为大写（后端 `strip().upper()`），`access_code` 直接 `trim()` 后
  明文比对；报告不存在 / 过期 / 已消费 / 提取码不匹配，统一返回 **403**（detail `Report ID or access code is invalid.`）。
- **领取**：标记 `access_code_consumed = true`（一次性消费），把旧会话的 `report_ids` 迁移到新建会话
  （对齐后端 old-session revocation + 迁移），返回 `{ status: "claimed", report: reportMetadata(...) }`
  及新会话 token（route 层写入 cookie）。
- **盐哈希**：阶段1 内存版直接存 `access_code` 明文比对；`verify_secret` 的盐哈希（salt + pbkdf2）
  留到阶段2+ 换 Redis 时再补（代码注释已标注）。

### renderReportPdf（阶段1 降级为 HTML 打印）

阶段1 支付（阶段3）尚未实现，付费 PDF 下载先降级：校验 report 存在 + session 权限后，用
`render-report.ts` 的 `renderReportHtml` 生成 HTML 返回（`Content-Type: text/html`，浏览器打印成 PDF）。
状态码顺序对齐后端：**404**（不存在/无权限）→ **410**（task 丢失）→ **403**（未付费，detail 提示付费后可用）
→ **409**（未完成）→ **200**（HTML）。阶段1 免费直通下报告完成即视为已付费（`paid_order_id` 自动标记），
403 分支仅在支付流程接入后生效。

### 收尾自测结果（chain-selftest，确定性，无需 ARK）

```bash
npx tsc -p tsconfig.chain-selftest.json   # 编译到 .chain-selftest-dist/
node .chain-selftest-dist/chain-selftest-run.js
```

```
[A] renderReportHtml 15 章节：通过（15 sections）
[B1] renderReportPdf 已完成+已付费 → 200 text/html：通过
[B2] renderReportPdf 未付费 → 403：通过
[B3] renderReportPdf 已付费未完成 → 409：通过
[B4] renderReportPdf 不存在 → 404：通过
[B5] renderReportPdf 无会话 → 404：通过
[B6] renderReportPdf 非拥有会话 → 404：通过
[C1] claim 提取码错误 → 403：通过
[C2] claim 提取码正确 → 200 claimed + 会话归属迁移：通过
[C3] claim 提取码重复消费 → 403：通过
[C4] claim report_id 大小写归一化：通过
```

> 说明：完整 AI 链路（recognize→timeline→report_generate）依赖 `ARK_API_KEY`，且当前受报告生成阶段
> 严格客观边界校验（score/activity、numeric_consistency 的 allowlist 精确匹配）影响，对无临床评分的
> 样例文本存在 AI 输出不满足校验的波动；其确定性核心（assembleReportV3 / auditReportV3 / renderReportHtml）
> 已由 `selftest.ts` / `render-selftest.ts` 覆盖，不在本次 claim/pdf 收尾范围内。

## 阶段1 收尾：v3 失败降级兜底（忠实迁移 Python _build_fallback_sections）

后端 `ai_pipeline.py` 的降级语义：GLM 基础报告生成失败 → `_build_fallback_sections` 用已提取
病历数据确定性拼装固定章节兜底；v3 增强报告生成失败 → 仅返回基础报告，**绝不整体 fail**。

TS 版落地：

- `report.ts` 新增 `buildFallbackReportV3(input)`：不依赖 AI（不调用 `chatJSON`、零 `process` 引用），
  用 `MedicalAnalysis` + `matched_doctors` 确定性拼装一个**最小合法 15 章节 `ReportData`**（复用
  `assembleReportV3Data` 生成 6 个数据章节，7 个模型章节用「逐字源字段 + 不含数字的保守话术」，
  2 个模板章节照常注入），缺资料的章节标 `insufficient_data`，再照常走 `auditReportV3`。
- `orchestrator.ts` 的 `runAnalysisChain` 把 `generateReportV3` 包进 try/catch：抛错时 catch 住并
  降级到 `buildFallbackReportV3`，分析 `status` 仍为 `success`，**绝不 throw**。

关键决策：

1. **降级产物结构对齐前端消费契约**：直接组装 15 章节 `ReportData`（顶层键序 `language → generated_at
   → version → 15 章节 → chapter_status`），与 `report-v3-renderer.js` 的 `validateReportV3` 完全一致，
   `renderReportHtml` 可直接渲染；不另造前端不认识的 sections 结构。
2. **不放松严格校验本身**：`auditReportV3`（结构 + `numeric_consistency` 逐字 + 引用真伪）对降级产物
   **照常执行**；确定性内容只用「逐字源字段」（即使含数字也因逐字命中 allowlist 通过）或「不含数字的
   保守话术」，确保通过 `numeric_consistency`。
3. **`validateObjectiveBoundaries`（score/activity 白名单）不作用于兜底**：该门是针对 AI 模型输出的
   防编造校验；确定性兜底无 AI 输出、不新增评分/活动度声明，且当源 `doctor_conclusion` 本身含评分/活动度
   字样时任何逐字转录都无法通过该门，故兜底不走该门（自测 8d 覆盖此边界）。严格校验逻辑本身未被修改。
4. **v3 成功率优化（提示词迭代）留待部署阶段**：用真实 `ARK_API_KEY` 调优 `report_v3_generate` 提示词，
   降低触发降级的概率；降级兜底先保证「v3 一失败，用户仍能拿到一份可读、已审计的报告」。

### Railway 转发残留核对

`grep -rl "RAILWAY_API_URL\|proxyPhase3" app/api/phase3/` 结果：仅 `auth/*`（阶段2）、`pay/*`（阶段3）、
`multi-patient/*`（阶段4）仍转发 Railway；`reports/claim` 与 `reports/[report_id]/pdf` 已改为本地逻辑。

> 遗留：`app/api/phase3/report/route.ts`（POST `/api/report` 单数旧代理）仍引用 `RAILWAY_API_URL`，
> 但它代理的 `POST /api/report` 在后端 `main.py` 中不存在、且 `index_en.html` 未调用，属历史死代码，
> 非本次范围（本次只收尾 claim + pdf）。

## 阶段2/4 迁移：认证 OTP + 多患者分组（本地逻辑，不再转发 Railway）

后端 `api/main.py` 的五个认证路由（`GET /api/auth/config`、`POST /api/auth/request`、
`POST /api/auth/verify`、`POST /api/auth/logout`、`GET /api/auth/me`，3688–3980）与两个多患者
分组路由（`GET /api/multi-patient/groups/{group_id}`、`POST .../confirm`，3086–3323），连同
`api/report_security.py`（OTP/访问码盐哈希、邮箱规范化）与 `lib/patient_split.py`（确定性身份提取 +
分组），已整体迁移到前端 TS：

- `lib/phase3/auth.ts` —— 认证核心，忠实对齐 `main.py` 五路由 + `report_security.py` + `report_mail.py`。
- `lib/phase3/patient-split.ts` —— 确定性身份提取 + 分组/继承/冲突判定（纯逻辑，独立可测）。
- `lib/phase3/multi-patient.ts` —— 分组访问控制 + 确认校验 + 按患者拆任务/报告 + 免费直通推进分析。
- 7 个 route 改写为本地调用（`app/api/phase3/auth/{config,request,verify,logout,me}/route.ts` +
  `app/api/phase3/multi-patient/groups/[group_id]/route.ts` + `.../confirm/route.ts`），不再 `proxyPhase3`。

### 认证语义对齐

- **OTP 只存盐哈希**：`newOtpCode()` 生成 6 位数字，`hashSecret`/`verifySecret` 用
  PBKDF2-HMAC-SHA256（210000 迭代，对齐 `report_security.py`），`timingSafeEqual` 恒时比对。
- **重发节流 60s**（`OTP_RESEND_SECONDS`）+ **TTL 600s**（`OTP_TTL_SECONDS`）+ **最大尝试 5 次**
  （`OTP_MAX_ATTEMPTS`）+ **滑动窗口限流**（request 5/3600、verify 12/600）。
- **`TEST_EMAILS` 白名单**：`isTestEmail` 大小写不敏感；免费直通判定复用它。
- **邮件**：Resend API 用 HTTPS `fetch`（`AbortSignal.timeout`）；SMTP 直连（TCP）在 serverless 下
  无法用 fetch 复现，未配置时明确报错（request 返回 503「邮件服务未配置」），**不 throw 未捕获异常**。
  邮件实测留部署阶段（真实 Resend/SMTP 投递）。
- **verify 会话合并**：匿名旧会话报告并入新用户会话，并绑定 `pending_email === email` 的无主报告
  （换设备邮箱找回报告的核心路径）；成功写 session cookie（`isSecureRequest` + `sessionCookieOptions`）。

### 多患者分组语义对齐

- **只做确定性身份提取**：仅「Patient Name/姓名」与「Patient MRN/病历号」字段标签成对学习身份，
  **绝不用 AI 推断**身份或页码归属。含多身份的页面判 `conflict`（不可分配）；无身份字段的连续页判
  `inherited`（暂续，须人工确认）；`needs_confirmation` 由继承页/冲突页驱动。
- **正则逐字对齐**：`BOUNDARY`（lookbehind `(?<=[\s|])`）、`FIELD_SEPARATOR`、`NAME_LABEL`/`MRN_LABEL`/
  `OTHER_LABEL` 与 Python 一致；`re.search(s, pos)` 的 `^` 锚定语义用 `lastIndex` 在原串推进复现
  （`searchFrom`/`findAll`/`matchAtStart` 三个辅助）。
- **确认路由**：读源文件 → 重建确定性预览 → 源身份变更检测（409）→ `validateGroupConfirmation`
  （每患者恰好一次、去重、页码合法、冲突页必须排除、每页必分配或排除）→ 指纹 + 两次解读上限（403）
  → 按患者拆出 task/report → `isTestEmail` 免费直通推进分析或 `pending_payment`。

### 文本提取边界

多患者 PDF 的**每页文本**由前端 pdf.js 提供（`patient-split.ts` 的 `buildBatchPreview` 接收
`PageText[][]`，不重复实现 PDF 解析）。阶段2 后端只有 `extractTextFromUpload` 的合并文本，故确认时
按「每文件一页」降级重建预览——这只对「多文件=多患者」成立；单 PDF 内多患者的分页拆分需前端 pdf.js
接入后把每页文本传入分组创建与确认流程（部署阶段残留项）。

### 认证 + 多患者自测结果（auth-selftest，确定性，无需外部服务/ARK）

```bash
npx tsc -p tsconfig.chain-selftest.json   # 编译到 .chain-selftest-dist/
node .chain-selftest-dist/auth-selftest-run.js
```

```
[A] 邮箱规范化 / 掩码：通过
[B] OTP 生成 + 盐哈希往返：通过
[C] 邮件未配置 → requestOtp 503：通过
[D] 重发节流 → requestOtp 429 + Retry-After：通过
[E] 过期 OTP → verifyOtp 401 并删除：通过
[F] 超过最大尝试 → verifyOtp 401：通过
[G] 正确 OTP → verifyOtp 200 + 会话绑定：通过
[H] TEST_EMAILS 白名单：通过
[I] 多患者分组：显式 / 继承 / 冲突页 + 单患者判定：通过
```

> 残留项（部署阶段用真实外部服务验证）：① 真实 Resend/SMTP 邮件投递；② PayPal 支付（多患者
> `pending_payment` 分支）；③ 前端 pdf.js 每页文本提取（单 PDF 内多患者分页拆分）。

## 部署上线收尾：Upstash Redis 持久化存储层（serverless 无状态）

### 背景与目标

MediMatch 已迁到 Vercel（serverless 多实例无状态）。`orchestrator.ts` 的 `getStore()` 原先用 9 张
进程内 Map（`globalThis.__medimatch_phase3_store` 单例），冷启动丢数据、多实例不共享。本次把存储层
改造为「内存 + Upstash Redis 双写」，忠实对齐后端 `api/main.py` 的 `_UpstashClient` + `_JsonStore`
语义（234–420 行）。

### 交付物

- **`lib/phase3/upstash-store.ts`（新增）**：`UpstashClient`（Node 18+ 全局 `fetch`，Bearer token，
  命令数组 / pipeline 格式对齐后端）、`PersistenceError`、`PersistentMap<T>`（同步读 + 异步写镜像 +
  水合 + read_through + set_durable + sync_to_remote + refresh_from_remote）、`commitDurable`（跨表
  原子事务，Upstash 单次 Lua `EVAL` 对齐后端 `_commit_durable`）、`upstashConfig()`（从
  `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` 读凭证，key prefix 默认 `smed:v1`）。
- **`lib/phase3/upstash-selftest.ts` + `upstash-selftest-run.ts`（新增）**：确定性自测（拦截
  `fetch` 模拟 Upstash）。
- **`getStore()` 改造**：9 张 Map 中除 `paymentLocks`（进程内瞬态锁，不持久化）外，8 张换成
  `PersistentMap`；未配置 Upstash 时回退纯进程内 Map（本地开发可用，不报错）。
- **`hydrateStore()` / `flushStore()`**：冷启动水合（KEYS+MGET）与原地改动差异刷盘，从 orchestrator
  导出（`export * from "./upstash-store"`）。

### 持久化语义对齐

| 后端语义 | TS 实现 | 说明 |
|---|---|---|
| Upstash REST `command`/`pipeline` | `UpstashClient.command/pipeline` | body 命令数组 / pipeline 数组，Bearer，返回 `result` |
| key 格式 `{prefix}:{table}:{key}` | `PersistentMap.redisKey` | prefix `smed:v1` |
| 写镜像 SET/DEL 失败仅 warn | `set`/`delete` fire-and-forget | `.catch(console.warn)`，不回滚内存 |
| 启动水合 KEYS→MGET | `hydrate()` | KEYS 后 MGET 批量读入（比后端逐条 GET 更高效，语义一致） |
| read_through 未命中 GET 单条 | `readThrough()` | 命中回填内存 + 记 lastSynced |
| refresh_from_remote 补齐不覆盖 | `refreshFromRemote()` | 多实例补齐，已有 key 跳过 |
| set_durable 失败回滚 + PersistenceError | `setDurable`/`deleteDurable` | 失败回滚内存到上一持久态，抛 PersistenceError → 503 |
| _commit_durable 跨表 Lua 原子 | `commitDurable()` | EVAL，**commit-before-visible**：先落库后可见，失败不暴露未持久化状态 |
| sync_to_remote 差异刷盘 | `syncToRemote()` | 序列化快照 diff，覆盖对象原地改动（任务进度/报告解锁等） |

### 安全关键写点识别（对齐后端 set_durable / _commit_durable 使用点，均 `await` + 失败处理）

1. **支付订单落库**（`payment.ts` `createPaymentOrderInner`）：`await setDurable`，失败转 503（丢单
   即丢钱，绝不能火后即忘）。
2. **capture 前状态**（`capturePaymentInner`「capturing」转移）：`await setDurable`，失败 503 且
   **不做任何 capture**（防进程在 provider I/O 前崩溃导致已扣款无记录）。
3. **capture 失败转 review_required**：`await setDurable`（尽力；失败仅日志——「capturing」同样
   fail-closed 阻塞替代订单）。
4. **capture 成功落库**（订单 captured + 报告 paid_report）：`await setDurable` **先订单后报告**，
   任一失败 → review_required + 503，绝不回滚成二次支付。
5. **OTP 发放**（`auth.ts` `requestOtp`）：`await setDurable`，失败 503（防投递成功但冷启动丢码）。
6. **OTP 校验**（`verifyOtp`，改为 async）：跨表 `commitDurable`（user/reports/session + DEL old
   session + DEL otp，**消费 OTP 放最后**），失败 503 且不回传未持久化新会话 cookie。
7. **领取报告**（`claimReport`，改为 async）：跨表 `commitDurable`（SET 新会话 + DEL 旧会话 + SET
   报告消费，**消费提取码放最后**），失败 503 可安全重试。
8. **登出**（`logout`，改为 async）：`await deleteDurable` 会话撤销，失败 503。

> 说明：`verifyOtp`/`claimReport`/`logout` 由同步改异步，其 route（`auth/verify`、`auth/logout`、
> `reports/claim`）已改为 `await`；`chain-selftest.ts`/`auth-selftest.ts` 相应改为 `await` 调用。

### 上传字节（bytes）不持久化

`uploads` 表只持久化元数据（不含 `bytes: Uint8Array`），对齐后端 `UploadedRecord` 只存 `path` 元数据、
文件字节存本地临时磁盘（Railway 上同样不跨重启）。`uploadCodec` 在 `toJson` 剔除 `bytes`、`fromJson`
回填空 `Uint8Array`。文件字节跨实例/冷启动的持久化需对象存储（S3/R2 等），留部署阶段。

### 自测结果（upstash-selftest，确定性，mock fetch 模拟 Upstash）

```bash
npx tsc -p tsconfig.chain-selftest.json   # 零错误
node .chain-selftest-dist/upstash-selftest-run.js
```

```
[T1]  set 写镜像 + syncToRemote 差异刷盘：通过
[T2]  setDurable 安全关键写（await 持久化）：通过
[T3]  delete 写镜像：通过
[T4]  启动水合 KEYS + MGET：通过
[T5]  read_through GET 单条 + 回填内存：通过
[T6]  未配置 Upstash 回退进程内 Map：通过
[T7]  setDurable 失败 → 回滚 + PersistenceError：通过
[T8]  commitDurable 跨表原子提交（EVAL）：通过
[T9]  commitDurable 失败 → commit-before-visible：通过
[T10] syncToRemote 感知原地 mutation：通过
[T11] refreshFromRemote 多实例补齐：通过
```

回归：`chain-selftest`（11 项）、`auth-selftest`（9 项）、`payment-selftest`（11 项）全部通过；
`npx tsc -p tsconfig.chain-selftest.json` 零错误。

### 部署阶段需真实 Upstash 验证的残留项

1. **真实 Upstash 连接**：自测用 mock fetch；需用 `.secrets/upstash-credentials.json` 的 `rest_url`/
   `rest_token` 设到 Vercel 环境变量 `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN`，做一次端到端
   「写→冷启动→读」冒烟。
2. **路由入口水合**：`getStore()` 已后台触发 `hydrateStore()`；如需「冷启动首个请求必命中」，可在
   phase3 各 route 入口 `await hydrateStore()`（幂等、已导出）。当前未逐一路由接入，靠 read_through +
   后台水合兜底。
3. **文件字节持久化**：`uploads.bytes` 未入 Redis（见上），跨实例/冷启动读文件字节需对象存储。
4. **EVAL 脚本在真实 Upstash 的兼容性**：`commitDurable` 的 Lua 脚本与后端一致，但需真实库跑一次
   跨表事务验证（mock 已覆盖逻辑路径）。
5. **`sync_to_remote` 的调用点**：当前在 `startAnalysis`/`finalizeTaskWithText`/`executeTask` 收尾处
   `scheduleFlush()` 火后即忘刷盘；如需更强一致性可改为在关键 route 返回前 `await flushStore()`。
