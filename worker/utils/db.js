import { ApiError } from "./http.js";

export const KNOWLEDGE_POINTS = Object.freeze([
  "函数、极限与连续",
  "一元函数微分学",
  "一元函数积分学",
  "多元函数微积分学",
  "无穷级数",
  "常微分方程",
  "向量代数与空间解析几何",
]);

export const QUESTION_TYPES = Object.freeze(["choice", "blank", "solution"]);
export const DIFFICULTIES = Object.freeze(["easy", "medium", "hard"]);

export const TYPE_LABELS = Object.freeze({
  choice: "选择题",
  blank: "填空题",
  solution: "解答题",
});

export const DIFFICULTY_LABELS = Object.freeze({
  easy: "基础",
  medium: "中等",
  hard: "提高",
});

export function nowIso() {
  return new Date().toISOString();
}

export function newId(prefix) {
  return `${prefix}_${crypto.randomUUID().replaceAll("-", "").slice(0, 20)}`;
}

export function sanitizeQuestionId(value) {
  const id = asString(value, 100);
  return /^[A-Za-z0-9_-]{3,96}$/.test(id) ? id : "";
}

export function asString(value, maxLength = 20000) {
  if (value === null || value === undefined) return "";
  return String(value).trim().slice(0, maxLength);
}

export function safeJsonParse(value, fallback) {
  if (typeof value !== "string") return value ?? fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

/**
 * 把中文/英文的题型写法统一到三类。
 */
export function normalizeType(value) {
  const raw = asString(value, 40).toLowerCase();
  if (!raw) return null;
  if (raw === "choice" || raw === "blank" || raw === "solution") return raw;
  if (/选择|单选|choice/.test(raw)) return "choice";
  if (/填空|blank/.test(raw)) return "blank";
  if (/解答|计算|证明|应用题|solution/.test(raw)) return "solution";
  return null;
}

export function normalizeDifficulty(value) {
  const raw = asString(value, 40).toLowerCase();
  if (!raw) return null;
  if (["easy", "medium", "hard"].includes(raw)) return raw;
  if (/^(易|简单|容易|基础|低)$/.test(raw) || /easy/.test(raw)) return "easy";
  if (/^(中|中等|中档|适中|一般)$/.test(raw) || /medium/.test(raw)) return "medium";
  if (/^(难|困难|较难|提高|拔高|高)$/.test(raw) || /hard/.test(raw)) return "hard";
  return null;
}

/**
 * 只接受七类规定知识点。支持常见简称，便于 Word 中灵活书写。
 */
export function canonicalKnowledgePoint(value) {
  const raw = asString(value, 100);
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

export function normalizeChoiceLetter(value) {
  const raw = asString(value, 40);
  const match = raw.match(/^([A-Ha-h])(?:\s*[.．、:：)）].*)?$/);
  return match ? match[1].toUpperCase() : null;
}

function labelFromIndex(index) {
  return String.fromCharCode(65 + (index % 26));
}

/**
 * 解析形如 "A. ... B. ... C. ..." 的一行选项。
 */
export function splitInlineOptions(text) {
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

/**
 * options_latex 的规范形态是 [{label:"A", text:"$...$"}]。
 * 同时兼容字符串数组、JSON 字符串和旧数据中的 "A. xxx" 文本。
 */
export function parseOptionsList(raw) {
  let value = raw;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return [];
    try {
      value = JSON.parse(trimmed);
    } catch {
      return splitInlineOptions(trimmed);
    }
  }
  if (!Array.isArray(value)) return [];

  const result = [];
  const usedLabels = new Set();
  let nextIndex = 0;
  for (const item of value) {
    let label = "";
    let text = "";
    if (typeof item === "string") {
      const match = item.match(/^\s*([A-Ha-h])\s*[.．、:：)）]\s*(.*)$/s);
      if (match) {
        label = match[1].toUpperCase();
        text = match[2];
      } else {
        text = item;
      }
    } else if (item && typeof item === "object") {
      label = asString(item.label ?? item.key ?? "", 2).toUpperCase();
      text = asString(item.text ?? item.content ?? item.value ?? "", 4000);
      if (!text) text = asString(item.label, 4000);
    }
    if (!text.trim()) continue;
    if (!/^[A-H]$/.test(label)) {
      while (usedLabels.has(labelFromIndex(nextIndex))) nextIndex += 1;
      label = labelFromIndex(nextIndex);
    }
    if (usedLabels.has(label) || result.length >= 8) continue;
    usedLabels.add(label);
    result.push({ label, text: asString(text, 4000) });
  }
  return result;
}

export function serializeOptions(options) {
  return JSON.stringify(parseOptionsList(options));
}

export function normalizeImageUrl(value) {
  const raw = asString(value, 2000);
  if (!raw) return "";
  if (raw.startsWith("/") && !raw.startsWith("//")) return raw;
  try {
    const url = new URL(raw);
    if (url.protocol === "https:" || url.protocol === "http:") return url.toString();
  } catch {
    // 无效 URL 由调用方报告
  }
  return null;
}

function addError(errors, message) {
  if (errors.length < 8) errors.push(message);
}

/**
 * 标准化单道题。strict=false 用于导入草稿（允许答案、解析、知识点暂缺），
 * strict=true 用于正式发布（所有报告所需字段必须完整）。
 */
export function normalizeQuestionRecord(input, { strict = false, position = 0 } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ApiError(400, "INVALID_QUESTION", `第 ${position + 1} 题的数据格式不正确。`);
  }
  const errors = [];
  const rawType = input.type;
  let type = normalizeType(rawType);
  const options = parseOptionsList(input.options ?? input.options_latex);

  if (!type) {
    if (strict && asString(rawType)) {
      addError(errors, "题型需为 choice / blank / solution 之一");
    }
    type = options.length >= 2 ? "choice" : "blank";
  }

  const stem = asString(input.stem_latex ?? input.stem ?? "", 20000);
  if (!stem) addError(errors, "题干不能为空");
  if (stem.length > 12000) addError(errors, "题干过长（最多 12000 字符）");

  const kpRaw = asString(input.knowledge_point ?? "", 100);
  const knowledgePoint = canonicalKnowledgePoint(kpRaw);
  if (strict && !knowledgePoint) addError(errors, "知识点必须从规定的七类中选择");

  const difficulty = normalizeDifficulty(input.difficulty) || (strict ? null : "medium");
  if (strict && !difficulty) addError(errors, "难度需为 easy / medium / hard 之一");

  let answer = asString(input.answer_latex ?? input.answer ?? "", 4000);
  const analysis = asString(input.analysis_latex ?? input.analysis ?? "", 20000);
  if (analysis.length > 16000) addError(errors, "解析过长（最多 16000 字符）");
  if (strict && !answer) addError(errors, "答案不能为空");
  if (strict && !analysis) addError(errors, "解析不能为空，学习报告需要据此做错题归因");

  if (type === "choice") {
    if (strict && options.length < 2) addError(errors, "选择题至少需要 2 个选项");
    if (answer) {
      const letter = normalizeChoiceLetter(answer);
      if (letter) answer = letter;
      else if (strict) addError(errors, "选择题答案需为 A–H 中的单个选项字母");
    }
    if (strict && answer && !options.some((item) => item.label === answer)) {
      addError(errors, "选择题答案必须与某个选项的字母一致");
    }
  }

  if (type !== "choice" && answer.length > 2000) addError(errors, "答案过长（最多 2000 字符）");

  const imageUrl = normalizeImageUrl(input.formula_image_url);
  if (imageUrl === null) {
    addError(errors, "公式图片地址需为 http(s) 链接或以 / 开头的站内路径");
  }

  if (errors.length) {
    throw new ApiError(
      400,
      "INVALID_QUESTION",
      `第 ${position + 1} 题：${errors[0]}${errors.length > 1 ? `（另有 ${errors.length - 1} 项问题）` : ""}`,
      { errors },
    );
  }

  return {
    type,
    knowledge_point: knowledgePoint,
    difficulty,
    stem_latex: stem,
    options: type === "choice" ? options : [],
    answer_latex: answer,
    analysis_latex: analysis,
    formula_image_url: imageUrl || "",
  };
}

/**
 * 转换为 API 输出。学生端绝对不能拿到 answer/analysis，
 * 否则即使前端不展示，答案也会随网络响应泄露。
 */
export function hydrateQuestionRow(row, { includeAnswers = false } = {}) {
  const options = parseOptionsList(row.options_latex);
  const question = {
    id: row.id,
    type: row.type,
    knowledge_point: row.knowledge_point,
    difficulty: row.difficulty,
    stem_latex: row.stem_latex,
    options,
    options_latex: row.options_latex || "[]",
    formula_image_url: row.formula_image_url || "",
    published: Number(row.published),
    created_at: row.created_at,
  };
  if (includeAnswers) {
    question.answer_latex = row.answer_latex || "";
    question.analysis_latex = row.analysis_latex || "";
  }
  return question;
}

export function isChoiceLabel(value) {
  return /^[A-H]$/.test(asString(value, 2).toUpperCase());
}

export function answerCandidates(answerLatex) {
  return asString(answerLatex, 8000)
    .split(/\s*\|\|\s*|\r?\n+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * 数学最终答案的字符串归一化：处理全角、空格、LaTeX 常见等价写法和花括号。
 * 教师可在答案中用 " || " 分隔多个可接受答案。
 */
export function normalizeMathAnswer(value) {
  let text = String(value ?? "").normalize("NFKC").trim();
  text = text.replace(/^\$+|\$+$/g, "").trim();
  text = text.replace(/^\\\(|\\\)$/g, "").replace(/^\\\[|\\\]$/g, "");
  text = text
    .replace(/\\(?:left|right|displaystyle|textstyle|limits)\b/g, "")
    .replace(/\\(?:dfrac|tfrac|cfrac)\b/g, "\\frac")
    .replace(/\\(?:quad|qquad)\b/g, "")
    .replace(/\\[,;!:]/g, "")
    .replace(/\\cdot\b/g, "*")
    .replace(/[−–—]/g, "-")
    .replace(/\s+/g, "")
    .replace(/[{}]/g, "")
    .toLowerCase()
    .replace(/[。;；]+$/g, "");
  return text;
}

/* ------------------------- 安全的简单数值比较 ------------------------- */

function preprocessMathForEval(input) {
  let text = String(input ?? "").normalize("NFKC").trim();
  text = text.replace(/^\$+|\$+$/g, "");
  text = text.replace(/\\left|\\right|\\displaystyle|\\,|\\;|\\!|\\:/g, "");
  text = text.replace(/\\cdot|\\times/g, "*").replace(/\\div/g, "/");
  text = text.replace(/\\pi\b/g, "pi");

  // 反复展开简单的 \frac{a}{b} 与 \sqrt{a}
  for (let i = 0; i < 8; i += 1) {
    const next = text
      .replace(/\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, "(($1)/($2))")
      .replace(/\\sqrt\s*\{([^{}]+)\}/g, "sqrt($1)");
    if (next === text) break;
    text = next;
  }
  text = text.replace(/\\frac\s*(\d)\s*(\d)/g, "(($1)/($2))");
  text = text.replace(/[{}]/g, "").replace(/\s+/g, "").toLowerCase();
  return text;
}

/**
 * 只支持数字、四则运算、乘方、括号、pi/e 和 sqrt/sin/cos/tan/ln/abs。
 * 不执行任意代码；无法求值（如含未知数 x）时返回 null。
 */
export function tryEvaluateSimpleMath(input) {
  const source = preprocessMathForEval(input);
  if (!source || source.length > 160) return null;
  if (!/^[0-9a-z+\-*/^().,]+$/.test(source)) return null;

  let pos = 0;
  const peek = () => source[pos];
  const eat = (ch) => {
    if (source[pos] === ch) {
      pos += 1;
      return true;
    }
    return false;
  };

  function parseExpression() {
    let value = parseTerm();
    while (value !== null) {
      if (eat("+")) {
        const right = parseTerm();
        value = right === null ? null : value + right;
      } else if (eat("-")) {
        const right = parseTerm();
        value = right === null ? null : value - right;
      } else break;
    }
    return value;
  }

  function parseTerm() {
    let value = parseUnary();
    while (value !== null) {
      if (eat("*")) {
        const right = parseUnary();
        value = right === null ? null : value * right;
      } else if (eat("/")) {
        const right = parseUnary();
        value = right === null ? null : value / right;
      } else if (peek() && /[a-z(]/.test(peek())) {
        // 支持 2pi、2(3+1) 这类隐式乘法
        const right = parseUnary();
        value = right === null ? null : value * right;
      } else break;
    }
    return value;
  }

  function parseUnary() {
    if (eat("+")) return parseUnary();
    if (eat("-")) {
      const value = parseUnary();
      return value === null ? null : -value;
    }
    return parsePower();
  }

  function parsePower() {
    const base = parsePrimary();
    if (base === null) return null;
    if (eat("^")) {
      const exponent = parseUnary();
      return exponent === null ? null : base ** exponent;
    }
    return base;
  }

  function parsePrimary() {
    if (eat("(")) {
      const value = parseExpression();
      return eat(")") ? value : null;
    }
    const numberMatch = source.slice(pos).match(/^(?:\d+(?:\.\d*)?|\.\d+)/);
    if (numberMatch) {
      pos += numberMatch[0].length;
      return Number(numberMatch[0]);
    }
    const wordMatch = source.slice(pos).match(/^[a-z]+/);
    if (!wordMatch) return null;
    const word = wordMatch[0];
    pos += word.length;
    if (word === "pi") return Math.PI;
    if (word === "e") return Math.E;
    const functions = {
      sqrt: Math.sqrt,
      sin: Math.sin,
      cos: Math.cos,
      tan: Math.tan,
      ln: Math.log,
      abs: Math.abs,
    };
    if (functions[word] && eat("(")) {
      const arg = parseExpression();
      return eat(")") && arg !== null ? functions[word](arg) : null;
    }
    return null;
  }

  const result = parseExpression();
  if (result === null || pos !== source.length || !Number.isFinite(result)) return null;
  return result;
}

/**
 * Worker 端判分：选项题比字母；填空/解答题比较最终结果字符串，
 * 并附带安全的数值等价判断（如 0.5 与 \frac{1}{2}）。
 */
export function isAnswerCorrect(question, studentAnswer) {
  const answer = asString(studentAnswer, 4000);
  if (!answer) return false;
  const candidates = answerCandidates(question.answer_latex);
  if (!candidates.length) return false;

  if (question.type === "choice") {
    const got = normalizeChoiceLetter(answer);
    if (!got) return false;
    return candidates.some((candidate) => normalizeChoiceLetter(candidate) === got);
  }

  const gotNorm = normalizeMathAnswer(answer);
  if (!gotNorm) return false;
  const gotNumber = tryEvaluateSimpleMath(answer);

  return candidates.some((candidate) => {
    if (normalizeMathAnswer(candidate) === gotNorm) return true;
    if (gotNumber !== null) {
      const expected = tryEvaluateSimpleMath(candidate);
      if (expected !== null) {
        const tolerance = 1e-8 * Math.max(1, Math.abs(expected), Math.abs(gotNumber));
        if (Math.abs(expected - gotNumber) <= tolerance) return true;
      }
    }
    return false;
  });
}

export function roundRate(value) {
  return Math.round((Number(value) || 0) * 10000) / 10000;
}
