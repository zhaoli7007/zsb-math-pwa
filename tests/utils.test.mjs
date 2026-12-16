import assert from "node:assert/strict";
import test from "node:test";
import {
  KNOWLEDGE_POINTS,
  canonicalKnowledgePoint,
  isAnswerCorrect,
  normalizeQuestionRecord,
  parseOptionsList,
  sanitizeQuestionId,
  tryEvaluateSimpleMath,
} from "../worker/utils/db.js";
import { ApiError } from "../worker/utils/http.js";

test("七类知识点全部可被识别，常见简称能映射到规范名称", () => {
  for (const kp of KNOWLEDGE_POINTS) assert.equal(canonicalKnowledgePoint(kp), kp);
  assert.equal(canonicalKnowledgePoint("极限与连续"), "函数、极限与连续");
  assert.equal(canonicalKnowledgePoint("常微分方程"), "常微分方程");
  assert.equal(canonicalKnowledgePoint("二重积分"), "多元函数微积分学");
  assert.equal(canonicalKnowledgePoint("幂级数"), "无穷级数");
  assert.equal(canonicalKnowledgePoint("空间解析几何"), "向量代数与空间解析几何");
  assert.equal(canonicalKnowledgePoint("不存在的知识点"), "");
});

test("options_latex 兼容对象数组、字符串数组、行内文本和 JSON 字符串", () => {
  assert.deepEqual(parseOptionsList([{ label: "A", text: "$x$" }, { label: "B", text: "$y$" }]), [
    { label: "A", text: "$x$" },
    { label: "B", text: "$y$" },
  ]);
  assert.deepEqual(parseOptionsList(["A. 第一项", "B. 第二项"]), [
    { label: "A", text: "第一项" },
    { label: "B", text: "第二项" },
  ]);
  assert.deepEqual(parseOptionsList("A. 1 B. 2 C. 3"), [
    { label: "A", text: "1" },
    { label: "B", text: "2" },
    { label: "C", text: "3" },
  ]);
  assert.deepEqual(parseOptionsList('[{"label":"A","text":"1"},{"label":"B","text":"2"}]'), [
    { label: "A", text: "1" },
    { label: "B", text: "2" },
  ]);
  assert.deepEqual(parseOptionsList(""), []);
});

test("草稿规范化：题型与难度支持常见中文写法，知识点输出规范名称", () => {
  const draft = normalizeQuestionRecord(
    {
      type: "选择题",
      knowledge_point: "极限与连续",
      difficulty: "简单",
      stem_latex: "题干",
      options: ["A. 1", "B. 2"],
      answer_latex: "a",
      analysis_latex: "解析",
    },
    { strict: true },
  );
  assert.equal(draft.type, "choice");
  assert.equal(draft.knowledge_point, "函数、极限与连续");
  assert.equal(draft.difficulty, "easy");
  assert.equal(draft.answer_latex, "A");
  assert.equal(draft.options.length, 2);
});

test("发布校验拒绝缺少解析、答案无对应选项的题目", () => {
  assert.throws(
    () =>
      normalizeQuestionRecord(
        {
          type: "choice",
          knowledge_point: "函数、极限与连续",
          difficulty: "easy",
          stem_latex: "题干",
          options: ["A. 1", "B. 2"],
          answer_latex: "C",
          analysis_latex: "解析",
        },
        { strict: true },
      ),
    (error) => error instanceof ApiError && error.code === "INVALID_QUESTION",
  );
  assert.throws(
    () =>
      normalizeQuestionRecord(
        {
          type: "blank",
          knowledge_point: "函数、极限与连续",
          difficulty: "easy",
          stem_latex: "题干",
          answer_latex: "1",
          analysis_latex: "",
        },
        { strict: true },
      ),
    /解析不能为空/,
  );
});

test("选项题判分忽略大小写，且不会把未作答判对", () => {
  const question = { type: "choice", answer_latex: "A" };
  assert.equal(isAnswerCorrect(question, "a"), true);
  assert.equal(isAnswerCorrect(question, "A."), true);
  assert.equal(isAnswerCorrect(question, "B"), false);
  assert.equal(isAnswerCorrect(question, ""), false);
});

test("填空/解答题支持多答案、字符串归一化与简单数值等价", () => {
  assert.equal(isAnswerCorrect({ type: "blank", answer_latex: "\\frac{1}{2}" }, "0.5"), true);
  assert.equal(isAnswerCorrect({ type: "blank", answer_latex: "e-1" }, " e - 1 "), true);
  assert.equal(isAnswerCorrect({ type: "blank", answer_latex: "2dx+4dy" }, "2dx + 4dy"), true);
  assert.equal(
    isAnswerCorrect(
      { type: "blank", answer_latex: "\\frac{e^{x}+e^{-x}}{2} || \\cosh x" },
      "\\cosh x",
    ),
    true,
  );
  assert.equal(isAnswerCorrect({ type: "blank", answer_latex: "1/2" }, "0.5"), true);
  assert.equal(isAnswerCorrect({ type: "blank", answer_latex: "1" }, "2"), false);
  assert.equal(isAnswerCorrect({ type: "blank", answer_latex: "\\frac{1}{2}" }, "\\frac{2}{3}"), false);
});

test("简单数学求值器不执行任意代码，遇到未知数返回 null", () => {
  assert.equal(tryEvaluateSimpleMath("\\frac{1}{2}"), 0.5);
  assert.ok(Math.abs(tryEvaluateSimpleMath("2^3 + sqrt(9)") - 11) < 1e-9);
  assert.ok(Math.abs(tryEvaluateSimpleMath("e-1") - (Math.E - 1)) < 1e-12);
  assert.equal(tryEvaluateSimpleMath("x+1"), null);
  assert.equal(tryEvaluateSimpleMath("process.exit()"), null);
  assert.equal(tryEvaluateSimpleMath("1/0"), null);
});

test("题目 ID 仅允许安全字符", () => {
  assert.equal(sanitizeQuestionId("q_abc-123"), "q_abc-123");
  assert.equal(sanitizeQuestionId("bad id; drop table"), "");
  assert.equal(sanitizeQuestionId("x"), "");
});
