import { assertCourseAccess } from "./utils/auth.js";
import { ApiError, fail, jsonResponse, ok } from "./utils/http.js";
import { nowIso } from "./utils/db.js";
import {
  handleImportQuestions,
  handlePublishQuestions,
  handleQuestions,
  handleUnpublishQuestions,
} from "./routes/questions.js";
import { handleSessions } from "./routes/sessions.js";
import { handleReports } from "./routes/reports.js";
import { handleParseDocx } from "./routes/parse.js";

function normalizePath(pathname) {
  if (pathname.length > 1 && pathname.endsWith("/")) return pathname.slice(0, -1);
  return pathname;
}

async function routeApi(request, env, pathname) {
  if (pathname === "/api/health") {
    if (request.method !== "GET") throw new ApiError(405, "METHOD_NOT_ALLOWED", "健康检查仅支持 GET。");
    return ok({
      service: "zsb-math-pwa",
      status: "ok",
      time: nowIso(),
      llm_configured: Boolean(env.DEEPSEEK_API_KEY),
    });
  }

  // 关键边界：除健康检查外，所有 API 都必须携带正确的 X-Course-Code。
  assertCourseAccess(request, env);

  if (pathname === "/api/questions") return handleQuestions(request, env);
  if (pathname === "/api/questions/import") return handleImportQuestions(request, env);
  if (pathname === "/api/questions/publish") return handlePublishQuestions(request, env);
  if (pathname === "/api/questions/unpublish") return handleUnpublishQuestions(request, env);
  if (pathname === "/api/sessions") return handleSessions(request, env);
  if (pathname === "/api/reports") return handleReports(request, env);
  if (pathname === "/api/parse-docx") return handleParseDocx(request, env);

  throw new ApiError(404, "API_NOT_FOUND", "接口不存在，请检查请求地址。");
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const pathname = normalizePath(url.pathname);

    if (pathname === "/api" || pathname.startsWith("/api/")) {
      try {
        const response = await routeApi(request, env, pathname);
        // 兜底：即使某个处理器忘记设置，也不允许浏览器缓存 API 响应。
        const headers = new Headers(response.headers);
        if (!headers.has("cache-control")) headers.set("cache-control", "no-store");
        headers.set("x-content-type-options", "nosniff");
        return new Response(response.body, { status: response.status, headers });
      } catch (error) {
        if (error instanceof ApiError) return fail(error);
        console.error("Unhandled API error:", pathname, error?.stack || error?.message || error);
        return fail(new ApiError(500, "INTERNAL_ERROR", "服务器内部错误，请稍后重试。"));
      }
    }

    // wrangler.toml 已配置 run_worker_first=["/api/*"]；非 API 请求正常由静态资源层处理。
    // 这里保留 ASSETS 回退，便于本地或将来使用自定义路由时仍可工作。
    if (env.ASSETS?.fetch) {
      try {
        return await env.ASSETS.fetch(request);
      } catch (error) {
        console.error("ASSETS fetch failed:", error?.message || error);
      }
    }
    return jsonResponse(
      { ok: false, error: { code: "NOT_FOUND", message: "页面不存在。" } },
      404,
    );
  },
};
