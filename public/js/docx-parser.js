/* 教师导入适配：上传 .docx 给 Worker 解析，或解析粘贴/上传的 JSON 兜底。 */
import {
  DIFFICULTY_OPTIONS,
  KNOWLEDGE_POINTS,
  TYPE_OPTIONS,
  api,
} from "./core.js";

const TYPE_ALIASES = [
  [/选择|单选|choice/i, "choice"],
  [/填空|blank/i, "blank"],
  [/解答|计算|证明|应用题|solution/i, "solution"],
];

const DIFFICULTY_ALIASES = [
  [/^(easy|易|简单|容易|基础|低)$/i, "easy"],
  [/^(medium|中|中等|中档|适中|一般)$/i, "medium"],
  [/^(hard|难|困难|较难|提高|拔高|高)$/i, "hard"],
];

export function normalizeTypeClient(value) {
  const raw = String(value ?? "").trim();
  if (TYPE_OPTIONS.some((item) => item.value === raw)) return raw;
  return TYPE_ALIASES.find(([pattern]) => pattern.test(raw))?.[1] || "";
}

export function normalizeDifficultyClient(value) {
  const raw = String(value ?? "").trim();
  if (DIFFICULTY_OPTIONS.some((item) => item.value === raw)) return raw;
  return DIFFICULTY_ALIASES.find(([pattern]) => pattern.test(raw))?.[1] || "";
}

export function canonicalKnowledgePointClient(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  if (KNOWLEDGE_POINTS.includes(raw)) return raw;
  const rules = [
    [/向量|空间解析几何|空间直角坐标|空间平面|空间直线|数量积|向量积/, "向量代数与空间解析几何"],
    [/常微分方程|微分方程/, "常微分方程"],
    [/无穷级数|幂级数|级数/, "无穷级数"],
    [/多元|偏导|全微分|二重积分|三重积分|曲线积分|曲面积分/, "多元函数微积分学"],
    [/一元.{0,8}积分|不定积分|定积分|广义积分|积分学/, "一元函数积分学"],
    [/一元.{0,8}微分|导数|微分中值|洛必达|泰勒|极值|单调性/, "一元函数微分学"],
    [/函数.{0,2}极限|极限|连续/, "函数、极限与连续"],
    [/^函数$/, "函数、极限与连续"],
  ];
  for (const [pattern, canonical] of rules) {
    if (pattern.test(raw)) return canonical;
  }
  return "";
}

export function normalizeChoiceLetterClient(value) {
  const raw = String(value ?? "").trim();
  const match = raw.match(/^([A-Ha-h])(?:\s*[.．、:：)）].*)?$/);
  return match ? match[1].toUpperCase() : "";
}

function labelFromIndex(index) {
  return String.fromCharCode(65 + (index % 26));
}

function splitInlineOptionsClient(text) {
  const source = String(text || "");
  const marker = /(?:^|[\s；;])([A-Ha-h])\s*[.．、:：)）]\s*/g;
  const matches = [...source.matchAll(marker)];
  if (!matches.length) return [];
  const result = [];
  for (let i = 0; i < matches.length; i += 1) {
    const start = matches[i].index + matches[i][0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index : source.length;
    const body = source.slice(start, end).trim();
    if (body) result.push({ label: matches[i][1].toUpperCase(), text: body });
  }
  return result;
}

export function parseOptionsClient(raw) {
  let value = raw;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return [];
    try {
      value = JSON.parse(trimmed);
    } catch {
      return splitInlineOptionsClient(trimmed);
    }
  }
  if (!Array.isArray(value)) return [];
  const used = new Set();
  const result = [];
  let nextIndex = 0;
  for (const item of value) {
    let label = "";
    let text = "";
    if (typeof item === "string") {
      const match = item.match(/^\s*([A-Ha-h])\s*[.．、:：)）]\s*(.*)$/s);
      if (match) {
        label = match[1].toUpperCase();
        text = match[2];
      } else text = item;
    } else if (item && typeof item === "object") {
      label = String(item.label ?? "").trim().toUpperCase();
      text = String(item.text ?? item.content ?? "").trim();
      if (!text) text = String(item.label ?? "").trim();
    }
    if (!text) continue;
    if (!/^[A-H]$/.test(label)) {
      while (used.has(labelFromIndex(nextIndex))) nextIndex += 1;
      label = labelFromIndex(nextIndex);
    }
    if (used.has(label) || result.length >= 8) continue;
    used.add(label);
    result.push({ label, text });
  }
  return result;
}

let keyCounter = 0;
function draftKey() {
  keyCounter += 1;
  return `draft_${Date.now()}_${keyCounter}_${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * 转为预览编辑器使用的结构。id 故意不沿用：导入/发布时由服务端生成新 id，
 * 避免 JSON 中夹带的 id 意外覆盖既有已发布题目。
 */
export function toPreviewDraft(raw, index = 0) {
  const input = raw && typeof raw === "object" ? raw : {};
  const options = parseOptionsClient(input.options ?? input.options_latex);
  const type = normalizeTypeClient(input.type) || (options.length >= 2 ? "choice" : "blank");
  const difficulty = normalizeDifficultyClient(input.difficulty) || "medium";
  const notes = Array.isArray(input.draft_notes)
    ? input.draft_notes.map((note) => String(note))
    : [];
  if (!notes.length) {
    const kpRaw = String(input.knowledge_point ?? "").trim();
    if (!canonicalKnowledgePointClient(kpRaw)) {
      notes.push(kpRaw ? `未识别的知识点“${kpRaw}”，请在预览中选择` : "缺少知识点，请在预览中选择");
    }
  }
  return {
    _key: draftKey(),
    id: "",
    type: type || "blank",
    knowledge_point: canonicalKnowledgePointClient(input.knowledge_point),
    difficulty,
    stem_latex: String(input.stem_latex ?? "").trim(),
    options: type === "choice" ? options : [],
    answer_latex: String(input.answer_latex ?? "").trim(),
    analysis_latex: String(input.analysis_latex ?? "").trim(),
    formula_image_url: String(input.formula_image_url ?? "").trim(),
    notes,
    source_number: Number(input.source_number) || index + 1,
  };
}

/**
 * 上传 .docx 到 Worker 解析；返回 { questions, warnings, stats }。
 */
export async function parseDocxFile(file) {
  if (!file) throw new Error("请选择要上传的 .docx 文件。");
  if (!/\.docx$/i.test(file.name || "")) {
    throw new Error("仅支持 .docx 文件；旧的 .doc 格式请先在 Word 中另存为 .docx。");
  }
  if (file.size > 8 * 1024 * 1024) {
    throw new Error("文件超过 8MB，请拆分文档后分批导入。");
  }
  const form = new FormData();
  form.append("file", file, file.name || "upload.docx");
  return api("/api/parse-docx", { method: "POST", teacher: true, formData: form });
}

/**
 * JSON 兜底：接受题目数组，或 { "questions": [...] }。
 */
export function parseJsonQuestionBank(text) {
  const source = String(text ?? "").trim();
  if (!source) throw new Error("JSON 内容为空，请粘贴题目数组或选择 JSON 文件。");
  let parsed;
  try {
    parsed = JSON.parse(source);
  } catch (error) {
    throw new Error(`JSON 解析失败：${error.message}`);
  }
  let items;
  if (Array.isArray(parsed)) items = parsed;
  else if (parsed && Array.isArray(parsed.questions)) items = parsed.questions;
  else if (parsed && typeof parsed.stem_latex === "string") items = [parsed];
  else throw new Error('JSON 需要是题目数组，或形如 { "questions": [...] } 的对象。');
  if (!items.length) throw new Error("JSON 里没有题目。");
  if (items.length > 200) throw new Error("一次最多导入 200 道题，请分批处理。");
  const questions = items.map((item, index) => toPreviewDraft(item, index));
  return {
    questions,
    warnings: [],
    stats: { question_count: questions.length, source: "json" },
  };
}

/**
 * 前端预校验（与 Worker 的 strict 校验保持一致的主要条件）。
 * 返回 null 表示通过，否则返回给教师看的中文错误说明。
 */
export function validateDraftForPublish(question) {
  if (!question || typeof question !== "object") return "题目数据格式不正确";
  if (!question.stem_latex?.trim()) return "题干不能为空";
  if (!TYPE_OPTIONS.some((item) => item.value === question.type)) return "题型不正确";
  if (!KNOWLEDGE_POINTS.includes(question.knowledge_point)) return "请选择规定的知识点";
  if (!DIFFICULTY_OPTIONS.some((item) => item.value === question.difficulty)) return "请选择难度";
  if (!String(question.answer_latex ?? "").trim()) return "答案不能为空";
  if (!String(question.analysis_latex ?? "").trim()) return "解析不能为空，学习报告需要据此做错题归因";
  if (question.type === "choice") {
    const options = Array.isArray(question.options) ? question.options : [];
    if (options.length < 2) return "选择题至少需要 2 个选项";
    if (options.some((option) => !option.text?.trim())) return "选项内容不能为空";
    const labels = new Set(options.map((option) => option.label));
    if (labels.size !== options.length) return "选项字母不能重复";
    const answer = normalizeChoiceLetterClient(question.answer_latex);
    if (!answer) return "选择题答案需为 A–H 中的单个选项字母";
    if (!labels.has(answer)) return "选择题答案必须对应一个已有选项";
  }
  const image = String(question.formula_image_url ?? "").trim();
  if (image && !/^(https?:\/\/|\/(?!\/))/i.test(image)) {
    return "公式图片地址需为 http(s) 链接或以 / 开头的站内路径";
  }
  return null;
}
