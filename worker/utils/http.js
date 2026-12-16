/**
 * API 的 JSON 响应、错误类型与请求解析工具。
 * 所有 /api/* 响应都禁止缓存，避免学生隐私数据被浏览器或中间层缓存。
 */

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};

export class ApiError extends Error {
  /**
   * @param {number} status HTTP 状态码
   * @param {string} code 机器可读错误码
   * @param {string} message 面向用户的中文信息
   * @param {unknown} [details] 可选诊断信息（不要包含密钥）
   */
  constructor(status, code, message, details) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...JSON_HEADERS, ...extraHeaders },
  });
}

export function ok(data, status = 200, extra = {}) {
  return jsonResponse({ ok: true, data, ...extra }, status);
}

export function fail(error) {
  const body = {
    ok: false,
    error: {
      code: error.code || "INTERNAL_ERROR",
      message: error.message || "服务器内部错误，请稍后重试。",
    },
  };
  if (error.details !== undefined) body.error.details = error.details;
  return jsonResponse(body, error.status || 500);
}

/**
 * 读取 JSON 请求体，并对过大的载荷做保护。
 */
export async function readJson(request, maxBytes = 1_000_000) {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "请使用 application/json 提交请求。");
  }

  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    throw new ApiError(413, "PAYLOAD_TOO_LARGE", "提交的数据过大，请精简后重试。");
  }

  if (!text.trim()) {
    throw new ApiError(400, "EMPTY_BODY", "请求内容不能为空。");
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(400, "INVALID_JSON", "请求内容不是有效的 JSON。");
  }
}

export function methodNotAllowed(allowed) {
  return new ApiError(405, "METHOD_NOT_ALLOWED", `该接口仅支持 ${allowed.join(" / ")} 方法。`);
}
