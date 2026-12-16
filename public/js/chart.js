/* 学习轨迹：Chart.js 折线图 + 可访问的数据表；所有数值来自 Worker 从 D1 的聚合。 */
import {
  ApiError,
  KNOWLEDGE_POINTS,
  api,
  esc,
  formatDate,
  formatDateTime,
  formatDuration,
  formatPercentValue,
  icon,
  renderMath,
  scoreTone,
  store,
} from "./core.js";

const COLORS = {
  teal: "#176b61",
  coral: "#d97a4d",
  grid: "rgba(23, 51, 47, 0.09)",
  tick: "#6c7c75",
  paper: "#fffdf8",
  fillTeal: "rgba(23, 107, 97, 0.10)",
  fillCoral: "rgba(217, 122, 77, 0.10)",
};

function chartRuntimeAvailable() {
  return typeof window !== "undefined" && typeof window.Chart === "function";
}

function baseChartOptions(meta, points) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: "index", intersect: false },
    layout: { padding: { top: 12, right: 10, left: 2, bottom: 2 } },
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: "#17332f",
        titleColor: "#fffdf8",
        bodyColor: "#f0ecdf",
        padding: 12,
        cornerRadius: 10,
        displayColors: false,
        titleFont: { size: 12, weight: "600" },
        bodyFont: { size: 12 },
        callbacks: {
          title(items) {
            const item = items?.[0];
            const point = points[item?.dataIndex ?? 0];
            return point ? `第 ${point.session_index} 次 · ${formatDate(point.created_at)}` : "";
          },
          label(item) {
            const point = points[item.dataIndex];
            if (!point) return "";
            if (meta.kind === "overall") {
              return `得分率 ${formatPercentValue(point.score_rate_percent)}（答对 ${point.correct_count}/${point.total_questions} 题）`;
            }
            return `正确率 ${formatPercentValue(point.accuracy_percent)}（答对 ${point.correct}/${point.total} 题）`;
          },
          afterLabel(item) {
            const point = points[item.dataIndex];
            return meta.kind === "overall" && point
              ? `用时 ${formatDuration(point.duration_seconds || 0)}`
              : "";
          },
        },
      },
    },
    scales: {
      y: {
        min: 0,
        max: 100,
        border: { display: false },
        grid: { color: COLORS.grid, drawTicks: false },
        ticks: { stepSize: 25, color: COLORS.tick, padding: 8, callback: (value) => `${value}%` },
      },
      x: {
        border: { display: false },
        grid: { display: false },
        ticks: { color: COLORS.tick, maxRotation: 0, autoSkip: true, maxTicksLimit: 8, padding: 8 },
      },
    },
    animation: { duration: 500 },
    elements: { line: { borderJoinStyle: "round", borderCapStyle: "round" } },
  };
}

function createLineChart(canvas, labels, values, options, color, fill) {
  if (!canvas || !chartRuntimeAvailable()) return null;
  try {
    return new window.Chart(canvas.getContext("2d"), {
      type: "line",
      data: {
        labels,
        datasets: [
          {
            label: "走势",
            data: values,
            borderColor: color,
            backgroundColor: fill,
            borderWidth: 2.8,
            pointRadius: 4,
            pointHoverRadius: 6,
            pointBackgroundColor: COLORS.paper,
            pointBorderColor: color,
            pointBorderWidth: 2,
            pointHoverBackgroundColor: color,
            tension: 0.32,
            fill: true,
          },
        ],
      },
      options,
    });
  } catch (error) {
    console.warn("Chart.js render failed:", error);
    return null;
  }
}

function dataTable(headers, rows) {
  return `
    <div class="table-scroll">
      <table class="data-table">
        <thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead>
        <tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${esc(cell)}</td>`).join("")}</tr>`).join("")}</tbody>
      </table>
    </div>
  `;
}

function overallTable(points) {
  return dataTable(
    ["自测", "时间", "得分率", "答对/总题"],
    points.map((point) => [
      `第 ${point.session_index} 次`,
      formatDateTime(point.created_at),
      formatPercentValue(point.score_rate_percent),
      `${point.correct_count}/${point.total_questions}`,
    ]),
  );
}

function kpTable(points) {
  return dataTable(
    ["自测", "时间", "该知识点正确率", "答对/作答"],
    points.map((point) => [
      `第 ${point.session_index} 次`,
      formatDateTime(point.created_at),
      formatPercentValue(point.accuracy_percent),
      `${point.correct}/${point.total}`,
    ]),
  );
}

function emptyTrendView(completedCount) {
  const almost = completedCount === 1;
  return `
    <div class="empty-state card fade-in">
      <div class="empty-state__icon">${icon("chart", 34)}</div>
      <p class="eyebrow">学习轨迹</p>
      <h1>${almost ? "再完成 1 次自测，就能看到趋势" : "先完成两次自测，再来看看变化"}</h1>
      <p>${almost ? "你已经完成了 1 次自测。至少需要 2 次记录，折线图才会显示得分率的变化方向。" : "折线图需要至少 2 次自测记录。每一次成绩都会独立保存，数据直接来自你的真实作答。"}</p>
      <div class="empty-state__steps">
        <div class="${completedCount >= 1 ? "is-done" : ""}"><span>${completedCount >= 1 ? icon("check", 16) : "1"}</span><p>完成一次知识点自测</p></div>
        <div><span>2</span><p>再完成一次，解锁得分率与知识点趋势</p></div>
      </div>
      <div class="empty-state__actions">
        <a href="#/quiz" class="btn btn-primary btn-lg">${almost ? "再测一次" : "开始第一次自测"} ${icon("arrowRight", 17)}</a>
        ${almost ? '<a href="#/trend" class="btn btn-ghost">查看已有成绩</a>' : ""}
      </div>
    </div>
  `;
}

export async function renderTrend(main, ctx) {
  const profile = store.getProfile();
  if (!profile) return;
  const history = await api(`/api/sessions?student_id=${encodeURIComponent(profile.student_id)}`);
  if (!ctx.isCurrent()) return;

  const totalSessions = Number(history.stats?.total_sessions) || 0;
  if (totalSessions < 2) {
    main.innerHTML = `<div class="trend-view fade-in">${emptyTrendView(totalSessions)}</div>`;
    return;
  }

  const trend = Array.isArray(history.trend) ? history.trend : [];
  const seriesMap = history.knowledge_point_series || {};
  const summary = Array.isArray(history.knowledge_point_summary)
    ? history.knowledge_point_summary
    : [];
  const availableKps = KNOWLEDGE_POINTS.filter((kp) => Array.isArray(seriesMap[kp]) && seriesMap[kp].length);
  // 优先选择已有至少 2 次记录的知识点作为默认视图，让首屏能直接看到趋势。
  const withEnoughPoints = availableKps.filter((kp) => (seriesMap[kp] || []).length >= 2);
  const weakest = [...(withEnoughPoints.length ? withEnoughPoints : availableKps)].sort((a, b) => {
    const sa = summary.find((item) => item.knowledge_point === a)?.accuracy_percent ?? 0;
    const sb = summary.find((item) => item.knowledge_point === b)?.accuracy_percent ?? 0;
    return sa - sb;
  });
  let selectedKp = weakest[0] || availableKps.find((kp) => (seriesMap[kp] || []).length >= 2) || availableKps[0] || "";
  const runtime = chartRuntimeAvailable();
  const charts = [];

  const stats = history.stats || {};
  const historyRows = (history.sessions || []).slice(0, 20);
  const kpOptions = availableKps
    .map((kp) => {
      const item = summary.find((entry) => entry.knowledge_point === kp);
      const label = `${kp}${item ? `（${formatPercentValue(item.accuracy_percent)}）` : ""}`;
      return `<option value="${esc(kp)}" ${kp === selectedKp ? "selected" : ""}>${esc(label)}</option>`;
    })
    .join("");

  const historyHtml = historyRows
    .map((session) => {
      const tone = scoreTone(session.score_rate);
      return `
        <a class="history-item" href="#/result/${encodeURIComponent(session.session_id)}">
          <span class="history-no">第 ${session.session_index} 次</span>
          <div class="history-info">
            <strong>${esc(formatDateTime(session.created_at))}</strong>
            <small>答对 ${session.correct_count} / ${session.question_count} 题 · 用时 ${esc(formatDuration(session.duration_seconds))}</small>
          </div>
          <span class="score-pill score-pill--${tone}">${formatPercentValue(session.score_rate_percent)}</span>
          ${icon("chevronRight", 17)}
        </a>
      `;
    })
    .join("");

  main.innerHTML = `
    <div class="trend-view fade-in">
      <header class="page-head">
        <div>
          <p class="eyebrow">学习轨迹</p>
          <h1>把进步，画成看得见的线。</h1>
          <p class="page-subtitle">基于 D1 中你的真实自测记录聚合，回看每一次的变化，而不是凭感觉判断。</p>
        </div>
        <a href="#/quiz" class="btn btn-primary btn-sm">开始新的自测 ${icon("arrowRight", 16)}</a>
      </header>

      <section class="stats-grid trend-stats" aria-label="成绩概览">
        <div class="stat-card"><span class="stat-card__icon stat-card__icon--teal">${icon("quiz", 20)}</span><div><p>累计自测</p><strong>${totalSessions}<small>次</small></strong></div></div>
        <div class="stat-card"><span class="stat-card__icon stat-card__icon--coral">${icon("target", 20)}</span><div><p>平均得分率</p><strong>${formatPercentValue(stats.average_score_rate_percent)}</strong></div></div>
        <div class="stat-card"><span class="stat-card__icon stat-card__icon--gold">${icon("trend", 20)}</span><div><p>最近得分率</p><strong>${formatPercentValue(stats.latest_score_rate_percent)}</strong></div></div>
        <div class="stat-card"><span class="stat-card__icon stat-card__icon--sage">${icon("book", 20)}</span><div><p>累计作答</p><strong>${stats.total_questions || 0}<small>题</small></strong></div></div>
      </section>

      ${runtime ? "" : `<div class="runtime-note" role="status">${icon("info", 17)} 图表组件未加载：已为你展开可读的数据表，趋势数据仍然完整可见。请联网刷新页面以恢复折线图。</div>`}

      <section class="card chart-card">
        <div class="section-head chart-card__head">
          <div>
            <p class="eyebrow">得分率趋势</p>
            <h2>最近 ${trend.length} 次自测</h2>
            <p class="chart-subtitle">纵轴为得分率（%），横轴为自测序号。展示最近至多 20 次，记录完整保存在 D1。</p>
          </div>
          <div class="chart-legend"><span><i class="legend-line legend-line--teal"></i>得分率</span></div>
        </div>
        <div class="chart-wrap ${runtime ? "" : "is-hidden"}">
          <canvas id="score-chart" role="img" aria-label="最近 ${trend.length} 次自测得分率折线图。最新得分率 ${formatPercentValue(stats.latest_score_rate_percent)}。图表数据表可在下方展开查看。"></canvas>
        </div>
        <details class="chart-data" ${runtime ? "" : "open"}>
          <summary>查看图表数据</summary>
          ${overallTable(trend)}
        </details>
      </section>

      <section class="card chart-card">
        <div class="section-head chart-card__head">
          <div>
            <p class="eyebrow">知识点专练追踪</p>
            <h2>按知识点看正确率</h2>
            <p class="chart-subtitle">只统计包含该知识点的自测；至少需要 2 次记录才会绘制趋势。</p>
          </div>
          <label class="kp-select-label" for="kp-select">知识点
            <select id="kp-select" class="select-input">${kpOptions || '<option value="">暂无知识点记录</option>'}</select>
          </label>
        </div>
        <div id="kp-chart-meta" class="chart-meta"></div>
        <div id="kp-chart-area"></div>
      </section>

      <section class="history-section">
        <div class="section-head">
          <div><p class="eyebrow">成绩记录</p><h2>每次自测，都算数。</h2></div>
          <span class="section-count">共 ${totalSessions} 次${totalSessions > 20 ? " · 展示最近 20 次" : ""}</span>
        </div>
        <div class="history-list">${historyHtml}</div>
      </section>
    </div>
  `;

  // 整体得分率折线图（最近至多 20 次）
  const overallCanvas = main.querySelector("#score-chart");
  if (runtime && overallCanvas) {
    const options = baseChartOptions({ kind: "overall" }, trend);
    const chart = createLineChart(
      overallCanvas,
      trend.map((point) => `第${point.session_index}次`),
      trend.map((point) => Number(point.score_rate_percent) || 0),
      options,
      COLORS.teal,
      COLORS.fillTeal,
    );
    if (chart) charts.push(chart);
  }

  const kpArea = main.querySelector("#kp-chart-area");
  const kpMeta = main.querySelector("#kp-chart-meta");
  const kpSelect = main.querySelector("#kp-select");
  let kpChart = null;

  function renderKpChart() {
    if (!kpArea) return;
    if (kpChart) {
      try {
        kpChart.destroy();
      } catch {
        // ignore
      }
      kpChart = null;
    }
    const series = Array.isArray(seriesMap[selectedKp]) ? seriesMap[selectedKp] : [];
    const summaryItem = summary.find((item) => item.knowledge_point === selectedKp);
    if (kpMeta) {
      kpMeta.innerHTML = summaryItem
        ? `<span class="meta-chip">${icon("chart", 14)} 共 ${summaryItem.total} 题样本 · 平均正确率 ${formatPercentValue(summaryItem.accuracy_percent)}</span><span class="meta-chip">${icon("calendar", 14)} 出现于 ${summaryItem.sessions_count} 次自测</span>`
        : "";
    }
    if (!series.length) {
      kpArea.innerHTML = `<div class="chart-empty">${icon("chart", 28)}<p>还没有该知识点的作答记录。</p></div>`;
      return;
    }
    if (series.length < 2) {
      kpArea.innerHTML = `<div class="chart-empty">${icon("chart", 28)}<p>该知识点目前只有 1 次作答记录，再完成 1 次对应知识点的自测后即可查看趋势。</p><a href="#/quiz?kp=${encodeURIComponent(selectedKp)}" class="btn btn-soft btn-sm">去专项练习 ${icon("arrowRight", 15)}</a></div>`;
      return;
    }
    kpArea.innerHTML = `
      <div class="chart-wrap ${runtime ? "" : "is-hidden"}">
        <canvas id="kp-chart" role="img" aria-label="${esc(selectedKp)} 的正确率趋势，共 ${series.length} 次记录。图表数据表可在下方展开查看。"></canvas>
      </div>
      <details class="chart-data" ${runtime ? "" : "open"}>
        <summary>查看图表数据</summary>
        ${kpTable(series)}
      </details>
    `;
    if (runtime) {
      const canvas = kpArea.querySelector("#kp-chart");
      const options = baseChartOptions({ kind: "kp" }, series);
      kpChart = createLineChart(
        canvas,
        series.map((point) => `第${point.session_index}次`),
        series.map((point) => Number(point.accuracy_percent) || 0),
        options,
        COLORS.coral,
        COLORS.fillCoral,
      );
      if (kpChart) charts.push(kpChart);
    }
  }

  kpSelect?.addEventListener("change", () => {
    selectedKp = kpSelect.value;
    renderKpChart();
  });
  renderKpChart();

  ctx.onCleanup(() => {
    for (const chart of charts) {
      try {
        chart.destroy();
      } catch {
        // ignore
      }
    }
    charts.length = 0;
  });
  renderMath(main);
}
