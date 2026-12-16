import { ApiError, methodNotAllowed, ok, readJson } from "../utils/http.js";
import { asString, newId, nowIso, roundRate, safeJsonParse } from "../utils/db.js";
import { generateReportWithLLM } from "../utils/llm.js";

function normalizeStudentId(raw) {
  const studentId = asString(raw, 80);
  if (!studentId) {
    throw new ApiError(400, "STUDENT_ID_REQUIRED", "请提供 student_id。");
  }
  if (studentId.length > 64 || /[\u0000-\u001f\u007f]/.test(studentId)) {
    throw new ApiError(400, "INVALID_STUDENT_ID", "student_id 需为 1–64 个可见字符。");
  }
  return studentId;
}

function reportRow(row) {
  return {
    id: row.id,
    session_id: row.session_id,
    student_id: row.student_id,
    content_md: row.content_md,
    model: row.model,
    created_at: row.created_at,
  };
}

function toPercent(ratio) {
  return Math.round((Number(ratio) || 0) * 1000) / 10;
}

function truncate(value, maxLength) {
  const text = String(value ?? "");
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

function buildKnowledgePointStatsForReport(results) {
  const stat = {};
  for (const result of results) {
    if (!result || typeof result !== "object") continue;
    const key = String(result.knowledge_point || "未分类");
    if (!stat[key]) stat[key] = { correct: 0, total: 0 };
    stat[key].total += 1;
    if (result.correct === true) stat[key].correct += 1;
  }
  return stat;
}

/**
 * 将 D1 行转换为送给 LLM 的 session_history。
 * 报告里的 score_rate、accuracy_percent 统一为百分制，便于模型直接比较 80%/50% 阈值。
 */
export function buildReportData(rows, currentSessionId) {
  const ordered = [...rows].sort((a, b) => {
    const byDate = String(a.created_at).localeCompare(String(b.created_at));
    if (byDate !== 0) return byDate;
    return String(a.session_id).localeCompare(String(b.session_id));
  });

  const aggregate = {};
  const history = ordered.map((row, index) => {
    const results = safeJsonParse(row.per_question_result, []);
    const safeResults = Array.isArray(results) ? results : [];
    const kpStats = buildKnowledgePointStatsForReport(safeResults);
    const perKnowledgePointEntries = Object.entries(kpStats)
      .map(([kp, stat]) => [
        kp,
        {
          correct: stat.correct,
          total: stat.total,
          accuracy_percent: toPercent(stat.total ? stat.correct / stat.total : 0),
          sample_sufficient: stat.total >= 2,
        },
      ])
      .sort((a, b) => b[1].accuracy_percent - a[1].accuracy_percent || a[0].localeCompare(b[0], "zh-Hans-CN"));
    const perKnowledgePoint = Object.fromEntries(perKnowledgePointEntries);

    for (const [kp, stat] of Object.entries(kpStats)) {
      if (!aggregate[kp]) aggregate[kp] = { correct: 0, total: 0, sessions: 0 };
      aggregate[kp].correct += stat.correct;
      aggregate[kp].total += stat.total;
      aggregate[kp].sessions += 1;
    }

    const wrongAll = safeResults.filter((item) => item && item.correct !== true);
    const maxWrong = 10;
    const wrongQuestions = wrongAll.slice(0, maxWrong).map((item) => ({
      question_id: item.question_id,
      order: item.order,
      type: item.type,
      knowledge_point: item.knowledge_point,
      difficulty: item.difficulty,
      stem_latex: truncate(item.stem_latex, 1500),
      options: Array.isArray(item.options)
        ? item.options.map((option) => ({
            label: option.label,
            text: truncate(option.text, 400),
          }))
        : [],
      student_answer: truncate(item.student_answer, 600),
      correct_answer: truncate(item.correct_answer, 600),
      analysis_latex: truncate(item.analysis_latex, 2000),
    }));

    const questionCount = Array.isArray(safeJsonParse(row.question_ids, []))
      ? safeJsonParse(row.question_ids, []).length
      : safeResults.length;
    return {
      session_id: row.session_id,
      sequence: index + 1,
      created_at: row.created_at,
      is_current: row.session_id === currentSessionId,
      score: Number(row.score) || 0,
      total_questions: questionCount || safeResults.length,
      score_rate: toPercent(row.score_rate),
      score_rate_ratio: Number(row.score_rate) || 0,
      duration_seconds: Number(row.duration_seconds) || 0,
      per_knowledge_point: perKnowledgePoint,
      wrong_questions: wrongQuestions,
      wrong_questions_total: wrongAll.length,
      wrong_questions_truncated: wrongAll.length > maxWrong,
    };
  });

  const knowledgePointSummary = Object.entries(aggregate)
    .map(([kp, stat]) => ({
      knowledge_point: kp,
      correct: stat.correct,
      total: stat.total,
      sessions_count: stat.sessions,
      accuracy_percent: toPercent(stat.total ? stat.correct / stat.total : 0),
      sample_sufficient: stat.total >= 2,
    }))
    .sort((a, b) => b.accuracy_percent - a.accuracy_percent || a.knowledge_point.localeCompare(b.knowledge_point, "zh-Hans-CN"));

  return {
    current_session_id: currentSessionId,
    history_window: "最近 20 次自测（含本次），按时间升序排列",
    unit_notes: {
      score_rate: "百分制 0–100",
      accuracy_percent: "百分制 0–100",
      total: "该知识点在本段历史中被作答的题目次数（样本量）",
      sample_sufficient: "total ≥ 2 时为 true；样本是否足够仍需结合数据整体判断",
    },
    session_history: history,
    knowledge_point_summary: knowledgePointSummary,
  };
}

async function fetchReportRow(env, sessionId) {
  return env.DB.prepare("SELECT * FROM reports WHERE session_id = ?").bind(sessionId).first();
}

async function getReport(request, env) {
  const url = new URL(request.url);
  const sessionId = asString(url.searchParams.get("session_id"), 120);
  if (!sessionId) throw new ApiError(400, "SESSION_ID_REQUIRED", "请提供 session_id。");
  const studentParam = url.searchParams.get("student_id");
  const row = await fetchReportRow(env, sessionId);
  if (!row) {
    throw new ApiError(404, "REPORT_NOT_FOUND", "该次自测尚未生成学习报告，请点击“查看学习报告”生成。");
  }
  if (studentParam !== null && asString(studentParam, 80) !== row.student_id) {
    throw new ApiError(403, "REPORT_FORBIDDEN", "该学习报告不属于当前 student_id。");
  }
  return ok({ report: reportRow(row), cached: true });
}

/**
 * POST /api/reports
 * 请求体：{ session_id, student_id, regenerate?: boolean }
 * 默认复用同一 session_id 的缓存；regenerate=true 时重新调用 LLM 并覆盖缓存。
 */
async function createReport(request, env) {
  const body = await readJson(request, 200_000);
  const sessionId = asString(body?.session_id, 120);
  const studentId = normalizeStudentId(body?.student_id);
  const regenerate = body?.regenerate === true;
  if (!sessionId) throw new ApiError(400, "SESSION_ID_REQUIRED", "请提供 session_id。");

  const session = await env.DB
    .prepare("SELECT * FROM test_sessions WHERE session_id = ?")
    .bind(sessionId)
    .first();
  if (!session) throw new ApiError(404, "SESSION_NOT_FOUND", "未找到该次自测记录，请先完成一次自测。");
  if (session.student_id !== studentId) {
    throw new ApiError(403, "SESSION_FORBIDDEN", "该成绩记录不属于当前 student_id，无法生成报告。");
  }

  const cached = await fetchReportRow(env, sessionId);
  if (cached && !regenerate) {
    return ok({ report: reportRow(cached), cached: true });
  }

  // 只取最近 20 次，含本次（本次一定是学生最新一次记录）。
  const historyResult = await env.DB
    .prepare(
      "SELECT * FROM test_sessions WHERE student_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 20",
    )
    .bind(studentId)
    .all();
  let historyRows = historyResult.results || [];
  if (!historyRows.some((row) => row.session_id === sessionId)) {
    historyRows = [session, ...historyRows].slice(0, 20);
  }
  const reportData = buildReportData(historyRows, sessionId);
  const generated = await generateReportWithLLM(env, reportData);
  const createdAt = nowIso();
  const id = newId("rep");

  await env.DB
    .prepare(
      `INSERT INTO reports (id, session_id, student_id, content_md, model, created_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(session_id) DO UPDATE SET
         student_id = excluded.student_id,
         content_md = excluded.content_md,
         model = excluded.model,
         created_at = excluded.created_at`,
    )
    .bind(id, sessionId, studentId, generated.content, generated.model, createdAt)
    .run();

  const saved = await fetchReportRow(env, sessionId);
  return ok({ report: reportRow(saved), cached: false }, 201);
}

export async function handleReports(request, env) {
  if (request.method === "GET") return getReport(request, env);
  if (request.method === "POST") return createReport(request, env);
  throw methodNotAllowed(["GET", "POST"]);
}
