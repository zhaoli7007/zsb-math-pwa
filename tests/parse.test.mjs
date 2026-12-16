import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  OBJECT_PLACEHOLDER,
  extractParagraphsFromXml,
  parseDocxBuffer,
  parseDocumentXml,
} from "../worker/routes/parse.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"';

const r = (text) => `<m:r><m:t>${text}</m:t></m:r>`;
const frac = (numerator, denominator) => `<m:f><m:num>${numerator}</m:num><m:den>${denominator}</m:den></m:f>`;
const sup = (base, power) => `<m:sSup><m:e>${base}</m:e><m:sup>${power}</m:sup></m:sSup>`;
const nary = (symbol, sub, power, body) =>
  `<m:nary><m:naryPr><m:chr m:val="${symbol}"/></m:naryPr><m:sub>${sub}</m:sub><m:sup>${power}</m:sup><m:e>${body}</m:e></m:nary>`;

function xmlDocument(paragraphs) {
  return `<w:document ${NS}><w:body>${paragraphs}</w:body></w:document>`;
}

function paragraph(inner) {
  return `<w:p>${inner}</w:p>`;
}

test("解析 Word 题号、答案、解析、知识点与难度，OMML 转 LaTeX", () => {
  const omml = `<m:oMath>${nary("∑", r("n=1"), r("∞"), frac(r("1"), sup(r("n"), r("2"))))}</m:oMath>`;
  const xml = xmlDocument(
    [
      paragraph(`<w:r><w:t>1. 求级数 </w:t></w:r>${omml}<w:r><w:t> 的和，结果为（ ）。</w:t></w:r>`),
      paragraph("<w:r><w:t>A. 1</w:t></w:r>"),
      paragraph("<w:r><w:t>B. 2</w:t></w:r>"),
      paragraph("<w:r><w:t>C. 3</w:t></w:r>"),
      paragraph("<w:r><w:t>答案：B　解析：由 p 级数结论可得。　知识点：无穷级数　难度：中等</w:t></w:r>"),
      paragraph("<w:r><w:t>2. 计算 </w:t></w:r><m:oMath><m:rad><m:radPr/><m:deg/><m:e>" + r("x") + "</m:e></m:rad></m:oMath>"),
      paragraph("<w:r><w:t>答案：</w:t></w:r><w:r><w:t>2</w:t></w:r>"),
      paragraph("<w:r><w:t>解析：平方后求导。</w:t></w:r>"),
      paragraph("<w:r><w:t>知识点：一元函数微分学</w:t></w:r>"),
    ].join(""),
  );

  const paragraphs = extractParagraphsFromXml(xml);
  assert.equal(paragraphs.length, 9);
  assert.ok(paragraphs[0].text.includes("$\\sum_{n=1}^{\\infty }"));
  assert.ok(paragraphs[0].text.includes("\\frac{1}{{n}^{2}}"));

  const result = parseDocumentXml(xml);
  assert.equal(result.questions.length, 2);
  const first = result.questions[0];
  assert.equal(first.type, "choice");
  assert.equal(first.answer_latex, "B");
  assert.equal(first.knowledge_point, "无穷级数");
  assert.equal(first.difficulty, "medium");
  assert.equal(first.options.length, 3);
  assert.match(first.analysis_latex, /p 级数结论/);
  assert.match(first.stem_latex, /\\sum_/);
  const second = result.questions[1];
  assert.equal(second.type, "blank");
  assert.equal(second.knowledge_point, "一元函数微分学");
  assert.match(second.stem_latex, /\$\\sqrt\{?x\}?\$/);
  assert.ok(result.warnings.some((warning) => warning.includes("未识别到难度")));
  assert.equal(second.difficulty, "medium");
});

test("行内选项与同一行的多个元数据字段能被拆开", () => {
  const xml = xmlDocument(
    [
      paragraph("<w:r><w:t>1. 下列哪个正确？ A. 甲 B. 乙 C. 丙 D. 丁</w:t></w:r>"),
      paragraph("<w:r><w:t>答案：C 解析：因为丙正确。 知识点：函数、极限与连续 难度：简单</w:t></w:r>"),
    ].join(""),
  );
  const question = parseDocumentXml(xml).questions[0];
  assert.equal(question.type, "choice");
  assert.deepEqual(
    question.options.map((option) => option.label),
    ["A", "B", "C", "D"],
  );
  assert.equal(question.answer_latex, "C");
  assert.equal(question.knowledge_point, "函数、极限与连续");
  assert.equal(question.difficulty, "easy");
});

test("图片/公式对象无法转换时保留占位符并给出校对提示", () => {
  const xml = xmlDocument(
    [
      paragraph("<w:r><w:t>1. 如图所示，求面积。</w:t></w:r><w:drawing><w:r><w:t>图</w:t></w:r></w:drawing>"),
      paragraph("<w:r><w:t>答案：2 解析：积分可得。 知识点：一元函数积分学 难度：中等</w:t></w:r>"),
    ].join(""),
  );
  const result = parseDocumentXml(xml);
  assert.ok(result.questions[0].stem_latex.includes(OBJECT_PLACEHOLDER));
  assert.ok(result.warnings.some((warning) => warning.includes("占位符")));
});

test("无法识别题目时返回清晰的 NO_QUESTIONS_FOUND 错误", () => {
  const xml = xmlDocument(paragraph("<w:r><w:t>这里只有一段普通文字。</w:t></w:r>"));
  assert.throws(
    () => parseDocumentXml(xml),
    (error) => error.status === 422 && error.code === "NO_QUESTIONS_FOUND",
  );
});

test("真实 .docx 样本（含 OMML）可解压并解析为 4 道题", () => {
  const bytes = readFileSync(join(root, "public", "samples", "sample-questions.docx"));
  const result = parseDocxBuffer(bytes);
  assert.equal(result.questions.length, 4);
  assert.deepEqual(
    result.questions.map((question) => question.type),
    ["choice", "choice", "blank", "solution"],
  );
  assert.ok(result.questions[0].stem_latex.includes("\\lim"));
  assert.ok(result.questions[2].stem_latex.includes("\\int"));
  assert.ok(result.questions[3].stem_latex.includes("\\int"));
  assert.equal(result.questions[2].answer_latex, "1");
});

test("非 ZIP 文件被拒绝", () => {
  assert.throws(
    () => parseDocxBuffer(new TextEncoder().encode("not a docx")),
    (error) => error.code === "INVALID_DOCX",
  );
});
