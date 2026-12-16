import {
  ApiError,
  methodNotAllowed,
  ok,
  readJson,
} from "../utils/http.js";
import { assertTeacherAccess, isTeacherRequest } from "../utils/auth.js";
import {
  DIFFICULTIES,
  KNOWLEDGE_POINTS,
  QUESTION_TYPES,
  canonicalKnowledgePoint,
  hydrateQuestionRow,
  newId,
  normalizeDifficulty,
  normalizeQuestionRecord,
  normalizeType,
  nowIso,
  sanitizeQuestionId,
  serializeOptions,
} from "../utils/db.js";

const MAX_BATCH = 200;
const QUESTION_COLUMNS =
  "id, type, knowledge_point, difficulty, stem_latex, options_latex, answer_latex, analysis_latex, formula_image_url, published, created_at";

const UPSERT_SQL = `
  INSERT INTO questions
    (id, type, knowledge_point, difficulty, stem_latex, options_latex, answer_latex, analysis_latex, formula_image_url, published, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET
    type = excluded.type,
    knowledge_point = excluded.knowledge_point,
    difficulty = excluded.difficulty,
    stem_latex = excluded.stem_latex,
    options_latex = excluded.options_latex,
    answer_latex = excluded.answer_latex,
    analysis_latex = excluded.analysis_latex,
    formula_image_url = excluded.formula_image_url,
    published = excluded.published
`;

function bindQuestion(statement, id, q, createdAt, published) {
  return statement.bind(
    id,
    q.type,
    q.knowledge_point,
    q.difficulty,
    q.stem_latex,
    serializeOptions(q.options),
    q.answer_latex,
    q.analysis_latex,
    q.formula_image_url || null,
    published,
    createdAt,
  );
}

function placeholders(count) {
  return Array.from({ length: count }, () => "?").join(", ");
}

async function loadQuestionsByIds(env, ids, { includeAnswers = true } = {}) {
  if (!ids.length) return [];
  const result = await env.DB
    .prepare(`SELECT ${QUESTION_COLUMNS} FROM questions WHERE id IN (${placeholders(ids.length)})`)
    .bind(...ids)
    .all();
  const byId = new Map((result.results || []).map((row) => [row.id, row]));
  return ids
    .map((id) => byId.get(id))
    .filter(Boolean)
    .map((row) => hydrateQuestionRow(row, { includeAnswers }));
}

/**
 * GET /api/questions
 * 学生：仅 published=1，且不返回答案/解析。
 * 教师：status=all|draft|published 且 include_answers=1，可读取全部字段。
 */
export async function handleQuestions(request, env) {
  if (request.method !== "GET") throw methodNotAllowed(["GET"]);
  const url = new URL(request.url);
  const status = (url.searchParams.get("status") || "published").toLowerCase();
  if (!["published", "draft", "all"].includes(status)) {
    throw new ApiError(400, "INVALID_STATUS", "status 仅支持 published / draft / all。");
  }
  const includeAnswers = url.searchParams.get("include_answers") === "1";
  if (status !== "published" || includeAnswers) assertTeacherAccess(request, env);

  const where = [];
  const bindings = [];
  if (status === "published") where.push("published = 1");
  else if (status === "draft") where.push("published = 0");

  const kpParam = url.searchParams.get("knowledge_point");
  if (kpParam) {
    const kp = canonicalKnowledgePoint(kpParam) || (KNOWLEDGE_POINTS.includes(kpParam) ? kpParam : "");
    if (!kp) throw new ApiError(400, "INVALID_KNOWLEDGE_POINT", "知识点不在规定范围内。");
    where.push("knowledge_point = ?");
    bindings.push(kp);
  }

  const typeParam = url.searchParams.get("type");
  if (typeParam) {
    const type = normalizeType(typeParam);
    if (!type || !QUESTION_TYPES.includes(type)) {
      throw new ApiError(400, "INVALID_TYPE", "题型不在规定范围内。");
    }
    where.push("type = ?");
    bindings.push(type);
  }

  const difficultyParam = url.searchParams.get("difficulty");
  if (difficultyParam) {
    const difficulty = normalizeDifficulty(difficultyParam);
    if (!difficulty || !DIFFICULTIES.includes(difficulty)) {
      throw new ApiError(400, "INVALID_DIFFICULTY", "难度不在规定范围内。");
    }
    where.push("difficulty = ?");
    bindings.push(difficulty);
  }

  const rawLimit = Number(url.searchParams.get("limit") || 200);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 500) : 200;
  const sql = `SELECT ${QUESTION_COLUMNS} FROM questions${
    where.length ? ` WHERE ${where.join(" AND ")}` : ""
  } ORDER BY created_at DESC, id ASC LIMIT ?`;
  const result = await env.DB
    .prepare(sql)
    .bind(...bindings, limit)
    .all();
  const allowAnswers = includeAnswers && isTeacherRequest(request, env);
  const questions = (result.results || []).map((row) =>
    hydrateQuestionRow(row, { includeAnswers: allowAnswers }),
  );
  return ok({ questions, count: questions.length, total: result.meta?.rows_read ?? questions.length });
}

/**
 * POST /api/questions/import
 * 接收 DOCX 解析结果或 JSON 草稿，逐题校验后先以 published=0 保存。
 * 每次导入都生成新 id，避免意外覆盖已发布题目。
 */
export async function handleImportQuestions(request, env) {
  if (request.method !== "POST") throw methodNotAllowed(["POST"]);
  assertTeacherAccess(request, env);
  const body = await readJson(request, 3_000_000);
  const items = Array.isArray(body) ? body : body?.questions;
  if (!Array.isArray(items) || items.length === 0) {
    throw new ApiError(400, "QUESTIONS_REQUIRED", "请提供至少一道待导入的题目（questions 数组）。");
  }
  if (items.length > MAX_BATCH) {
    throw new ApiError(400, "TOO_MANY_QUESTIONS", `一次最多导入 ${MAX_BATCH} 道题，请分批上传。`);
  }

  const createdAt = nowIso();
  const statements = [];
  const ids = [];
  for (let i = 0; i < items.length; i += 1) {
    const q = normalizeQuestionRecord(items[i], { strict: false, position: i });
    const id = newId("q");
    ids.push(id);
    statements.push(bindQuestion(env.DB.prepare(UPSERT_SQL), id, q, createdAt, 0));
  }
  await env.DB.batch(statements);
  const questions = await loadQuestionsByIds(env, ids, { includeAnswers: true });
  return ok({ questions, count: questions.length, imported: questions.length }, 201);
}

function normalizeForPublish(record, position) {
  return normalizeQuestionRecord(record, { strict: true, position });
}

/**
 * POST /api/questions/publish
 * 两种用法：
 *   { questions: [完整的校对后题目] } → 校验、写入并发布（新增或更新）
 *   { ids: ["q_..."] }                → 校验已存草稿后发布
 */
export async function handlePublishQuestions(request, env) {
  if (request.method !== "POST") throw methodNotAllowed(["POST"]);
  assertTeacherAccess(request, env);
  const body = await readJson(request, 5_000_000);
  const createdAt = nowIso();
  let prepared = [];

  if (Array.isArray(body?.questions)) {
    const items = body.questions;
    if (!items.length) throw new ApiError(400, "QUESTIONS_REQUIRED", "请提供要发布的题目。");
    if (items.length > MAX_BATCH) {
      throw new ApiError(400, "TOO_MANY_QUESTIONS", `一次最多发布 ${MAX_BATCH} 道题。`);
    }
    const seen = new Set();
    for (let i = 0; i < items.length; i += 1) {
      const q = normalizeForPublish(items[i], i);
      let id = sanitizeQuestionId(items[i]?.id) || newId("q");
      if (seen.has(id)) {
        if (sanitizeQuestionId(items[i]?.id)) {
          throw new ApiError(400, "DUPLICATE_QUESTION_ID", `第 ${i + 1} 题使用了重复的题目 ID，请刷新页面后重试。`);
        }
        id = newId("q");
      }
      seen.add(id);
      prepared.push({ id, q, createdAt });
    }
  } else if (Array.isArray(body?.ids)) {
    const ids = [...new Set(body.ids.map((id) => sanitizeQuestionId(id)).filter(Boolean))];
    if (!ids.length) throw new ApiError(400, "IDS_REQUIRED", "请提供要发布的题目 ID。");
    if (ids.length > MAX_BATCH) {
      throw new ApiError(400, "TOO_MANY_QUESTIONS", `一次最多发布 ${MAX_BATCH} 道题。`);
    }
    const result = await env.DB
      .prepare(`SELECT ${QUESTION_COLUMNS} FROM questions WHERE id IN (${placeholders(ids.length)})`)
      .bind(...ids)
      .all();
    const byId = new Map((result.results || []).map((row) => [row.id, row]));
    for (let i = 0; i < ids.length; i += 1) {
      const row = byId.get(ids[i]);
      if (!row) throw new ApiError(404, "QUESTION_NOT_FOUND", "部分题目已不存在，请刷新题库后重试。");
      const q = normalizeForPublish(row, i);
      prepared.push({ id: row.id, q, createdAt: row.created_at || createdAt });
    }
  } else {
    throw new ApiError(400, "QUESTIONS_OR_IDS_REQUIRED", "请提供 questions 数组或 ids 数组。");
  }

  const statements = prepared.map(({ id, q, createdAt: created }) =>
    bindQuestion(env.DB.prepare(UPSERT_SQL), id, q, created, 1),
  );
  await env.DB.batch(statements);
  const questions = await loadQuestionsByIds(
    env,
    prepared.map((item) => item.id),
    { includeAnswers: true },
  );
  return ok({ questions, count: questions.length, published: questions.length });
}

/**
 * POST /api/questions/unpublish
 * 将已发布题目下架回草稿，不删除作答历史与报告。
 */
export async function handleUnpublishQuestions(request, env) {
  if (request.method !== "POST") throw methodNotAllowed(["POST"]);
  assertTeacherAccess(request, env);
  const body = await readJson(request, 100_000);
  const rawIds = Array.isArray(body?.ids) ? body.ids : [body?.id];
  const ids = [...new Set(rawIds.map((id) => sanitizeQuestionId(id)).filter(Boolean))];
  if (!ids.length) throw new ApiError(400, "ID_REQUIRED", "请提供要下架的题目 ID。");

  const statements = ids.map((id) =>
    env.DB.prepare("UPDATE questions SET published = 0 WHERE id = ?").bind(id),
  );
  const results = await env.DB.batch(statements);
  const changed = results.reduce((sum, item) => sum + Number(item.meta?.changes || 0), 0);
  if (!changed) throw new ApiError(404, "QUESTION_NOT_FOUND", "未找到要下架的题目，可能已被移除。");
  return ok({ unpublished: changed, ids });
}
