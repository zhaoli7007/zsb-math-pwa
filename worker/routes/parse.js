import { XMLParser, XMLValidator } from "fast-xml-parser";
import { unzipSync } from "fflate";
import { ApiError, ok, readJson } from "../utils/http.js";
import {
  canonicalKnowledgePoint,
  normalizeChoiceLetter,
  normalizeDifficulty,
  normalizeQuestionRecord,
  normalizeType,
  parseOptionsList,
} from "../utils/db.js";

/**
 * Word 中的图片、文本框、OMML 复杂对象等无法可靠还原为 LaTeX 时，
 * 保留可见占位符，由教师在预览页人工补录（或填写公式图片地址）。
 */
export const OBJECT_PLACEHOLDER = "[[图/公式对象：请人工核对或补录]]";

const MAX_DOCX_BYTES = 8 * 1024 * 1024;
const MAX_XML_BYTES = 6 * 1024 * 1024;

const xmlParser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
  trimValues: false,
  parseTagValue: false,
  parseAttributeValue: false,
  processEntities: true,
  htmlEntities: true,
});

function nodeTag(node) {
  if (!node || typeof node !== "object") return null;
  return Object.keys(node).find((key) => key !== ":@" && key !== "#text") || null;
}

function localName(tag) {
  if (!tag) return "";
  return tag.includes(":") ? tag.slice(tag.lastIndexOf(":") + 1) : tag;
}

function nodeChildren(node) {
  const tag = nodeTag(node);
  if (!tag) return [];
  const value = node[tag];
  return Array.isArray(value) ? value : [];
}

function nodeText(node) {
  if (!node || typeof node !== "object") return "";
  if (Object.prototype.hasOwnProperty.call(node, "#text")) {
    const value = node["#text"];
    return Array.isArray(value) ? value.map(String).join("") : String(value ?? "");
  }
  // preserveOrder 中，w:t / m:t 的文本位于其子节点 {"#text":"..."} 里。
  let output = "";
  for (const child of nodeChildren(node)) output += nodeText(child);
  return output;
}

function findFirst(nodes, tag) {
  for (const node of nodes) {
    if (nodeTag(node) === tag) return node;
    const found = findFirst(nodeChildren(node), tag);
    if (found) return found;
  }
  return null;
}

function childByLocal(node, name) {
  return nodeChildren(node).find((child) => localName(nodeTag(child)) === name) || null;
}

function attrValue(node, name) {
  const attrs = node?.[":@"];
  if (!attrs) return undefined;
  if (attrs[`@_${name}`] !== undefined) return String(attrs[`@_${name}`]);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === `@_${name}` || key.endsWith(`:${name}`)) return String(value);
  }
  return undefined;
}

function propertyChar(node, propName, childName, fallback) {
  const prop = childByLocal(node, propName);
  if (!prop) return fallback;
  const child = childByLocal(prop, childName);
  if (!child) return fallback;
  return attrValue(child, "m:val") ?? attrValue(child, "val") ?? "";
}

const MATH_SYMBOLS = {
  "≤": "\\le ",
  "≥": "\\ge ",
  "≠": "\\ne ",
  "≈": "\\approx ",
  "≡": "\\equiv ",
  "∞": "\\infty ",
  "→": "\\to ",
  "←": "\\leftarrow ",
  "⇒": "\\Rightarrow ",
  "⇔": "\\Leftrightarrow ",
  "−": "-",
  "±": "\\pm ",
  "∓": "\\mp ",
  "×": "\\times ",
  "÷": "\\div ",
  "·": "\\cdot ",
  "⋅": "\\cdot ",
  "∑": "\\sum ",
  "∏": "\\prod ",
  "∫": "\\int ",
  "∬": "\\iint ",
  "∭": "\\iiint ",
  "∮": "\\oint ",
  "∂": "\\partial ",
  "∇": "\\nabla ",
  "∈": "\\in ",
  "∉": "\\notin ",
  "⊂": "\\subset ",
  "⊆": "\\subseteq ",
  "∪": "\\cup ",
  "∩": "\\cap ",
  "∅": "\\varnothing ",
  "∀": "\\forall ",
  "∃": "\\exists ",
  "√": "\\sqrt ",
  "∠": "\\angle ",
  "°": "^{\\circ}",
  "′": "'",
  "″": "''",
  "…": "\\dots ",
  "⋯": "\\cdots ",
  "α": "\\alpha ",
  "β": "\\beta ",
  "γ": "\\gamma ",
  "δ": "\\delta ",
  "ε": "\\varepsilon ",
  "ζ": "\\zeta ",
  "η": "\\eta ",
  "θ": "\\theta ",
  "λ": "\\lambda ",
  "μ": "\\mu ",
  "ξ": "\\xi ",
  "π": "\\pi ",
  "ρ": "\\rho ",
  "σ": "\\sigma ",
  "τ": "\\tau ",
  "φ": "\\varphi ",
  "χ": "\\chi ",
  "ψ": "\\psi ",
  "ω": "\\omega ",
  "Γ": "\\Gamma ",
  "Δ": "\\Delta ",
  "Θ": "\\Theta ",
  "Λ": "\\Lambda ",
  "Π": "\\Pi ",
  "Σ": "\\Sigma ",
  "Φ": "\\Phi ",
  "Ψ": "\\Psi ",
  "Ω": "\\Omega ",
};

const MATH_FUNCTIONS =
  /(?<![\\A-Za-z])(arcsin|arccos|arctan|arccot|sinh|cosh|tanh|sin|cos|tan|cot|sec|csc|ln|log|lim|max|min|exp|sup|inf|det|gcd)(?![A-Za-z])/g;

const CJK_PATTERN =
  /[\u2E80-\u303F\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/;

function escapeMathTextChar(char) {
  const map = {
    "\\": "\\textbackslash{}",
    "{": "\\{",
    "}": "\\}",
    "%": "\\%",
    "#": "\\#",
    "&": "\\&",
    "_": "\\_",
    $: "\\$",
    "~": "\\sim ",
    "^": "\\textasciicircum{}",
  };
  return map[char] ?? char;
}

function convertAsciiMath(segment) {
  let output = "";
  for (const char of segment) {
    if (MATH_SYMBOLS[char] !== undefined) output += MATH_SYMBOLS[char];
    else output += escapeMathTextChar(char);
  }
  return output.replace(MATH_FUNCTIONS, (name) => `\\${name} `);
}

function escapeTextSegment(segment) {
  let output = "";
  for (const char of segment) {
    if (char === "\\") output += "\\textbackslash{}";
    else if (char === "{") output += "\\{";
    else if (char === "}") output += "\\}";
    else if (char === "$") output += "\\$";
    else if (char === "%") output += "\\%";
    else if (char === "#") output += "\\#";
    else if (char === "&") output += "\\&";
    else if (char === "_") output += "\\_";
    else if (char === "^") output += "\\textasciicircum{}";
    else if (char === "~") output += "\\textasciitilde{}";
    else output += char;
  }
  return output;
}

/**
 * 将 OMML 的 m:t 文本转为安全的 KaTeX 片段。
 * 中文/全角字符用 \text{} 包裹，避免落入数学斜体或触发 KaTeX 不支持字符。
 */
function convertMathText(raw) {
  const text = String(raw ?? "")
    .replace(/\u00a0/g, " ")
    .replace(/[\u200b-\u200d\ufeff]/g, "");
  let output = "";
  let ascii = "";
  let cjk = "";
  const flushAscii = () => {
    if (ascii) {
      output += convertAsciiMath(ascii);
      ascii = "";
    }
  };
  const flushCjk = () => {
    if (cjk) {
      output += `\\text{${escapeTextSegment(cjk)}}`;
      cjk = "";
    }
  };
  for (const char of text) {
    if (CJK_PATTERN.test(char)) {
      flushAscii();
      cjk += char;
    } else {
      flushCjk();
      ascii += char;
    }
  }
  flushAscii();
  flushCjk();
  return output || "{}";
}

function collectMathText(node) {
  let text = "";
  for (const child of nodeChildren(node)) {
    const tag = nodeTag(child);
    if (!tag) continue;
    const local = localName(tag);
    if (local === "t") text += nodeText(child);
    else if (local !== "rPr" && local !== "ctrlPr") text += collectMathText(child);
  }
  return text;
}

function ommlKids(node) {
  return nodeChildren(node).map((child) => ommlToLatex(child));
}

function delimiterMark(char) {
  const map = {
    "{": "\\{",
    "}": "\\}",
    "⟨": "\\langle ",
    "⟩": "\\rangle ",
    "〈": "\\langle ",
    "〉": "\\rangle ",
    "⌈": "\\lceil ",
    "⌉": "\\rceil ",
    "⌊": "\\lfloor ",
    "⌋": "\\rfloor ",
    "‖": "\\|",
  };
  return map[char] ?? char;
}

const OMML_PROPERTY_NAMES = new Set([
  "rPr",
  "ctrlPr",
  "fPr",
  "sSupPr",
  "sSubPr",
  "sSubSupPr",
  "sPrePr",
  "radPr",
  "dPr",
  "naryPr",
  "funcPr",
  "limLowPr",
  "limUppPr",
  "accPr",
  "barPr",
  "groupChrPr",
  "borderBoxPr",
  "boxPr",
  "phantPr",
  "eqArrPr",
  "mPr",
  "mrPr",
]);

/**
 * 常见 OMML → LaTeX 转换。覆盖分数、上下标、根式、括号、求和/积分、
 * 函数、极限上下标、重音、上/下划线、矩阵、方程组等常见结构。
 */
function ommlToLatex(node) {
  if (!node || typeof node !== "object") return "";
  const tag = nodeTag(node);
  if (!tag) return convertMathText(nodeText(node));
  const local = localName(tag);

  if (local === "oMath" || local === "oMathPara") {
    return nodeChildren(node)
      .map((child) => ommlToLatex(child))
      .join("");
  }
  if (local === "r" || local === "t") return convertMathText(collectMathText(node));
  if (OMML_PROPERTY_NAMES.has(local)) return "";

  if (local === "f") {
    const num = childByLocal(node, "num");
    const den = childByLocal(node, "den");
    const type = propertyChar(node, "fPr", "type", "");
    const numerator = num ? ommlKids(num).join("") : "";
    const denominator = den ? ommlKids(den).join("") : "";
    if (type === "lin") return `${numerator}/${denominator}`;
    return `\\frac{${numerator}}{${denominator}}`;
  }
  if (local === "sSup" || local === "sSub" || local === "sSubSup" || local === "sPre") {
    const base = childByLocal(node, "e");
    const sub = childByLocal(node, "sub");
    const sup = childByLocal(node, "sup");
    const baseTex = base ? ommlKids(base).join("") : "";
    const subTex = sub ? ommlKids(sub).join("") : "";
    const supTex = sup ? ommlKids(sup).join("") : "";
    if (local === "sSup") return `{${baseTex}}^{${supTex}}`;
    if (local === "sSub") return `{${baseTex}}_{${subTex}}`;
    if (local === "sSubSup") return `{${baseTex}}_{${subTex}}^{${supTex}}`;
    return `{}_{${subTex}}^{${supTex}}{${baseTex}}`;
  }
  if (local === "rad") {
    const deg = childByLocal(node, "deg");
    const body = childByLocal(node, "e");
    const bodyTex = body ? ommlKids(body).join("") : "";
    const degTex = deg ? ommlKids(deg).join("") : "";
    return degTex ? `\\sqrt[${degTex}]{${bodyTex}}` : `\\sqrt{${bodyTex}}`;
  }
  if (local === "d") {
    const beginRaw = propertyChar(node, "dPr", "begChr", "(");
    const endRaw = propertyChar(node, "dPr", "endChr", ")");
    const sepRaw = propertyChar(node, "dPr", "sepChr", "|");
    const parts = nodeChildren(node)
      .filter((child) => localName(nodeTag(child)) === "e")
      .map((child) => ommlKids(child).join(""));
    const separator = sepRaw ? (sepRaw === "|" ? " \\middle| " : ` ${convertMathText(sepRaw)} `) : ", ";
    const inner = parts.join(separator);
    if (!beginRaw && !endRaw) return `{${inner}}`;
    const left = beginRaw ? delimiterMark(beginRaw) : ".";
    const right = endRaw ? delimiterMark(endRaw) : ".";
    return `\\left${left} ${inner} \\right${right}`;
  }
  if (local === "nary") {
    const chr = propertyChar(node, "naryPr", "chr", "∫");
    const opMap = {
      "∑": "\\sum",
      "∏": "\\prod",
      "∫": "\\int",
      "∬": "\\iint",
      "∭": "\\iiint",
      "∮": "\\oint",
      "⋃": "\\bigcup",
      "⋂": "\\bigcap",
    };
    const operator = opMap[chr] || convertMathText(chr).trim();
    const sub = childByLocal(node, "sub");
    const sup = childByLocal(node, "sup");
    const body = childByLocal(node, "e");
    const subTex = sub ? ommlKids(sub).join("") : "";
    const supTex = sup ? ommlKids(sup).join("") : "";
    const bodyTex = body ? ommlKids(body).join("") : "";
    const subHide = propertyChar(node, "naryPr", "subHide", "0");
    const supHide = propertyChar(node, "naryPr", "supHide", "0");
    return `${operator}${subHide === "1" ? "" : `_{${subTex}}`}${supHide === "1" ? "" : `^{${supTex}}`}{${bodyTex}}`;
  }
  if (local === "func") {
    const name = childByLocal(node, "fName");
    const body = childByLocal(node, "e");
    return `${name ? ommlKids(name).join("") : ""}{${body ? ommlKids(body).join("") : ""}}`;
  }
  if (local === "limLow" || local === "limUpp") {
    const base = childByLocal(node, "e");
    const limit = childByLocal(node, "lim");
    const baseTex = base ? ommlKids(base).join("") : "";
    const limitTex = limit ? ommlKids(limit).join("") : "";
    return local === "limLow" ? `{${baseTex}}_{${limitTex}}` : `\\overset{${limitTex}}{${baseTex}}`;
  }
  if (local === "acc") {
    const chr = propertyChar(node, "accPr", "chr", "\u0302");
    const body = childByLocal(node, "e");
    const accentMap = {
      "\u0302": "\\hat",
      "^": "\\hat",
      "\u0304": "\\bar",
      "\u0305": "\\bar",
      "\u0307": "\\dot",
      "\u0308": "\\ddot",
      "\u20d7": "\\vec",
      "→": "\\vec",
      "\u0303": "\\tilde",
      "~": "\\tilde",
    };
    const command = accentMap[chr] || "\\hat";
    return `${command}{${body ? ommlKids(body).join("") : ""}}`;
  }
  if (local === "bar") {
    const pos = propertyChar(node, "barPr", "pos", "top");
    const body = childByLocal(node, "e");
    return `${pos === "bot" ? "\\underline" : "\\overline"}{${body ? ommlKids(body).join("") : ""}}`;
  }
  if (local === "groupChr") {
    const pos = propertyChar(node, "groupChrPr", "pos", "bot");
    const body = childByLocal(node, "e");
    return `${pos === "top" ? "\\overbrace" : "\\underbrace"}{${body ? ommlKids(body).join("") : ""}}`;
  }
  if (local === "borderBox") {
    const body = childByLocal(node, "e");
    return `\\boxed{${body ? ommlKids(body).join("") : ""}}`;
  }
  if (local === "box" || local === "phant" || local === "e" || local === "num" || local === "den" ||
      local === "sub" || local === "sup" || local === "deg" || local === "lim" || local === "fName") {
    return nodeChildren(node).map((child) => ommlToLatex(child)).join("");
  }
  if (local === "eqArr") {
    const rows = nodeChildren(node)
      .filter((child) => localName(nodeTag(child)) === "e")
      .map((child) => ommlKids(child).join(""));
    return `\\begin{aligned}${rows.join(" \\\\ ")}\\end{aligned}`;
  }
  if (local === "m") {
    const rows = nodeChildren(node)
      .filter((child) => localName(nodeTag(child)) === "mr")
      .map((row) =>
        nodeChildren(row)
          .filter((child) => localName(nodeTag(child)) === "e")
          .map((cell) => ommlKids(cell).join(""))
          .join(" & "),
      );
    return `\\begin{matrix}${rows.join(" \\\\ ")}\\end{matrix}`;
  }
  if (local === "mr" || local === "oMathParaPr") {
    return local === "mr" ? nodeChildren(node).map((child) => ommlToLatex(child)).join(" & ") : "";
  }

  // 未知结构：继续展开子节点，尽量保留可见内容，不因单个节点失败。
  return nodeChildren(node).map((child) => ommlToLatex(child)).join("");
}

/**
 * 把 WordprocessingML 段落转换成“文本 + 内联 $...$”的形式。
 */
function paragraphToText(paragraph) {
  const pieces = [];
  let hasObject = false;
  let hasMath = false;

  const visit = (node) => {
    const tag = nodeTag(node);
    if (!tag) return;
    const local = localName(tag);

    if (tag === "w:t") {
      pieces.push(nodeText(node));
      return;
    }
    if (tag === "w:tab") {
      pieces.push(" ");
      return;
    }
    if (tag === "w:br" || tag === "w:cr") {
      pieces.push("\n");
      return;
    }
    if (tag === "w:noBreakHyphen") {
      pieces.push("-");
      return;
    }
    if (local === "oMathPara") {
      const formulas = nodeChildren(node)
        .filter((child) => localName(nodeTag(child)) === "oMath")
        .map((child) => ommlToLatex(child))
        .filter(Boolean);
      if (formulas.length) {
        pieces.push(`$$${formulas.join(" ")}$$`);
        hasMath = true;
      }
      return;
    }
    if (local === "oMath") {
      pieces.push(`$${ommlToLatex(node)}$`);
      hasMath = true;
      return;
    }
    if (tag === "w:drawing" || tag === "w:pict" || tag === "w:object" || tag === "mc:AlternateContent") {
      pieces.push(OBJECT_PLACEHOLDER);
      hasObject = true;
      return;
    }
    if (
      tag === "w:pPr" || tag === "w:rPr" || tag === "w:sectPr" || tag === "w:instrText" ||
      tag === "w:delText" || tag === "w:proofErr" || tag === "w:bookmarkStart" ||
      tag === "w:bookmarkEnd" || tag === "w:commentRangeStart" || tag === "w:commentRangeEnd"
    ) {
      return;
    }
    for (const child of nodeChildren(node)) visit(child);
  };

  for (const child of nodeChildren(paragraph)) visit(child);
  const text = pieces.join("").replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ").trim();
  return { text, hasObject, hasMath };
}

function collectParagraphs(nodes) {
  const result = [];
  const visit = (node) => {
    const tag = nodeTag(node);
    if (!tag) return;
    if (tag === "w:p") {
      result.push(node);
      return;
    }
    if (tag === "w:txbxContent" || tag === "mc:Fallback") return;
    for (const child of nodeChildren(node)) visit(child);
  };
  for (const node of nodes) visit(node);
  return result;
}

/* --------------------------- 文本规则拆题 --------------------------- */

const QUESTION_START = /^(?:第\s*)?(\d{1,3})\s*[.．、](?!\d)\s*(.*)$/;

const META_PATTERNS = [
  ["answer", /^(?:【\s*)?(?:参考)?(?:答案|正确答案|answer)(?:\s*】)?\s*[：:]\s*(.*)$/i],
  ["analysis", /^(?:【\s*)?(?:解析|分析|详解|解答过程|analysis)(?:\s*】)?\s*[：:]\s*(.*)$/i],
  ["knowledge", /^(?:【\s*)?(?:知识点|考点|所属知识点|knowledge(?:_point)?)(?:\s*】)?\s*[：:]\s*(.*)$/i],
  ["difficulty", /^(?:【\s*)?(?:难度|难度等级|difficulty)(?:\s*】)?\s*[：:]\s*(.*)$/i],
  ["type", /^(?:【\s*)?(?:题型|类型|type)(?:\s*】)?\s*[：:]\s*(.*)$/i],
];

const INLINE_META_MARKER =
  /(?:^|[\s；;])((?:参考)?(?:答案|正确答案)|(?:解析|分析|详解|解答过程)|(?:知识点|考点|所属知识点)|(?:难度|难度等级)|(?:题型|类型))\s*[：:]/g;

function matchMeta(line) {
  for (const [field, pattern] of META_PATTERNS) {
    const match = line.match(pattern);
    if (match) return { field, value: match[1].trim() };
  }
  return null;
}

/**
 * 允许 "答案：A  解析：..." 写在同一段；拆成多条逻辑行。
 */
function expandMetaSegments(line) {
  const markers = [...line.matchAll(INLINE_META_MARKER)];
  if (!markers.length) return [line];
  const boundaries = [0];
  for (const marker of markers) {
    const index = marker.index ?? 0;
    // 标记前可能有分隔空白，把它留给上一段。
    if (index > 0 && line.slice(0, index).trim()) boundaries.push(index);
  }
  if (boundaries.length === 1) return [line];
  boundaries.push(line.length);
  const segments = [];
  for (let i = 0; i < boundaries.length - 1; i += 1) {
    const part = line.slice(boundaries[i], boundaries[i + 1]).trim();
    if (part) segments.push(part);
  }
  return segments;
}

const INLINE_OPTION_MARKER = /(?:^|[\s；;])([A-Ha-h])\s*[.．、:：)）]\s*/g;

function extractInlineOptions(text) {
  const matches = [...text.matchAll(INLINE_OPTION_MARKER)];
  if (matches.length < 2 || matches[0][1].toUpperCase() !== "A") return null;
  const lead = text.slice(0, matches[0].index).trim();
  const options = [];
  for (let i = 0; i < matches.length; i += 1) {
    const start = matches[i].index + matches[i][0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index : text.length;
    const body = text.slice(start, end).trim();
    if (body) options.push({ label: matches[i][1].toUpperCase(), text: body });
  }
  return options.length >= 2 ? { lead, options } : null;
}

function createDraft(number) {
  return {
    number,
    stemParts: [],
    answerParts: [],
    analysisParts: [],
    options: [],
    knowledgeRaw: "",
    difficultyRaw: "",
    typeRaw: "",
    mode: "stem",
    hasObject: false,
    hasMath: false,
  };
}

function pushPart(target, value) {
  const text = String(value ?? "").trim();
  if (text) target.push(text);
}

function handleStemLine(draft, line) {
  const inlineOptions = extractInlineOptions(line);
  if (inlineOptions) {
    if (inlineOptions.lead) pushPart(draft.stemParts, inlineOptions.lead);
    draft.options.push(...inlineOptions.options);
    return;
  }
  const single = line.match(/^([A-Ha-h])\s*[.．、:：)）]\s*(.+)$/s);
  if (single) {
    draft.options.push({ label: single[1].toUpperCase(), text: single[2].trim() });
    return;
  }
  pushPart(draft.stemParts, line);
}

function appendMeta(draft, field, value) {
  const text = String(value ?? "").trim();
  if (field === "answer") pushPart(draft.answerParts, text);
  else if (field === "analysis") pushPart(draft.analysisParts, text);
  else if (field === "knowledge") draft.knowledgeRaw = [draft.knowledgeRaw, text].filter(Boolean).join(" ");
  else if (field === "difficulty") draft.difficultyRaw = [draft.difficultyRaw, text].filter(Boolean).join(" ");
  else if (field === "type") draft.typeRaw = [draft.typeRaw, text].filter(Boolean).join(" ");
  draft.mode = field;
}

function hasAnyMeta(draft) {
  return Boolean(
    draft.answerParts.length || draft.analysisParts.length || draft.knowledgeRaw || draft.difficultyRaw || draft.typeRaw,
  );
}

function cleanChoiceAnswer(value) {
  const direct = normalizeChoiceLetter(value);
  if (direct) return { answer: direct, extraLetters: 0 };
  const letters = [...String(value).toUpperCase().matchAll(/(?<![A-Z])([A-H])(?![A-Z])/g)].map((m) => m[1]);
  if (!letters.length) return { answer: value.trim(), extraLetters: 0 };
  return { answer: letters[0], extraLetters: Math.max(0, new Set(letters).size - 1) };
}

function finalizeDraft(draft) {
  const options = parseOptionsList(draft.options);
  let type = normalizeType(draft.typeRaw) || (options.length >= 2 ? "choice" : "blank");
  const stem = draft.stemParts.join("\n").trim();
  if (!stem) return { skipped: true, reason: `第 ${draft.number} 题缺少题干，已跳过` };

  const notes = [];
  let answer = draft.answerParts.join("\n").trim();
  const analysis = draft.analysisParts.join("\n").trim();
  const kpRaw = draft.knowledgeRaw.trim();
  const kp = canonicalKnowledgePoint(kpRaw);
  let difficulty = normalizeDifficulty(draft.difficultyRaw);

  if (!kp) {
    notes.push(kpRaw ? `未识别的知识点“${kpRaw}”，请在预览中从七类中选择` : "未识别到知识点，请在预览中选择");
  }
  if (!difficulty) {
    if (draft.difficultyRaw.trim()) notes.push(`未识别的难度“${draft.difficultyRaw.trim()}”，已暂设为“中等”`);
    else notes.push("未识别到难度，已暂设为“中等”");
    difficulty = "medium";
  }
  if (!answer) notes.push("未识别到答案，请补全");
  if (!analysis) notes.push("未识别到解析，请补全");

  if (type === "choice") {
    if (answer) {
      const cleaned = cleanChoiceAnswer(answer);
      answer = cleaned.answer;
      if (!normalizeChoiceLetter(answer)) notes.push("选择题答案未识别为 A–H 的选项字母，请检查");
      if (cleaned.extraLetters > 0) notes.push("答案中出现了多个选项字母，本应用按单选题处理，请核对");
    }
    if (options.length < 2) notes.push("选择题选项不足 2 个，请补全");
    if (answer && normalizeChoiceLetter(answer) && !options.some((item) => item.label === answer)) {
      notes.push("答案字母不在已有选项中，请核对");
    }
    if (draft.options.length > 0 && options.length === 0) notes.push("选项解析失败，请手工补录");
  } else {
    answer = answer.replace(/^\$+|\$+$/g, "").trim();
  }

  const hasPlaceholder =
    draft.hasObject ||
    stem.includes(OBJECT_PLACEHOLDER) ||
    options.some((item) => item.text.includes(OBJECT_PLACEHOLDER)) ||
    analysis.includes(OBJECT_PLACEHOLDER) ||
    answer.includes(OBJECT_PLACEHOLDER);
  if (hasPlaceholder) {
    notes.push("文档中的图片/公式对象已保留为占位符，请补录 LaTeX 或填写公式图片地址");
  }

  let question;
  try {
    question = normalizeQuestionRecord(
      {
        type,
        knowledge_point: kp,
        difficulty,
        stem_latex: stem,
        options: type === "choice" ? options : [],
        answer_latex: answer,
        analysis_latex: analysis,
        formula_image_url: "",
      },
      { strict: false, position: draft.number - 1 },
    );
  } catch (error) {
    return { skipped: true, reason: `第 ${draft.number} 题无法解析：${error.message}` };
  }

  return {
    skipped: false,
    question: {
      ...question,
      options_latex: JSON.stringify(question.options),
      published: 0,
      created_at: "",
      draft_notes: notes,
      source_number: draft.number,
    },
  };
}

export function parseQuestionsFromParagraphs(paragraphs) {
  const questions = [];
  const warnings = [];
  let current = null;
  let finalCount = 0;

  const skipCurrent = (reason) => {
    if (reason) warnings.push(reason);
    current = null;
  };
  const finalizeCurrent = () => {
    if (!current) return;
    const result = finalizeDraft(current);
    if (result.skipped) warnings.push(result.reason);
    else {
      questions.push(result.question);
      for (const note of result.question.draft_notes) {
        warnings.push(`第 ${result.question.source_number} 题：${note}`);
      }
    }
    finalCount += 1;
    current = null;
  };

  for (const paragraph of paragraphs) {
    if (!paragraph.text) continue;
    const segments = expandMetaSegments(paragraph.text);
    for (const segment of segments) {
      const line = segment.trim();
      if (!line) continue;

      const startMatch = line.match(QUESTION_START);
      if (startMatch) {
        const number = Number(startMatch[1]);
        const shouldStart =
          !current || number === current.number + 1 || (number > current.number && hasAnyMeta(current));
        if (shouldStart) {
          finalizeCurrent();
          current = createDraft(number);
          current.hasObject = paragraph.hasObject;
          current.hasMath = paragraph.hasMath;
          const rest = startMatch[2].trim();
          if (rest) handleStemLine(current, rest);
          continue;
        }
      }

      if (!current) continue;
      const meta = matchMeta(line);
      if (meta) {
        appendMeta(current, meta.field, meta.value);
        continue;
      }

      if (current.mode === "stem") handleStemLine(current, line);
      else if (current.mode === "answer") pushPart(current.answerParts, line);
      else if (current.mode === "analysis") pushPart(current.analysisParts, line);
      else appendMeta(current, current.mode, line);
    }
  }
  finalizeCurrent();

  return { questions, warnings, rawQuestionCount: finalCount };
}

/**
 * 校验并提取 word/document.xml 的段落文本（含 $...$ 公式）。
 */
export function extractParagraphsFromXml(xml) {
  if (typeof xml !== "string" || !xml.trim()) {
    throw new ApiError(400, "EMPTY_DOCUMENT", "文档内容为空。");
  }
  if (new TextEncoder().encode(xml).byteLength > MAX_XML_BYTES) {
    throw new ApiError(413, "DOCUMENT_TOO_LARGE", "Word 文档内容过大（解压后超过 6MB），请拆分后导入。");
  }
  const validation = XMLValidator.validate(xml);
  if (validation !== true) {
    throw new ApiError(400, "INVALID_DOCX_XML", "无法解析 Word 文档的 XML 结构，请确认文件未损坏。");
  }

  let tree;
  try {
    tree = xmlParser.parse(xml);
  } catch {
    throw new ApiError(400, "INVALID_DOCX_XML", "无法解析 Word 文档的 XML 结构，请确认文件未损坏。");
  }
  const body = findFirst(tree, "w:body");
  if (!body) {
    throw new ApiError(400, "INVALID_DOCX", "文档缺少正文（w:body），请确认上传的是 .docx 文件。");
  }
  return collectParagraphs(nodeChildren(body))
    .map(paragraphToText)
    .filter((paragraph) => paragraph.text);
}

/**
 * 解析 word/document.xml 文本。独立导出便于测试。
 */
export function parseDocumentXml(xml) {
  const paragraphs = extractParagraphsFromXml(xml);
  const parsed = parseQuestionsFromParagraphs(paragraphs);

  if (!parsed.questions.length) {
    throw new ApiError(
      422,
      "NO_QUESTIONS_FOUND",
      "未能从文档中识别出题目。请确认题号采用“1.”格式，并包含“答案：”“解析：”“知识点：”“难度：”等字段；也可以改用 JSON 导入。",
      { warnings: parsed.warnings.slice(0, 10) },
    );
  }

  return {
    questions: parsed.questions,
    warnings: parsed.warnings,
    stats: {
      paragraphs: paragraphs.length,
      raw_questions: parsed.rawQuestionCount,
      question_count: parsed.questions.length,
      skipped: parsed.rawQuestionCount - parsed.questions.length,
    },
  };
}

/**
 * 从浏览器上传的 .docx 二进制中取出 word/document.xml 并解析。
 */
export function parseDocxBuffer(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.byteLength < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new ApiError(400, "INVALID_DOCX", "文件不是有效的 .docx（ZIP）文档。");
  }

  let archive;
  try {
    archive = unzipSync(bytes, {
      filter: (file) => file.name === "word/document.xml",
    });
  } catch {
    throw new ApiError(400, "INVALID_DOCX", "无法解压该 Word 文档，请确认文件未损坏且未加密。");
  }
  const xmlBytes = archive["word/document.xml"];
  if (!xmlBytes) {
    throw new ApiError(400, "INVALID_DOCX", "文件中缺少 word/document.xml，请确认上传的是 .docx 文件。");
  }
  if (xmlBytes.byteLength > MAX_XML_BYTES) {
    throw new ApiError(413, "DOCUMENT_TOO_LARGE", "Word 文档正文过大（超过 6MB），请拆分后导入。");
  }
  const xml = new TextDecoder("utf-8").decode(xmlBytes);
  return parseDocumentXml(xml);
}

/**
 * POST /api/parse-docx
 * - multipart/form-data，字段名 file：上传 .docx
 * - application/json，{ documentXml: "..." }：供高级调试/测试直接提交 document.xml
 * 只解析并返回草稿，不写数据库；教师校对后再调用发布接口。
 */
export async function handleParseDocx(request, env) {
  const contentType = request.headers.get("content-type") || "";

  if (contentType.toLowerCase().includes("multipart/form-data")) {
    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > MAX_DOCX_BYTES + 1024 * 1024) {
      throw new ApiError(413, "DOCX_TOO_LARGE", "文件过大，请上传不超过 8MB 的 .docx 文件。");
    }
    let form;
    try {
      form = await request.formData();
    } catch {
      throw new ApiError(400, "INVALID_FORM_DATA", "无法读取上传的表单，请重试。");
    }
    const file = form.get("file");
    if (!file || typeof file.arrayBuffer !== "function") {
      throw new ApiError(400, "FILE_REQUIRED", "请选择要上传的 .docx 文件（表单字段名 file）。");
    }
    if (file.size > MAX_DOCX_BYTES) {
      throw new ApiError(413, "DOCX_TOO_LARGE", "文件过大，请上传不超过 8MB 的 .docx 文件。");
    }
    if (file.name && !/\.docx$/i.test(file.name)) {
      throw new ApiError(400, "UNSUPPORTED_FILE_TYPE", "仅支持 .docx 文件；旧的 .doc 格式请先另存为 .docx。");
    }
    const result = parseDocxBuffer(await file.arrayBuffer());
    return ok(result);
  }

  if (contentType.toLowerCase().includes("application/json")) {
    const body = await readJson(request, MAX_XML_BYTES + 200_000);
    if (typeof body?.documentXml !== "string") {
      throw new ApiError(400, "DOCUMENT_XML_REQUIRED", "JSON 请求需提供 documentXml 字段。");
    }
    return ok(parseDocumentXml(body.documentXml));
  }

  throw new ApiError(
    415,
    "UNSUPPORTED_MEDIA_TYPE",
    "请使用 multipart/form-data 上传 .docx 文件，或使用 application/json 提交 documentXml。",
  );
}
