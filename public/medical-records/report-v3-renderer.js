(() => {
  "use strict";

  const SCRIPT_URL = document.currentScript && document.currentScript.src ? document.currentScript.src : window.location.href;
  const CHAPTER_ORDER = Object.freeze([
    "patient_info", "chief_complaint", "timeline", "lab_trends", "imaging",
    "treatment_phases", "medications", "assessment", "local_doctor_conclusion",
    "subspecialty_analysis", "matched_doctors", "selection_advice",
    "visit_preparation", "travel_checklist", "references_boundary"
  ]);
  const OUTER_ORDER = Object.freeze(["language", "generated_at", "version", ...CHAPTER_ORDER, "chapter_status"]);
  const SOURCE_ID = /^(?:[a-z0-9][a-z0-9_:-]{0,127}|PMID_[0-9]+)$/;
  const ISO_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:?\d{2})$/;
  const HTTPS_WEBSITE = /^https:\/\/([A-Za-z0-9.-]+)(?::([0-9]+))?(?:[/?#]\S*)?$/;
  const HOST_LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
  const RESERVED_TLDS = Object.freeze(["example", "invalid", "localhost", "test"]);

  // 双语文案层：与后端 lib/report_v3_i18n.py 的英译保持一致（医学准确、无机翻腔）。
  const I18N = Object.freeze({
    zh: Object.freeze({
      chapterTitles: Object.freeze({
        patient_info: "患者基本信息",
        chief_complaint: "主诉与核心临床问题",
        timeline: "就诊时间线",
        lab_trends: "检验趋势",
        imaging: "影像所见",
        treatment_phases: "治疗经过与病情起伏分析",
        medications: "目前用药方案",
        assessment: "目前病情评估",
        local_doctor_conclusion: "当地医生结论",
        subspecialty_analysis: "上海专家专科选择分析",
        matched_doctors: "匹配专家",
        selection_advice: "如何选择专家",
        visit_preparation: "就诊前准备",
        travel_checklist: "旅行与陪同注意事项",
        references_boundary: "引用与事实边界"
      }),
      statusLabels: Object.freeze({ complete: "完整", insufficient_data: "现有资料不足", not_applicable: "不适用" }),
      outcomeLabels: Object.freeze({ improved: "好转", worsened: "恶化", stable: "稳定", adjusted: "调整" }),
      insufficientNotice: "现有资料不足：仅展示已提供的信息，空缺内容不作推断。",
      notApplicableNotice: "本章不适用：保留章节位置，不生成医疗内容。",
      attentionHeading: "需关注的问题：",
      evidenceNoteHeading: "循证注释：",
      sourceIdLabel: "来源 ID：",
      patientLabels: Object.freeze(["姓名", "性别 / 年龄", "职业", "居住地", "确诊疾病", "病程", "目前就诊医院"]),
      tableItem: "项目",
      tableContent: "内容",
      chiefLabel: "主诉：",
      coreProblemLabel: "核心临床问题：",
      timelineHeaders: Object.freeze(["日期", "就诊类型", "主要发现", "处置"]),
      labReferenceNote: "检验项目、参考范围与单位：",
      labEmptyHeaders: Object.freeze(["检验项", "单位", "参考范围"]),
      imagingHeaders: Object.freeze(["类型", "日期", "主要发现", "临床意义"]),
      phaseFallback: "治疗阶段",
      periodLabel: "时间：",
      courseLabel: "经过：",
      reasonLabel: "原因：",
      medicationHeaders: Object.freeze(["药物", "剂量", "给药途径", "说明"]),
      directionLabel: "推荐方向：",
      recommendedPrefix: "推荐",
      recommendedSeparator: "：",
      specialtiesLabel: "擅长：",
      fudanRankLabel: "复旦榜：",
      fudanRankNone: "复旦榜：库内暂无排名信息",
      websiteLabel: "医院官网：",
      websiteNone: "请以医院官方渠道确认",
      matchReasonLabel: "匹配理由：",
      priorityLabel: "优先事项：",
      dimensionsLabel: "选择维度：",
      continuityLabel: "连续随访：",
      materialsLabel: "需要携带的材料",
      supplementLabel: "需要补充的资料",
      documentsLabel: "证件与病历资料",
      preTripLabel: "行前事项",
      onSiteLabel: "到院事项",
      disclaimerHeading: "免责声明与事实边界：",
      openParen: "（",
      closeParen: "）",
      listSeparator: "；"
    }),
    en: Object.freeze({
      chapterTitles: Object.freeze({
        patient_info: "Patient Information",
        chief_complaint: "Chief Complaint & Core Clinical Problem",
        timeline: "Visit Timeline",
        lab_trends: "Lab Trends",
        imaging: "Imaging Findings",
        treatment_phases: "Treatment Course & Fluctuation Analysis",
        medications: "Current Medication Regimen",
        assessment: "Current Condition Assessment",
        local_doctor_conclusion: "Local Physician's Conclusion",
        subspecialty_analysis: "Shanghai Specialist Selection Analysis",
        matched_doctors: "Matched Specialists",
        selection_advice: "How to Choose a Specialist",
        visit_preparation: "Pre-visit Preparation",
        travel_checklist: "Travel & Companion Notes",
        references_boundary: "References & Factual Boundaries"
      }),
      statusLabels: Object.freeze({ complete: "Complete", insufficient_data: "Insufficient data", not_applicable: "Not applicable" }),
      outcomeLabels: Object.freeze({ improved: "Improved", worsened: "Worsened", stable: "Stable", adjusted: "Adjusted" }),
      insufficientNotice: "Insufficient data: only the information provided is shown; missing details are not inferred.",
      notApplicableNotice: "Not applicable: this section is retained for structure and contains no medical content.",
      attentionHeading: "Issues requiring attention:",
      evidenceNoteHeading: "Evidence note:",
      sourceIdLabel: "Source ID: ",
      patientLabels: Object.freeze(["Name", "Gender / Age", "Occupation", "Residence", "Diagnosis", "Disease course", "Current hospital"]),
      tableItem: "Item",
      tableContent: "Value",
      chiefLabel: "Chief complaint: ",
      coreProblemLabel: "Core clinical problem: ",
      timelineHeaders: Object.freeze(["Date", "Visit type", "Findings", "Treatment"]),
      labReferenceNote: "Lab tests, reference ranges and units: ",
      labEmptyHeaders: Object.freeze(["Test", "Unit", "Reference range"]),
      imagingHeaders: Object.freeze(["Type", "Date", "Findings", "Clinical significance"]),
      phaseFallback: "Treatment phase",
      periodLabel: "Period: ",
      courseLabel: "Course: ",
      reasonLabel: "Reason: ",
      medicationHeaders: Object.freeze(["Drug", "Dose", "Route", "Notes"]),
      directionLabel: "Recommended direction: ",
      recommendedPrefix: "Recommended",
      recommendedSeparator: ": ",
      specialtiesLabel: "Specialties: ",
      fudanRankLabel: "Fudan ranking: ",
      fudanRankNone: "Fudan ranking: no ranking information in database",
      websiteLabel: "Hospital website: ",
      websiteNone: "Please confirm through official hospital channels",
      matchReasonLabel: "Match reason: ",
      priorityLabel: "Priority: ",
      dimensionsLabel: "Selection dimensions: ",
      continuityLabel: "Continuity of care: ",
      materialsLabel: "Materials to bring",
      supplementLabel: "Information to supplement",
      documentsLabel: "Documents & medical records",
      preTripLabel: "Pre-trip items",
      onSiteLabel: "On-site items",
      disclaimerHeading: "Disclaimer & factual boundaries: ",
      openParen: " (",
      closeParen: ")",
      listSeparator: "; "
    })
  });

  let LANG = "zh";
  let styleRequested = false;

  function isV3PreviewRequested(search) {
    try {
      return new URLSearchParams(search || "").get("report_renderer") === "v3";
    } catch (_error) {
      return false;
    }
  }

  function invalid(path) {
    throw new Error("Invalid v3 report at " + path);
  }

  function objectWithKeys(value, keys, path, ordered = false) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) invalid(path + ": expected object");
    const actual = Reflect.ownKeys(value);
    if (actual.length !== keys.length) invalid(path + ": keys mismatch");
    if (ordered) {
      for (let index = 0; index < keys.length; index += 1) {
        if (actual[index] !== keys[index]) invalid(path + ": key order mismatch");
      }
    } else {
      const present = new Set(actual);
      keys.forEach((key) => {
        if (!present.has(key)) invalid(path + ": keys mismatch");
      });
    }
    return value;
  }

  function string(value, path, nonempty = false) {
    if (typeof value !== "string" || (nonempty && !value.trim())) invalid(path + ": invalid string");
    return value;
  }

  function array(value, path) {
    if (!Array.isArray(value)) invalid(path + ": expected array");
    return value;
  }

  function stringArray(value, path) {
    array(value, path).forEach((item, index) => string(item, path + "[" + index + "]", true));
  }

  function ebm(value, path) {
    if (value === null) return;
    objectWithKeys(value, ["source_id", "text"], path);
    const source = string(value.source_id, path + ".source_id", true);
    if (!SOURCE_ID.test(source)) invalid(path + ".source_id: invalid id");
    string(value.text, path + ".text", true);
  }

  function empty(value) {
    if (value === null || value === "") return true;
    if (Array.isArray(value)) return value.length === 0;
    if (value !== null && typeof value === "object") return Object.values(value).every(empty);
    return false;
  }

  function validGeneratedAt(value) {
    const match = ISO_DATE_TIME.exec(value);
    if (!match) return false;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    const second = match[6] === undefined ? 0 : Number(match[6]);
    if (year < 1 || month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return false;
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (day < 1 || day > days[month - 1]) return false;
    const zone = match[8];
    if (zone !== "Z") {
      const zoneHour = Number(zone.slice(1, 3));
      const zoneMinute = Number(zone.slice(-2));
      if (zoneHour > 23 || zoneMinute > 59) return false;
    }
    return true;
  }

  function safeHospitalWebsite(value) {
    if (typeof value !== "string" || value.length < 1 || value.length > 2048) return false;
    if (!/^[\x21-\x7e]+$/.test(value) || /[\\<>"']/.test(value)) return false;
    const match = HTTPS_WEBSITE.exec(value);
    if (!match || (match[2] !== undefined && match[2] !== "443")) return false;
    const host = match[1];
    if (host.length > 253 || host.startsWith(".") || host.endsWith(".")) return false;
    const labels = host.split(".");
    if (labels.length < 2 || labels.some((label) => !HOST_LABEL.test(label))) return false;
    if (!/^[A-Za-z]{2,63}$/.test(labels[labels.length - 1])) return false;
    return !RESERVED_TLDS.includes(labels[labels.length - 1].toLowerCase());
  }

  function validateReportV3(report) {
    objectWithKeys(report, OUTER_ORDER, "report", true);
    if (report.language !== "zh" && report.language !== "en") invalid("language: expected zh or en");
    if (report.version !== "v3") invalid("version: expected v3");
    const generatedAt = string(report.generated_at, "generated_at", true);
    if (!validGeneratedAt(generatedAt)) invalid("generated_at: expected ISO 8601 with timezone");

    const patient = objectWithKeys(report.patient_info, [
      "name", "gender_age", "occupation", "residence", "diagnosis", "disease_course", "current_hospital"
    ], "patient_info");
    Object.keys(patient).forEach((key) => string(patient[key], "patient_info." + key));

    const chief = objectWithKeys(report.chief_complaint, ["chief", "core_problem"], "chief_complaint");
    Object.keys(chief).forEach((key) => string(chief[key], "chief_complaint." + key));

    array(report.timeline, "timeline").forEach((item, index) => {
      const path = "timeline[" + index + "]";
      const row = objectWithKeys(item, ["date", "visit_type", "findings", "treatment"], path);
      Object.keys(row).forEach((key) => string(row[key], path + "." + key));
    });

    const lab = objectWithKeys(report.lab_trends, ["tests", "rows", "note"], "lab_trends");
    const names = [];
    array(lab.tests, "lab_trends.tests").forEach((item, index) => {
      const path = "lab_trends.tests[" + index + "]";
      const test = objectWithKeys(item, ["name", "unit", "ref_range"], path);
      names.push(string(test.name, path + ".name", true));
      string(test.unit, path + ".unit");
      string(test.ref_range, path + ".ref_range");
    });
    if (new Set(names).size !== names.length) invalid("lab_trends.tests: duplicate name");
    const expectedNames = new Set(names);
    const dates = [];
    array(lab.rows, "lab_trends.rows").forEach((item, index) => {
      const path = "lab_trends.rows[" + index + "]";
      const row = objectWithKeys(item, ["date", "values", "flags"], path);
      dates.push(string(row.date, path + ".date", true));
      const values = objectWithKeys(row.values, names, path + ".values");
      const flags = objectWithKeys(row.flags, names, path + ".flags");
      if (Reflect.ownKeys(values).some((key) => !expectedNames.has(key)) || Reflect.ownKeys(flags).some((key) => !expectedNames.has(key))) {
        invalid(path + ": lab keys must equal tests names");
      }
      names.forEach((name) => {
        const value = string(values[name], path + ".values." + name);
        const flag = string(flags[name], path + ".flags." + name);
        if (!["", "↑", "↓"].includes(flag) || (flag && !value)) invalid(path + ": invalid flag");
      });
    });
    if (new Set(dates).size !== dates.length) invalid("lab_trends.rows: duplicate date");
    string(lab.note, "lab_trends.note");

    array(report.imaging, "imaging").forEach((item, index) => {
      const path = "imaging[" + index + "]";
      const row = objectWithKeys(item, ["type", "date", "findings", "clinical_significance"], path);
      Object.keys(row).forEach((key) => string(row[key], path + "." + key));
    });

    array(report.treatment_phases, "treatment_phases").forEach((item, index) => {
      const path = "treatment_phases[" + index + "]";
      const row = objectWithKeys(item, ["title", "period", "outcome", "description", "reason", "ebm_note"], path);
      ["title", "period", "description", "reason"].forEach((key) => string(row[key], path + "." + key));
      if (typeof row.outcome !== "string" || !Object.prototype.hasOwnProperty.call(I18N.zh.outcomeLabels, row.outcome)) invalid(path + ".outcome: invalid enum");
      ebm(row.ebm_note, path + ".ebm_note");
    });

    array(report.medications, "medications").forEach((item, index) => {
      const path = "medications[" + index + "]";
      const row = objectWithKeys(item, ["drug", "dose", "route", "note"], path);
      Object.keys(row).forEach((key) => string(row[key], path + "." + key));
    });

    const assessment = objectWithKeys(report.assessment, ["info_box", "alert_box"], "assessment");
    stringArray(assessment.info_box, "assessment.info_box");
    stringArray(assessment.alert_box, "assessment.alert_box");
    string(report.local_doctor_conclusion, "local_doctor_conclusion");

    const specialty = objectWithKeys(report.subspecialty_analysis, ["direction", "points"], "subspecialty_analysis");
    string(specialty.direction, "subspecialty_analysis.direction");
    array(specialty.points, "subspecialty_analysis.points").forEach((item, index) => {
      const path = "subspecialty_analysis.points[" + index + "]";
      const point = objectWithKeys(item, ["title", "content", "ebm_note"], path);
      string(point.title, path + ".title", true);
      string(point.content, path + ".content", true);
      ebm(point.ebm_note, path + ".ebm_note");
    });

    array(report.matched_doctors, "matched_doctors").forEach((item, index) => {
      const path = "matched_doctors[" + index + "]";
      const doctor = objectWithKeys(item, [
        "rank", "name", "title", "hospital", "department", "specialties", "fudan_rank", "hospital_website", "match_reason"
      ], path);
      if (typeof doctor.rank !== "number" || !Number.isInteger(doctor.rank) || doctor.rank !== index + 1) {
        invalid(path + ".rank: expected sequential integer");
      }
      ["name", "title", "hospital", "department", "specialties", "match_reason"].forEach((key) => string(doctor[key], path + "." + key));
      if (doctor.fudan_rank !== null) string(doctor.fudan_rank, path + ".fudan_rank");
      if (doctor.hospital_website !== null) {
        string(doctor.hospital_website, path + ".hospital_website", true);
        if (!safeHospitalWebsite(doctor.hospital_website)) invalid(path + ".hospital_website: invalid safe HTTPS URL");
      }
    });

    const selection = objectWithKeys(report.selection_advice, ["priority", "dimensions", "continuity"], "selection_advice");
    Object.keys(selection).forEach((key) => string(selection[key], "selection_advice." + key));
    const visit = objectWithKeys(report.visit_preparation, ["materials", "to_supplement"], "visit_preparation");
    stringArray(visit.materials, "visit_preparation.materials");
    stringArray(visit.to_supplement, "visit_preparation.to_supplement");
    const travel = objectWithKeys(report.travel_checklist, ["documents", "pre_trip", "on_site"], "travel_checklist");
    Object.keys(travel).forEach((key) => stringArray(travel[key], "travel_checklist." + key));
    const boundary = objectWithKeys(report.references_boundary, ["guideline_notes", "disclaimer"], "references_boundary");
    string(boundary.guideline_notes, "references_boundary.guideline_notes");
    string(boundary.disclaimer, "references_boundary.disclaimer", true);

    const statuses = objectWithKeys(report.chapter_status, CHAPTER_ORDER, "chapter_status", true);
    CHAPTER_ORDER.forEach((chapter) => {
      const status = statuses[chapter];
      if (typeof status !== "string" || !Object.prototype.hasOwnProperty.call(I18N.zh.statusLabels, status)) invalid("chapter_status." + chapter + ": invalid status");
      if (status === "complete" && empty(report[chapter])) invalid(chapter + ": empty payload cannot be complete");
      if (status === "not_applicable" && !empty(report[chapter])) invalid(chapter + ": not_applicable payload must be empty");
    });
  }

  function ensureStyles() {
    if (styleRequested || !document.head) return;
    styleRequested = true;
    const link = document.createElement("link");
    link.id = "medimatch-v3-renderer-styles";
    link.rel = "stylesheet";
    link.href = new URL("report-renderer.css", SCRIPT_URL).href;
    link.setAttribute("data-medimatch-renderer", "v3");
    document.head.appendChild(link);
  }

  function t() {
    return I18N[LANG];
  }

  function el(tag, className, value) {
    const item = document.createElement(tag);
    if (className) item.className = className;
    if (value !== undefined && value !== null) item.textContent = String(value);
    return item;
  }

  function present(value) {
    return typeof value === "string" && value.trim() !== "";
  }

  function text(value) {
    return present(value) ? value : "—";
  }

  function paragraph(parent, value, className = "chapter-body mmr-paragraph") {
    if (!present(value)) return null;
    const item = el("p", className, value);
    parent.appendChild(item);
    return item;
  }

  function labelledParagraph(parent, label, value) {
    if (!present(value)) return;
    const item = el("p", "mmr-paragraph");
    item.append(el("strong", "", label), el("span", "", value));
    parent.appendChild(item);
  }

  function table(parent, headers, rows) {
    if (!rows.length) return;
    const wrapper = el("div", "mmr-table-wrap");
    const grid = el("table", "mmr-table keep-together");
    const head = document.createElement("thead");
    const headerRow = el("tr");
    headers.forEach((label) => {
      const cell = el("th", "", label);
      cell.setAttribute("scope", "col");
      headerRow.appendChild(cell);
    });
    head.appendChild(headerRow);
    const body = document.createElement("tbody");
    rows.forEach((row) => {
      const line = el("tr");
      row.forEach((value) => line.appendChild(el("td", "", value)));
      body.appendChild(line);
    });
    grid.append(head, body);
    wrapper.appendChild(grid);
    parent.appendChild(wrapper);
  }

  function infoBox(parent, values, alert = false) {
    if (!values.length) return;
    const box = el("div", alert ? "mmr-alert-box" : "mmr-info-box");
    if (alert) box.appendChild(el("strong", "", t().attentionHeading));
    values.forEach((value) => paragraph(box, value, "mmr-paragraph"));
    parent.appendChild(box);
  }

  function listGroup(parent, label, values) {
    if (!values.length) return;
    const group = el("section", "mmr-list-group");
    group.appendChild(el("h4", "mmr-subheading", label));
    const list = el("ul", "mmr-list");
    values.forEach((value) => list.appendChild(el("li", "", value)));
    group.appendChild(list);
    parent.appendChild(group);
  }

  function ebmNote(parent, value) {
    if (value === null) return;
    const note = el("div", "mmr-ebm-note");
    note.appendChild(el("strong", "", t().evidenceNoteHeading));
    paragraph(note, t().sourceIdLabel + value.source_id, "mmr-table-note");
    paragraph(note, value.text, "mmr-paragraph");
    parent.appendChild(note);
  }

  function chapter(root, id, index, status) {
    const article = el("article", "report-chapter mmr-chapter mmr-v3-chapter");
    article.setAttribute("data-chapter", id);
    article.setAttribute("data-chapter-status", status);
    const heading = el("div", "chapter-heading mmr-v3-heading");
    heading.append(
      el("span", "chapter-number", String(index + 1).padStart(2, "0")),
      el("h3", "", t().chapterTitles[id]),
      el("span", "mmr-v3-status mmr-v3-status-" + status, t().statusLabels[status])
    );
    article.appendChild(heading);
    if (status === "insufficient_data") {
      paragraph(article, t().insufficientNotice, "mmr-table-note mmr-v3-state-notice");
    } else if (status === "not_applicable") {
      paragraph(article, t().notApplicableNotice, "mmr-table-note mmr-v3-state-notice");
    }
    root.appendChild(article);
    return article;
  }

  function renderPatientInfo(parent, value) {
    const labels = t().patientLabels;
    const rows = [
      [labels[0], text(value.name)], [labels[1], text(value.gender_age)], [labels[2], text(value.occupation)],
      [labels[3], text(value.residence)], [labels[4], text(value.diagnosis)], [labels[5], text(value.disease_course)],
      [labels[6], text(value.current_hospital)]
    ];
    table(parent, [t().tableItem, t().tableContent], rows);
  }

  function renderChiefComplaint(parent, value) {
    labelledParagraph(parent, t().chiefLabel, value.chief);
    labelledParagraph(parent, t().coreProblemLabel, value.core_problem);
  }

  function renderTimeline(parent, value) {
    table(parent, t().timelineHeaders, value.map((item) => [
      text(item.date), text(item.visit_type), text(item.findings), text(item.treatment)
    ]));
  }

  function renderLabTrends(parent, value) {
    const labels = t();
    const unit = (u) => (present(u) ? labels.openParen + u + labels.closeParen : "");
    if (value.rows.length) {
      table(parent, [labels.timelineHeaders[0], ...value.tests.map((test) => test.name + unit(test.unit))], value.rows.map((row) => [
        text(row.date),
        ...value.tests.map((test) => {
          const raw = row.values[test.name];
          const flag = row.flags[test.name];
          return [present(raw) ? raw : "", flag].filter(Boolean).join(" ") || "—";
        })
      ]));
      const definitions = value.tests.map((test) => {
        const details = [test.ref_range, test.unit].filter(present).join(" ");
        return details ? test.name + " " + details : "";
      }).filter(present);
      if (definitions.length) paragraph(parent, labels.labReferenceNote + definitions.join(labels.listSeparator), "mmr-table-note");
    } else {
      table(parent, labels.labEmptyHeaders, value.tests.map((test) => [test.name, text(test.unit), text(test.ref_range)]));
    }
    paragraph(parent, value.note, "mmr-table-note");
  }

  function renderImaging(parent, value) {
    table(parent, t().imagingHeaders, value.map((item) => [
      text(item.type), text(item.date), text(item.findings), text(item.clinical_significance)
    ]));
  }

  function renderTreatmentPhases(parent, value) {
    const labels = t();
    value.forEach((phase) => {
      const card = el("section", "mmr-phase");
      const heading = el("div", "mmr-phase-heading");
      heading.append(
        el("span", "mmr-phase-title", present(phase.title) ? phase.title : labels.phaseFallback),
        el("span", "mmr-phase-result " + phase.outcome, labels.outcomeLabels[phase.outcome])
      );
      card.appendChild(heading);
      labelledParagraph(card, labels.periodLabel, phase.period);
      labelledParagraph(card, labels.courseLabel, phase.description);
      labelledParagraph(card, labels.reasonLabel, phase.reason);
      ebmNote(card, phase.ebm_note);
      parent.appendChild(card);
    });
  }

  function renderMedications(parent, value) {
    table(parent, t().medicationHeaders, value.map((item) => [
      text(item.drug), text(item.dose), text(item.route), text(item.note)
    ]));
  }

  function renderAssessment(parent, value) {
    infoBox(parent, value.info_box);
    infoBox(parent, value.alert_box, true);
  }

  function renderSubspecialty(parent, value) {
    labelledParagraph(parent, t().directionLabel, value.direction);
    value.points.forEach((point) => {
      const card = el("section", "mmr-phase mmr-v3-analysis-point");
      card.appendChild(el("h4", "mmr-subheading", point.title));
      paragraph(card, point.content);
      ebmNote(card, point.ebm_note);
      parent.appendChild(card);
    });
  }

  function renderDoctors(parent, value) {
    const labels = t();
    value.forEach((doctor) => {
      const card = el("section", "mmr-doctor-card");
      const identity = [doctor.name, doctor.title].filter(present).join(" · ");
      card.appendChild(el("div", "mmr-doctor-name", labels.recommendedPrefix + " " + doctor.rank + (identity ? labels.recommendedSeparator + identity : "")));
      const affiliation = [doctor.hospital, doctor.department].filter(present).join(" · ");
      if (affiliation) card.appendChild(el("div", "mmr-doctor-hospital", affiliation));
      paragraph(card, present(doctor.specialties) ? labels.specialtiesLabel + doctor.specialties : "", "mmr-doctor-detail");
      paragraph(card, present(doctor.fudan_rank) ? labels.fudanRankLabel + doctor.fudan_rank : labels.fudanRankNone, "mmr-doctor-detail");
      const website = el("p", "mmr-doctor-detail mmr-url");
      website.appendChild(el("strong", "", labels.websiteLabel));
      if (doctor.hospital_website !== null) {
        const link = el("a", "", doctor.hospital_website);
        link.href = doctor.hospital_website;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        website.appendChild(link);
      } else {
        website.appendChild(el("span", "", labels.websiteNone));
      }
      card.appendChild(website);
      paragraph(card, present(doctor.match_reason) ? labels.matchReasonLabel + doctor.match_reason : "", "mmr-doctor-detail");
      parent.appendChild(card);
    });
  }

  function renderSelectionAdvice(parent, value) {
    const labels = t();
    labelledParagraph(parent, labels.priorityLabel, value.priority);
    labelledParagraph(parent, labels.dimensionsLabel, value.dimensions);
    labelledParagraph(parent, labels.continuityLabel, value.continuity);
  }

  function renderVisitPreparation(parent, value) {
    const labels = t();
    listGroup(parent, labels.materialsLabel, value.materials);
    listGroup(parent, labels.supplementLabel, value.to_supplement);
  }

  function renderTravelChecklist(parent, value) {
    const labels = t();
    listGroup(parent, labels.documentsLabel, value.documents);
    listGroup(parent, labels.preTripLabel, value.pre_trip);
    listGroup(parent, labels.onSiteLabel, value.on_site);
  }

  function renderReferences(parent, value) {
    paragraph(parent, value.guideline_notes);
    const box = el("div", "mmr-alert-box mmr-disclaimer");
    box.appendChild(el("strong", "", t().disclaimerHeading));
    paragraph(box, value.disclaimer, "mmr-paragraph");
    parent.appendChild(box);
  }

  const RENDERERS = Object.freeze({
    patient_info: renderPatientInfo,
    chief_complaint: renderChiefComplaint,
    timeline: renderTimeline,
    lab_trends: renderLabTrends,
    imaging: renderImaging,
    treatment_phases: renderTreatmentPhases,
    medications: renderMedications,
    assessment: renderAssessment,
    local_doctor_conclusion: (parent, value) => paragraph(parent, value),
    subspecialty_analysis: renderSubspecialty,
    matched_doctors: renderDoctors,
    selection_advice: renderSelectionAdvice,
    visit_preparation: renderVisitPreparation,
    travel_checklist: renderTravelChecklist,
    references_boundary: renderReferences
  });

  function renderV3(container, report) {
    if (!container || typeof container.replaceChildren !== "function") return false;
    try {
      validateReportV3(report);
    } catch (_error) {
      return false;
    }
    try {
      LANG = report.language === "en" ? "en" : "zh";
      ensureStyles();
      const root = el("div", "mmr-report mmr-v3-report");
      root.setAttribute("data-renderer", "v3-strict");
      root.setAttribute("data-version", "v3");
      root.setAttribute("data-language", report.language);
      CHAPTER_ORDER.forEach((id, index) => {
        const status = report.chapter_status[id];
        const target = chapter(root, id, index, status);
        if (status !== "not_applicable") RENDERERS[id](target, report[id]);
      });
      container.replaceChildren(root);
      return true;
    } catch (_error) {
      return false;
    }
  }

  window.MediMatchReportV3Renderer = Object.freeze({ isV3PreviewRequested, renderV3 });
})();
