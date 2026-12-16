/* 数径前端核心：存储、API、格式化、数学渲染、Markdown、弹窗与提示。 */

export const KNOWLEDGE_POINTS = [
  "函数、极限与连续",
  "一元函数微分学",
  "一元函数积分学",
  "多元函数微积分学",
  "无穷级数",
  "常微分方程",
  "向量代数与空间解析几何",
];

export const TYPE_LABELS = { choice: "选择题", blank: "填空题", solution: "解答题" };
export const DIFFICULTY_LABELS = { easy: "基础", medium: "中等", hard: "提高" };
export const TYPE_OPTIONS = [
  { value: "choice", label: "选择题" },
  { value: "blank", label: "填空题" },
  { value: "solution", label: "解答题" },
];
export const DIFFICULTY_OPTIONS = [
  { value: "easy", label: "基础" },
  { value: "medium", label: "中等" },
  { value: "hard", label: "提高" },
];

const STORAGE = {
  profile: "zsb.profile.v1",
  courseCode: "zsb.courseCode.v1",
  teacherCode: "zsb.teacherCode.v1",
  activeQuiz: "zsb.activeQuiz.v1",
  installDismissed: "zsb.installTipDismissed.v1",
};

function readStorage(storage, key, fallback = null) {
  try {
    const raw = storage.getItem(key);
    return raw === null ? fallback : raw;
  } catch {
    return fallback;
  }
}

function writeStorage(storage, key, value) {
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function removeStorage(storage, key) {
  try {
    storage.removeItem(key);
  } catch {
    // 忽略隐私模式下的存储异常
  }
}

export const store = {
  getProfile() {
    const raw = readStorage(localStorage, STORAGE.profile);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (typeof parsed?.student_id === "string" && parsed.student_id.trim()) {
        return { student_id: parsed.student_id.trim(), saved_at: parsed.saved_at || null };
      }
    } catch {
      // 损坏的存储按未登录处理
    }
    return null;
  },
  setProfile(studentId) {
    return writeStorage(
      localStorage,
      STORAGE.profile,
      JSON.stringify({ student_id: String(studentId).trim(), saved_at: new Date().toISOString() }),
    );
  },
  clearProfile() {
    removeStorage(localStorage, STORAGE.profile);
  },
  getCourseCode() {
    return (readStorage(localStorage, STORAGE.courseCode, "") || "").trim();
  },
  setCourseCode(code) {
    return writeStorage(localStorage, STORAGE.courseCode, String(code).trim());
  },
  clearCourseCode() {
    removeStorage(localStorage, STORAGE.courseCode);
  },
  getTeacherCode() {
    return (readStorage(sessionStorage, STORAGE.teacherCode, "") || "").trim();
  },
  setTeacherCode(code) {
    return writeStorage(sessionStorage, STORAGE.teacherCode, String(code).trim());
  },
  clearTeacherCode() {
    removeStorage(sessionStorage, STORAGE.teacherCode);
  },
  getQuiz() {
    const raw = readStorage(sessionStorage, STORAGE.activeQuiz);
    if (!raw) return null;
    try {
      const quiz = JSON.parse(raw);
      if (
        quiz &&
        Array.isArray(quiz.questions) &&
        quiz.questions.length > 0 &&
        quiz.questions.every((q) => q && typeof q.id === "string" && typeof q.stem_latex === "string")
      ) {
        return {
          ...quiz,
          answers: quiz.answers && typeof quiz.answers === "object" ? quiz.answers : {},
          current_index: Math.min(
            Math.max(0, Number(quiz.current_index) || 0),
            quiz.questions.length - 1,
          ),
        };
      }
    } catch {
      // 损坏的暂存记录忽略
    }
    return null;
  },
  setQuiz(quiz) {
    return writeStorage(sessionStorage, STORAGE.activeQuiz, JSON.stringify(quiz));
  },
  clearQuiz() {
    removeStorage(sessionStorage, STORAGE.activeQuiz);
  },
  isInstallTipDismissed() {
    return readStorage(localStorage, STORAGE.installDismissed) === "1";
  },
  dismissInstallTip() {
    writeStorage(localStorage, STORAGE.installDismissed, "1");
  },
};

export class ApiError extends Error {
  constructor(status, code, message, details = undefined) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/**
 * 同源 API 封装：自动带上 X-Course-Code，并把统一错误结构转换为 ApiError。
 */
export async function api(path, options = {}) {
  const {
    method = "GET",
    body,
    code,
    teacher = false,
    formData = null,
    signal,
    headers = {},
  } = options;
  const h = new Headers(headers);
  const accessCode =
    code !== undefined ? code : teacher ? store.getTeacherCode() : store.getCourseCode();
  if (accessCode) h.set("X-Course-Code", accessCode);
  h.set("Accept", "application/json");

  let payload;
  if (formData) payload = formData;
  else if (body !== undefined) {
    h.set("Content-Type", "application/json");
    payload = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(path, { method, headers: h, body: payload, signal });
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw new ApiError(0, "NETWORK_ERROR", "无法连接服务器，请检查网络后重试。");
  }

  const text = await response.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    throw new ApiError(response.status || 502, "BAD_RESPONSE", "服务器返回了无法识别的内容，请稍后重试。");
  }

  if (!response.ok || parsed?.ok === false) {
    const error = parsed?.error || {};
    throw new ApiError(
      response.status,
      error.code || "REQUEST_FAILED",
      error.message || `请求失败（HTTP ${response.status}）`,
      error.details,
    );
  }
  return parsed?.data ?? parsed;
}

/* ------------------------------- 图标 ------------------------------- */

const ICON_PATHS = {
  home: '<path d="M3 10.8 12 3l9 7.8"/><path d="M5.3 9.6V21h13.4V9.6"/><path d="M9.5 21v-6.2h5V21"/>',
  quiz: '<path d="M5 4h14v16H5z"/><path d="m8.5 9 1.5 1.5L12.8 7.7"/><path d="M8.5 14.5h7"/><path d="M8.5 17.5h4.5"/>',
  trend: '<path d="M4 19V5"/><path d="M4 19h16"/><path d="m7 15 4-4 3 2.5 5-6"/><circle cx="19" cy="7.5" r="1.2"/>',
  report: '<path d="m12 3 1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6L12 3Z"/><path d="m18.5 14 .8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z"/><path d="M5 15.5h5"/><path d="M5 19h3.5"/>',
  teacher: '<path d="M3 8.2 12 4l9 4.2-9 4.2L3 8.2Z"/><path d="M7 10.6V16c2.9 2.1 7.1 2.1 10 0v-5.4"/><path d="M21 8.5v6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4.5 21c.8-4 3.4-6.2 7.5-6.2s6.7 2.2 7.5 6.2"/>',
  arrowRight: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
  arrowLeft: '<path d="M19 12H5"/><path d="m11 18-6-6 6-6"/>',
  chevronRight: '<path d="m9 5 7 7-7 7"/>',
  chevronDown: '<path d="m5 9 7 7 7-7"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4"/><path d="M8 3v4"/><path d="M3 10h18"/>',
  check: '<path d="m5 12.5 4.4 4.4L19.5 6.8"/>',
  close: '<path d="m6 6 12 12"/><path d="m18 6-12 12"/>',
  upload: '<path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M4.5 15v4.5h15V15"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/><path d="M9 12h6"/><path d="M9 16h6"/>',
  download: '<path d="M12 4v12"/><path d="m7 11 5 5 5-5"/><path d="M4.5 19.5h15"/>',
  copy: '<rect x="8" y="8" width="11" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h2"/>',
  save: '<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v6h8V3"/><path d="M8 21v-7h8v7"/>',
  refresh: '<path d="M20 6v5h-5"/><path d="M4 18v-5h5"/><path d="M6.2 8.2A7 7 0 0 1 18.7 7L20 11"/><path d="M17.8 15.8A7 7 0 0 1 5.3 17L4 13"/>',
  trash: '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="m6.5 7 .8 13h9.4l.8-13"/><path d="M10 11v5"/><path d="M14 11v5"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  alert: '<path d="M12 3 2.8 20h18.4L12 3Z"/><path d="M12 9v5"/><circle cx="12" cy="17" r=".8" fill="currentColor" stroke="none"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="8" r=".8" fill="currentColor" stroke="none"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 8-8"/><path d="m16 7 2 2"/><path d="m13.5 9.5 2 2"/>',
  install: '<rect x="6" y="2.5" width="12" height="19" rx="2.6"/><path d="M10 18.5h4"/><path d="M12 7v6"/><path d="m9.5 10.5 2.5 2.5 2.5-2.5"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/>',
  book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M4 5.5v16"/><path d="M8 7.5h8"/><path d="M8 11.5h6"/>',
  spark: '<path d="m12 2.8 2 5.2 5.2 2-5.2 2-2 5.2-2-5.2-5.2-2 5.2-2 2-5.2Z"/><path d="m19 15 .8 2.2 2.2.8-2.2.8L19 21l-.8-2.2-2.2-.8 2.2-.8L19 15Z"/>',
  play: '<path d="m7 4 13 8-13 8V4Z"/>',
  chart: '<path d="M4 20V10"/><path d="M10 20V4"/><path d="M16 20v-7"/><path d="M22 20H2"/>',
  shield: '<path d="M12 3 4.5 6v5.6c0 4.4 2.7 7.5 7.5 9.4 4.8-1.9 7.5-5 7.5-9.4V6L12 3Z"/><path d="m8.5 12 2.4 2.4 4.7-5"/>',
  wifiOff: '<path d="m3 3 18 18"/><path d="M8.5 13.2A5 5 0 0 1 12 12"/><path d="M5 9.8a11 11 0 0 1 3.2-1.6"/><path d="M15 8.4a11 11 0 0 1 4 1.4"/><path d="M8.5 16.8a5 5 0 0 1 5.4-.6"/><circle cx="12" cy="20" r="1" fill="currentColor" stroke="none"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  loader: '<path d="M21 12a9 9 0 1 1-6.2-8.6"/>',
  filter: '<path d="M4 6h16"/><path d="M7 12h10"/><path d="M10 18h4"/>',
  external: '<path d="M13 5h6v6"/><path d="m19 5-9 9"/><path d="M11 7H5v12h12v-6"/>',
};

export function icon(name, size = 20, extraClass = "") {
  const inner = ICON_PATHS[name] || ICON_PATHS.info;
  return `<svg class="icon ${extraClass}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${inner}</svg>`;
}

/* ----------------------------- 基础工具 ----------------------------- */

const ESCAPE_MAP = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ESCAPE_MAP[char]);
}

export function qs(selector, root = document) {
  return root.querySelector(selector);
}

export function qsa(selector, root = document) {
  return [...root.querySelectorAll(selector)];
}

export function pad2(value) {
  return String(value).padStart(2, "0");
}

export function formatDate(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "时间未知";
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

export function formatDateTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "时间未知";
  return `${date.getMonth() + 1}月${date.getDate()}日 ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function formatFullDate(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "时间未知";
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  if (total < 60) return `${total} 秒`;
  const minutes = Math.floor(total / 60);
  const secs = total % 60;
  if (minutes < 60) return secs ? `${minutes} 分 ${secs} 秒` : `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const remain = minutes % 60;
  return remain ? `${hours} 小时 ${remain} 分` : `${hours} 小时`;
}

export function formatClock(totalSeconds) {
  const total = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  return hours > 0 ? `${hours}:${pad2(mins)}:${pad2(secs)}` : `${pad2(mins)}:${pad2(secs)}`;
}

/** rate 为 0–1 的小数，显示为整洁的整数百分比。 */
export function formatRatePercent(rate) {
  return `${Math.round((Number(rate) || 0) * 100)}%`;
}

/** percent 已经是 0–100 的数值。 */
export function formatPercentValue(percent, digits = 0) {
  const value = Number(percent) || 0;
  const fixed = value.toFixed(digits);
  return `${digits > 0 ? fixed.replace(/\.?0+$/, "") : Math.round(value)}%`;
}

export function scoreTone(rate) {
  const value = Number(rate) || 0;
  if (value >= 0.8) return "high";
  if (value >= 0.5) return "mid";
  return "low";
}

export function typeLabel(type) {
  return TYPE_LABELS[type] || type || "题目";
}

export function difficultyLabel(difficulty) {
  return DIFFICULTY_LABELS[difficulty] || difficulty || "中等";
}

export function initialsFor(name) {
  const text = String(name || "").trim();
  return text ? [...text][0].toUpperCase() : "学";
}

export function greetingByHour() {
  const hour = new Date().getHours();
  if (hour < 6) return "夜深了";
  if (hour < 12) return "上午好";
  if (hour < 14) return "中午好";
  if (hour < 18) return "下午好";
  return "晚上好";
}

export function shuffledCopy(list) {
  const result = [...list];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function parseHashInfo() {
  const raw = location.hash.startsWith("#") ? location.hash.slice(1) : "";
  const source = raw || "/home";
  const questionIndex = source.indexOf("?");
  let path = questionIndex >= 0 ? source.slice(0, questionIndex) : source;
  const query = new URLSearchParams(questionIndex >= 0 ? source.slice(questionIndex + 1) : "");
  if (!path.startsWith("/")) path = `/${path}`;
  if (path.length > 1) path = path.replace(/\/+$/, "");
  return { path, query, raw: source };
}

export function navigate(path) {
  const normalized = path.startsWith("#") ? path : `#${path.startsWith("/") ? path : `/${path}`}`;
  if (location.hash === normalized) {
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  } else {
    location.hash = normalized;
  }
}

export function isStandalone() {
  return (
    window.matchMedia?.("(display-mode: standalone)")?.matches ||
    window.navigator.standalone === true
  );
}

/* ----------------------------- 数学渲染 ----------------------------- */

const KATEX_OPTIONS = {
  delimiters: [
    { left: "$$", right: "$$", display: true },
    { left: "\\[", right: "\\]", display: true },
    { left: "$", right: "$", display: false },
    { left: "\\(", right: "\\)", display: false },
  ],
  throwOnError: false,
  errorColor: "#b45a35",
  strict: "ignore",
  trust: false,
  macros: { "\\R": "\\mathbb{R}", "\\dx": "\\,dx" },
};

export function mathRuntimeAvailable() {
  return typeof window !== "undefined" &&
    Boolean(window.katex) &&
    typeof window.renderMathInElement === "function";
}

/**
 * 使用本地 KaTeX auto-render 渲染 $...$、$$...$$、\(...\)、\[...\]。
 * 组件缺失或个别公式失败时不抛异常：保留 LaTeX 原文并追加可见提示。
 */
export function renderMath(root = document) {
  if (!root) return false;
  let ok = true;
  if (mathRuntimeAvailable()) {
    try {
      window.renderMathInElement(root, KATEX_OPTIONS);
    } catch (error) {
      console.warn("KaTeX auto-render failed:", error);
      ok = false;
    }
  } else {
    ok = false;
  }

  const host = root.nodeType === Node.ELEMENT_NODE ? root : document.body;
  if (!ok) {
    host.classList.add("math-fallback");
    if (!host.querySelector(":scope > .math-fallback-note")) {
      const note = document.createElement("p");
      note.className = "math-fallback-note";
      note.setAttribute("role", "status");
      note.textContent = "公式渲染组件未加载，当前显示 LaTeX 原文。请联网刷新页面；题目中的公式图片仍会正常显示。";
      host.prepend(note);
    }
  } else if (host.querySelector(".katex-error") && !host.querySelector(":scope > .math-error-note")) {
    const note = document.createElement("p");
    note.className = "math-error-note";
    note.setAttribute("role", "status");
    note.textContent = "部分公式无法自动渲染，已保留原始 LaTeX 文本，请核对公式写法。";
    host.prepend(note);
  }
  return ok;
}

export function formulaImageHtml(url, alt = "题目公式图") {
  if (!url) return "";
  // 只允许 http(s) 或站内路径；后端已校验，这里再做一次前端白名单。
  const safe = /^(https?:\/\/|\/(?!\/))/i.test(url) ? url : "";
  if (!safe) return "";
  return `<figure class="formula-figure"><img src="${esc(safe)}" alt="${esc(alt)}" loading="lazy" decoding="async" /><figcaption class="formula-figure__fallback">公式图片加载失败，请参考上方 LaTeX 题干。</figcaption></figure>`;
}

/* --------------------------- Markdown 渲染 --------------------------- */

const TOKEN_PATTERN = /ZSBMathToken(\d+)End/g;

function protectMath(markdown) {
  const tokens = [];
  const pattern =
    /(```[\s\S]*?```|`[^`\n]*`)|(\$\$[\s\S]*?\$\$)|(\\\[[\s\S]*?\\\])|(\\\([\s\S]*?\\\))|((?<!\\)\$(?!\$)[^$\n]+?(?<!\\)\$)/g;
  const text = String(markdown ?? "").replace(
    pattern,
    (match, code, display, bracketDisplay, bracketInline, inline) => {
      if (code) return code;
      if (!(display || bracketDisplay || bracketInline || inline)) return match;
      const token = `ZSBMathToken${tokens.length}End`;
      tokens.push(match);
      return token;
    },
  );
  return { text, tokens };
}

function restoreMathTokens(container, tokens) {
  if (!tokens.length) return;
  const textNodes = [];
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    if (/ZSBMathToken\d+End/.test(walker.currentNode.nodeValue || "")) {
      textNodes.push(walker.currentNode);
    }
  }
  for (const node of textNodes) {
    const parts = node.nodeValue.split(/(ZSBMathToken\d+End)/g);
    const fragment = document.createDocumentFragment();
    for (const part of parts) {
      if (!part) continue;
      const match = part.match(/^ZSBMathToken(\d+)End$/);
      if (match) {
        const span = document.createElement("span");
        span.className = "math-source";
        span.textContent = tokens[Number(match[1])] ?? "";
        fragment.appendChild(span);
      } else {
        fragment.appendChild(document.createTextNode(part));
      }
    }
    node.parentNode?.replaceChild(fragment, node);
  }
  void TOKEN_PATTERN;
}

/**
 * 将 Markdown 转为安全 HTML 并渲染其中的公式。
 * 公式先以占位符保护，避免 Markdown 的强调语法破坏 _ / * 等 LaTeX 字符。
 */
export function renderMarkdownInto(container, markdown) {
  if (!container) return;
  const source = String(markdown ?? "");
  const marked = window.marked;
  const purifier = window.DOMPurify;
  if (!marked || typeof marked.parse !== "function" || !purifier) {
    container.innerHTML = `<pre class="markdown-fallback">${esc(source)}</pre>`;
    renderMath(container);
    return;
  }

  const { text, tokens } = protectMath(source);
  let rawHtml;
  try {
    rawHtml = marked.parse(text, { gfm: true, breaks: true });
  } catch (error) {
    console.warn("Markdown parse failed:", error);
    container.innerHTML = `<pre class="markdown-fallback">${esc(source)}</pre>`;
    renderMath(container);
    return;
  }
  const clean = purifier.sanitize(rawHtml, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["style", "script", "iframe", "form", "input", "button", "textarea", "select"],
  });
  container.innerHTML = clean;
  restoreMathTokens(container, tokens);
  for (const link of container.querySelectorAll("a[href]")) {
    const href = link.getAttribute("href") || "";
    if (/^https?:\/\//i.test(href)) {
      link.setAttribute("target", "_blank");
      link.setAttribute("rel", "noopener noreferrer");
    }
  }
  renderMath(container);
}

/* ----------------------------- 提示与弹窗 ----------------------------- */

export function toast(message, type = "info", duration = 3800) {
  const stack = document.getElementById("toast-stack");
  if (!stack) return;
  const iconName = type === "success" ? "check" : type === "error" ? "alert" : "info";
  const node = document.createElement("div");
  node.className = `toast toast--${type}`;
  node.setAttribute("role", type === "error" ? "alert" : "status");
  node.innerHTML = `${icon(iconName, 18)}<span>${esc(message)}</span><button class="toast__close" type="button" aria-label="关闭提示">${icon("close", 15)}</button>`;
  const remove = () => {
    node.classList.add("is-leaving");
    window.setTimeout(() => node.remove(), 220);
  };
  node.querySelector(".toast__close")?.addEventListener("click", remove);
  stack.appendChild(node);
  window.setTimeout(remove, Math.max(2200, duration));
}

let activeDialog = null;

/**
 * 通用对话框。contentHtml 必须由调用方用 esc() 处理动态内容；按钮返回值通过 Promise 给出。
 */
export function openDialog({ title, contentHtml, actions = [], size = "normal", dismissible = true }) {
  if (activeDialog) {
    try {
      activeDialog.close();
    } catch {
      // ignore
    }
    activeDialog.remove();
  }
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = `modal modal--${size}`;
    const actionButtons = actions
      .map(
        (action, index) =>
          `<button type="button" class="btn ${action.variant || (action.primary ? "btn-primary" : "btn-ghost")}" data-dialog-value="${esc(action.value ?? String(index))}" data-dialog-index="${index}">${esc(action.label)}</button>`,
      )
      .join("");
    dialog.innerHTML = `
      <div class="modal__head">
        <h2 class="modal__title">${esc(title)}</h2>
        ${dismissible ? `<button type="button" class="icon-btn" data-dialog-close aria-label="关闭对话框">${icon("close", 20)}</button>` : ""}
      </div>
      <div class="modal__body">${contentHtml}</div>
      <div class="modal__actions">${actionButtons}</div>
    `;
    document.body.appendChild(dialog);
    activeDialog = dialog;
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      if (activeDialog === dialog) activeDialog = null;
      try {
        dialog.close();
      } catch {
        // ignore
      }
      dialog.remove();
      resolve(value);
    };
    dialog.addEventListener("click", (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      if (target.closest("[data-dialog-close]")) {
        finish(null);
        return;
      }
      const actionButton = target.closest("[data-dialog-index]");
      if (actionButton) {
        const action = actions[Number(actionButton.dataset.dialogIndex)];
        finish(actionButton.dataset.dialogValue ?? null);
      }
    });
    dialog.addEventListener("cancel", (event) => {
      if (!dismissible) event.preventDefault();
      else finish(null);
    });
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog && dismissible) finish(null);
    });
    dialog.showModal();
    const primary = dialog.querySelector(".btn-primary") || dialog.querySelector("[data-dialog-close]");
    primary?.focus();
  });
}

export async function confirmDialog({
  title,
  message,
  confirmText = "确认",
  cancelText = "取消",
  tone = "primary",
}) {
  const value = await openDialog({
    title,
    contentHtml: `<p class="modal__text">${esc(message)}</p>`,
    actions: [
      { label: cancelText, value: "cancel", variant: "btn-ghost" },
      {
        label: confirmText,
        value: "confirm",
        variant: tone === "danger" ? "btn-danger" : "btn-primary",
      },
    ],
  });
  return value === "confirm";
}

/* ------------------------------ 安装提示 ------------------------------ */

let deferredInstallPrompt = null;

if (typeof window !== "undefined") {
  // 捕获阶段监听 <img> 加载失败（error 不冒泡），用于公式图片降级提示。
  document.addEventListener(
    "error",
    (event) => {
      const target = event.target;
      if (target instanceof HTMLImageElement && target.closest(".formula-figure")) {
        target.closest(".formula-figure").classList.add("is-broken");
        target.remove();
      }
    },
    true,
  );
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    window.dispatchEvent(new CustomEvent("zsb-install-available"));
  });
  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    toast("数径已安装到桌面，可以从主屏幕直接打开。", "success");
  });
}

export async function installApp() {
  if (isStandalone()) {
    toast("数径已经在独立应用模式下运行。", "info");
    return;
  }
  if (deferredInstallPrompt) {
    const promptEvent = deferredInstallPrompt;
    deferredInstallPrompt = null;
    promptEvent.prompt();
    try {
      const choice = await promptEvent.userChoice;
      if (choice?.outcome === "accepted") toast("正在添加到桌面…", "success");
    } catch {
      // 某些浏览器不返回 userChoice，忽略即可
    }
    return;
  }
  await openDialog({
    title: "把数径添加到主屏幕",
    size: "normal",
    contentHtml: `
      <div class="install-guide">
        <div class="install-guide__row"><span class="install-guide__num">1</span><div><strong>Chrome / Edge 桌面端</strong><p>点击地址栏右侧的安装图标，或打开浏览器菜单，选择“安装数径” / “应用” → “将此站点作为应用安装”。</p></div></div>
        <div class="install-guide__row"><span class="install-guide__num">2</span><div><strong>Android Chrome</strong><p>打开浏览器菜单（⋮），选择“添加到主屏幕”或“安装应用”。</p></div></div>
        <div class="install-guide__row"><span class="install-guide__num">3</span><div><strong>iPhone / iPad Safari</strong><p>点击底部的“分享”按钮，然后选择“添加到主屏幕”。</p></div></div>
        <p class="install-guide__note">数径是 PWA：安装后可以全屏打开，并在离线时显示已缓存的应用界面。题库、成绩、报告仍需联网从服务器读取。</p>
      </div>
    `,
    actions: [{ label: "知道了", value: "ok", primary: true }],
  });
}
