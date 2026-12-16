/* 教师工作台：口令门、Word/JSON 导入、预览校对、批量发布与题库管理。 */
import {
  DIFFICULTY_OPTIONS,
  KNOWLEDGE_POINTS,
  TYPE_OPTIONS,
  api,
  confirmDialog,
  difficultyLabel,
  esc,
  formatDateTime,
  icon,
  renderMath,
  store,
  toast,
  typeLabel,
} from "./core.js";
import {
  parseDocxFile,
  parseJsonQuestionBank,
  toPreviewDraft,
  validateDraftForPublish,
} from "./docx-parser.js";

const TYPE_VALUES = TYPE_OPTIONS.map((item) => item.value);
const DIFFICULTY_VALUES = DIFFICULTY_OPTIONS.map((item) => item.value);
const OPTION_LABELS = ["A", "B", "C", "D", "E", "F", "G", "H"];

function sanitizeStatus(text) {
  return esc(text);
}

function loadingBlock(text) {
  return `<div class="loading-state"><span class="spinner" aria-hidden="true"></span><p>${esc(text)}</p></div>`;
}

/* ------------------------------ 教师口令门 ------------------------------ */

function renderTeacherGate(main, ctx, initialError = "") {
  const prefilled = store.getTeacherCode() || store.getCourseCode() || "";
  main.innerHTML = `
    <div class="teacher-gate-wrap fade-in">
      <section class="card teacher-gate">
        <div class="teacher-gate__icon">${icon("teacher", 30)}</div>
        <p class="eyebrow">教师工作台</p>
        <h1>先验证教师口令</h1>
        <p class="teacher-gate__lead">进入后可以上传 Word 题库、在预览中校对，并批量发布到学生题库。</p>
        <form id="teacher-gate-form" novalidate>
          <input type="text" name="username" autocomplete="username" value="zsb-teacher" hidden />
          <label class="field">
            <span>教师口令</span>
            <input type="password" id="teacher-code-input" class="input" autocomplete="current-password" placeholder="输入教师口令" value="${esc(prefilled)}" maxlength="120" required />
          </label>
          <p class="field-error" id="teacher-gate-error" role="alert" ${initialError ? "" : "hidden"}>${esc(initialError)}</p>
          <button type="submit" class="btn btn-primary btn-lg btn-block" id="teacher-gate-submit">进入教师工作台 ${icon("arrowRight", 18)}</button>
        </form>
        <p class="teacher-gate__note">${icon("info", 15)} 未单独配置 <code>TEACHER_CODE</code> 时，教师口令与课程口令相同。口令只保存在当前浏览器会话中。</p>
        <div class="teacher-gate__footer">
          <a href="#/home" class="text-link">${icon("arrowLeft", 15)} 返回学生端</a>
        </div>
      </section>
      <aside class="teacher-gate__side">
        <div class="gate-feature"><span>${icon("upload", 22)}</span><div><strong>Word 上传解析</strong><p>按题号拆分题目，OMML 公式尽量转为 LaTeX。</p></div></div>
        <div class="gate-feature"><span>${icon("quiz", 22)}</span><div><strong>预览再发布</strong><p>题干、选项、答案、解析、知识点、难度均可校对。</p></div></div>
        <div class="gate-feature"><span>${icon("shield", 22)}</span><div><strong>学生端不泄露答案</strong><p>答案与解析只在提交后随成绩返回。</p></div></div>
      </aside>
    </div>
  `;
  const form = main.querySelector("#teacher-gate-form");
  const input = main.querySelector("#teacher-code-input");
  const errorEl = main.querySelector("#teacher-gate-error");
  const submit = main.querySelector("#teacher-gate-submit");
  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const code = String(input?.value || "").trim();
    if (!code) {
      if (errorEl) {
        errorEl.textContent = "请输入教师口令。";
        errorEl.hidden = false;
      }
      input?.focus();
      return;
    }
    if (errorEl) errorEl.hidden = true;
    if (submit) {
      submit.disabled = true;
      submit.textContent = "正在验证…";
    }
    try {
      await api("/api/questions?status=all&include_answers=1&limit=1", { code });
      if (!ctx.isCurrent()) return;
      store.setTeacherCode(code);
      await renderTeacher(main, ctx);
    } catch (error) {
      if (errorEl) {
        errorEl.textContent = error?.message || "教师口令验证失败，请稍后重试。";
        errorEl.hidden = false;
      }
      if (submit) {
        submit.disabled = false;
        submit.innerHTML = `进入教师工作台 ${icon("arrowRight", 18)}`;
      }
      input?.focus();
    }
  });
  input?.focus();
}

/* ------------------------------ 工作台入口 ------------------------------ */

export async function renderTeacher(main, ctx) {
  let teacherCode = store.getTeacherCode();
  if (teacherCode) {
    main.innerHTML = `<div class="page-loading">${loadingBlock("正在验证教师权限…")}</div>`;
    try {
      await api("/api/questions?status=all&include_answers=1&limit=1", { teacher: true });
    } catch (error) {
      if (error?.status === 401 || error?.status === 403) {
        store.clearTeacherCode();
        teacherCode = "";
      } else {
        throw error;
      }
    }
    if (!ctx.isCurrent()) return;
  }
  if (!teacherCode) {
    renderTeacherGate(main, ctx);
    return;
  }
  renderTeacherWorkspace(main, ctx);
}

/* ------------------------------ 工作台 UI ------------------------------ */

function optionRowHtml(option) {
  const label = OPTION_LABELS.includes(option?.label) ? option.label : "A";
  return `
    <div class="option-edit-row">
      <select class="input input--sm option-label" aria-label="选项字母">
        ${OPTION_LABELS.map((item) => `<option value="${item}" ${item === label ? "selected" : ""}>${item}</option>`).join("")}
      </select>
      <input class="input input--sm option-text" type="text" value="${esc(option?.text || "")}" placeholder="选项内容，支持 $...$ 公式" aria-label="选项内容" />
      <button type="button" class="icon-btn icon-btn--tiny" data-action="remove-option" aria-label="删除此选项">${icon("close", 16)}</button>
    </div>
  `;
}

function optionRowsHtml(question) {
  const options = Array.isArray(question.options) ? [...question.options] : [];
  if (question.type === "choice" && options.length === 0) {
    for (const label of ["A", "B", "C", "D"]) options.push({ label, text: "" });
  }
  return options.map(optionRowHtml).join("");
}

function selected(value, current) {
  return value === current ? " selected" : "";
}

function draftCardHtml(question, index) {
  const notes = Array.isArray(question.notes) ? question.notes : [];
  return `
    <article class="draft-card" data-draft-key="${esc(question._key)}">
      <header class="draft-card__head">
        <div class="draft-card__title">
          <span class="draft-number">${String(index + 1).padStart(2, "0")}</span>
          <div><strong>第 <span class="draft-number-text">${index + 1}</span> 题</strong><small>预览草稿 · 修改后确认发布</small></div>
        </div>
        <button type="button" class="icon-btn icon-btn--tiny" data-action="remove-draft" aria-label="从预览中移除第 ${index + 1} 题">${icon("close", 17)}</button>
      </header>
      ${
        notes.length
          ? `<div class="draft-notes">${icon("alert", 17)}<div><strong>解析提示</strong><ul>${notes.map((note) => `<li>${esc(note)}</li>`).join("")}</ul></div></div>`
          : ""
      }
      <div class="draft-fields draft-fields--meta">
        <label class="field">
          <span>题型 <em>*</em></span>
          <select class="input input--sm" data-field="type">
            ${TYPE_OPTIONS.map((item) => `<option value="${item.value}"${selected(item.value, question.type)}>${esc(item.label)}</option>`).join("")}
          </select>
        </label>
        <label class="field">
          <span>知识点 <em>*</em></span>
          <select class="input input--sm" data-field="knowledge_point">
            <option value="">请选择知识点</option>
            ${KNOWLEDGE_POINTS.map((kp) => `<option value="${esc(kp)}"${selected(kp, question.knowledge_point)}>${esc(kp)}</option>`).join("")}
          </select>
        </label>
        <label class="field">
          <span>难度 <em>*</em></span>
          <select class="input input--sm" data-field="difficulty">
            ${DIFFICULTY_OPTIONS.map((item) => `<option value="${item.value}"${selected(item.value, question.difficulty)}>${esc(item.label)}</option>`).join("")}
          </select>
        </label>
      </div>
      <label class="field">
        <span>题干（文本与 LaTeX，公式使用 <code>$...$</code>） <em>*</em></span>
        <textarea class="input draft-textarea" rows="3" data-field="stem_latex" placeholder="请输入题干">${esc(question.stem_latex || "")}</textarea>
      </label>
      <div class="choice-options-editor" data-options-editor ${question.type === "choice" ? "" : "hidden"}>
        <div class="options-editor__head"><span>选项 <em>*</em></span><small>至少 2 个，字母不能重复</small></div>
        <div class="option-edit-list">${optionRowsHtml(question)}</div>
        <button type="button" class="btn btn-ghost btn-sm" data-action="add-option">${icon("plus", 15)} 添加选项</button>
      </div>
      <div class="draft-fields draft-fields--two">
        <label class="field">
          <span>答案 <em>*</em></span>
          <input class="input" type="text" data-field="answer_latex" value="${esc(question.answer_latex || "")}" placeholder="选择题填 A/B/C/D；其他题型填最终结果" autocomplete="off" />
          <small class="field-hint">填空/解答题可用 <code>||</code> 分隔多个可接受答案。</small>
        </label>
        <label class="field">
          <span>公式图片地址（可选）</span>
          <input class="input" type="url" data-field="formula_image_url" value="${esc(question.formula_image_url || "")}" placeholder="https://… 或 /images/…" autocomplete="off" />
          <small class="field-hint">无法转成 LaTeX 的图片公式可填这里，学生端会作为降级图展示。</small>
        </label>
      </div>
      <label class="field">
        <span>解析（用于错题回顾与报告归因） <em>*</em></span>
        <textarea class="input draft-textarea" rows="3" data-field="analysis_latex" placeholder="请输入解析，支持 $...$ 公式">${esc(question.analysis_latex || "")}</textarea>
      </label>
      <p class="draft-card__error" role="alert" hidden></p>
    </article>
  `;
}

function previewHtml(questions, topWarnings, stats) {
  const warnings = Array.isArray(topWarnings) ? topWarnings : [];
  const count = questions.length;
  return `
    <div class="preview-block" id="preview-block">
      <div class="preview-head">
        <div>
          <p class="eyebrow">预览与人工校对</p>
          <h2>识别到 <span id="preview-count">${count}</span> 道题</h2>
          <p>请逐项检查题干、选项、答案、解析、知识点和难度。发布前所有标 <em>*</em> 的字段都必须完整。</p>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" data-action="clear-preview">${icon("trash", 15)} 清空预览</button>
      </div>
      ${
        warnings.length
          ? `<details class="parse-warnings"><summary>${icon("alert", 16)} 有 ${warnings.length} 条需要留意的解析提示</summary><ul>${warnings.map((w) => `<li>${esc(w)}</li>`).join("")}</ul></details>`
          : ""
      }
      <div class="draft-list" id="draft-list">
        ${questions.map((question, index) => draftCardHtml(question, index)).join("")}
      </div>
      <div class="preview-actions">
        <p>${icon("shield", 15)} 发布后学生端仅能读取公开题目；答案和解析只在提交后返回。</p>
        <div class="preview-actions__buttons">
          <button type="button" class="btn btn-ghost" data-action="save-drafts">仅保存为草稿</button>
          <button type="button" class="btn btn-primary btn-lg" data-action="publish-drafts">${icon("check", 18)} 确认并批量发布（<span id="publish-count">${count}</span>）</button>
        </div>
      </div>
    </div>
  `;
}

function emptyBankState(message = "题库里还没有符合条件的题目。") {
  return `<div class="empty-inline empty-inline--center"><div class="empty-inline__icon">${icon("book", 25)}</div><div><strong>${esc(message)}</strong><p>可以切换到“导入与校对”，上传一份 Word 或 JSON 题库。</p></div></div>`;
}

function bankRowHtml(question) {
  const published = Number(question.published) === 1;
  const stem = String(question.stem_latex || "").replace(/\s+/g, " ").trim();
  const shortStem = [...stem].length > 110 ? `${[...stem].slice(0, 110).join("")}…` : stem;
  return `
    <article class="bank-row ${published ? "is-published" : "is-draft"}" data-bank-id="${esc(question.id)}">
      <div class="bank-row__main">
        <div class="bank-row__top">
          <span class="badge ${published ? "badge--published" : "badge--draft"}">${published ? "已发布" : "草稿"}</span>
          <span class="badge badge--type">${esc(typeLabel(question.type))}</span>
          <span class="badge badge--difficulty badge--${esc(question.difficulty)}">${esc(difficultyLabel(question.difficulty))}</span>
          <span class="bank-row__date">${esc(formatDateTime(question.created_at))}</span>
        </div>
        <p class="bank-stem" title="${esc(question.stem_latex)}">${esc(shortStem || "（无题干）")}</p>
        <div class="bank-row__meta">
          <span>${icon("target", 14)} ${esc(question.knowledge_point || "未分类")}</span>
          <span>${icon("key", 14)} 答案：${esc(String(question.answer_latex || "—").slice(0, 36))}</span>
          <span class="bank-row__id">ID ${esc(question.id)}</span>
        </div>
      </div>
      <div class="bank-row__actions">
        ${
          published
            ? `<button type="button" class="btn btn-ghost btn-sm" data-action="unpublish-question" data-id="${esc(question.id)}">下架</button>`
            : `<button type="button" class="btn btn-primary btn-sm" data-action="publish-question" data-id="${esc(question.id)}">发布</button>`
        }
      </div>
    </article>
  `;
}

function renderTeacherWorkspace(main, ctx) {
  const state = {
    bankQuestions: [],
    bankLoaded: false,
    bankLoading: false,
    bankStatus: "all",
    bankKp: "all",
    bankSearch: "",
    committing: false,
  };

  main.innerHTML = `
    <div class="teacher-workspace fade-in">
      <header class="page-head teacher-head">
        <div>
          <p class="eyebrow">教师工作台</p>
          <h1>题库导入与发布</h1>
          <p class="page-subtitle">把 Word 试题变成结构化题库：先解析为预览草稿，人工校对后再批量发布。学生端只会看到已发布题目。</p>
        </div>
        <div class="teacher-head__actions">
          <span class="teacher-mode-badge">${icon("teacher", 15)} 教师模式</span>
          <button type="button" class="btn btn-ghost btn-sm" id="teacher-change-code">${icon("key", 15)} 更换口令</button>
        </div>
      </header>

      <div class="teacher-tabs" role="tablist" aria-label="教师工作区">
        <button type="button" class="teacher-tab is-active" role="tab" aria-selected="true" aria-controls="panel-import" id="tab-import" data-tab="import">${icon("upload", 17)} 导入与校对</button>
        <button type="button" class="teacher-tab" role="tab" aria-selected="false" aria-controls="panel-bank" id="tab-bank" data-tab="bank">${icon("book", 17)} 题库管理 <span class="tab-count" id="tab-bank-count"></span></button>
      </div>

      <section class="teacher-tab-panel" id="panel-import" role="tabpanel" aria-labelledby="tab-import">
        <div class="teacher-import-grid">
          <div class="import-flow">
            <section class="card upload-card">
              <div class="section-head">
                <div><p class="eyebrow">方式一</p><h2>上传 Word 题库</h2></div>
                <span class="badge badge--type">.docx</span>
              </div>
              <label class="dropzone" id="docx-dropzone" for="docx-file">
                <span class="dropzone__icon">${icon("upload", 26)}</span>
                <strong>点击选择，或把 .docx 拖到这里</strong>
                <small>解析 <code>word/document.xml</code>，按题号拆分；OMML 公式尽量转成 LaTeX，图片/复杂对象保留占位符供人工补录。</small>
              </label>
              <input type="file" id="docx-file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden />
              <div class="upload-file-meta" id="docx-file-meta" hidden></div>
              <div class="import-status" id="import-status" role="status" hidden></div>
              <div class="import-samples">
                <span>没有现成文档？</span>
                <a href="/samples/sample-questions.docx" download>${icon("download", 15)} 下载示例 Word</a>
                <a href="/samples/sample-questions.json" download>${icon("download", 15)} 下载示例 JSON</a>
              </div>
            </section>

            <details class="card json-fallback">
              <summary>
                <span class="json-fallback__summary-icon">${icon("file", 20)}</span>
                <span><strong>使用结构化 JSON 兜底导入</strong><small>当复杂 Word 排版无法可靠识别时，直接粘贴或上传 JSON 题目数组。</small></span>
                ${icon("chevronDown", 18, "json-chevron")}
              </summary>
              <div class="json-fallback__body">
                <p>格式为 <code>{"questions":[{"type":"choice","knowledge_point":"…","difficulty":"easy","stem_latex":"…","options":[{"label":"A","text":"…"}],"answer_latex":"A","analysis_latex":"…"}]}</code>。字段含义与 <code>questions</code> 表一致。</p>
                <div class="json-fallback__file">
                  <label class="btn btn-ghost btn-sm file-btn" for="json-file">${icon("file", 15)} 选择 JSON 文件</label>
                  <input type="file" id="json-file" accept=".json,application/json" hidden />
                  <span id="json-file-name"></span>
                </div>
                <label class="field">
                  <span>粘贴 JSON</span>
                  <textarea id="json-textarea" class="input json-textarea" rows="7" spellcheck="false" placeholder='{"questions":[{"type":"blank","knowledge_point":"函数、极限与连续","difficulty":"easy","stem_latex":"…","answer_latex":"1","analysis_latex":"…"}]}'></textarea>
                </label>
                <div class="json-fallback__actions">
                  <button type="button" class="btn btn-primary btn-sm" id="parse-json-btn">${icon("play", 15)} 解析 JSON 进入预览</button>
                  <button type="button" class="btn btn-ghost btn-sm" id="fill-json-example">填入示例</button>
                </div>
              </div>
            </details>

            <div id="preview-container"></div>
          </div>

          <aside class="teacher-guide">
            <section class="card guide-card">
              <p class="eyebrow">导入约定</p>
              <h2>让 Word 更容易被识别</h2>
              <ol class="guide-steps">
                <li><span>1</span><div><strong>每题以“题号.”开头</strong><p>例如 <code>1. 求极限…</code>，题号逐题递增。子问请用（1）（2），不要用新的“2.”。</p></div></li>
                <li><span>2</span><div><strong>选项一行一个，或跟在题干后</strong><p>支持 <code>A. …</code>、<code>A．…</code>；选项可包含 <code>$...$</code> 或从 OMML 转出的公式。</p></div></li>
                <li><span>3</span><div><strong>字段用冒号标出</strong><p><code>答案：</code>、<code>解析：</code>、<code>知识点：</code>、<code>难度：</code>，可选 <code>题型：选择题 / 填空题 / 解答题</code>。</p></div></li>
                <li><span>4</span><div><strong>一个字段可以占多段</strong><p>“解析：”之后直到下一个字段或下一题的内容都会归入解析。</p></div></li>
              </ol>
              <div class="guide-kps">
                <strong>规定的七类知识点</strong>
                <div>${KNOWLEDGE_POINTS.map((kp) => `<span>${esc(kp)}</span>`).join("")}</div>
              </div>
            </section>
            <section class="card guide-card guide-card--warm">
              <p class="eyebrow">公式与降级</p>
              <h2>OMML 能转尽量转，不能转就补录</h2>
              <p>常见分式、上下标、根式、括号、求和/积分、函数、极限、重音、矩阵与方程组会尽量转换为 LaTeX。图片、文本框和复杂公式对象会显示为占位符。</p>
              <p>遇到占位符时，在预览题干中改写为 <code>$...$</code> 形式的 LaTeX，或为题目填写公式图片地址。</p>
            </section>
            <section class="card guide-card guide-card--plain">
              <p class="eyebrow">发布规则</p>
              <h2>先校对，再发布</h2>
              <p>题目只有带 <span class="badge badge--published">已发布</span> 状态才会进入学生自测。题干、答案、解析、知识点和难度必须完整；解析将用于错题回顾和 AI 报告的错题归因。</p>
            </section>
          </aside>
        </div>
      </section>

      <section class="teacher-tab-panel" id="panel-bank" role="tabpanel" aria-labelledby="tab-bank" hidden>
        <div class="bank-head">
          <div><p class="eyebrow">题库管理</p><h2>全部题目</h2><p>已发布题目可下架回草稿；草稿经校验后可发布。下架不会删除已有成绩和学习报告。</p></div>
          <button type="button" class="btn btn-ghost btn-sm" id="bank-refresh">${icon("refresh", 15)} 刷新题库</button>
        </div>
        <div class="bank-toolbar card">
          <label class="bank-search"><span class="sr-only">搜索题干或题目 ID</span>${icon("search", 17)}<input type="search" id="bank-search" placeholder="搜索题干、知识点或题目 ID…" autocomplete="off" /></label>
          <label class="bank-filter"><span>状态</span><select id="bank-status" class="select-input"><option value="all">全部状态</option><option value="published">已发布</option><option value="draft">草稿</option></select></label>
          <label class="bank-filter"><span>知识点</span><select id="bank-kp" class="select-input"><option value="all">全部知识点</option>${KNOWLEDGE_POINTS.map((kp) => `<option value="${esc(kp)}">${esc(kp)}</option>`).join("")}</select></label>
          <span class="bank-count" id="bank-count"></span>
        </div>
        <div id="bank-list">${loadingBlock("首次打开题库时才会读取题目…")}</div>
      </section>
    </div>
  `;

  const workspace = main.querySelector(".teacher-workspace");
  const previewContainer = workspace.querySelector("#preview-container");
  const docxInput = workspace.querySelector("#docx-file");
  const dropzone = workspace.querySelector("#docx-dropzone");
  const docxMeta = workspace.querySelector("#docx-file-meta");
  const importStatus = workspace.querySelector("#import-status");
  const bankList = workspace.querySelector("#bank-list");
  const bankCount = workspace.querySelector("#bank-count");
  const tabBankCount = workspace.querySelector("#tab-bank-count");
  let currentDrafts = [];
  let currentWarnings = [];
  let parseBusy = false;

  function setImportStatus(message, type = "info") {
    if (!importStatus) return;
    importStatus.hidden = false;
    importStatus.className = `import-status import-status--${type}`;
    importStatus.innerHTML = message;
  }
  function hideImportStatus() {
    if (importStatus) importStatus.hidden = true;
  }

  function updateTabCount() {
    if (!tabBankCount) return;
    const total = state.bankQuestions.length;
    tabBankCount.textContent = state.bankLoaded ? String(total) : "";
  }

  /* --------------------------- 预览：收集与校验 --------------------------- */

  function readDraftCard(card) {
    const field = (name) => card.querySelector(`[data-field="${name}"]`)?.value ?? "";
    const type = String(field("type"));
    let options = [];
    if (type === "choice") {
      options = [...card.querySelectorAll(".option-edit-row")]
        .map((row) => ({
          label: String(row.querySelector(".option-label")?.value || "").toUpperCase(),
          text: String(row.querySelector(".option-text")?.value || "").trim(),
        }))
        .filter((option) => option.label && option.text);
    }
    return {
      type,
      knowledge_point: String(field("knowledge_point")),
      difficulty: String(field("difficulty")),
      stem_latex: String(field("stem_latex")).trim(),
      options,
      answer_latex: String(field("answer_latex")).trim(),
      analysis_latex: String(field("analysis_latex")).trim(),
      formula_image_url: String(field("formula_image_url")).trim(),
    };
  }

  function renumberDrafts() {
    const cards = [...previewContainer.querySelectorAll(".draft-card")];
    cards.forEach((card, index) => {
      const number = index + 1;
      const numEl = card.querySelector(".draft-number");
      const textEl = card.querySelector(".draft-number-text");
      const removeBtn = card.querySelector('[data-action="remove-draft"]');
      if (numEl) numEl.textContent = String(number).padStart(2, "0");
      if (textEl) textEl.textContent = String(number);
      if (removeBtn) removeBtn.setAttribute("aria-label", `从预览中移除第 ${number} 题`);
      card.classList.remove("has-error");
      const errorEl = card.querySelector(".draft-card__error");
      if (errorEl) {
        errorEl.hidden = true;
        errorEl.textContent = "";
      }
    });
    const previewCount = previewContainer.querySelector("#preview-count");
    const publishCount = previewContainer.querySelector("#publish-count");
    if (previewCount) previewCount.textContent = String(cards.length);
    if (publishCount) publishCount.textContent = String(cards.length);
    if (!cards.length) {
      previewContainer.innerHTML = "";
      currentDrafts = [];
      currentWarnings = [];
    }
  }

  function markCardError(card, message) {
    card.classList.add("has-error");
    const errorEl = card.querySelector(".draft-card__error");
    if (errorEl) {
      errorEl.textContent = message;
      errorEl.hidden = false;
    }
    card.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function setCommitting(busy) {
    state.committing = busy;
    previewContainer.querySelectorAll('[data-action="publish-drafts"], [data-action="save-drafts"], [data-action="clear-preview"]').forEach((button) => {
      button.disabled = busy;
    });
  }

  async function commitDrafts(mode) {
    if (state.committing) return;
    const cards = [...previewContainer.querySelectorAll(".draft-card")];
    if (!cards.length) {
      toast("当前没有可提交的题目，请先上传或粘贴题库。", "error");
      return;
    }
    const questions = [];
    for (let i = 0; i < cards.length; i += 1) {
      const card = cards[i];
      const question = readDraftCard(card);
      const error = validateDraftForPublish(question);
      if (error) {
        markCardError(card, error);
        toast(`第 ${i + 1} 题：${error}`, "error", 5600);
        return;
      }
      questions.push(question);
    }
    state.committing = true;
    setCommitting(true);
    const buttons = [...previewContainer.querySelectorAll('[data-action="publish-drafts"], [data-action="save-drafts"]')];
    buttons.forEach((button) => {
      if (button.dataset.action === (mode === "publish" ? "publish-drafts" : "save-drafts")) {
        button.dataset.originalHtml = button.innerHTML;
        button.innerHTML = mode === "publish" ? "正在发布…" : "正在保存草稿…";
      }
    });
    try {
      if (mode === "publish") {
        const response = await api("/api/questions/publish", {
          method: "POST",
          teacher: true,
          body: { questions },
        });
        if (!ctx.isCurrent()) return;
        const count = response?.count || questions.length;
        previewContainer.innerHTML = "";
        currentDrafts = [];
        currentWarnings = [];
        hideImportStatus();
        state.committing = false;
        await switchTab("bank", true);
        toast(`已成功发布 ${count} 道题目，学生端现在可以抽取。`, "success");
      } else {
        const response = await api("/api/questions/import", {
          method: "POST",
          teacher: true,
          body: { questions },
        });
        if (!ctx.isCurrent()) return;
        const count = response?.count || questions.length;
        previewContainer.innerHTML = "";
        currentDrafts = [];
        currentWarnings = [];
        hideImportStatus();
        state.committing = false;
        await switchTab("bank", true);
        toast(`已将 ${count} 道题保存为草稿，可在题库管理中逐题或批量发布。`, "success");
      }
    } catch (error) {
      state.committing = false;
      setCommitting(false);
      buttons.forEach((button) => {
        if (button.dataset.originalHtml) {
          button.innerHTML = button.dataset.originalHtml;
          delete button.dataset.originalHtml;
        }
      });
      if (error?.status === 401 || error?.status === 403) {
        setImportStatus(`${esc(error.message || "教师口令失效，请更换口令后重试。")}`, "error");
      } else {
        setImportStatus(`${icon("alert", 17)} ${esc(error?.message || "提交失败，请稍后重试。")}`, "error");
      }
      toast(error?.message || "提交失败，请稍后重试。", "error", 5600);
    }
  }

  /* ------------------------------- 解析结果 ------------------------------- */

  function showParseResult(result) {
    const drafts = (result.questions || []).map((question, index) => toPreviewDraft(question, index));
    const topWarnings = (result.warnings || []).filter((warning) => /跳过|无法解析/.test(warning));
    currentDrafts = drafts;
    currentWarnings = topWarnings;
    previewContainer.innerHTML = previewHtml(drafts, topWarnings, result.stats || {});
    const stats = result.stats || {};
    setImportStatus(
      `${icon("check", 17)} 解析完成：识别到 <strong>${drafts.length}</strong> 道题${stats.skipped ? `，跳过 ${stats.skipped} 道` : ""}。请在下方逐题校对后再发布。`,
      "success",
    );
    if (drafts.length) {
      window.setTimeout(() => {
        previewContainer.querySelector("#preview-block")?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 120);
    }
  }

  function setBusyUpload(busy) {
    if (dropzone) dropzone.classList.toggle("is-busy", busy);
    if (docxInput) docxInput.disabled = busy;
  }

  async function handleDocxFile(file) {
    if (parseBusy || !file) return;
    parseBusy = true;
    setBusyUpload(true);
    if (docxMeta) {
      docxMeta.hidden = false;
      docxMeta.innerHTML = `${icon("file", 17)} <strong>${esc(file.name)}</strong><span>${(file.size / 1024).toFixed(1)} KB</span>`;
    }
    setImportStatus(`${icon("loader", 17)} 正在解析 Word 文档与 OMML 公式，请稍候…`, "loading");
    try {
      const result = await parseDocxFile(file);
      if (!ctx.isCurrent()) return;
      showParseResult(result);
    } catch (error) {
      if (!ctx.isCurrent()) return;
      const details = Array.isArray(error?.details?.warnings) ? error.details.warnings : [];
      setImportStatus(
        `${icon("alert", 17)} <strong>解析失败：</strong>${esc(error?.message || "请检查文档格式后重试。")}${details.length ? `<ul>${details.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>` : ""}`,
        "error",
      );
    } finally {
      parseBusy = false;
      setBusyUpload(false);
      if (docxInput) docxInput.value = "";
    }
  }

  /* ------------------------------- 题库读取 ------------------------------- */

  function renderBankList() {
    if (!bankList) return;
    const needle = state.bankSearch.trim().toLowerCase();
    const filtered = state.bankQuestions.filter((question) => {
      const published = Number(question.published) === 1;
      if (state.bankStatus === "published" && !published) return false;
      if (state.bankStatus === "draft" && published) return false;
      if (state.bankKp !== "all" && question.knowledge_point !== state.bankKp) return false;
      if (needle) {
        const haystack = `${question.stem_latex || ""} ${question.knowledge_point || ""} ${question.id || ""} ${question.answer_latex || ""}`.toLowerCase();
        if (!haystack.includes(needle)) return false;
      }
      return true;
    });
    if (bankCount) {
      bankCount.textContent = `显示 ${filtered.length} / 共 ${state.bankQuestions.length} 题`;
    }
    if (!filtered.length) {
      bankList.innerHTML = emptyBankState(state.bankQuestions.length ? "没有符合当前筛选条件的题目。" : "题库里还没有任何题目。");
      return;
    }
    bankList.innerHTML = `<div class="bank-list">${filtered.map(bankRowHtml).join("")}</div>`;
    renderMath(bankList);
  }

  async function loadBank(force = false) {
    if (state.bankLoading) return;
    if (state.bankLoaded && !force) return;
    state.bankLoading = true;
    if (bankList) bankList.innerHTML = loadingBlock("正在读取题库…");
    try {
      const response = await api("/api/questions?status=all&include_answers=1&limit=500", { teacher: true });
      if (!ctx.isCurrent()) return;
      state.bankQuestions = Array.isArray(response.questions) ? response.questions : [];
      state.bankLoaded = true;
      state.bankLoading = false;
      updateTabCount();
      renderBankList();
    } catch (error) {
      state.bankLoading = false;
      if (!ctx.isCurrent()) return;
      if (error?.status === 401 || error?.status === 403) {
        store.clearTeacherCode();
        renderTeacherGate(main, ctx, "教师口令已失效，请重新输入。");
        return;
      }
      if (bankList) {
        bankList.innerHTML = `<div class="empty-inline empty-inline--center"><div class="empty-inline__icon">${icon("alert", 25)}</div><div><strong>题库读取失败</strong><p>${esc(error?.message || "请稍后重试。")}</p><button type="button" class="btn btn-soft btn-sm" id="bank-retry">${icon("refresh", 15)} 重试</button></div></div>`;
        bankList.querySelector("#bank-retry")?.addEventListener("click", () => loadBank(true));
      }
    }
  }

  async function switchTab(tab, reloadBank = false) {
    const importTab = workspace.querySelector("#tab-import");
    const bankTab = workspace.querySelector("#tab-bank");
    const importPanel = workspace.querySelector("#panel-import");
    const bankPanel = workspace.querySelector("#panel-bank");
    const isBank = tab === "bank";
    importTab?.classList.toggle("is-active", !isBank);
    bankTab?.classList.toggle("is-active", isBank);
    importTab?.setAttribute("aria-selected", String(!isBank));
    bankTab?.setAttribute("aria-selected", String(isBank));
    if (importPanel) importPanel.hidden = isBank;
    if (bankPanel) bankPanel.hidden = !isBank;
    if (isBank) {
      if (reloadBank) state.bankLoaded = false;
      await loadBank(false);
    }
  }

  /* ------------------------------ 事件绑定 ------------------------------ */

  workspace.addEventListener("click", async (event) => {
    const target = event.target instanceof Element ? event.target.closest("[data-action], [data-tab]") : null;
    if (!target) return;
    const action = target.dataset.action;
    const tab = target.dataset.tab;

    if (tab === "import" || tab === "bank") {
      await switchTab(tab);
      return;
    }
    if (action === "remove-draft") {
      target.closest(".draft-card")?.remove();
      renumberDrafts();
      return;
    }
    if (action === "add-option") {
      const card = target.closest(".draft-card");
      const list = card?.querySelector(".option-edit-list");
      if (!list) return;
      if (list.querySelectorAll(".option-edit-row").length >= OPTION_LABELS.length) {
        toast("最多支持 8 个选项（A–H）。", "info");
        return;
      }
      const used = new Set([...list.querySelectorAll(".option-label")].map((select) => select.value));
      const nextLabel = OPTION_LABELS.find((label) => !used.has(label)) || "A";
      list.insertAdjacentHTML("beforeend", optionRowHtml({ label: nextLabel, text: "" }));
      list.lastElementChild?.querySelector(".option-text")?.focus();
      card?.classList.remove("has-error");
      return;
    }
    if (action === "remove-option") {
      target.closest(".option-edit-row")?.remove();
      return;
    }
    if (action === "clear-preview") {
      const ok = await confirmDialog({
        title: "清空当前预览？",
        message: "预览中未发布的修改将被丢弃；已保存为草稿或已发布的题目不会受影响。",
        confirmText: "清空预览",
        tone: "danger",
      });
      if (!ok) return;
      previewContainer.innerHTML = "";
      currentDrafts = [];
      currentWarnings = [];
      hideImportStatus();
      return;
    }
    if (action === "save-drafts") {
      await commitDrafts("draft");
      return;
    }
    if (action === "publish-drafts") {
      await commitDrafts("publish");
      return;
    }
    if (action === "publish-question") {
      const id = target.dataset.id;
      if (!id || target.disabled) return;
      target.disabled = true;
      try {
        await api("/api/questions/publish", { method: "POST", teacher: true, body: { ids: [id] } });
        toast("题目已发布。", "success");
        await loadBank(true);
      } catch (error) {
        target.disabled = false;
        toast(error?.message || "发布失败，请稍后重试。", "error", 5000);
      }
      return;
    }
    if (action === "unpublish-question") {
      const id = target.dataset.id;
      if (!id || target.disabled) return;
      const ok = await confirmDialog({
        title: "下架这道题？",
        message: "下架后学生端不再抽取这道题；已有成绩、错题记录与学习报告不受影响。你可以在题库管理中重新发布。",
        confirmText: "确认下架",
        cancelText: "取消",
        tone: "danger",
      });
      if (!ok) return;
      target.disabled = true;
      try {
        await api("/api/questions/unpublish", { method: "POST", teacher: true, body: { id } });
        toast("题目已下架为草稿。", "success");
        await loadBank(true);
      } catch (error) {
        target.disabled = false;
        toast(error?.message || "下架失败，请稍后重试。", "error", 5000);
      }
    }
  });

  workspace.addEventListener("change", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.matches('[data-field="type"]')) {
      const card = target.closest(".draft-card");
      const editor = card?.querySelector("[data-options-editor]");
      if (!editor) return;
      editor.hidden = target.value !== "choice";
      if (target.value === "choice") {
        const list = editor.querySelector(".option-edit-list");
        if (list && list.querySelectorAll(".option-edit-row").length === 0) {
          list.innerHTML = ["A", "B", "C", "D"].map((label) => optionRowHtml({ label, text: "" })).join("");
        }
      }
      card?.classList.remove("has-error");
    }
    if (target.id === "bank-status" || target.id === "bank-kp") {
      if (target.id === "bank-status") state.bankStatus = target.value;
      else state.bankKp = target.value;
      renderBankList();
    }
  });

  workspace.addEventListener("input", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.id === "bank-search") {
      state.bankSearch = target.value || "";
      renderBankList();
      return;
    }
    if (target.closest(".draft-card")) {
      target.closest(".draft-card")?.classList.remove("has-error");
    }
  });

  /* ------------------------------ 上传与 JSON ------------------------------ */

  docxInput?.addEventListener("change", async () => {
    const file = docxInput.files?.[0];
    if (file) await handleDocxFile(file);
  });
  for (const eventName of ["dragenter", "dragover"]) {
    dropzone?.addEventListener(eventName, (event) => {
      event.preventDefault();
      dropzone.classList.add("is-dragover");
    });
  }
  for (const eventName of ["dragleave", "dragend", "drop"]) {
    dropzone?.addEventListener(eventName, () => dropzone.classList.remove("is-dragover"));
  }
  dropzone?.addEventListener("drop", async (event) => {
    event.preventDefault();
    const file = event.dataTransfer?.files?.[0];
    if (file) await handleDocxFile(file);
  });

  const jsonTextarea = workspace.querySelector("#json-textarea");
  const jsonFileInput = workspace.querySelector("#json-file");
  const jsonFileName = workspace.querySelector("#json-file-name");
  jsonFileInput?.addEventListener("change", async () => {
    const file = jsonFileInput.files?.[0];
    if (!file) return;
    if (jsonFileName) jsonFileName.textContent = file.name;
    try {
      const text = await file.text();
      if (jsonTextarea) jsonTextarea.value = text;
      const result = parseJsonQuestionBank(text);
      if (!ctx.isCurrent()) return;
      showParseResult(result);
      setImportStatus(`${icon("check", 17)} JSON 文件解析完成，识别到 <strong>${result.questions.length}</strong> 道题。请在下方校对。`, "success");
    } catch (error) {
      setImportStatus(`${icon("alert", 17)} ${esc(error?.message || "JSON 文件解析失败。")}`, "error");
    } finally {
      jsonFileInput.value = "";
    }
  });
  workspace.querySelector("#parse-json-btn")?.addEventListener("click", () => {
    try {
      const result = parseJsonQuestionBank(jsonTextarea?.value || "");
      showParseResult(result);
      setImportStatus(`${icon("check", 17)} JSON 解析完成，识别到 <strong>${result.questions.length}</strong> 道题。请在下方校对。`, "success");
    } catch (error) {
      setImportStatus(`${icon("alert", 17)} ${esc(error?.message || "JSON 解析失败。")}`, "error");
    }
  });
  workspace.querySelector("#fill-json-example")?.addEventListener("click", () => {
    if (jsonTextarea) {
      jsonTextarea.value = JSON.stringify(
        {
          questions: [
            {
              type: "blank",
              knowledge_point: "函数、极限与连续",
              difficulty: "easy",
              stem_latex: "当 $x\\to0$ 时，$\\lim_{x\\to0}\\frac{\\sin x}{x}=\\underline{\\hspace{2em}}$。",
              options: [],
              answer_latex: "1",
              analysis_latex: "由第一个重要极限，$\\lim_{x\\to0}\\frac{\\sin x}{x}=1$。",
            },
          ],
        },
        null,
        2,
      );
    }
  });

  workspace.querySelector("#bank-refresh")?.addEventListener("click", () => loadBank(true));
  workspace.querySelector("#teacher-change-code")?.addEventListener("click", () => {
    store.clearTeacherCode();
    renderTeacherGate(main, ctx);
  });
}
