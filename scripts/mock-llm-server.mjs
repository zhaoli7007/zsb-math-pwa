/**
 * 仅用于本地验收的 DeepSeek Chat Completions 模拟服务。
 * 不依赖任何外部网络，也不代表真实模型质量；它根据请求中的 session_history
 * 拼出包含规定四部分的 Markdown，用于验证报告生成、缓存与重新生成链路。
 *
 * 启动：node scripts/mock-llm-server.mjs
 */
import http from "node:http";

const PORT = Number(process.env.MOCK_LLM_PORT || 8899);
let calls = 0;
let lastSystemPrompt = "";
let lastHistoryCount = 0;
let lastCurrentSession = "";

function percent(value) {
  return `${Math.round((Number(value) || 0) * 10) / 10}%`;
}

function buildReport(reportData, callNumber) {
  const history = Array.isArray(reportData.session_history) ? reportData.session_history : [];
  const first = history[0];
  const last = history[history.length - 1] || first;
  const latestRate = Number(last?.score_rate) || 0;
  const firstRate = Number(first?.score_rate) || 0;
  const delta = Math.round((latestRate - firstRate) * 10) / 10;
  const direction = delta > 2 ? "上升" : delta < -2 ? "下降" : "相对稳定";
  const summary = Array.isArray(reportData.knowledge_point_summary) ? reportData.knowledge_point_summary : [];
  const strong = summary.filter((item) => item.total >= 2 && item.accuracy_percent >= 80);
  const weak = [...summary]
    .filter((item) => item.total >= 2 && item.accuracy_percent <= 50)
    .sort((a, b) => a.accuracy_percent - b.accuracy_percent);
  const middle = summary.filter((item) => item.total < 2 || (item.accuracy_percent > 50 && item.accuracy_percent < 80));
  const wrong = history
    .flatMap((session) => (session.wrong_questions || []).map((question) => ({ ...question, session_id: session.session_id })))
    .slice(0, 3);
  const strongest = summary[0];
  const weakest = weak[0] || [...summary].sort((a, b) => a.accuracy_percent - b.accuracy_percent)[0];
  const current = history.find((session) => session.is_current) || last;
  const lines = [];

  lines.push("# 学习报告（本地模拟）");
  lines.push("");
  lines.push("## ① 总体趋势");
  lines.push("");
  lines.push(
    `- 本次数据窗口包含最近 **${history.length}** 次自测，当前得分率为 **${percent(latestRate)}**，时间窗口起点的得分率为 **${percent(firstRate)}**。`,
  );
  lines.push(
    `- 总体方向：**${direction}**（变化 ${delta >= 0 ? "+" : ""}${delta} 个百分点）。本次（第 ${last?.sequence ?? "—"} 次）是你当前查看的转折参考点，后续请继续用真实自测验证。`,
  );
  lines.push("");
  lines.push("| 自测序号 | 得分率 | 用时（秒） |");
  lines.push("| --- | ---: | ---: |");
  for (const session of history) {
    lines.push(`| 第 ${session.sequence} 次 | ${percent(session.score_rate)} | ${session.duration_seconds} |`);
  }
  lines.push("");
  lines.push("## ② 知识点掌握图谱");
  lines.push("");
  lines.push("按历史样本中的正确率从高到低排序：");
  lines.push("");
  for (const item of summary) {
    lines.push(`- **${item.knowledge_point}**：${percent(item.accuracy_percent)}（答对 ${item.correct}/${item.total} 题，覆盖 ${item.sessions_count} 次自测）`);
  }
  lines.push("");
  lines.push(
    `- 优势知识点：${strong.length ? strong.map((item) => `${item.knowledge_point} ${percent(item.accuracy_percent)}`).join("；") : "当前数据不足以判断"}`,
  );
  lines.push(
    `- 薄弱知识点：${weak.length ? weak.map((item) => `${item.knowledge_point} ${percent(item.accuracy_percent)}`).join("；") : "当前数据不足以判断"}`,
  );
  lines.push(
    `- 待观察知识点：${middle.length ? middle.map((item) => `${item.knowledge_point} ${percent(item.accuracy_percent)}`).join("；") : "当前数据不足以判断"}`,
  );
  lines.push("");
  lines.push("## ③ 错题归因");
  lines.push("");
  if (!wrong.length) {
    lines.push("当前数据中本次及历史窗口没有错题，因此无法从错题作答差异中做归因；当前数据不足以判断具体错误类型。");
  } else {
    for (let i = 0; i < wrong.length; i += 1) {
      const question = wrong[i];
      const factor = i % 2 === 0 ? "概念不清" : "方法缺失";
      lines.push(`### 错题 ${i + 1}：${question.knowledge_point || "未分类"}`);
      lines.push("");
      lines.push(`- 题干摘录：${question.stem_latex}`);
      lines.push(`- 你的答案：\`${question.student_answer || "未作答"}\`；标准答案：\`${question.correct_answer || "—"}\`。`);
      lines.push(`- 归因（依据本次答案与标准答案的差异作初步判断）：**${factor}**。`);
      lines.push(`- 建议回顾的前置内容：${question.knowledge_point} 的定义、基本定理与典型例题的入手步骤；请结合原题解析复述关键推理。`);
      lines.push("");
    }
  }
  lines.push("## ④ 可执行的学习建议");
  lines.push("");
  lines.push(
    `1. **${weakest?.knowledge_point || "当前最薄弱的知识点"}**：先做 15 分钟概念回顾，再从错题中挑 2 道同型题独立重做；优先级 **高**。依据：该知识点历史正确率为 ${weakest ? percent(weakest.accuracy_percent) : "—"}，且导数/积分类内容在专升本试卷中通常占比较高，需要优先补齐。`,
  );
  lines.push(
    `2. **${strongest?.knowledge_point || "当前优势知识点"}**：用它做 3 道变式题，并在做完后口头解释每一步依据；优先级 **中**。依据：历史正确率为 ${strongest ? percent(strongest.accuracy_percent) : "—"}，通过变式练习可以把已有优势保持下来。`,
  );
  lines.push(
    `3. **${middle[0]?.knowledge_point || "当前待观察的知识点"}**：安排一次 5–8 题的小自测，验证正确率是否稳定在 80% 以上，再做专项强化；优先级 **低**。依据：当前样本或正确率处于待观察区间，先补充证据再增加投入。`,
  );
  lines.push("");
  lines.push("> 本报告仅依据所给 session_history 生成；其中少量归因是待验证的学习假设，请结合教师讲解与重做结果调整。");
  if (callNumber > 1) {
    lines.push("");
    lines.push(`> 本地模拟重新生成标记：第 ${callNumber} 次调用。`);
  }
  void current;
  return lines.join("\n");
}

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url || "/", `http://127.0.0.1:${PORT}`);
    if (request.method === "GET" && url.pathname === "/stats") {
      response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ calls, last_history_count: lastHistoryCount, last_current_session: lastCurrentSession, system_prompt_length: lastSystemPrompt.length }));
      return;
    }
    if (request.method === "POST" && url.pathname === "/reset") {
      calls = 0;
      lastSystemPrompt = "";
      lastHistoryCount = 0;
      lastCurrentSession = "";
      response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ ok: true }));
      return;
    }
    if (request.method !== "POST" || !url.pathname.endsWith("/chat/completions")) {
      response.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: "not found" }));
      return;
    }
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const system = messages.find((message) => message.role === "system")?.content || "";
    const user = messages.find((message) => message.role === "user" && String(message.content || "").includes("session_history"))?.content || "";
    if (!system.includes("session_history") || !system.includes("总体趋势") || !system.includes("可执行的学习建议")) {
      response.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: "missing required report system prompt" }));
      return;
    }
    const jsonMatch = String(user).match(/```json\s*([\s\S]*?)\s*```/);
    if (!jsonMatch) {
      response.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: "missing session_history JSON" }));
      return;
    }
    const reportData = JSON.parse(jsonMatch[1]);
    calls += 1;
    lastSystemPrompt = system;
    lastHistoryCount = Array.isArray(reportData.session_history) ? reportData.session_history.length : 0;
    lastCurrentSession = String(reportData.current_session_id || "");
    response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    response.end(
      JSON.stringify({
        id: `mock-${calls}`,
        object: "chat.completion",
        created: Math.floor(Date.now() / 1000),
        model: body.model || "mock-deepseek-chat",
        choices: [
          {
            index: 0,
            message: { role: "assistant", content: buildReport(reportData, calls) },
            finish_reason: "stop",
          },
        ],
      }),
    );
  } catch (error) {
    response.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify({ error: error?.message || "mock error" }));
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Mock DeepSeek server ready at http://127.0.0.1:${PORT}`);
});
