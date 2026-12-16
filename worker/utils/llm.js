import { ApiError } from "./http.js";

/**
 * 学习报告 System Prompt（与课题需求逐字一致）。
 */
export const REPORT_SYSTEM_PROMPT = `你是一位专升本高等数学辅导专家，擅长基于测评数据做学情诊断。请根据提供的 \`session_history\` 生成一份面向学生的个性化学习报告。报告必须包含以下四个部分，且每个部分的内容必须从数据中推导，不得编造数据中不存在的信息：

① 总体趋势：描述最近若干次自测的得分率变化方向（上升/下降/波动/稳定），并指出变化最显著的转折点。
② 知识点掌握图谱：按 \`per_knowledge_point\` 的正确率排序，识别出：
- 优势知识点（正确率 ≥ 80% 且至少出现 2 次）；
- 薄弱知识点（正确率 ≤ 50% 且至少出现 2 次）；
- 待观察知识点（样本不足或正确率在 50%–80% 之间）。
③ 错题归因：从 \`wrong_questions\` 中选取 2–3 道代表性错题，每道题分析：
- 错误属于“概念不清 / 方法缺失 / 计算失误 / 审题偏差”中的哪一类；
- 指出该错题对应知识点的前置知识中，学生可能需要回顾的内容。
④ 可执行的学习建议：给出 3 条具体建议，每条必须包含：
- 针对哪个知识点；
- 具体做什么；
- 建议的优先级（高/中/低），优先级依据“薄弱程度 × 该知识点在考试中的常见分值占比”确定。

输出使用 Markdown 格式，语气鼓励、具体、不空洞。如果某个部分因数据不足无法给出有意义的结论，明确说明“当前数据不足以判断”，而不是强行生成。`;

const REQUIRED_SECTIONS = [
  { key: "总体趋势", pattern: /总体趋势/ },
  { key: "知识点掌握图谱", pattern: /知识点掌握/ },
  { key: "错题归因", pattern: /错题归因/ },
  { key: "可执行的学习建议", pattern: /学习建议/ },
];

function stripWrappingFence(markdown) {
  const trimmed = markdown.trim();
  const match = trimmed.match(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n```$/i);
  return match ? match[1].trim() : trimmed;
}

function missingSections(markdown) {
  return REQUIRED_SECTIONS.filter(({ pattern }) => !pattern.test(markdown)).map(({ key }) => key);
}

function buildUserMessage(reportData) {
  return [
    "请严格依据下面的 session_history 生成 Markdown 学习报告。",
    "注意：数据中的 score_rate 与正确率均为百分制（0–100）；total 是该知识点的作答次数（样本量）。",
    "只使用数据中能够推导出的结论；证据不足时明确写“当前数据不足以判断”。不要编造题目、分数或知识点。",
    "",
    "session_history：",
    "```json",
    JSON.stringify(reportData, null, 2),
    "```",
  ].join("\n");
}

async function callDeepSeekOnce(env, messages) {
  const apiKey = env.DEEPSEEK_API_KEY;
  if (!apiKey) {
    throw new ApiError(
      503,
      "LLM_NOT_CONFIGURED",
      "学习报告暂时无法生成：尚未配置 DEEPSEEK_API_KEY。请联系教师在 Cloudflare Secret 中完成设置后重试。",
    );
  }

  const baseUrl = String(env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(/\/+$/, "");
  const model = String(env.DEEPSEEK_MODEL || "deepseek-chat");
  let response;
  try {
    response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.3,
        max_tokens: 3200,
        stream: false,
      }),
      signal: AbortSignal.timeout(55000),
    });
  } catch (error) {
    console.error("DeepSeek request failed:", error?.name || "error");
    if (error?.name === "TimeoutError" || error?.name === "AbortError") {
      throw new ApiError(504, "LLM_TIMEOUT", "学习报告生成超时，请稍后重试。");
    }
    throw new ApiError(502, "LLM_UNAVAILABLE", "学习报告生成服务暂时不可用，请稍后重试。");
  }

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    console.error(`DeepSeek API returned ${response.status}: ${body.slice(0, 300)}`);
    if (response.status === 401 || response.status === 403) {
      throw new ApiError(
        502,
        "LLM_AUTH_FAILED",
        "学习报告服务鉴权失败。请教师检查 DEEPSEEK_API_KEY 是否有效并重新设置 Secret。",
      );
    }
    if (response.status === 429) {
      throw new ApiError(503, "LLM_RATE_LIMITED", "学习报告服务当前请求较多，请稍后再试。");
    }
    throw new ApiError(502, "LLM_REQUEST_FAILED", "学习报告生成失败，请稍后重试。");
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new ApiError(502, "LLM_BAD_RESPONSE", "学习报告服务返回了无法识别的内容，请稍后重试。");
  }

  const content = stripWrappingFence(String(payload?.choices?.[0]?.message?.content || ""));
  if (!content) {
    throw new ApiError(502, "LLM_EMPTY_RESPONSE", "学习报告服务没有返回有效内容，请稍后重试。");
  }
  return { content, model: payload?.model || model };
}

/**
 * 调用 DeepSeek OpenAI 兼容接口生成报告。
 * 如果模型漏掉规定的四个部分，会追加一次纠正请求；仍不完整则报错而不缓存坏报告。
 */
export async function generateReportWithLLM(env, reportData) {
  const messages = [
    { role: "system", content: REPORT_SYSTEM_PROMPT },
    { role: "user", content: buildUserMessage(reportData) },
  ];
  const first = await callDeepSeekOnce(env, messages);
  let missing = missingSections(first.content);
  let result = first;

  if (missing.length) {
    const repaired = await callDeepSeekOnce(env, [
      ...messages,
      { role: "assistant", content: first.content },
      {
        role: "user",
        content: `上一次输出缺少以下必需部分：${missing.join("、")}。请补全并重新输出一份完整的 Markdown 学习报告，仍然只能使用给定数据，四个部分标题必须清晰可见。`,
      },
    ]);
    result = repaired;
    missing = missingSections(result.content);
  }

  if (missing.length) {
    throw new ApiError(
      502,
      "LLM_INCOMPLETE_REPORT",
      `学习报告缺少必需部分（${missing.join("、")}），系统未保存本次结果，请重新生成。`,
    );
  }

  return {
    content: result.content.slice(0, 40000),
    model: result.model,
  };
}
