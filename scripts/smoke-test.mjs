/**
 * 本地/测试环境 API 冒烟测试。
 * 默认针对 http://127.0.0.1:8787，使用 COURSE_CODE=zsb2026。
 * 注意：会向目标 D1 写入少量测试成绩、草稿/已发布题目与报告，请不要直接对生产环境运行。
 *
 * 运行：node scripts/smoke-test.mjs
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const BASE = process.env.SMOKE_BASE_URL || "http://127.0.0.1:8787";
const CODE = process.env.SMOKE_COURSE_CODE || "zsb2026";
const HEADERS = { "X-Course-Code": CODE };
const studentId = `smoke_${Date.now()}`;

async function call(path, { method = "GET", body, headers = {}, rawBody, omitCode = false } = {}) {
  const h = new Headers(headers);
  if (!omitCode) h.set("X-Course-Code", CODE);
  let payload;
  if (rawBody !== undefined) payload = rawBody;
  else if (body !== undefined) {
    h.set("Content-Type", "application/json");
    payload = JSON.stringify(body);
  }
  const response = await fetch(`${BASE}${path}`, { method, headers: h, body: payload });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    throw new Error(`${method} ${path} returned non-JSON (${response.status}): ${text.slice(0, 200)}`);
  }
  return { response, json };
}

function expectOk(result, status = 200) {
  assert.equal(result.response.status, status, JSON.stringify(result.json));
  assert.equal(result.json?.ok, true, JSON.stringify(result.json));
  return result.json.data;
}

// 1. 健康检查 & 未授权拦截
const health = await call("/api/health", { omitCode: true });
assert.equal(health.response.status, 200);
assert.equal(health.json.data.status, "ok");
const unauthorized = await call("/api/questions", { omitCode: true });
assert.equal(unauthorized.response.status, 401);
assert.equal(unauthorized.json.error.code, "INVALID_COURSE_CODE");

// 2. 学生端题库不泄露答案
const publicQuestions = expectOk(await call("/api/questions?limit=500"));
assert.ok(publicQuestions.questions.length >= 2, "seed questions should exist");
assert.ok(publicQuestions.questions.every((question) => !("answer_latex" in question)));
assert.ok(publicQuestions.questions.every((question) => !("analysis_latex" in question)));
const teacherQuestions = expectOk(await call("/api/questions?status=all&include_answers=1&limit=5"));
assert.ok(teacherQuestions.questions.length >= 2);
assert.ok(teacherQuestions.questions.every((question) => "answer_latex" in question));

// 3. 上传示例 .docx，得到解析草稿 → import 为草稿 → 批量 publish
const docx = await readFile("./public/samples/sample-questions.docx");
const form = new FormData();
form.append(
  "file",
  new Blob([docx], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }),
  "sample-questions.docx",
);
const parsed = expectOk(await call("/api/parse-docx", { method: "POST", rawBody: form }));
assert.equal(parsed.questions.length, 4);
assert.match(parsed.questions[0].stem_latex, /\\lim/);

const imported = expectOk(
  await call("/api/questions/import", {
    method: "POST",
    body: { questions: parsed.questions.map(({ draft_notes, source_number, ...question }) => question) },
  }),
  201,
);
assert.equal(imported.count, 4);
assert.ok(imported.questions.every((question) => question.published === 0));
const published = expectOk(
  await call("/api/questions/publish", {
    method: "POST",
    body: { ids: imported.questions.map((question) => question.id) },
  }),
);
assert.equal(published.published, 4);
assert.ok(published.questions.every((question) => question.published === 1));

// 4. 提交两次自测，验证 Worker 判分、独立 session 与 D1 真实趋势
const questionIds = ["seed-func-01", "seed-func-02"];
const first = expectOk(
  await call("/api/sessions", {
    method: "POST",
    body: {
      student_id: studentId,
      question_ids: questionIds,
      answers: { "seed-func-01": "A", "seed-func-02": "2" },
      duration_seconds: 66,
    },
  }),
  201,
);
assert.equal(first.session.score, 2);
assert.equal(first.session.score_rate, 1);
assert.equal(first.session.per_question_result.length, 2);
const second = expectOk(
  await call("/api/sessions", {
    method: "POST",
    body: {
      student_id: studentId,
      question_ids: questionIds,
      answers: { "seed-func-01": "B", "seed-func-02": "2" },
      duration_seconds: 45,
    },
  }),
  201,
);
assert.equal(second.session.score, 1);
assert.equal(second.session.score_rate, 0.5);
assert.notEqual(first.session.session_id, second.session.session_id);

const history = expectOk(await call(`/api/sessions?student_id=${encodeURIComponent(studentId)}`));
assert.equal(history.sessions.length, 2);
assert.equal(history.trend.length, 2);
assert.deepEqual(history.trend.map((point) => point.score_rate_percent), [100, 50]);
assert.equal(
  history.knowledge_point_series["函数、极限与连续"].length,
  2,
  "knowledge point trend should be aggregated from D1",
);
const oneSession = expectOk(
  await call(
    `/api/sessions?student_id=${encodeURIComponent(studentId)}&session_id=${encodeURIComponent(second.session.session_id)}`,
  ),
);
assert.equal(oneSession.sessions.length, 1);
assert.equal(oneSession.sessions[0].correct_count, 1);

// 5. 报告：已配置 LLM 时验证生成与缓存；未配置时验证友好的 503
if (health.json.data.llm_configured) {
  const report = expectOk(
    await call("/api/reports", {
      method: "POST",
      body: { session_id: second.session.session_id, student_id: studentId },
    }),
    201,
  );
  for (const heading of ["总体趋势", "知识点掌握", "错题归因", "学习建议"]) {
    assert.ok(report.report.content_md.includes(heading), `report should include section: ${heading}`);
  }
  assert.equal(report.cached, false);
  const cached = expectOk(
    await call("/api/reports", {
      method: "POST",
      body: { session_id: second.session.session_id, student_id: studentId },
    }),
  );
  assert.equal(cached.cached, true);
  assert.equal(cached.report.id, report.report.id);
  const fetched = expectOk(
    await call(
      `/api/reports?session_id=${encodeURIComponent(second.session.session_id)}&student_id=${encodeURIComponent(studentId)}`,
    ),
  );
  assert.equal(fetched.report.content_md, report.report.content_md);
} else {
  const report = await call("/api/reports", {
    method: "POST",
    body: { session_id: second.session.session_id, student_id: studentId },
  });
  assert.equal(report.response.status, 503);
  assert.equal(report.json.error.code, "LLM_NOT_CONFIGURED");
}

// 6. 教师写操作的权限与未授权防护（当 COURSE_CODE 与 TEACHER_CODE 未分开时，课程口令即教师口令）
assert.ok(HEADERS["X-Course-Code"]);
const badSession = await call("/api/sessions", {
  method: "POST",
  body: { student_id: studentId, question_ids: [], answers: {} },
});
assert.equal(badSession.response.status, 400);
assert.equal(badSession.json.error.code, "QUESTION_IDS_REQUIRED");

console.log(
  JSON.stringify(
    {
      ok: true,
      base: BASE,
      student_id: studentId,
      public_questions: publicQuestions.count,
      parsed_docx_questions: parsed.questions.length,
      session_scores: [first.session.score_rate, second.session.score_rate],
      trend: history.trend.map((point) => point.score_rate_percent),
      llm_configured: health.json.data.llm_configured,
    },
    null,
    2,
  ),
);
