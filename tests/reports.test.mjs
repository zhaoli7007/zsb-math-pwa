import assert from "node:assert/strict";
import test from "node:test";
import { buildReportData } from "../worker/routes/reports.js";
import { REPORT_SYSTEM_PROMPT } from "../worker/utils/llm.js";

test("报告 System Prompt 包含要求的四部分、阈值与表达要求", () => {
  for (const phrase of [
    "你是一位专升本高等数学辅导专家",
    "不得编造数据中不存在的信息",
    "① 总体趋势",
    "② 知识点掌握图谱",
    "③ 错题归因",
    "④ 可执行的学习建议",
    "正确率 ≥ 80% 且至少出现 2 次",
    "正确率 ≤ 50% 且至少出现 2 次",
    "样本不足或正确率在 50%–80% 之间",
    "概念不清 / 方法缺失 / 计算失误 / 审题偏差",
    "薄弱程度 × 该知识点在考试中的常见分值占比",
    "当前数据不足以判断",
    "输出使用 Markdown 格式",
  ]) {
    assert.ok(REPORT_SYSTEM_PROMPT.includes(phrase), `system prompt should contain: ${phrase}`);
  }
  assert.ok(REPORT_SYSTEM_PROMPT.includes("`session_history`"));
  assert.ok(REPORT_SYSTEM_PROMPT.includes("`per_knowledge_point`"));
  assert.ok(REPORT_SYSTEM_PROMPT.includes("`wrong_questions`"));
});

function sampleRow(overrides) {
  return {
    session_id: "ses_a",
    student_id: "student",
    question_ids: JSON.stringify(["q1", "q2"]),
    answers: JSON.stringify({}),
    per_question_result: "[]",
    per_knowledge_point: "{}",
    score: 1,
    score_rate: 0.5,
    duration_seconds: 100,
    created_at: "2026-12-16T10:00:00.000Z",
    ...overrides,
  };
}

test("buildReportData 将 D1 记录转换为百分制 session_history 并注入错题与知识点聚合", () => {
  const firstResults = [
    {
      question_id: "q1",
      order: 1,
      type: "choice",
      knowledge_point: "函数、极限与连续",
      difficulty: "easy",
      stem_latex: "题一",
      options: [{ label: "A", text: "1" }],
      student_answer: "B",
      correct_answer: "A",
      analysis_latex: "错因解析",
      correct: false,
    },
    {
      question_id: "q2",
      order: 2,
      type: "blank",
      knowledge_point: "无穷级数",
      difficulty: "medium",
      stem_latex: "题二",
      options: [],
      student_answer: "0",
      correct_answer: "1",
      analysis_latex: "第二题解析",
      correct: true,
    },
  ];
  const secondResults = [
    {
      question_id: "q1",
      order: 1,
      type: "choice",
      knowledge_point: "函数、极限与连续",
      difficulty: "easy",
      stem_latex: "题一",
      options: [{ label: "A", text: "1" }],
      student_answer: "A",
      correct_answer: "A",
      analysis_latex: "解析",
      correct: true,
    },
    {
      question_id: "q3",
      order: 2,
      type: "blank",
      knowledge_point: "函数、极限与连续",
      difficulty: "easy",
      stem_latex: "题三",
      options: [],
      student_answer: "1",
      correct_answer: "1",
      analysis_latex: "解析",
      correct: true,
    },
  ];
  const row1 = sampleRow({
    session_id: "ses_1",
    created_at: "2026-12-16T10:00:00.000Z",
    score: 1,
    score_rate: 0.5,
    per_question_result: JSON.stringify(firstResults),
    per_knowledge_point: JSON.stringify({
      无穷级数: { correct: 1, total: 1, accuracy: 1 },
      "函数、极限与连续": { correct: 0, total: 1, accuracy: 0 },
    }),
  });
  const row2 = sampleRow({
    session_id: "ses_2",
    created_at: "2026-12-17T10:00:00.000Z",
    score: 2,
    score_rate: 1,
    per_question_result: JSON.stringify(secondResults),
    per_knowledge_point: JSON.stringify({ "函数、极限与连续": { correct: 2, total: 2, accuracy: 1 } }),
  });

  // 故意打乱输入顺序，确认函数按 created_at 升序整理
  const data = buildReportData([row2, row1], "ses_2");
  assert.equal(data.session_history.length, 2);
  assert.equal(data.session_history[0].session_id, "ses_1");
  assert.equal(data.session_history[0].is_current, false);
  assert.equal(data.session_history[1].is_current, true);
  assert.equal(data.session_history[0].score_rate, 50);
  assert.equal(data.session_history[1].score_rate, 100);
  assert.equal(data.session_history[1].score, 2);
  assert.equal(data.session_history[0].wrong_questions.length, 1);
  assert.equal(data.session_history[0].wrong_questions[0].student_answer, "B");
  assert.equal(data.session_history[0].wrong_questions[0].analysis_latex, "错因解析");
  assert.equal(data.session_history[0].wrong_questions_total, 1);
  // 每次自测内的知识点按正确率降序排列
  assert.deepEqual(Object.keys(data.session_history[0].per_knowledge_point), [
    "无穷级数",
    "函数、极限与连续",
  ]);
  assert.equal(data.session_history[0].per_knowledge_point["无穷级数"].accuracy_percent, 100);
  const merged = data.knowledge_point_summary.find((item) => item.knowledge_point === "函数、极限与连续");
  assert.equal(merged.correct, 2);
  assert.equal(merged.total, 3);
  assert.equal(merged.accuracy_percent, 66.7);
  assert.equal(merged.sessions_count, 2);
  assert.equal(data.knowledge_point_summary[0].knowledge_point, "无穷级数");
  assert.match(data.unit_notes.score_rate, /百分制/);
});

test("超长题干与解析在报告输入中被截断，避免超出模型上下文", () => {
  const long = "长".repeat(5000);
  const row = sampleRow({
    per_question_result: JSON.stringify([
      {
        question_id: "q",
        knowledge_point: "函数、极限与连续",
        type: "blank",
        stem_latex: long,
        analysis_latex: long,
        student_answer: "a",
        correct_answer: "b",
        correct: false,
      },
    ]),
    score_rate: 0,
  });
  const data = buildReportData([row], "ses_a");
  const wrong = data.session_history[0].wrong_questions[0];
  assert.ok(wrong.stem_latex.length <= 1500);
  assert.ok(wrong.analysis_latex.length <= 2000);
});
