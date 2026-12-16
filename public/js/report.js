/* AI 学习报告：报告中心、按需生成、Markdown 渲染、复制/保存/重新生成。 */
import {
  ApiError,
  api,
  confirmDialog,
  esc,
  formatDateTime,
  formatDuration,
  formatFullDate,
  formatPercentValue,
  icon,
  navigate,
  renderMarkdownInto,
  renderMath,
  scoreTone,
  store,
  toast,
} from "./core.js";

function reportLoadingHtml({ title, lead, sessionId, elapsedLabel = "已用时" }) {
  return `
    <div class="report-page fade-in">
      <div class="report-loading card" role="status" aria-live="polite">
        <div class="ai-orbit" aria-hidden="true">
          <span class="ai-orbit__ring"></span>
          <span class="ai-orbit__core">${icon("spark", 30)}</span>
          <i class="ai-orbit__dot ai-orbit__dot--one"></i>
          <i class="ai-orbit__dot ai-orbit__dot--two"></i>
        </div>
        <p class="eyebrow">AI 学习报告</p>
        <h1>${esc(title)}</h1>
        <p class="report-loading__lead">${esc(lead)}</p>
        <div class="report-loading__steps" aria-label="报告生成步骤">
          <div class="is-active"><span>01</span><p><strong>读取测评记录</strong><small>本次与历史自测成绩</small></p></div>
          <div><span>02</span><p><strong>汇总知识点</strong><small>按正确率识别优势与薄弱</small></p></div>
          <div><span>03</span><p><strong>分析错题</strong><small>从解析中寻找归因线索</small></p></div>
          <div><span>04</span><p><strong>生成行动建议</strong><small>明确先练什么、怎么练</small></p></div>
        </div>
        <div class="report-loading__timer"><span class="spinner spinner--sm" aria-hidden="true"></span><span>${esc(elapsedLabel)} <strong id="report-wait-seconds">0</strong> 秒 · 请保持页面打开</span></div>
        <p class="report-loading__note">${icon("shield", 15)} 密钥只在 Cloudflare Worker 中使用，不会发送到浏览器；报告内容仅基于你的真实测评数据。</p>
        <a href="#/result/${encodeURIComponent(sessionId)}" class="btn btn-ghost btn-sm">${icon("arrowLeft", 15)} 返回成绩详情</a>
      </div>
    </div>
  `;
}

export async function renderReportHub(main, ctx) {
  const profile = store.getProfile();
  if (!profile) return;
  const history = await api(`/api/sessions?student_id=${encodeURIComponent(profile.student_id)}`);
  if (!ctx.isCurrent()) return;
  const sessions = history.sessions || [];

  if (!sessions.length) {
    main.innerHTML = `
      <div class="empty-state card fade-in">
        <div class="empty-state__icon">${icon("spark", 34)}</div>
        <p class="eyebrow">AI 学习报告</p>
        <h1>先完成一次自测，再来生成专属报告</h1>
        <p>学习报告会从你的真实作答中寻找趋势、薄弱点和错题原因——有数据，建议才有依据。</p>
        <div class="empty-state__actions">
          <a href="#/quiz" class="btn btn-primary btn-lg">开始第一次自测 ${icon("arrowRight", 17)}</a>
          <a href="#/home" class="btn btn-ghost">返回首页</a>
        </div>
      </div>
    `;
    return;
  }

  const sessionCards = sessions.slice(0, 20)
    .map((session, index) => {
      const tone = scoreTone(session.score_rate);
      const kpEntries = Object.entries(session.per_knowledge_point || {});
      const weak = kpEntries
        .filter(([, stat]) => stat && Number(stat.accuracy) < 0.8)
        .sort((a, b) => Number(a[1].accuracy) - Number(b[1].accuracy))
        .slice(0, 3)
        .map(([kp]) => `<span class="mini-tag">${esc(kp)}</span>`)
        .join("");
      return `
        <article class="report-session-card ${index === 0 ? "is-latest" : ""}">
          <div class="report-session-card__left">
            <span class="session-mark">第 ${session.session_index} 次</span>
            <div>
              <h3>${esc(formatDateTime(session.created_at))} · 自测成绩</h3>
              <p>答对 ${session.correct_count} / ${session.question_count} 题 · 用时 ${esc(formatDuration(session.duration_seconds))}${index === 0 ? ' · <span class="latest-dot">最新一次</span>' : ""}</p>
              ${weak ? `<div class="report-session-card__tags">${weak}</div>` : ""}
            </div>
          </div>
          <div class="report-session-card__right">
            <span class="score-pill score-pill--${tone}">${formatPercentValue(session.score_rate_percent)}</span>
            <a href="#/report/${encodeURIComponent(session.session_id)}" class="btn btn-primary btn-sm">查看学习报告 ${icon("arrowRight", 16)}</a>
          </div>
        </article>
      `;
    })
    .join("");

  main.innerHTML = `
    <div class="report-hub-view fade-in">
      <section class="report-hero">
        <div class="report-hero__copy">
          <p class="eyebrow eyebrow--light">AI 学习报告</p>
          <h1>让数据告诉你，<br />下一步怎么学。</h1>
          <p>报告由 DeepSeek 基于你保存在 D1 中的成绩、知识点正确率和错题解析生成，包含趋势、掌握图谱、错题归因与 3 条可执行建议。</p>
          <div class="report-hero__chips">
            <span>${icon("shield", 15)} 只用真实测评数据</span>
            <span>${icon("refresh", 15)} 同一成绩默认复用缓存</span>
            <span>${icon("spark", 15)} 支持重新生成</span>
          </div>
        </div>
        <div class="report-hero__art" aria-hidden="true">
          <div class="report-orbit">
            <span class="report-orbit__ring report-orbit__ring--one"></span>
            <span class="report-orbit__ring report-orbit__ring--two"></span>
            <span class="report-orbit__core">${icon("spark", 34)}</span>
            <span class="report-orbit__chip report-orbit__chip--one">趋势</span>
            <span class="report-orbit__chip report-orbit__chip--two">图谱</span>
            <span class="report-orbit__chip report-orbit__chip--three">行动</span>
          </div>
        </div>
      </section>

      <section class="report-hub-list">
        <div class="section-head">
          <div><p class="eyebrow">选择一次自测</p><h2>你的学习报告</h2><p class="section-desc">首次打开某次成绩的报告时会调用 DeepSeek 生成；生成后再次打开会直接读取缓存。历史成绩越多，趋势与知识点判断越有依据。</p></div>
          <span class="section-count">共 ${history.stats?.total_sessions || sessions.length} 次记录</span>
        </div>
        <div class="report-session-list">${sessionCards}</div>
      </section>
      <p class="report-ai-note">${icon("info", 15)} 学习报告由 AI 辅助生成，仅用于学习参考，不替代教师的专业指导。</p>
    </div>
  `;
}

async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 回退到 execCommand
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "-1000px";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, area.value.length);
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

function safeFilePart(value) {
  return String(value ?? "student")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
    .trim()
    .slice(0, 60) || "student";
}

function downloadMarkdown(report, studentId) {
  const datePart = formatDateTime(report.created_at).replace(/[^\d]/g, "").slice(0, 12);
  const filename = `数径学习报告_${safeFilePart(studentId)}_${datePart}.md`;
  const blob = new Blob([report.content_md || ""], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1200);
}

function paintReportError(main, ctx, error, sessionId) {
  const isKeyMissing = error?.code === "LLM_NOT_CONFIGURED";
  const isKeyInvalid = error?.code === "LLM_AUTH_FAILED";
  const title = isKeyMissing
    ? "学习报告还需要一把钥匙"
    : isKeyInvalid
      ? "AI 服务鉴权没有通过"
      : "这次报告没有生成成功";
  const message = error?.message || "学习报告服务暂时不可用，请稍后重试。";
  const configHelp =
    isKeyMissing || isKeyInvalid
      ? `
        <div class="config-help">
          <h3>教师配置步骤</h3>
          <ol>
            <li>在项目根目录打开终端，并登录已部署本项目的 Cloudflare 账户。</li>
            <li>执行 <code>wrangler secret put DEEPSEEK_API_KEY</code>，按提示粘贴有效的 DeepSeek API Key。密钥不会保存在仓库或浏览器中。</li>
            <li>回到这里点击“重试生成”。若刚更新了密钥，稍等片刻再试。</li>
          </ol>
          <p class="config-help__note">也可以使用 <code>npx wrangler secret put DEEPSEEK_API_KEY</code>。本地开发时请写入被忽略的 <code>.dev.vars</code> 文件。</p>
        </div>
      `
      : "";
  main.innerHTML = `
    <div class="report-page fade-in">
      <div class="report-error card" role="alert">
        <div class="report-error__icon">${icon(isKeyMissing ? "key" : "alert", 34)}</div>
        <p class="eyebrow">AI 学习报告</p>
        <h1>${esc(title)}</h1>
        <p class="report-error__lead">${esc(message)}</p>
        ${configHelp}
        <p class="report-error__code">错误代码：${esc(error?.code || "UNKNOWN_ERROR")}</p>
        <div class="empty-state__actions">
          <button type="button" class="btn btn-primary btn-lg" id="retry-report">${icon("refresh", 17)} 重试生成</button>
          <a href="#/result/${encodeURIComponent(sessionId)}" class="btn btn-ghost">返回成绩详情</a>
          <a href="#/reports" class="btn btn-ghost">全部报告</a>
        </div>
        <p class="report-error__hint">${icon("info", 15)} 你的自测成绩和错题不受影响，仍可在成绩详情与学习轨迹中查看。</p>
      </div>
    </div>
  `;
  main.querySelector("#retry-report")?.addEventListener("click", () => {
    navigate(`/report/${encodeURIComponent(sessionId)}`);
  });
  renderMath(main);
}

function bindReportActions(main, ctx, report, state) {
  const action = (selector, handler) => {
    main.querySelector(selector)?.addEventListener("click", handler);
  };
  action('[data-report-action="copy"]', async () => {
    const ok = await copyText(report.content_md || "");
    if (ok) toast("报告 Markdown 已复制到剪贴板。", "success");
    else toast("浏览器没有允许自动复制，请使用“保存 Markdown”保存报告。", "error", 5200);
  });
  action('[data-report-action="save"]', () => {
    downloadMarkdown(report, store.getProfile()?.student_id || "student");
    toast("报告已保存为 Markdown 文件。", "success");
  });
  action('[data-report-action="print"]', () => window.print());
  action('[data-report-action="regenerate"]', async () => {
    if (state.regenerating) return;
    const ok = await confirmDialog({
      title: "重新生成学习报告？",
      message: "系统会重新读取你的测评数据并调用 DeepSeek 生成新报告，覆盖这次自测已有的报告缓存。原有报告内容将被替换。",
      confirmText: "重新生成",
      cancelText: "保留当前报告",
    });
    if (!ok || !ctx.isCurrent()) return;
    state.regenerating = true;
    setRegenerating(main, true);
    try {
      const response = await api("/api/reports", {
        method: "POST",
        body: {
          session_id: report.session_id,
          student_id: store.getProfile()?.student_id,
          regenerate: true,
        },
      });
      if (!ctx.isCurrent()) return;
      if (!response?.report) throw new ApiError(502, "BAD_RESPONSE", "服务器没有返回新的学习报告，请稍后重试。");
      paintReport(main, ctx, response.report, { cached: false });
      toast("学习报告已重新生成。", "success");
    } catch (error) {
      if (!ctx.isCurrent()) return;
      state.regenerating = false;
      setRegenerating(main, false);
      toast(error?.message || "重新生成失败，请稍后重试。", "error", 6200);
    }
  });
}

function setRegenerating(main, busy) {
  const page = main.querySelector(".report-page");
  if (!page) return;
  page.classList.toggle("is-regenerating", busy);
  page.setAttribute("aria-busy", String(busy));
  main.querySelectorAll("[data-report-action]").forEach((button) => {
    button.disabled = busy;
  });
  const note = main.querySelector("#report-regenerating-note");
  if (note) note.hidden = !busy;
}

function paintReport(main, ctx, report, { cached = false } = {}) {
  const profile = store.getProfile();
  const sessionId = report.session_id;
  const state = { regenerating: false };
  main.innerHTML = `
    <div class="report-page report-page--ready fade-in">
      <div class="report-toolbar">
        <div class="report-toolbar__left">
          <a href="#/result/${encodeURIComponent(sessionId)}" class="back-link">${icon("arrowLeft", 16)} 返回成绩详情</a>
          <span class="toolbar-sep"></span>
          <a href="#/reports" class="back-link">全部报告</a>
        </div>
        <div class="report-toolbar__actions">
          <button type="button" class="btn btn-ghost btn-sm" data-report-action="copy">${icon("copy", 16)} 复制</button>
          <button type="button" class="btn btn-ghost btn-sm" data-report-action="save">${icon("save", 16)} 保存 Markdown</button>
          <button type="button" class="btn btn-ghost btn-sm" data-report-action="print">${icon("file", 16)} 打印 / PDF</button>
          <button type="button" class="btn btn-soft btn-sm" data-report-action="regenerate">${icon("refresh", 16)} 重新生成</button>
        </div>
      </div>
      <div class="report-regenerating" id="report-regenerating-note" hidden role="status">
        <span class="spinner spinner--sm" aria-hidden="true"></span> 正在重新分析并生成报告，请保持页面打开；当前报告暂时保留可读。
      </div>
      <div class="report-layout">
        <article class="report-paper">
          <header class="report-cover">
            <div class="report-cover__top">
              <span class="report-cover__mark">${icon("spark", 22)}</span>
              <span class="eyebrow">AI 学习报告</span>
              <span class="report-cache-badge">${cached ? "已读取缓存" : "刚刚生成"}</span>
            </div>
            <h1>你的专属学情诊断</h1>
            <div class="report-cover__meta">
              <span>${icon("user", 15)} ${esc(profile?.student_id || report.student_id)}</span>
              <span>${icon("clock", 15)} ${esc(formatFullDate(report.created_at))}</span>
              <span>${icon("spark", 15)} 模型 ${esc(report.model || "deepseek-chat")}</span>
            </div>
          </header>
          <div class="report-prose" id="report-prose"></div>
          <footer class="report-paper__footer">
            <span>${icon("shield", 15)} 本报告由 AI 基于你的真实测评记录生成，仅用于学习参考。</span>
            <span>数径 · ZSB MATH</span>
          </footer>
        </article>
        <aside class="report-aside">
          <section class="card report-aside__card">
            <p class="eyebrow">数据依据</p>
            <h2>这份报告从哪里来</h2>
            <ul class="report-source-list">
              <li><span>${icon("chart", 17)}</span><div><strong>最近至多 20 次自测</strong><small>含本次成绩与历史得分率</small></div></li>
              <li><span>${icon("target", 17)}</span><div><strong>知识点正确率与样本量</strong><small>由每次自测的 D1 记录聚合</small></div></li>
              <li><span>${icon("book", 17)}</span><div><strong>错题题干、答案与解析</strong><small>报告中的错题归因以此为依据</small></div></li>
            </ul>
            <a href="#/result/${encodeURIComponent(sessionId)}" class="btn btn-soft btn-block">对照本次成绩与错题 ${icon("arrowRight", 16)}</a>
          </section>
          <section class="report-aside__card report-aside__card--note">
            <p class="eyebrow">阅读提示</p>
            <p>报告会把“薄弱程度”和知识点常见分值占比一起纳入优先级建议。请优先完成高优先级的一小步，再用下一次自测验证。</p>
          </section>
          <section class="report-aside__card report-aside__card--cached">
            <p class="eyebrow">缓存规则</p>
            <p>同一 <code>session_id</code> 默认复用报告缓存；点击“重新生成”才会调用 DeepSeek 并覆盖。</p>
          </section>
        </aside>
      </div>
    </div>
  `;

  const prose = main.querySelector("#report-prose");
  renderMarkdownInto(prose, report.content_md || "（报告内容为空）");
  bindReportActions(main, ctx, report, state);
  renderMath(main);
}

/**
 * GET 缓存 → 若无缓存则 POST 生成 → 渲染。重新生成按钮不会清除旧报告直到新报告成功返回。
 */
export async function renderReportPage(main, ctx) {
  const profile = store.getProfile();
  if (!profile) return;
  const sessionId = decodeURIComponent(ctx.params[0] || "");
  if (!sessionId) {
    throw new ApiError(400, "SESSION_ID_REQUIRED", "缺少要查看的 session_id。");
  }
  let loadingTimer = null;
  ctx.onCleanup(() => {
    if (loadingTimer) window.clearInterval(loadingTimer);
  });
  let loadingStarted = 0;
  function showLoading(config) {
    if (loadingTimer) window.clearInterval(loadingTimer);
    loadingStarted = Date.now();
    main.innerHTML = reportLoadingHtml(config);
    const tick = () => {
      const el = main.querySelector("#report-wait-seconds");
      if (el) el.textContent = String(Math.max(0, Math.floor((Date.now() - loadingStarted) / 1000)));
    };
    tick();
    loadingTimer = window.setInterval(tick, 1000);
  }

  showLoading({
    title: "正在读取学习报告",
    lead: "先看看这次自测是否已经生成过报告。",
    sessionId,
  });
  let report = null;
  let cached = false;
  try {
    const response = await api(
      `/api/reports?session_id=${encodeURIComponent(sessionId)}&student_id=${encodeURIComponent(profile.student_id)}`,
    );
    report = response?.report;
    cached = true;
  } catch (error) {
    if (!ctx.isCurrent()) return;
    if (error?.status === 404 && error?.code === "REPORT_NOT_FOUND") {
      showLoading({
        title: "正在为你生成学习报告",
        lead: "DeepSeek 正在阅读你的最近自测记录，梳理趋势、定位薄弱点并组织可执行建议。通常需要几秒到几十秒，请保持页面打开。",
        sessionId,
      });
      try {
        const response = await api("/api/reports", {
          method: "POST",
          body: { session_id: sessionId, student_id: profile.student_id, regenerate: false },
        });
        report = response?.report;
        cached = false;
      } catch (generateError) {
        if (loadingTimer) window.clearInterval(loadingTimer);
        if (ctx.isCurrent()) paintReportError(main, ctx, generateError, sessionId);
        return;
      }
    } else {
      if (loadingTimer) window.clearInterval(loadingTimer);
      if (ctx.isCurrent()) paintReportError(main, ctx, error, sessionId);
      return;
    }
  }

  if (loadingTimer) window.clearInterval(loadingTimer);
  if (!ctx.isCurrent()) return;
  if (!report) {
    paintReportError(
      main,
      ctx,
      new ApiError(502, "EMPTY_REPORT", "服务器没有返回报告内容，请稍后重试。"),
      sessionId,
    );
    return;
  }
  paintReport(main, ctx, report, { cached });
}
