import { ApiError, methodNotAllowed, ok, readJson } from "../utils/http.js";
import {
  asString,
  isAnswerCorrect,
  newId,
  nowIso,
  parseOptionsList,
  roundRate,
  safeJsonParse,
} from "../utils/db.js";

const MAX_QUESTIONS_PER_SESSION = 100;

function normalizeStudentId(raw) {
  const studentId = asString(raw, 80);
  if (!studentId) {
    throw new ApiError(400, "STUDENT_ID_REQUIRED", "请先填写姓名或学号（student_id）。");
  }
  if (studentId.length > 64 || /[\u0000-\u001f\u007f]/.test(studentId)) {
    throw new ApiError(400, "INVALID_STUDENT_ID", "student_id 需为 1–64 个可见字符。");
  }
  return studentId;
}

function normalizeAnswers(rawAnswers, questionIds) {
  if (!rawAnswers || typeof rawAnswers !== "object" || Array.isArray(rawAnswers)) {
    throw new ApiError(400, "INVALID_ANSWERS", "answers 需为以题目 ID 为键的对象。");
  }
  const answers = {};
  for (const id of questionIds) {
    const value = rawAnswers[id];
    if (typeof value === "string" || typeof value === "number") {
      answers[id] = String(value).trim().slice(0, 4000);
    } else if (Array.isArray(value)) {
      answers[id] = value.map((item) => String(item)).join(", ").slice(0, 4000);
    } else {
      answers[id] = "";
    }
  }
  return answers;
}

function buildKnowledgePointStats(results) {
  const temporary = {};
  for (const result of results) {
    const key = result.knowledge_point || "未分类";
    if (!temporary[key]) temporary[key] = { correct: 0, total: 0 };
    temporary[key].total += 1;
    if (result.correct) temporary[key].correct += 1;
  }
  const entries = Object.entries(temporary)
    .map(([knowledgePoint, stat]) => [
      knowledgePoint,
      {
        correct: stat.correct,
        total: stat.total,
        accuracy: roundRate(stat.correct / stat.total),
      },
    ])
    .sort((a, b) => b[1].accuracy - a[1].accuracy || a[0].localeCompare(b[0], "zh-Hans-CN"));
  return Object.fromEntries(entries);
}

function buildSessionPayload(row, index) {
  const questionIds = safeJsonParse(row.question_ids, []);
  const answers = safeJsonParse(row.answers, {});
  const perQuestionResult = safeJsonParse(row.per_question_result, []);
  const perKnowledgePoint = safeJsonParse(row.per_knowledge_point, {});
  const qids = Array.isArray(questionIds) ? questionIds : [];
  const results = Array.isArray(perQuestionResult) ? perQuestionResult : [];
  const correctCount = results.filter((item) => item && item.correct === true).length;
  const scoreRate = Number(row.score_rate) || 0;
  return {
    session_id: row.session_id,
    student_id: row.student_id,
    session_index: index,
    question_ids: qids,
    answers: answers && typeof answers === "object" ? answers : {},
    per_question_result: results,
    per_knowledge_point:
      perKnowledgePoint && typeof perKnowledgePoint === "object" && !Array.isArray(perKnowledgePoint)
        ? perKnowledgePoint
        : {},
    score: Number(row.score) || 0,
    score_rate: scoreRate,
    score_rate_percent: Math.round(scoreRate * 1000) / 10,
    duration_seconds: Number(row.duration_seconds) || 0,
    created_at: row.created_at,
    question_count: qids.length || results.length,
    correct_count: correctCount,
  };
}

function percent(value) {
  return Math.round((Number(value) || 0) * 1000) / 10;
}

function buildHistorySummary(allSessions) {
  const totalSessions = allSessions.length;
  const totals = allSessions.reduce(
    (acc, session) => {
      acc.questions += session.question_count;
      acc.correct += session.correct_count;
      acc.duration += session.duration_seconds;
      return acc;
    },
    { questions: 0, correct: 0, duration: 0 },
  );

  const kpOverall = {};
  for (const session of allSessions) {
    for (const [kp, stat] of Object.entries(session.per_knowledge_point)) {
      if (!stat || typeof stat !== "object") continue;
      if (!kpOverall[kp]) kpOverall[kp] = { correct: 0, total: 0, sessions_count: 0 };
      kpOverall[kp].correct += Number(stat.correct) || 0;
      kpOverall[kp].total += Number(stat.total) || 0;
      kpOverall[kp].sessions_count += 1;
    }
  }
  const knowledgePointSummary = Object.entries(kpOverall)
    .map(([knowledge_point, stat]) => ({
      knowledge_point,
      correct: stat.correct,
      total: stat.total,
      sessions_count: stat.sessions_count,
      accuracy: roundRate(stat.total ? stat.correct / stat.total : 0),
      accuracy_percent: percent(stat.total ? stat.correct / stat.total : 0),
    }))
    .sort((a, b) => b.accuracy - a.accuracy || a.knowledge_point.localeCompare(b.knowledge_point, "zh-Hans-CN"));

  const knowledgePointSeries = {};
  for (const session of allSessions) {
    for (const [kp, stat] of Object.entries(session.per_knowledge_point)) {
      if (!stat || typeof stat !== "object") continue;
      if (!knowledgePointSeries[kp]) knowledgePointSeries[kp] = [];
      const accuracy = Number(stat.accuracy) || 0;
      knowledgePointSeries[kp].push({
        session_id: session.session_id,
        session_index: session.session_index,
        created_at: session.created_at,
        correct: Number(stat.correct) || 0,
        total: Number(stat.total) || 0,
        accuracy,
        accuracy_percent: percent(accuracy),
      });
    }
  }

  // 趋势页展示最近至多 20 次（满足“至少 10 次”的可视化需要，同时避免曲线过密）。
  const trend = allSessions.slice(-20).map((session) => ({
    session_id: session.session_id,
    session_index: session.session_index,
    created_at: session.created_at,
    score: session.score,
    score_rate: session.score_rate,
    score_rate_percent: session.score_rate_percent,
    total_questions: session.question_count,
    correct_count: session.correct_count,
    duration_seconds: session.duration_seconds,
    label: `第 ${session.session_index} 次`,
  }));

  const latest = totalSessions ? allSessions[totalSessions - 1] : null;
  return {
    stats: {
      total_sessions: totalSessions,
      total_questions: totals.questions,
      total_correct: totals.correct,
      total_duration_seconds: totals.duration,
      average_score_rate: totalSessions
        ? roundRate(allSessions.reduce((sum, session) => sum + session.score_rate, 0) / totalSessions)
        : 0,
      average_score_rate_percent: totalSessions
        ? percent(allSessions.reduce((sum, session) => sum + session.score_rate, 0) / totalSessions)
        : 0,
      latest_score_rate: latest?.score_rate ?? 0,
      latest_score_rate_percent: latest?.score_rate_percent ?? 0,
      latest_session_id: latest?.session_id ?? null,
      latest_duration_seconds: latest?.duration_seconds ?? 0,
    },
    trend,
    knowledge_point_series: knowledgePointSeries,
    knowledge_point_summary: knowledgePointSummary,
  };
}

/**
 * GET /api/sessions?student_id=...
 * 可选 session_id 只返回该次成绩，但统计与趋势仍基于该学生全部 D1 记录。
 */
async function getSessions(request, env) {
  const url = new URL(request.url);
  const studentId = normalizeStudentId(url.searchParams.get("student_id"));
  const sessionIdFilter = asString(url.searchParams.get("session_id"), 100);

  const result = await env.DB
    .prepare("SELECT * FROM test_sessions WHERE student_id = ? ORDER BY created_at ASC, rowid ASC")
    .bind(studentId)
    .all();
  const allSessions = (result.results || []).map((row, i) => buildSessionPayload(row, i + 1));
  const summary = buildHistorySummary(allSessions);

  let sessions = [...allSessions].reverse();
  if (sessionIdFilter) {
    sessions = allSessions.filter((session) => session.session_id === sessionIdFilter);
    if (!sessions.length) {
      throw new ApiError(404, "SESSION_NOT_FOUND", "未找到该次自测记录，可能尚未提交成功或使用了不同的 student_id。");
    }
  }

  return ok({
    student_id: studentId,
    sessions,
    ...summary,
  });
}

/**
 * POST /api/sessions
 * 请求体：{ student_id, question_ids, answers, duration_seconds }
 * 判分完全在 Worker 完成：从 D1 读取题目和标准答案，不信任前端传来的正确性/分数。
 */
async function createSession(request, env) {
  const body = await readJson(request, 2_000_000);
  const studentId = normalizeStudentId(body?.student_id);
  if (!Array.isArray(body?.question_ids) || body.question_ids.length === 0) {
    throw new ApiError(400, "QUESTION_IDS_REQUIRED", "question_ids 不能为空。");
  }
  if (body.question_ids.length > MAX_QUESTIONS_PER_SESSION) {
    throw new ApiError(400, "TOO_MANY_QUESTIONS", `一次自测最多 ${MAX_QUESTIONS_PER_SESSION} 道题。`);
  }
  const questionIds = body.question_ids.map((id) => asString(id, 100));
  if (questionIds.some((id) => !id)) {
    throw new ApiError(400, "INVALID_QUESTION_ID", "question_ids 中包含无效的题目 ID。");
  }
  if (new Set(questionIds).size !== questionIds.length) {
    throw new ApiError(400, "DUPLICATE_QUESTION_ID", "同一道题不能在一次自测中重复出现。");
  }

  const marks = Array.from({ length: questionIds.length }, () => "?").join(", ");
  const result = await env.DB
    .prepare(`SELECT * FROM questions WHERE id IN (${marks}) AND published = 1`)
    .bind(...questionIds)
    .all();
  const byId = new Map((result.results || []).map((row) => [row.id, row]));
  const missing = questionIds.filter((id) => !byId.has(id));
  if (missing.length) {
    throw new ApiError(
      409,
      "QUESTION_NOT_AVAILABLE",
      "部分题目已下架或不存在，请返回自测设置重新选择题目。",
      { missing_count: missing.length },
    );
  }

  const answers = normalizeAnswers(body.answers, questionIds);
  const perQuestionResult = [];
  for (let i = 0; i < questionIds.length; i += 1) {
    const id = questionIds[i];
    const row = byId.get(id);
    const studentAnswer = answers[id] || "";
    const correct = isAnswerCorrect(
      { type: row.type, answer_latex: row.answer_latex },
      studentAnswer,
    );
    perQuestionResult.push({
      question_id: id,
      order: i + 1,
      type: row.type,
      knowledge_point: row.knowledge_point,
      difficulty: row.difficulty,
      stem_latex: row.stem_latex,
      options: parseOptionsList(row.options_latex),
      formula_image_url: row.formula_image_url || "",
      student_answer: studentAnswer,
      correct,
      correct_answer: row.answer_latex,
      analysis_latex: row.analysis_latex || "",
    });
  }

  const correctCount = perQuestionResult.filter((item) => item.correct).length;
  const perKnowledgePoint = buildKnowledgePointStats(perQuestionResult);
  const scoreRate = roundRate(correctCount / questionIds.length);
  let duration = Number(body?.duration_seconds);
  duration = Number.isFinite(duration) ? Math.max(0, Math.min(86400, Math.round(duration))) : 0;
  const sessionId = newId("ses");
  const createdAt = nowIso();

  await env.DB
    .prepare(
      `INSERT INTO test_sessions
        (session_id, student_id, question_ids, answers, per_question_result, per_knowledge_point, score, score_rate, duration_seconds, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      sessionId,
      studentId,
      JSON.stringify(questionIds),
      JSON.stringify(answers),
      JSON.stringify(perQuestionResult),
      JSON.stringify(perKnowledgePoint),
      correctCount,
      scoreRate,
      duration,
      createdAt,
    )
    .run();

  const savedRow = {
    session_id: sessionId,
    student_id: studentId,
    question_ids: JSON.stringify(questionIds),
    answers: JSON.stringify(answers),
    per_question_result: JSON.stringify(perQuestionResult),
    per_knowledge_point: JSON.stringify(perKnowledgePoint),
    score: correctCount,
    score_rate: scoreRate,
    duration_seconds: duration,
    created_at: createdAt,
  };
  return ok(
    {
      session: buildSessionPayload(savedRow, 0),
      message: "自测已提交并保存，成绩记录不会被后续自测覆盖。",
    },
    201,
  );
}

export async function handleSessions(request, env) {
  if (request.method === "GET") return getSessions(request, env);
  if (request.method === "POST") return createSession(request, env);
  throw methodNotAllowed(["GET", "POST"]);
}
