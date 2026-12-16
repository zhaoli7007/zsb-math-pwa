import {
  ApiError,
  DIFFICULTY_LABELS,
  KNOWLEDGE_POINTS,
  TYPE_LABELS,
  api,
  confirmDialog,
  difficultyLabel,
  esc,
  formatClock,
  formatDate,
  formatDateTime,
  formatDuration,
  formatFullDate,
  formatPercentValue,
  formulaImageHtml,
  greetingByHour,
  icon,
  initialsFor,
  installApp,
  isStandalone,
  navigate,
  openDialog,
  renderMath,
  scoreTone,
  shuffledCopy,
  store,
  toast,
  typeLabel,
} from "./core.js";

function optionsOf(question) {
  if (Array.isArray(question?.options)) return question.options;
  try {
    const parsed = JSON.parse(question?.options_latex || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function truncateText(value, max = 16) {
  const chars = [...String(value ?? "")];
  return chars.length > max ? `${chars.slice(0, max).join("")}…` : chars.join("");
}

function scoreRing(valuePercent, label, sublabel = "") {
  const value = Math.max(0, Math.min(100, Math.round(Number(valuePercent) || 0)));
  return `
    <div class="score-ring" style="--ring-value:${value}" role="img" aria-label="${esc(label)}：${value}%">
      <div class="score-ring__inner">
        <span class="score-ring__value">${value}<small>%</small></span>
      </div>
    </div>
    <p class="score-ring__label">${esc(label)}</p>
    ${sublabel ? `<p class="score-ring__sub">${esc(sublabel)}</p>` : ""}
  `;
}

function countQuestionsByKp(questions) {
  const counts = {};
  for (const kp of KNOWLEDGE_POINTS) counts[kp] = 0;
  for (const question of questions) {
    if (Object.prototype.hasOwnProperty.call(counts, question.knowledge_point)) {
      counts[question.knowledge_point] += 1;
    }
  }
  return counts;
}

function knowledgeToneClass(accuracyPercent, total) {
  if (!total) return "neutral";
  if (accuracyPercent >= 80) return "high";
  if (accuracyPercent >= 50) return "mid";
  return "low";
}

function knowledgeToneLabel(accuracyPercent, total) {
  if (!total) return "暂无样本";
  if (accuracyPercent >= 80) return "掌握良好";
  if (accuracyPercent >= 50) return "继续巩固";
  return "重点复习";
}

/* ------------------------------- 学习首页 ------------------------------- */

export async function renderHome(main, ctx) {
  const profile = store.getProfile();
  if (!profile) return;
  const [history, bank] = await Promise.all([
    api(`/api/sessions?student_id=${encodeURIComponent(profile.student_id)}`),
    api("/api/questions?limit=500").catch(() => null),
  ]);
  if (!ctx.isCurrent()) return;

  const stats = history.stats || {};
  const latest = history.sessions?.[0] || null;
  const activeQuiz = store.getQuiz();
  const bankQuestions = bank?.questions || [];
  const kpCounts = countQuestionsByKp(bankQuestions);
  const kpSummary = [...(history.knowledge_point_summary || [])].sort(
    (a, b) => a.accuracy_percent - b.accuracy_percent,
  );
  const displayName = truncateText(profile.student_id, 12);
  const hasSessions = (stats.total_sessions || 0) > 0;
  const latestPercent = latest?.score_rate_percent ?? 0;
  const latestTone = latest ? scoreTone(latest.score_rate) : "neutral";
  const showInstallTip = !isStandalone() && !store.isInstallTipDismissed();

  const statCards = [
    { iconName: "quiz", label: "累计自测", value: `${stats.total_sessions || 0}`, unit: "次", tone: "teal" },
    {
      iconName: "target",
      label: "平均得分率",
      value: hasSessions ? formatPercentValue(stats.average_score_rate_percent) : "—",
      unit: "",
      tone: "coral",
    },
    {
      iconName: "book",
      label: "累计作答",
      value: `${stats.total_questions || 0}`,
      unit: "题",
      tone: "gold",
    },
    {
      iconName: "clock",
      label: "最近用时",
      value: latest ? formatDuration(latest.duration_seconds) : "—",
      unit: "",
      tone: "sage",
    },
  ];

  const kpRows = kpSummary
    .map((item) => {
      const tone = knowledgeToneClass(item.accuracy_percent, item.total);
      const available = kpCounts[item.knowledge_point] || 0;
      return `
        <div class="kp-row">
          <div class="kp-row__main">
            <div class="kp-row__title">
              <strong>${esc(item.knowledge_point)}</strong>
              <span class="kp-row__status kp-row__status--${tone}">${knowledgeToneLabel(item.accuracy_percent, item.total)}</span>
            </div>
            <div class="progress-track progress-track--soft" aria-hidden="true">
              <span class="progress-fill progress-fill--${tone}" style="width:${Math.max(0, Math.min(100, item.accuracy_percent))}%"></span>
            </div>
            <div class="kp-row__meta">
              <span>答对 ${item.correct} / ${item.total} 题</span>
              <span>${formatPercentValue(item.accuracy_percent)}</span>
            </div>
          </div>
          ${
            available > 0
              ? `<button type="button" class="text-link kp-row__action" data-action="practice-kp" data-kp="${esc(item.knowledge_point)}">专项练习 ${icon("arrowRight", 15)}</button>`
              : `<span class="kp-row__action kp-row__action--disabled">暂无题目</span>`
          }
        </div>
      `;
    })
    .join("");

  const latestCard = latest
    ? `
      <section class="card latest-card">
        <div class="section-head section-head--compact">
          <div>
            <p class="eyebrow">最近一次</p>
            <h2>第 ${latest.session_index} 次自测</h2>
          </div>
          <span class="score-pill score-pill--${latestTone}">${formatRatePercent(latest.score_rate)}</span>
        </div>
        <p class="latest-card__meta">${esc(formatDateTime(latest.created_at))} · 用时 ${esc(formatDuration(latest.duration_seconds))}</p>
        <div class="latest-card__bar">
          <div class="progress-track progress-track--soft"><span class="progress-fill progress-fill--${latestTone}" style="width:${Math.max(0, Math.min(100, latestPercent))}%"></span></div>
          <p>答对 <strong>${latest.correct_count}</strong> / ${latest.question_count} 题</p>
        </div>
        <a href="#/result/${encodeURIComponent(latest.session_id)}" class="btn btn-soft btn-block">查看成绩与错题 ${icon("arrowRight", 16)}</a>
      </section>
    `
    : `
      <section class="card latest-card latest-card--empty">
        <div class="empty-mini-icon">${icon("chart", 28)}</div>
        <h2>从第一次自测开始</h2>
        <p>每次提交都会保存独立成绩。完成两次后，就能在“学习轨迹”里看到得分率变化。</p>
        <a href="#/quiz" class="btn btn-soft btn-block">去选择知识点 ${icon("arrowRight", 16)}</a>
      </section>
    `;

  const installTip = showInstallTip
    ? `
      <section class="install-tip" id="install-tip-card">
        <div class="install-tip__icon">${icon("install", 24)}</div>
        <div class="install-tip__body">
          <strong>把数径装到桌面</strong>
          <p>像应用一样全屏打开，学习入口触手可及。</p>
        </div>
        <div class="install-tip__actions">
          <button type="button" class="btn btn-primary btn-sm" data-action="install-app">安装</button>
          <button type="button" class="icon-btn icon-btn--tiny" data-action="dismiss-install" aria-label="暂不安装">${icon("close", 16)}</button>
        </div>
      </section>
    `
    : "";

  main.innerHTML = `
    <div class="home-view fade-in">
      <header class="home-greeting">
        <div>
          <p class="eyebrow">学习空间</p>
          <h1>${esc(greetingByHour())}，${esc(displayName)}</h1>
          <p class="page-subtitle">把每一次练习，变成更清晰的下一步。</p>
        </div>
      </header>

      <section class="home-hero">
        <div class="home-hero__content">
          <p class="eyebrow eyebrow--light">今日学习</p>
          <h2>下一次进步，<br />从一个薄弱点开始。</h2>
          <p class="home-hero__lead">根据你的真实作答，把时间花在最有提升空间的知识点上。</p>
          <div class="home-hero__actions">
            ${
              activeQuiz
                ? `<a href="#/quiz/take" class="btn btn-accent btn-lg">继续上次自测 ${icon("arrowRight", 18)}</a>`
                : `<a href="#/quiz" class="btn btn-accent btn-lg">开始一次自测 ${icon("arrowRight", 18)}</a>`
            }
            <a href="#/trend" class="btn btn-outline-light btn-lg">查看学习轨迹</a>
          </div>
          ${activeQuiz ? `<p class="home-hero__hint">${icon("clock", 15)} 上次自测暂存在本机，已答 ${activeQuiz.questions.filter((q) => String(activeQuiz.answers?.[q.id] ?? "").trim()).length} / ${activeQuiz.questions.length} 题</p>` : ""}
        </div>
        <div class="home-hero__score">
          ${scoreRing(latestPercent, latest ? "最近一次得分率" : "等待首次自测", latest ? `${latest.correct_count} / ${latest.question_count} 题答对` : "从任意知识点开始")}
        </div>
        <span class="home-hero__glyph" aria-hidden="true">∫</span>
      </section>

      <section class="stats-grid" aria-label="学习数据概览">
        ${statCards
          .map(
            (item) => `
          <div class="stat-card">
            <span class="stat-card__icon stat-card__icon--${item.tone}">${icon(item.iconName, 20)}</span>
            <div>
              <p>${esc(item.label)}</p>
              <strong>${esc(item.value)}${item.unit ? `<small>${esc(item.unit)}</small>` : ""}</strong>
            </div>
          </div>`,
          )
          .join("")}
      </section>

      <div class="dashboard-grid">
        <section class="card kp-overview">
          <div class="section-head">
            <div>
              <p class="eyebrow">掌握情况</p>
              <h2>知识点图谱</h2>
            </div>
            <a href="#/trend" class="text-link">查看完整趋势 ${icon("arrowRight", 15)}</a>
          </div>
          ${
            kpRows
              ? `<div class="kp-list">${kpRows}</div>`
              : `<div class="empty-inline">
                  <div class="empty-inline__icon">${icon("target", 25)}</div>
                  <div><strong>还没有知识点数据</strong><p>完成一次自测后，这里会按正确率展示各知识点的掌握情况，并标出最值得优先练习的内容。</p></div>
                </div>`
          }
          <div class="kp-overview__foot">
            <span>${icon("info", 15)} 建议优先练习正确率较低、且已出现 2 次以上的知识点。</span>
          </div>
        </section>

        <aside class="side-stack">
          ${latestCard}
          ${installTip}
          <section class="card loop-card">
            <p class="eyebrow">学习闭环</p>
            <h2>测 · 看 · 练</h2>
            <ol class="loop-list">
              <li><span>01</span><div><strong>知识点自测</strong><p>每次独立记录，真实判分。</p></div></li>
              <li><span>02</span><div><strong>成绩与趋势</strong><p>看清得分率与薄弱点变化。</p></div></li>
              <li><span>03</span><div><strong>AI 学习报告</strong><p>基于数据生成可执行的建议。</p></div></li>
            </ol>
          </section>
        </aside>
      </div>
      <p class="app-footnote">数径 · 让每一次练习都有据可依。</p>
    </div>
  `;

  main.querySelectorAll('[data-action="practice-kp"]').forEach((button) => {
    button.addEventListener("click", () => {
      navigate(`/quiz?kp=${encodeURIComponent(button.dataset.kp || "")}`);
    });
  });
  main.querySelector('[data-action="open-profile"]')?.addEventListener("click", () => {
    walkToProfileMenu(main, ctx);
  });
  main.querySelector('[data-action="install-app"]')?.addEventListener("click", () => installApp());
  main.querySelector('[data-action="dismiss-install"]')?.addEventListener("click", () => {
    store.dismissInstallTip();
    main.querySelector("#install-tip-card")?.remove();
  });
  renderMath(main);
}

function formatRatePercent(rate) {
  return `${Math.round((Number(rate) || 0) * 100)}%`;
}

/**
 * 首页/成绩页的用户菜单通过 app.js 暴露的 window 事件打开，避免各视图重复实现。
 */
function walkToProfileMenu(main, ctx) {
  window.dispatchEvent(new CustomEvent("zsb-open-profile"));
  void main;
  void ctx;
}

/* ------------------------------- 自测设置 ------------------------------- */

export async function renderQuizSetup(main, ctx) {
  const data = await api("/api/questions?limit=500");
  if (!ctx.isCurrent()) return;
  const questions = Array.isArray(data.questions) ? data.questions : [];
  const counts = countQuestionsByKp(questions);
  const activeQuiz = store.getQuiz();
  const requestedKp = ctx.query.get("kp");
  const total = questions.length;

  if (!total) {
    main.innerHTML = `
      <div class="empty-state card fade-in">
        <div class="empty-state__icon">${icon("book", 34)}</div>
        <p class="eyebrow">自测</p>
        <h1>题库里还没有可用的题目</h1>
        <p>请先让教师在“教师端”导入并发布题目，再回来开始自测。</p>
        <div class="empty-state__actions">
          <a href="#/teacher" class="btn btn-primary">进入教师端</a>
          <a href="#/home" class="btn btn-ghost">返回首页</a>
        </div>
      </div>
    `;
    bindResumeBanner(main, ctx);
    return;
  }

  const state = {
    kp: requestedKp && counts[requestedKp] > 0 ? requestedKp : "all",
    count: "all",
  };
  const initialAvailable = state.kp === "all" ? total : counts[state.kp] || 0;
  if (initialAvailable >= 10) state.count = 10;
  else if (initialAvailable >= 5) state.count = 5;
  else state.count = "all";

  const resumeBanner = activeQuiz
    ? `
      <div class="resume-banner" id="resume-banner">
        <div class="resume-banner__icon">${icon("clock", 22)}</div>
        <div class="resume-banner__body">
          <strong>上次自测还没有提交</strong>
          <p>${esc(activeQuiz.scope_label || "自测")} · 已答 ${activeQuiz.questions.filter((q) => String(activeQuiz.answers?.[q.id] ?? "").trim()).length} / ${activeQuiz.questions.length} 题 · 开始于 ${esc(formatDateTime(new Date(activeQuiz.started_at).toISOString()))}</p>
        </div>
        <div class="resume-banner__actions">
          <a href="#/quiz/take" class="btn btn-primary btn-sm">继续作答</a>
          <button type="button" class="btn btn-ghost btn-sm" data-action="discard-quiz">放弃重选</button>
        </div>
      </div>
    `
    : "";

  const kpButtons = [
    `<button type="button" class="kp-option ${state.kp === "all" ? "is-selected" : ""}" data-kp="all" aria-pressed="${state.kp === "all"}">
      <span class="kp-option__icon">${icon("book", 19)}</span>
      <span class="kp-option__text"><strong>全部知识点</strong><small>${total} 道可选题</small></span>
      <span class="kp-option__check">${icon("check", 15)}</span>
    </button>`,
    ...KNOWLEDGE_POINTS.map((kp) => {
      const count = counts[kp] || 0;
      const selected = state.kp === kp;
      return `<button type="button" class="kp-option ${selected ? "is-selected" : ""}" data-kp="${esc(kp)}" aria-pressed="${selected}" ${count === 0 ? "disabled" : ""}>
        <span class="kp-option__dot"></span>
        <span class="kp-option__text"><strong>${esc(kp)}</strong><small>${count > 0 ? `${count} 道可选题` : "暂无题目"}</small></span>
        <span class="kp-option__check">${icon("check", 15)}</span>
      </button>`;
    }),
  ].join("");

  main.innerHTML = `
    <div class="quiz-setup-view fade-in">
      <header class="page-head">
        <div>
          <p class="eyebrow">自测</p>
          <h1>选择本次练习范围</h1>
          <p class="page-subtitle">一次专注一个知识点，也可以来一套综合自测。每次提交都会独立保存。</p>
        </div>
        <a href="#/home" class="btn btn-ghost btn-sm back-link">${icon("arrowLeft", 16)} 返回首页</a>
      </header>
      ${resumeBanner}
      <div class="quiz-setup-grid">
        <div class="quiz-config">
          <section class="card config-section">
            <div class="section-head">
              <div class="step-title"><span class="step-no">01</span><div><h2>选择知识点</h2><p>按你当前最想巩固的内容来。</p></div></div>
            </div>
            <div class="kp-picker" role="group" aria-label="选择知识点">${kpButtons}</div>
          </section>
          <section class="card config-section">
            <div class="section-head">
              <div class="step-title"><span class="step-no">02</span><div><h2>选择题量</h2><p>少于 5 题的题库会自动选择全部可用题目。</p></div></div>
            </div>
            <div class="count-picker" role="group" aria-label="选择题量">
              <button type="button" class="count-option" data-count="5">5 <small>题</small></button>
              <button type="button" class="count-option" data-count="10">10 <small>题</small></button>
              <button type="button" class="count-option" data-count="all">全部 <small id="all-count-label"></small></button>
            </div>
            <div class="setup-note">
              <span class="setup-note__icon">${icon("info", 18)}</span>
              <p>选择题比较选项字母；填空题和解答题比较最终结果，系统会接受常见等价写法（例如 <span class="inline-math">$0.5$</span> 与 <span class="inline-math">$\\frac{1}{2}$</span>），教师也可在答案中用 <code>||</code> 分隔多个标准答案。</p>
            </div>
          </section>
        </div>
        <aside class="quiz-summary">
          <section class="card summary-card">
            <p class="eyebrow">准备开始</p>
            <h2>本次自测</h2>
            <dl class="summary-list">
              <div><dt>练习范围</dt><dd id="summary-scope">全部知识点</dd></div>
              <div><dt>抽取题量</dt><dd id="summary-count">—</dd></div>
              <div><dt>预计用时</dt><dd id="summary-time">—</dd></div>
              <div><dt>记录方式</dt><dd>独立保存成绩</dd></div>
            </dl>
            <button type="button" class="btn btn-primary btn-lg btn-block" id="start-quiz">开始自测 ${icon("arrowRight", 18)}</button>
            <p class="summary-foot">${icon("shield", 14)} 题目从已发布题库随机抽取，答案只在提交后揭晓。</p>
          </section>
        </aside>
      </div>
    </div>
  `;

  const $ = (selector) => main.querySelector(selector);
  const availableNow = () => (state.kp === "all" ? total : counts[state.kp] || 0);
  const targetCount = () => {
    const available = availableNow();
    return state.count === "all" ? available : Math.min(state.count, available);
  };

  function syncUi() {
    const available = availableNow();
    if (state.count !== "all" && state.count > available) state.count = "all";
    main.querySelectorAll(".kp-option").forEach((button) => {
      const selected = button.dataset.kp === state.kp;
      button.classList.toggle("is-selected", selected);
      button.setAttribute("aria-pressed", String(selected));
    });
    main.querySelectorAll(".count-option").forEach((button) => {
      const value = button.dataset.count;
      const disabled = value !== "all" && Number(value) > available;
      button.disabled = disabled;
      const selected = value === "all" ? state.count === "all" : Number(value) === state.count;
      button.classList.toggle("is-selected", selected);
      button.setAttribute("aria-pressed", String(selected));
    });
    const count = targetCount();
    const scopeText = state.kp === "all" ? "全部知识点" : state.kp;
    const scopeEl = $("#summary-scope");
    const countEl = $("#summary-count");
    const timeEl = $("#summary-time");
    const allCountEl = $("#all-count-label");
    const startButton = $("#start-quiz");
    if (scopeEl) scopeEl.textContent = scopeText;
    if (countEl) countEl.textContent = count > 0 ? `${count} 题` : "暂无可用题目";
    if (timeEl) timeEl.textContent = count > 0 ? `约 ${Math.max(2, Math.ceil(count * 1.6))} 分钟` : "—";
    if (allCountEl) allCountEl.textContent = `(${available} 题)`;
    if (startButton) startButton.disabled = count === 0;
  }

  main.querySelectorAll(".kp-option").forEach((button) => {
    button.addEventListener("click", () => {
      if (button.disabled) return;
      state.kp = button.dataset.kp || "all";
      syncUi();
    });
  });
  main.querySelectorAll(".count-option").forEach((button) => {
    button.addEventListener("click", () => {
      if (button.disabled) return;
      const raw = button.dataset.count;
      state.count = raw === "all" ? "all" : Number(raw);
      syncUi();
    });
  });
  $("#start-quiz")?.addEventListener("click", async () => {
    const count = targetCount();
    if (count <= 0) return;
    const existing = store.getQuiz();
    if (existing) {
      const ok = await confirmDialog({
        title: "开始新的自测？",
        message: "当前暂存的自测及答案会被替换，替换后无法恢复。",
        confirmText: "替换并开始",
        cancelText: "保留原自测",
      });
      if (!ok) return;
    }
    const available = state.kp === "all" ? questions : questions.filter((q) => q.knowledge_point === state.kp);
    const chosen = shuffledCopy(available)
      .slice(0, Math.min(count, available.length))
      .map((q) => ({
        id: q.id,
        type: q.type,
        knowledge_point: q.knowledge_point,
        difficulty: q.difficulty,
        stem_latex: q.stem_latex,
        options: optionsOf(q),
        formula_image_url: q.formula_image_url || "",
      }));
    if (!chosen.length) {
      toast("当前范围没有可用题目，请换一个知识点。", "error");
      return;
    }
    store.setQuiz({
      quiz_id: `quiz_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      started_at: Date.now(),
      scope_label: state.kp === "all" ? "全部知识点" : state.kp,
      questions: chosen,
      answers: {},
      current_index: 0,
    });
    navigate("/quiz/take");
  });
  bindResumeBanner(main, ctx);
  syncUi();
  renderMath(main);
}

function bindResumeBanner(main) {
  main.querySelector('[data-action="discard-quiz"]')?.addEventListener("click", async () => {
    const ok = await confirmDialog({
      title: "放弃上次未提交的自测？",
      message: "已填写的答案和本次计时都会被清除，此操作无法撤销。",
      confirmText: "放弃自测",
      tone: "danger",
    });
    if (!ok) return;
    store.clearQuiz();
    main.querySelector("#resume-banner")?.remove();
    toast("已放弃暂存的自测。", "info");
  });
}

/* ------------------------------- 答题进行页 ------------------------------- */

function answerValue(quiz, questionId) {
  const raw = quiz.answers?.[questionId];
  return raw === undefined || raw === null ? "" : String(raw);
}

function questionMarkup(question, answer) {
  const options = optionsOf(question);
  let answerArea = "";
  if (question.type === "choice") {
    answerArea = `
      <div class="option-list" role="radiogroup" aria-label="请选择答案">
        ${options
          .map(
            (option) => `
          <label class="option-card ${answer === option.label ? "is-selected" : ""}">
            <input type="radio" name="answer" value="${esc(option.label)}" ${answer === option.label ? "checked" : ""} />
            <span class="option-marker">${esc(option.label)}</span>
            <span class="option-text">${esc(option.text)}</span>
          </label>`,
          )
          .join("")}
      </div>
    `;
  } else if (question.type === "blank") {
    answerArea = `
      <div class="answer-box">
        <label for="answer-input" class="answer-box__label">填写最终结果</label>
        <input id="answer-input" class="answer-input" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="2000" placeholder="例如：2、e-1 或 \\frac{1}{2}" value="${esc(answer)}" />
        <p class="answer-hint">${icon("info", 14)} 可直接输入结果，也可用 LaTeX 表示公式（无需输入 $ 符号）。</p>
      </div>
    `;
  } else {
    answerArea = `
      <div class="answer-box">
        <label for="answer-input" class="answer-box__label">填写最终结果</label>
        <textarea id="answer-input" class="answer-input answer-textarea" rows="4" maxlength="2000" spellcheck="false" placeholder="请填写最终结果；如需使用 LaTeX，可写成 e-1 或 \\frac{1}{2}。">${esc(answer)}</textarea>
        <p class="answer-hint">${icon("info", 14)} 解答题按最终结果自动判分，请填写最简结果；如有多个等价答案，教师会在标准答案中预先设置。</p>
      </div>
    `;
  }
  return `
    <div class="question-head">
      <div class="question-tags">
        <span class="badge badge--type">${esc(typeLabel(question.type))}</span>
        <span class="badge badge--kp">${esc(question.knowledge_point)}</span>
        <span class="badge badge--difficulty badge--${esc(question.difficulty)}">${esc(difficultyLabel(question.difficulty))}</span>
      </div>
    </div>
    <div class="question-stem">${esc(question.stem_latex)}</div>
    ${formulaImageHtml(question.formula_image_url, "题目公式图")}
    ${answerArea}
  `;
}

export function renderQuizPlay(main, ctx) {
  const profile = store.getProfile();
  const quiz = store.getQuiz();
  if (!profile || !quiz) {
    navigate("/quiz");
    return;
  }
  const total = quiz.questions.length;
  let index = Math.min(Math.max(0, Number(quiz.current_index) || 0), total - 1);
  let submitting = false;

  main.innerHTML = `
    <div class="quiz-play-view fade-in">
      <section class="quiz-top card">
        <div class="quiz-top__row">
          <div class="quiz-top__scope">
            <span class="eyebrow">正在自测</span>
            <strong>${esc(quiz.scope_label || "全部知识点")}</strong>
          </div>
          <div class="quiz-top__timer" aria-label="本次自测已用时">${icon("clock", 18)}<span id="quiz-timer">00:00</span></div>
          <div class="quiz-top__count"><strong id="quiz-index-label">第 ${index + 1} / ${total} 题</strong><span id="quiz-answered-label">已答 0 题</span></div>
        </div>
        <div class="progress-track progress-track--quiz" aria-hidden="true"><span class="progress-fill" id="quiz-progress-fill" style="width:${((index + 1) / total) * 100}%"></span></div>
      </section>
      <div class="quiz-layout">
        <div class="quiz-main">
          <section class="card question-card" id="question-area" aria-live="polite"></section>
          <div class="quiz-nav" id="quiz-nav">
            <button type="button" class="btn btn-ghost" id="quiz-prev" data-action="prev">${icon("arrowLeft", 17)} 上一题</button>
            <button type="button" class="btn btn-primary" id="quiz-next" data-action="next">下一题 ${icon("arrowRight", 17)}</button>
          </div>
          <p class="quiz-inline-error" id="quiz-submit-error" role="alert" hidden></p>
        </div>
        <aside class="quiz-side card">
          <div class="quiz-side__head">
            <div><p class="eyebrow">答题卡</p><h2>题目导航</h2></div>
            <span class="answered-count" id="palette-answered">0 / ${total}</span>
          </div>
          <div class="palette-grid" id="quiz-palette" aria-label="题目导航"></div>
          <div class="palette-legend">
            <span><i class="legend-dot legend-dot--current"></i>当前</span>
            <span><i class="legend-dot legend-dot--answered"></i>已答</span>
          </div>
          <button type="button" class="btn btn-primary btn-block" data-action="submit-quiz" id="submit-quiz-side">提交自测 ${icon("check", 17)}</button>
          <p class="quiz-side__note">提交后将自动判分，并保存为独立成绩记录。</p>
          <a href="#/home" class="quiz-exit-link">${icon("clock", 15)} 暂存并退出</a>
        </aside>
      </div>
    </div>
  `;

  const $ = (selector) => main.querySelector(selector);
  const questionArea = $("#question-area");
  const palette = $("#quiz-palette");
  const timerEl = $("#quiz-timer");

  function persist() {
    quiz.current_index = index;
    store.setQuiz(quiz);
  }

  function updateTimer() {
    const elapsed = Math.max(0, Math.floor((Date.now() - Number(quiz.started_at || Date.now())) / 1000));
    if (timerEl) timerEl.textContent = formatClock(elapsed);
  }

  function answeredCount() {
    return quiz.questions.filter((q) => answerValue(quiz, q.id).trim() !== "").length;
  }

  function updateChrome() {
    const answered = answeredCount();
    const indexLabel = $("#quiz-index-label");
    const answeredLabel = $("#quiz-answered-label");
    const fill = $("#quiz-progress-fill");
    const paletteAnswered = $("#palette-answered");
    if (indexLabel) indexLabel.textContent = `第 ${index + 1} / ${total} 题`;
    if (answeredLabel) answeredLabel.textContent = `已答 ${answered} 题`;
    if (fill) fill.style.width = `${((index + 1) / total) * 100}%`;
    if (paletteAnswered) paletteAnswered.textContent = `${answered} / ${total}`;
    palette.innerHTML = quiz.questions
      .map((q, i) => {
        const answeredClass = answerValue(quiz, q.id).trim() !== "" ? " is-answered" : "";
        const currentClass = i === index ? " is-current" : "";
        return `<button type="button" class="palette-btn${answeredClass}${currentClass}" data-question-index="${i}" aria-label="第 ${i + 1} 题${i === index ? "，当前题" : ""}${answeredClass ? "，已作答" : "，未作答"}" ${i === index ? 'aria-current="step"' : ""}>${i + 1}</button>`;
      })
      .join("");
    const prev = $("#quiz-prev");
    const next = $("#quiz-next");
    if (prev) prev.disabled = index === 0 || submitting;
    if (next) {
      next.disabled = submitting;
      next.innerHTML =
        index === total - 1
          ? `检查并提交 ${icon("check", 17)}`
          : `下一题 ${icon("arrowRight", 17)}`;
    }
    main.querySelectorAll('[data-action="submit-quiz"]').forEach((button) => {
      button.disabled = submitting;
      if (button.id === "submit-quiz-side") {
        button.innerHTML = submitting ? "正在提交…" : `提交自测 ${icon("check", 17)}`;
      }
    });
  }

  function renderQuestion() {
    const question = quiz.questions[index];
    quiz.current_index = index;
    questionArea.innerHTML = questionMarkup(question, answerValue(quiz, question.id));
    renderMath(questionArea);
    updateChrome();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function goTo(nextIndex) {
    const target = Math.min(Math.max(0, Number(nextIndex) || 0), total - 1);
    if (target === index) return;
    index = target;
    persist();
    renderQuestion();
  }

  questionArea.addEventListener("change", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || target.name !== "answer") return;
    const question = quiz.questions[index];
    quiz.answers[question.id] = target.value;
    store.setQuiz(quiz);
    questionArea.querySelectorAll(".option-card").forEach((card) => {
      card.classList.toggle("is-selected", Boolean(card.querySelector("input")?.checked));
    });
    updateChrome();
  });

  questionArea.addEventListener("input", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
    if (target.id !== "answer-input") return;
    const question = quiz.questions[index];
    quiz.answers[question.id] = target.value;
    store.setQuiz(quiz);
    updateChrome();
  });

  palette.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target.closest("[data-question-index]") : null;
    if (!target) return;
    goTo(Number(target.dataset.questionIndex));
  });

  main.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target.closest("[data-action]") : null;
    if (!target) return;
    const action = target.dataset.action;
    if (action === "prev") goTo(index - 1);
    else if (action === "next") {
      if (index === total - 1) void submitQuiz();
      else goTo(index + 1);
    } else if (action === "submit-quiz") {
      void submitQuiz();
    }
  });

  async function submitQuiz() {
    if (submitting || !ctx.isCurrent()) return;
    const answered = answeredCount();
    const unanswered = total - answered;
    const ok = await confirmDialog({
      title: "提交本次自测？",
      message:
        unanswered > 0
          ? `还有 ${unanswered} 道题未作答，未作答将按错误计分。确认提交吗？`
          : "所有题目都已作答。提交后系统会立即判分并保存成绩，本次作答将无法修改。",
      confirmText: "提交并判分",
      cancelText: "再检查一下",
    });
    if (!ok || !ctx.isCurrent()) return;
    submitting = true;
    updateChrome();
    const errorEl = $("#quiz-submit-error");
    if (errorEl) errorEl.hidden = true;
    try {
      const result = await api("/api/sessions", {
        method: "POST",
        body: {
          student_id: profile.student_id,
          question_ids: quiz.questions.map((q) => q.id),
          answers: quiz.answers,
          duration_seconds: Math.max(0, Math.round((Date.now() - Number(quiz.started_at || Date.now())) / 1000)),
        },
      });
      const sessionId = result?.session?.session_id;
      if (!sessionId) throw new ApiError(502, "BAD_RESPONSE", "服务器没有返回成绩记录，请稍后重试。");
      store.clearQuiz();
      navigate(`/result/${encodeURIComponent(sessionId)}?new=1`);
      toast("自测已提交，成绩已保存。", "success");
    } catch (error) {
      submitting = false;
      updateChrome();
      if (error?.code === "QUESTION_NOT_AVAILABLE" || error?.status === 409) {
        const action = await openDialog({
          title: "题目已更新",
          contentHtml: `<p class="modal__text">${esc(error.message || "部分题目已下架或不存在，本次自测无法提交。")}</p><p class="modal__text modal__text--muted">请返回自测设置，重新选择当前已发布的题目。</p>`,
          actions: [
            { label: "返回自测设置", value: "setup", primary: true },
            { label: "留在此页", value: "stay", variant: "btn-ghost" },
          ],
        });
        if (action === "setup") {
          store.clearQuiz();
          navigate("/quiz");
        }
        return;
      }
      const message = error?.message || "提交失败，请稍后重试。";
      if (errorEl) {
        errorEl.textContent = `${message} 你的作答仍保存在本机，可直接重试。`;
        errorEl.hidden = false;
      }
      toast(message, "error", 5200);
    }
  }

  const timer = window.setInterval(updateTimer, 1000);
  const beforeUnload = (event) => {
    event.preventDefault();
    event.returnValue = "";
  };
  ctx.onCleanup(() => window.clearInterval(timer));
  ctx.onCleanup(() => window.removeEventListener("beforeunload", beforeUnload));
  window.addEventListener("beforeunload", beforeUnload);

  renderQuestion();
  updateTimer();
}

/* ------------------------------- 成绩详情 ------------------------------- */

function displayAnswer(question, rawValue) {
  const value = String(rawValue ?? "").trim();
  if (!value) return '<span class="muted">未作答</span>';
  if (question.type === "choice") {
    const letter = value.toUpperCase().match(/^[A-H]/)?.[0] || value.toUpperCase();
    const option = (question.options || []).find((item) => item.label === letter);
    if (option) {
      return `<span class="answer-letter">${esc(letter)}</span><span class="answer-option-text">${esc(option.text)}</span>`;
    }
  }
  return esc(value);
}

function standardAnswerText(question) {
  const raw = String(question.correct_answer ?? "").trim();
  if (!raw) return "—";
  const first = raw.split(/\s*\|\|\s*|\r?\n+/)[0].trim();
  return first;
}

function encouragement(rate) {
  if (rate >= 0.9) return { title: "这一套很稳，继续保持！", text: "你对这些知识点的掌握很扎实。可以挑战更难的题目，或把方法讲给自己听来进一步巩固。" };
  if (rate >= 0.75) return { title: "状态不错，再稳一点。", text: "大部分题目已经掌握。把错题和少数模糊点梳理清楚，下一次会更从容。" };
  if (rate >= 0.6) return { title: "基础已经建立起来。", text: "现在最适合做的是把错题弄懂、再做一轮相似练习，把会做的题真正变成稳定的分数。" };
  if (rate >= 0.4) return { title: "找到了可以提升的地方。", text: "先不用急着刷新题。从错题对应的知识点和前置概念开始补齐，进步会更扎实。" };
  return { title: "别急着赶进度，先把基础补齐。", text: "一次成绩不能定义你。选一两个最基础的薄弱点，回到定义和例题，再通过短自测确认掌握。" };
}

export async function renderResult(main, ctx) {
  const profile = store.getProfile();
  if (!profile) return;
  const sessionId = decodeURIComponent(ctx.params[0] || "");
  const data = await api(
    `/api/sessions?student_id=${encodeURIComponent(profile.student_id)}&session_id=${encodeURIComponent(sessionId)}`,
  );
  if (!ctx.isCurrent()) return;
  const session = data.sessions?.[0];
  if (!session) throw new ApiError(404, "SESSION_NOT_FOUND", "未找到这次自测记录。");
  const results = Array.isArray(session.per_question_result) ? session.per_question_result : [];
  const wrong = results.filter((item) => item && item.correct !== true);
  const percent = Math.round((Number(session.score_rate) || 0) * 1000) / 10;
  const tone = scoreTone(session.score_rate);
  const copy = encouragement(Number(session.score_rate) || 0);
  const kpStats = Object.entries(session.per_knowledge_point || {})
    .map(([knowledge_point, stat]) => ({ knowledge_point, ...stat }))
    .sort((a, b) => (Number(a.accuracy) || 0) - (Number(b.accuracy) || 0));
  const isNew = ctx.query.get("new") === "1";

  const kpHtml = kpStats.length
    ? kpStats
        .map((item) => {
          const accuracyPercent = Math.round((Number(item.accuracy) || 0) * 1000) / 10;
          const kpTone = scoreTone(Number(item.accuracy) || 0);
          return `
            <div class="result-kp-row">
              <div class="result-kp-row__top">
                <strong>${esc(item.knowledge_point)}</strong>
                <span><b>${formatPercentValue(accuracyPercent, 1)}</b> · 答对 ${item.correct}/${item.total}</span>
              </div>
              <div class="progress-track progress-track--soft"><span class="progress-fill progress-fill--${kpTone}" style="width:${Math.max(0, Math.min(100, accuracyPercent))}%"></span></div>
            </div>
          `;
        })
        .join("")
    : '<p class="muted">本次没有知识点统计。</p>';

  const wrongHtml = wrong.length
    ? wrong
        .map((item, idx) => {
          const options = Array.isArray(item.options) ? item.options : [];
          const userLetter = String(item.student_answer || "").trim().toUpperCase().match(/^[A-H]/)?.[0] || "";
          const correctLetter = String(item.correct_answer || "").trim().toUpperCase().match(/^[A-H]/)?.[0] || "";
          const optionsHtml =
            item.type === "choice" && options.length
              ? `<ul class="review-options">
                  ${options
                    .map((option) => {
                      const classes = [
                        option.label === correctLetter ? "is-correct" : "",
                        option.label === userLetter && option.label !== correctLetter ? "is-selected-wrong" : "",
                      ]
                        .filter(Boolean)
                        .join(" ");
                      return `<li class="${classes}"><span class="answer-letter">${esc(option.label)}</span><span>${esc(option.text)}</span>${option.label === correctLetter ? `<span class="option-verdict">${icon("check", 14)} 正确答案</span>` : option.label === userLetter ? '<span class="option-verdict">你的选择</span>' : ""}</li>`;
                    })
                    .join("")}
                </ul>`
              : "";
          const altNote = String(item.correct_answer || "").includes("||")
            ? '<p class="answer-alt-note">其他等价写法也可能被判定为正确。</p>'
            : "";
          return `
            <details class="review-card" ${idx === 0 ? "open" : ""}>
              <summary class="review-card__summary">
                <span class="review-no">${String(idx + 1).padStart(2, "0")}</span>
                <span class="review-summary-text"><strong>${esc(item.knowledge_point || "未分类")}</strong><small>${esc(typeLabel(item.type))} · ${esc(difficultyLabel(item.difficulty))}</small></span>
                <span class="review-verdict">${icon("alert", 15)} 答错</span>
                ${icon("chevronDown", 18, "review-chevron")}
              </summary>
              <div class="review-card__body">
                <div class="review-stem">${esc(item.stem_latex || "")}</div>
                ${formulaImageHtml(item.formula_image_url, "错题公式图")}
                ${optionsHtml}
                <div class="answer-compare">
                  <div class="answer-compare__box answer-compare__box--wrong"><span>你的答案</span><div>${displayAnswer(item, item.student_answer)}</div></div>
                  <div class="answer-compare__box answer-compare__box--right"><span>正确答案</span><div>${displayAnswer({ ...item, correct_answer: standardAnswerText(item) }, standardAnswerText(item))}</div></div>
                </div>
                ${altNote}
                <div class="analysis-block">
                  <h4>${icon("book", 16)} 解析</h4>
                  <p>${esc(item.analysis_latex || "这道题暂时没有解析，可向教师请教。")}</p>
                </div>
              </div>
            </details>
          `;
        })
        .join("")
    : `
      <div class="perfect-card card">
        <div class="perfect-card__icon">${icon("check", 30)}</div>
        <div><h3>本次全部答对，太棒了！</h3><p>可以继续挑战其他知识点，或者用“再测一次”检验这次的方法是否真正稳定。</p></div>
      </div>
    `;

  main.innerHTML = `
    <div class="result-view fade-in">
      <header class="page-head">
        <div>
          <p class="eyebrow">自测成绩</p>
          <h1>第 ${session.session_index || ""} 次自测结果</h1>
          <p class="page-subtitle">${esc(formatFullDate(session.created_at))} · 成绩已保存，可在学习轨迹中回看。</p>
        </div>
        <a href="#/trend" class="btn btn-ghost btn-sm back-link">${icon("chart", 16)} 学习轨迹</a>
      </header>
      ${isNew ? `<div class="success-banner">${icon("check", 18)} 本次自测已提交并计入成绩记录。每次自测独立保存，不会覆盖历史成绩。</div>` : ""}
      <section class="result-hero result-hero--${tone}">
        <div class="result-hero__ring">
          <div class="score-ring score-ring--hero" style="--ring-value:${Math.max(0, Math.min(100, percent))}" role="img" aria-label="本次得分率 ${percent}%">
            <div class="score-ring__inner"><span class="score-ring__value">${Math.round(percent)}<small>%</small></span></div>
          </div>
        </div>
        <div class="result-hero__copy">
          <p class="eyebrow eyebrow--light">本次得分率</p>
          <h2>${esc(copy.title)}</h2>
          <p>${esc(copy.text)}</p>
          <div class="result-hero__metrics">
            <span><strong>${session.correct_count}</strong><small>答对题数</small></span>
            <span><strong>${session.question_count}</strong><small>总题数</small></span>
            <span><strong>${esc(formatDuration(session.duration_seconds))}</strong><small>本次用时</small></span>
          </div>
        </div>
        <div class="result-hero__actions">
          <button type="button" class="btn btn-accent btn-lg" data-action="open-report" data-session-id="${esc(session.session_id)}">${icon("spark", 18)} 查看学习报告</button>
          <a href="#/quiz" class="btn btn-outline-light">再测一次 ${icon("arrowRight", 16)}</a>
        </div>
      </section>
      <div class="result-grid">
        <section class="card result-kp-card">
          <div class="section-head">
            <div><p class="eyebrow">本次表现</p><h2>知识点得分情况</h2></div>
          </div>
          <div class="result-kp-list">${kpHtml}</div>
        </section>
        <section class="card result-next-card">
          <p class="eyebrow">下一步</p>
          <h2>让报告告诉你：先练什么。</h2>
          <p>AI 学习报告会结合本次与历史记录，梳理趋势、知识点掌握和错题原因，并给出 3 条可执行建议。</p>
          <button type="button" class="btn btn-soft btn-block" data-action="open-report" data-session-id="${esc(session.session_id)}">查看学习报告 ${icon("arrowRight", 16)}</button>
          <p class="result-next-note">${icon("info", 14)} 报告基于真实测评数据生成，首次生成可能需要几秒钟。</p>
        </section>
      </div>
      <section class="wrong-section">
        <div class="section-head">
          <div><p class="eyebrow">错题回顾</p><h2>${wrong.length ? `本次有 ${wrong.length} 道题需要再看一遍` : "本次没有错题"}</h2></div>
          <span class="section-count">${wrong.length} / ${session.question_count}</span>
        </div>
        ${wrongHtml}
      </section>
      <div class="result-bottom-cta">
        <a href="#/home" class="btn btn-ghost">${icon("arrowLeft", 16)} 返回首页</a>
        <a href="#/reports" class="btn btn-ghost">查看全部学习报告 ${icon("arrowRight", 16)}</a>
      </div>
    </div>
  `;

  main.querySelectorAll('[data-action="open-report"]').forEach((button) => {
    button.addEventListener("click", () => {
      navigate(`/report/${encodeURIComponent(button.dataset.sessionId || session.session_id)}`);
    });
  });
  renderMath(main);
}
