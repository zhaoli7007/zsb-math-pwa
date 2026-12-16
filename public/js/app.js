/* 数径 SPA 入口：路由、应用壳、欢迎页、身份菜单与 PWA 注册。 */
import {
  api,
  confirmDialog,
  esc,
  icon,
  initialsFor,
  installApp,
  isStandalone,
  mathRuntimeAvailable,
  navigate,
  openDialog,
  parseHashInfo,
  renderMath,
  store,
  toast,
} from "./core.js";
import { renderHome, renderQuizPlay, renderQuizSetup, renderResult } from "./student.js";
import { renderTeacher } from "./teacher.js";
import { renderTrend } from "./chart.js";
import { renderReportHub, renderReportPage } from "./report.js";

const root = document.getElementById("app");
let routeSeq = 0;
let cleanups = [];
let currentRouteName = "home";

const NAV_ITEMS = [
  { key: "home", label: "首页", href: "#/home", iconName: "home" },
  { key: "quiz", label: "自测", href: "#/quiz", iconName: "quiz" },
  { key: "trend", label: "学习轨迹", href: "#/trend", iconName: "trend" },
  { key: "report", label: "学习报告", href: "#/reports", iconName: "report" },
];

function runCleanups() {
  const tasks = cleanups.splice(0).reverse();
  for (const task of tasks) {
    try {
      task();
    } catch (error) {
      console.warn("Route cleanup failed:", error);
    }
  }
}

function brandHtml(href) {
  return `
    <a class="brand" href="${href}" aria-label="数径首页">
      <span class="brand-mark" aria-hidden="true">∑</span>
      <span class="brand-text"><strong>数径</strong><small>ZSB MATH</small></span>
    </a>
  `;
}

function loadingHtml(label = "正在加载…") {
  return `<div class="page-loading"><span class="spinner" aria-hidden="true"></span><p>${esc(label)}</p></div>`;
}

function navLinksHtml(active, mobile = false) {
  return NAV_ITEMS.map((item) => {
    const isActive = item.key === active;
    const label = mobile && item.key === "trend" ? "轨迹" : mobile && item.key === "report" ? "报告" : item.label;
    return mobile
      ? `<a class="bottom-nav__item ${isActive ? "is-active" : ""}" href="${item.href}" ${isActive ? 'aria-current="page"' : ""}>${icon(item.iconName, 21)}<span>${esc(label)}</span></a>`
      : `<a class="nav-link ${isActive ? "is-active" : ""}" href="${item.href}" ${isActive ? 'aria-current="page"' : ""}>${icon(item.iconName, 17)}<span>${esc(item.label)}</span></a>`;
  }).join("");
}

function studentShellHtml(active, initialMain = loadingHtml()) {
  const profile = store.getProfile();
  const name = profile?.student_id || "同学";
  return `
    <div class="app-shell">
      <header class="app-header">
        <div class="container app-header__inner">
          ${brandHtml("#/home")}
          <nav class="main-nav" aria-label="主导航">${navLinksHtml(active)}</nav>
          <div class="app-header__right">
            <a class="header-teacher-link" href="#/teacher" aria-label="进入教师端" title="教师端">${icon("teacher", 18)}<span>教师端</span></a>
            <button type="button" class="user-chip" data-action="open-profile" aria-label="打开学习身份与设置">
              <span class="user-avatar">${esc(initialsFor(name))}</span>
              <span class="user-chip__text"><small>当前身份</small><strong>${esc(name)}</strong></span>
              ${icon("chevronDown", 15)}
            </button>
          </div>
        </div>
      </header>
      <main id="view" class="container main-content" tabindex="-1">${initialMain}</main>
      <nav class="bottom-nav" aria-label="移动端导航">${navLinksHtml(active, true)}</nav>
      <div class="offline-tip" id="offline-tip" hidden>${icon("wifiOff", 16)} 当前处于离线状态：已缓存页面仍可查看，题库、成绩和报告需联网读取。</div>
    </div>
  `;
}

function teacherShellHtml(initialMain = loadingHtml("正在验证教师权限…")) {
  const hasProfile = Boolean(store.getProfile());
  return `
    <div class="app-shell app-shell--teacher">
      <header class="app-header">
        <div class="container app-header__inner">
          ${brandHtml("#/teacher")}
          <div class="teacher-shell-label">${icon("teacher", 17)} 教师工作台</div>
          <div class="app-header__right">
            <a class="btn btn-ghost btn-sm" href="#/home">${icon("arrowLeft", 16)} <span>${hasProfile ? "返回学生端" : "学生入口"}</span></a>
          </div>
        </div>
      </header>
      <main id="view" class="container main-content main-content--teacher" tabindex="-1">${initialMain}</main>
    </div>
  `;
}

function welcomeHtml() {
  const savedProfile = store.getProfile();
  const savedCode = store.getCourseCode();
  const studentValue = savedProfile?.student_id || "";
  return `
    <div class="welcome-page">
      <header class="welcome-top container">
        ${brandHtml("#/home")}
        <div class="welcome-top__right">
          <span class="welcome-top__tag">生成式 AI × 高等数学</span>
          <a class="welcome-teacher-link" href="#/teacher">${icon("teacher", 17)} 教师端</a>
        </div>
      </header>
      <main class="welcome-main container">
        <section class="welcome-hero">
          <p class="eyebrow">专升本 · 高等数学 · 个性化学习</p>
          <h1>把每一次错题，<br />变成<span class="accent-italic">下一次得分。</span></h1>
          <p class="welcome-lead">数径用真实自测记录找到你的薄弱知识点，再用清晰的趋势和 AI 学情报告，告诉你下一步该练什么、怎么练。</p>
          <ul class="welcome-points">
            <li><span class="welcome-points__icon">${icon("target", 21)}</span><div><strong>按知识点自测</strong><p>七类考点随选，难度分层，每次都是独立记录。</p></div></li>
            <li><span class="welcome-points__icon">${icon("trend", 21)}</span><div><strong>看得见的真实趋势</strong><p>得分率与知识点正确率，全部来自你的 D1 测评数据。</p></div></li>
            <li><span class="welcome-points__icon">${icon("spark", 21)}</span><div><strong>可执行的 AI 学习报告</strong><p>不止告诉你哪里弱，还给出优先级与具体行动。</p></div></li>
          </ul>
          <div class="welcome-visual" aria-hidden="true">
            <span class="welcome-visual__caption">学习闭环示意</span>
            <div class="welcome-visual__card">
              <div class="welcome-visual__head"><div><small>最近 5 次</small><strong>得分率趋势</strong></div><span class="visual-trend">${icon("trend", 15)} 稳步向上</span></div>
              <svg viewBox="0 0 360 110" class="visual-chart" focusable="false">
                <defs>
                  <linearGradient id="welcome-chart-fill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#e9b65a" stop-opacity=".34" />
                    <stop offset="100%" stop-color="#e9b65a" stop-opacity="0" />
                  </linearGradient>
                </defs>
                <path d="M10 90 C45 82 52 68 86 72 S136 60 164 63 S207 44 238 48 S286 26 350 20 L350 110 L10 110 Z" fill="url(#welcome-chart-fill)" />
                <path d="M10 90 C45 82 52 68 86 72 S136 60 164 63 S207 44 238 48 S286 26 350 20" fill="none" stroke="#e9b65a" stroke-width="3" stroke-linecap="round" />
                <circle cx="238" cy="48" r="5" fill="#fffdf8" stroke="#e9b65a" stroke-width="3" />
                <circle cx="350" cy="20" r="5" fill="#fffdf8" stroke="#e9b65a" stroke-width="3" />
              </svg>
              <div class="welcome-visual__pills"><span><i class="dot dot--teal"></i>函数与极限 <b>82%</b></span><span><i class="dot dot--coral"></i>无穷级数 <b>46%</b></span></div>
            </div>
            <span class="welcome-float welcome-float--one">${icon("spark", 15)} AI 学情报告</span>
            <span class="welcome-float welcome-float--two">${icon("check", 15)} 每次自测独立保存</span>
          </div>
        </section>

        <section class="auth-card">
          <p class="eyebrow">开始学习</p>
          <h2>进入你的学习空间</h2>
          <p class="auth-card__lead">不用注册。输入课程口令和姓名/学号，就能开始第一次自测。</p>
          <form id="onboarding-form" novalidate>
            <input type="text" name="username" autocomplete="username" value="zsb-student" hidden />
            <label class="field" for="onboard-code">
              <span>课程口令</span>
              <div class="input-with-icon">${icon("key", 18)}<input id="onboard-code" name="course_code" type="password" class="input input--with-icon" placeholder="请输入教师提供的课程口令" value="${esc(savedCode)}" autocomplete="current-password" maxlength="120" required /></div>
              <small class="field-hint">初始默认口令为 <code>zsb2026</code>；如果教师修改过，请以课堂通知为准。</small>
            </label>
            <label class="field" for="onboard-student">
              <span>姓名 / 学号 <small>将作为你的 student_id</small></span>
              <div class="input-with-icon">${icon("user", 18)}<input id="onboard-student" name="student_id" type="text" class="input input--with-icon" placeholder="例如：张同学 或 2026001" value="${esc(studentValue)}" autocomplete="nickname" maxlength="64" required /></div>
              <small class="field-hint">请使用老师能识别的姓名或学号，便于查看自己的成绩记录。</small>
            </label>
            <p class="form-error" id="onboard-error" role="alert" hidden></p>
            <button type="submit" class="btn btn-primary btn-lg btn-block" id="onboard-submit">进入学习空间 ${icon("arrowRight", 18)}</button>
          </form>
          <div class="auth-card__note">${icon("shield", 16)}<p>只保存课程口令与本机学习身份；不收集手机号、邮箱等个人信息。</p></div>
          <div class="auth-card__divider"><span>其他入口</span></div>
          <a href="#/teacher" class="auth-teacher-link">${icon("teacher", 18)} 我是教师，进入教师工作台 ${icon("arrowRight", 16)}</a>
        </section>
      </main>
      <footer class="welcome-footer container">
        <span>数径 · 让每一次练习都有据可依</span>
        <span>Cloudflare Workers + D1 · PWA</span>
      </footer>
    </div>
  `;
}

function renderWelcome(seq) {
  document.title = "数径 · 专升本数学个性化辅导";
  root.innerHTML = welcomeHtml();
  renderMath(root);
  const form = root.querySelector("#onboarding-form");
  const codeInput = root.querySelector("#onboard-code");
  const studentInput = root.querySelector("#onboard-student");
  const errorEl = root.querySelector("#onboard-error");
  const submit = root.querySelector("#onboard-submit");
  let busy = false;

  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy) return;
    const code = String(codeInput?.value || "").trim();
    const studentId = String(studentInput?.value || "").trim();
    const showError = (message) => {
      if (errorEl) {
        errorEl.textContent = message;
        errorEl.hidden = false;
      }
    };
    if (errorEl) errorEl.hidden = true;
    if (!code) {
      showError("请输入课程口令。");
      codeInput?.focus();
      return;
    }
    if (!studentId) {
      showError("请输入姓名或学号，作为你的 student_id。");
      studentInput?.focus();
      return;
    }
    if (studentId.length > 64 || /[\u0000-\u001f\u007f]/.test(studentId)) {
      showError("姓名/学号需为 1–64 个可见字符。");
      studentInput?.focus();
      return;
    }
    busy = true;
    if (submit) {
      submit.disabled = true;
      submit.innerHTML = `正在验证…`;
    }
    try {
      await api("/api/questions?limit=1", { code });
      if (seq !== routeSeq) return;
      store.setCourseCode(code);
      store.setProfile(studentId);
      toast(`欢迎，${studentId}。开始你的第一次学习吧。`, "success");
      navigate("/home");
    } catch (error) {
      if (seq !== routeSeq) return;
      busy = false;
      if (submit) {
        submit.disabled = false;
        submit.innerHTML = `进入学习空间 ${icon("arrowRight", 18)}`;
      }
      showError(error?.message || "验证失败，请稍后重试。");
      if (error?.code === "INVALID_COURSE_CODE") {
        codeInput?.focus();
        codeInput?.select?.();
      }
    }
  });
}

function showRouteError(main, ctx, error) {
  const isAuth = error?.status === 401 && error?.code === "INVALID_COURSE_CODE";
  const isTeacherAuth = error?.status === 403 || (error?.status === 401 && currentRouteName === "teacher");
  const heading = isAuth
    ? "课程口令需要重新验证"
    : isTeacherAuth
      ? "教师口令需要重新验证"
      : "页面加载遇到了一点问题";
  const message = error?.message || "请稍后重试。";
  main.innerHTML = `
    <div class="error-state card fade-in" role="alert">
      <div class="error-state__icon">${icon(isAuth || isTeacherAuth ? "key" : "alert", 32)}</div>
      <p class="eyebrow">数径</p>
      <h1>${esc(heading)}</h1>
      <p class="error-state__message">${esc(message)}</p>
      <p class="error-state__code">${esc(error?.code || "UNKNOWN_ERROR")}</p>
      <div class="empty-state__actions">
        ${isAuth ? `<button type="button" class="btn btn-primary btn-lg" data-error-action="reauth">重新输入课程口令</button>` : isTeacherAuth ? `<button type="button" class="btn btn-primary btn-lg" data-error-action="reteacher">重新验证教师口令</button>` : `<button type="button" class="btn btn-primary btn-lg" data-error-action="retry">${icon("refresh", 17)} 再试一次</button>`}
        <a href="#/home" class="btn btn-ghost">返回首页</a>
      </div>
    </div>
  `;
  main.querySelector('[data-error-action="retry"]')?.addEventListener("click", () => {
    navigate(location.hash.replace(/^#/, "") || "/home");
  });
  main.querySelector('[data-error-action="reauth"]')?.addEventListener("click", () => {
    store.clearCourseCode();
    store.clearProfile();
    navigate("/welcome");
  });
  main.querySelector('[data-error-action="reteacher"]')?.addEventListener("click", () => {
    store.clearTeacherCode();
    navigate("/teacher");
  });
  void ctx;
  renderMath(main);
}

function notFoundHtml() {
  return `
    <div class="empty-state card fade-in">
      <div class="empty-state__icon">${icon("search", 32)}</div>
      <p class="eyebrow">404</p>
      <h1>没有找到这个页面</h1>
      <p>链接可能已经变化。回到学习首页，继续你的自测与学习轨迹吧。</p>
      <div class="empty-state__actions"><a href="#/home" class="btn btn-primary">返回首页</a></div>
    </div>
  `;
}

function matchRoute(path) {
  if (path === "/" || path === "/home") {
    return { name: "home", view: renderHome, active: "home", title: "学习首页", loading: "正在读取你的学习数据…" };
  }
  if (path === "/quiz") {
    return { name: "quiz", view: renderQuizSetup, active: "quiz", title: "选择自测", loading: "正在准备题库…" };
  }
  if (path === "/quiz/take") {
    return { name: "quiz-take", view: renderQuizPlay, active: "quiz", title: "答题中" };
  }
  let match = path.match(/^\/result\/([^/]+)$/);
  if (match) {
    return { name: "result", view: renderResult, active: "quiz", title: "自测成绩", params: [match[1]] };
  }
  if (path === "/trend") {
    return { name: "trend", view: renderTrend, active: "trend", title: "学习轨迹", loading: "正在汇总成绩趋势…" };
  }
  if (path === "/reports") {
    return { name: "reports", view: renderReportHub, active: "report", title: "学习报告", loading: "正在读取学习报告列表…" };
  }
  match = path.match(/^\/report\/([^/]+)$/);
  if (match) {
    return { name: "report", view: renderReportPage, active: "report", title: "AI 学习报告", params: [match[1]] };
  }
  return null;
}

async function handleRoute() {
  const seq = ++routeSeq;
  runCleanups();
  cleanups = [];
  window.scrollTo(0, 0);
  const hashInfo = parseHashInfo();
  const profile = store.getProfile();

  // 教师端独立于学生身份存在：没有 student profile 也可以进入教师工作台。
  if (hashInfo.path === "/teacher") {
    currentRouteName = "teacher";
    document.title = "教师工作台 · 数径";
    root.innerHTML = teacherShellHtml();
    const main = root.querySelector("#view");
    const ctx = makeContext(seq, [], hashInfo.query);
    try {
      await renderTeacher(main, ctx);
    } catch (error) {
      if (seq === routeSeq) showRouteError(main, ctx, error);
    }
    return;
  }

  if (!profile || hashInfo.path === "/welcome") {
    currentRouteName = "welcome";
    renderWelcome(seq);
    return;
  }

  const route = matchRoute(hashInfo.path);
  currentRouteName = route?.name || "not-found";
  const active = route?.active || "";
  document.title = route?.title ? `${route.title} · 数径` : "数径 · 专升本数学个性化辅导";
  root.innerHTML = studentShellHtml(active, route ? loadingHtml(route.loading || "正在加载…") : "");
  const main = root.querySelector("#view");
  const ctx = makeContext(seq, route?.params || [], hashInfo.query);
  if (!route) {
    main.innerHTML = notFoundHtml();
    return;
  }
  try {
    await route.view(main, ctx);
  } catch (error) {
    if (seq !== routeSeq) return;
    showRouteError(main, ctx, error);
  }
}

function makeContext(seq, params, query) {
  return {
    params,
    query,
    isCurrent: () => seq === routeSeq,
    onCleanup(fn) {
      if (typeof fn === "function" && seq === routeSeq) cleanups.push(fn);
    },
  };
}

async function openProfileMenu() {
  const profile = store.getProfile();
  if (!profile) return;
  const value = await openDialog({
    title: "学习身份与设置",
    contentHtml: `
      <div class="profile-sheet">
        <div class="profile-sheet__identity">
          <span class="user-avatar user-avatar--large">${esc(initialsFor(profile.student_id))}</span>
          <div><small>当前 student_id</small><strong>${esc(profile.student_id)}</strong><p>成绩与学习报告按这个身份保存在服务器。</p></div>
        </div>
        <div class="profile-sheet__option"><span>${icon("teacher", 18)}</span><div><strong>教师工作台</strong><small>导入 Word 题库、校对并发布题目</small></div></div>
        <div class="profile-sheet__option"><span>${icon("install", 18)}</span><div><strong>添加到主屏幕</strong><small>${isStandalone() ? "当前已作为独立应用运行" : "像应用一样全屏打开数径"}</small></div></div>
        <p class="profile-sheet__note">${icon("shield", 15)} 切换学习身份不会删除服务器上已有的成绩；再次用同一 student_id 进入即可找回。</p>
      </div>
    `,
    actions: [
      { label: "进入教师端", value: "teacher", variant: "btn-soft" },
      { label: "安装到桌面", value: "install", variant: "btn-ghost" },
      { label: "切换学习身份", value: "switch", variant: "btn-ghost" },
      { label: "关闭", value: "close", variant: "btn-primary" },
    ],
  });
  if (value === "teacher") {
    navigate("/teacher");
  } else if (value === "install") {
    await installApp();
  } else if (value === "switch") {
    const ok = await confirmDialog({
      title: "切换学习身份？",
      message: "你会退出当前学生身份并回到欢迎页，需要重新输入课程口令和姓名/学号。原身份的自测成绩仍保存在服务器，不会丢失。",
      confirmText: "退出并切换",
      cancelText: "取消",
      tone: "danger",
    });
    if (!ok) return;
    store.clearProfile();
    store.clearCourseCode();
    store.clearTeacherCode();
    navigate("/welcome");
    toast("已退出当前学习身份。", "info");
  }
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  const register = () => {
    navigator.serviceWorker.register("/sw.js").catch((error) => {
      console.warn("Service Worker registration failed:", error);
    });
  };
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });
}

function showRuntimeNoticeIfNeeded() {
  if (mathRuntimeAvailable()) return;
  const notice = document.createElement("div");
  notice.className = "runtime-banner";
  notice.setAttribute("role", "status");
  notice.textContent = "公式渲染组件未能加载：公式会以 LaTeX 原文显示。请检查网络后刷新页面。";
  document.body.prepend(notice);
}

function bindGlobalEvents() {
  root.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target.closest('[data-action="open-profile"]') : null;
    if (target) void openProfileMenu();
  });
  window.addEventListener("zsb-open-profile", () => {
    void openProfileMenu();
  });
  window.addEventListener("hashchange", () => {
    void handleRoute();
  });
  window.addEventListener("online", () => {
    document.getElementById("offline-tip")?.setAttribute("hidden", "");
    toast("网络已恢复。", "success");
  });
  window.addEventListener("offline", () => {
    document.getElementById("offline-tip")?.removeAttribute("hidden");
    toast("网络已断开，离线时无法读取题库、成绩和生成报告。", "info", 5000);
  });
  document.getElementById("skip-link")?.addEventListener("click", () => {
    const main = document.querySelector("main");
    if (main) {
      main.focus({ preventScroll: true });
      main.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });
  if (!navigator.onLine) {
    window.setTimeout(() => document.getElementById("offline-tip")?.removeAttribute("hidden"), 800);
  }
}

// 初始化
bindGlobalEvents();
showRuntimeNoticeIfNeeded();
registerServiceWorker();
void handleRoute();
