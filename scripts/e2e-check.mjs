/**
 * 本地 UI 验收脚本（使用系统已安装的 Chrome，不下载浏览器）。
 * 前置：npm run dev（默认 http://127.0.0.1:8787）并已初始化本地 D1。
 * 运行：node scripts/e2e-check.mjs
 * 说明：会向本地 D1 写入验收学生的成绩、4 道示例题，以及一个报告错误流程（无 LLM Key 时）。
 */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const BASE = process.env.E2E_BASE_URL || "http://127.0.0.1:8787";
const CODE = process.env.E2E_COURSE_CODE || "zsb2026";
const CHROME =
  process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const SHOTS = ".tmp/shots";
mkdirSync(SHOTS, { recursive: true });

const correctAnswers = {
  "seed-func-01": "A",
  "seed-func-02": "2",
  "seed-diff-01": "C",
  "seed-diff-02": "1",
  "seed-int-01": "B",
  "seed-int-02": "e-1",
  "seed-multi-01": "A",
  "seed-multi-02": "2dx+4dy",
  "seed-series-01": "C",
  "seed-series-02": "1",
  "seed-ode-01": "A",
  "seed-ode-02": "\\frac{e^{x}+e^{-x}}{2}",
  "seed-vec-01": "C",
  "seed-vec-02": "2x+y+z-1=0",
};

const wrongFirstSession = {
  "seed-func-01": "B",
  "seed-diff-01": "A",
  "seed-int-01": "A",
  "seed-multi-01": "C",
  "seed-series-01": "A",
  "seed-ode-01": "B",
};

const studentId = `林知夏${String(Date.now()).slice(-4)}`;

async function loadPublishedAnswerBank() {
  const response = await fetch(`${BASE}/api/questions?status=published&include_answers=1&limit=500`, {
    headers: { "X-Course-Code": CODE },
  });
  assert.equal(response.status, 200, "E2E 需要教师读取权限来构建测试答案（默认 COURSE_CODE 即 TEACHER_CODE）");
  const payload = await response.json();
  const bank = new Map();
  for (const question of payload.data.questions || []) {
    if (Number(question.published) === 1) {
      bank.set(question.id, {
        type: question.type,
        answer: String(question.answer_latex || "").split(/\s*\|\|\s*|\r?\n+/)[0].trim(),
      });
    }
  }
  return bank;
}

async function getActiveQuiz(page) {
  return page.evaluate(() => {
    const raw = sessionStorage.getItem("zsb.activeQuiz.v1");
    return raw ? JSON.parse(raw) : null;
  });
}

async function answerAll(page, answerForQuestion) {
  const quiz = await getActiveQuiz(page);
  assert.ok(quiz && quiz.questions.length > 0, "active quiz should exist");
  for (let i = 0; i < quiz.questions.length; i += 1) {
    const current = await getActiveQuiz(page);
    assert.equal(current.current_index, i, `quiz current index should be ${i}`);
    const question = current.questions[i];
    const answer = answerForQuestion(question);
    assert.ok(answer, `need an answer for ${question.id}`);
    if (question.type === "choice") {
      const input = page.locator(`.option-card input[value="${answer}"]`);
      assert.equal(await input.count(), 1, `choice option ${answer} should exist for ${question.id}`);
      await input.evaluate((el) => el.click());
    } else {
      await page.locator("#answer-input").fill(answer);
    }
    await page.waitForFunction(
      ([id, value]) => {
        const raw = sessionStorage.getItem("zsb.activeQuiz.v1");
        if (!raw) return false;
        const stored = JSON.parse(raw);
        return String(stored.answers?.[id] ?? "") === value;
      },
      [question.id, answer],
    );
    if (i < quiz.questions.length - 1) {
      await page.locator("#quiz-next").click();
      await page.waitForFunction(
        (index) => {
          const raw = sessionStorage.getItem("zsb.activeQuiz.v1");
          return raw && JSON.parse(raw).current_index === index;
        },
        i + 1,
      );
    }
  }
}

async function submitAndWaitResult(page) {
  await page.locator("#submit-quiz-side").click();
  await page.locator(".modal .btn-primary").click();
  await page.waitForURL(/#\/result\//, { timeout: 20000 });
  await page.waitForSelector(".result-hero");
  await page.waitForFunction(() => document.querySelector(".result-hero .score-ring__value")?.textContent?.includes("%"));
}

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--no-sandbox"],
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  locale: "zh-CN",
});
const page = await context.newPage();
const pageErrors = [];
const consoleErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));
page.on("console", (message) => {
  if (message.type() === "error" && !/Failed to load resource/.test(message.text())) {
    consoleErrors.push(message.text());
  }
});

const steps = [];
const record = (name) => {
  steps.push(name);
  console.log(`✓ ${name}`);
};

try {
  const answerBank = await loadPublishedAnswerBank();
  const publishedBefore = answerBank.size;
  assert.ok(publishedBefore >= 14, "seed question bank should be initialized");

  // 1. 欢迎页 → 使用课程口令进入
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.waitForSelector(".welcome-page");
  await page.screenshot({ path: `${SHOTS}/01-welcome-desktop.png`, fullPage: true });
  record("欢迎页渲染");
  await page.fill("#onboard-code", CODE);
  await page.fill("#onboard-student", studentId);
  await page.locator("#onboard-submit").click();
  await page.waitForURL(/#\/home/, { timeout: 15000 });
  await page.waitForSelector(".home-view");
  await page.waitForTimeout(500);
  assert.ok((await page.locator(".home-greeting h1").innerText()).includes(studentId));
  await page.screenshot({ path: `${SHOTS}/02-home-empty-desktop.png`, fullPage: true });
  record("课程口令验证与学生身份创建");

  // 2. 第一套自测：全部已发布题目，固定 6 道选择题故意答错
  await page.locator('.home-hero__actions a[href="#/quiz"]').click();
  await page.waitForSelector(".quiz-setup-view");
  await page.locator('.count-option[data-count="all"]').click();
  await page.waitForFunction(
    (expected) => document.querySelector("#summary-count")?.textContent?.includes(`${expected} 题`),
    publishedBefore,
  );
  await page.screenshot({ path: `${SHOTS}/03-quiz-setup-desktop.png`, fullPage: true });
  await page.locator("#start-quiz").click();
  await page.waitForURL(/#\/quiz\/take/);
  await page.waitForSelector(".quiz-play-view");
  await page.waitForTimeout(550);
  const firstQuiz = await getActiveQuiz(page);
  assert.equal(firstQuiz.questions.length, publishedBefore);
  await page.screenshot({ path: `${SHOTS}/04-quiz-play-desktop.png`, fullPage: true });
  await answerAll(
    page,
    (q) => wrongFirstSession[q.id] || answerBank.get(q.id)?.answer || correctAnswers[q.id],
  );
  await submitAndWaitResult(page);
  const score1 = await page.locator(".result-hero .score-ring__value").innerText();
  const expectedFirstCorrect = firstQuiz.questions.filter((q) => !wrongFirstSession[q.id]).length;
  const expectedFirstPercent = Math.round((expectedFirstCorrect / firstQuiz.questions.length) * 100);
  assert.ok(
    score1.includes(String(expectedFirstPercent)),
    `first session score should be ${expectedFirstPercent}%, got ${score1}`,
  );
  await page.waitForTimeout(1000);
  await page.screenshot({ path: `${SHOTS}/05-result-desktop.png`, fullPage: true });
  record(`第一次自测、判分与成绩保存（得分 ${score1.replace(/\s/g, "")}）`);

  // 3. 查看学习报告：未配置 DeepSeek Secret 时应展示可操作的说明页
  await page.locator('.result-hero [data-action="open-report"]').click();
  await page.waitForURL(/#\/report\//, { timeout: 10000 });
  await page.waitForFunction(
    () => Boolean(document.querySelector(".report-error") || document.querySelector(".report-paper")),
    { timeout: 30000 },
  );
  if (await page.locator(".report-error").count()) {
    const reportErrorTitle = await page.locator(".report-error h1").innerText();
    assert.match(reportErrorTitle, /钥匙|生成/);
    assert.ok(await page.locator(".report-error code").count(), "report error should contain configuration instructions");
    await page.screenshot({ path: `${SHOTS}/06-report-no-key-desktop.png`, fullPage: true });
    record(`学习报告生成失败的可操作降级页（${reportErrorTitle}）`);
  } else {
    await page.waitForSelector(".report-prose h2");
    assert.ok((await page.locator(".report-prose h2").count()) >= 4, "generated report should have four sections");
    await page.screenshot({ path: `${SHOTS}/06-report-success-desktop.png`, fullPage: true });
    record("学习报告生成与 Markdown/公式渲染");
  }

  // 4. 回到首页，第二套只练“函数、极限与连续”并全部答对
  await page.evaluate(() => {
    location.hash = "#/home";
  });
  await page.waitForSelector(".home-view");
  await page.waitForTimeout(350);
  await page.locator('.home-hero__actions a[href="#/quiz"]').click();
  await page.waitForSelector(".quiz-setup-view");
  await page.locator('.kp-option[data-kp="函数、极限与连续"]').click();
  await page.waitForFunction(() => {
    const start = document.querySelector("#start-quiz");
    return Boolean(start && !start.disabled && /\d+ 题/.test(document.querySelector("#summary-count")?.textContent || ""));
  });
  await page.locator("#start-quiz").click();
  await page.waitForSelector(".quiz-play-view");
  const secondQuiz = await getActiveQuiz(page);
  assert.ok(secondQuiz.questions.length >= 1);
  assert.ok(secondQuiz.questions.every((q) => q.knowledge_point === "函数、极限与连续"));
  await answerAll(page, (q) => answerBank.get(q.id)?.answer || correctAnswers[q.id]);
  await submitAndWaitResult(page);
  const score2 = await page.locator(".result-hero .score-ring__value").innerText();
  assert.ok(score2.includes("100"), `second session score should be 100%, got ${score2}`);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${SHOTS}/07-result-perfect-desktop.png`, fullPage: true });
  record("第二次自测：按知识点抽题、独立保存、满分结果页");

  // 5. 学习轨迹：整体折线图 + 知识点选择 + 数据表
  await page.locator('.main-nav a[href="#/trend"]').click();
  await page.waitForSelector(".trend-view");
  await page.waitForSelector("#score-chart");
  await page.waitForSelector("#kp-chart");
  await page.waitForTimeout(850);
  const chartState = await page.evaluate(() => ({
    overall: Boolean(window.Chart.getChart(document.getElementById("score-chart"))),
    kp: Boolean(window.Chart.getChart(document.getElementById("kp-chart"))),
    kpTitles: [...document.querySelectorAll("#kp-select option")].map((option) => option.textContent),
    historyRows: document.querySelectorAll(".history-item").length,
  }));
  assert.ok(chartState.overall, "overall Chart.js instance should exist");
  assert.ok(chartState.kp, "knowledge point Chart.js instance should exist by default");
  assert.equal(chartState.historyRows, 2, "history list should show both sessions");
  await page.screenshot({ path: `${SHOTS}/08-trend-desktop.png`, fullPage: true });
  await page.selectOption("#kp-select", "一元函数微分学");
  await page.waitForSelector("#kp-chart-area .chart-empty");
  const emptyKpText = await page.locator("#kp-chart-area .chart-empty").innerText();
  assert.match(emptyKpText, /再完成 1 次/);
  await page.selectOption("#kp-select", "函数、极限与连续");
  await page.waitForSelector("#kp-chart");
  await page.waitForTimeout(500);
  record("学习轨迹：真实聚合折线图、知识点切换与样本不足空状态");

  // 6. 报告中心 → 再次点击报告仍应走错误提示（没有 Key，未产生伪报告）
  await page.locator('.main-nav a[href="#/reports"]').click();
  await page.waitForSelector(".report-hub-view");
  assert.equal(await page.locator(".report-session-card").count(), 2);
  await page.screenshot({ path: `${SHOTS}/09-report-hub-desktop.png`, fullPage: true });
  await page.locator(".report-session-card.is-latest a").click();
  await page.waitForFunction(
    () => Boolean(document.querySelector(".report-error") || document.querySelector(".report-paper")),
    { timeout: 30000 },
  );
  record("AI 报告中心与历史成绩列表");

  // 7. 教师端：教师口令 → 上传示例 .docx → 预览 → 批量发布
  await page.locator(".header-teacher-link").click();
  await page.waitForSelector(".teacher-gate");
  await page.fill("#teacher-code-input", CODE);
  await page.screenshot({ path: `${SHOTS}/10-teacher-gate-desktop.png`, fullPage: true });
  await page.locator("#teacher-gate-submit").click();
  await page.waitForSelector(".teacher-workspace", { timeout: 15000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/11-teacher-import-desktop.png`, fullPage: true });

  await page.setInputFiles("#docx-file", "public/samples/sample-questions.docx");
  await page.waitForSelector(".preview-block", { timeout: 20000 });
  assert.equal(await page.locator(".draft-card").count(), 4);
  const draftStems = await page
    .locator('.draft-card [data-field="stem_latex"]')
    .evaluateAll((elements) => elements.map((element) => element.value));
  assert.ok(draftStems.some((stem) => stem.includes("\\lim")), "OMML limit should become LaTeX in preview");
  assert.ok(draftStems.some((stem) => stem.includes("\\int")), "OMML integral should become LaTeX in preview");
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${SHOTS}/12-teacher-preview-desktop.png`, fullPage: true });
  const publishResponsePromise = page.waitForResponse(
    (response) => response.url().endsWith("/api/questions/publish") && response.request().method() === "POST",
  );
  await page.locator('[data-action="publish-drafts"]').click();
  const publishResponse = await publishResponsePromise;
  assert.equal(publishResponse.status(), 200);
  const publishPayload = await publishResponse.json();
  assert.equal(publishPayload.data.published, 4);
  await page.waitForSelector("#panel-bank:not([hidden])");
  await page.waitForSelector(".bank-row");
  await page.waitForTimeout(700);
  assert.ok((await page.locator(".bank-row").count()) >= publishedBefore + 4);
  await page.screenshot({ path: `${SHOTS}/13-teacher-bank-desktop.png`, fullPage: true });
  record("教师端：口令门、.docx/OMML 解析、预览校对、批量发布");

  // 8. JSON 兜底导入 + 题库搜索筛选
  await page.locator("#tab-import").click();
  await page.locator(".json-fallback > summary").click();
  await page.locator("#fill-json-example").click();
  await page.locator("#parse-json-btn").click();
  await page.waitForSelector(".preview-block");
  assert.equal(await page.locator(".draft-card").count(), 1);
  await page.locator("#tab-bank").click();
  await page.waitForSelector("#panel-bank:not([hidden])");
  await page.fill("#bank-search", "seed-func-01");
  await page.waitForFunction(() => document.querySelectorAll(".bank-row").length === 1);
  assert.match(await page.locator(".bank-stem").innerText(), /当/);
  record("JSON 兜底进入预览、题库搜索筛选");

  assert.deepEqual(pageErrors, [], `unexpected page errors: ${pageErrors.join(" | ")}`);
  assert.deepEqual(consoleErrors, [], `unexpected console errors: ${consoleErrors.join(" | ")}`);
  console.log(`\nE2E OK：${steps.length} 个检查点全部通过。学生：${studentId}`);
  console.log(`截图目录：${SHOTS}`);
} catch (error) {
  console.error("\nE2E FAILED:", error?.stack || error);
  try {
    await page.screenshot({ path: `${SHOTS}/e2e-failure.png`, fullPage: true });
    console.error("URL:", page.url());
    console.error("页面文本片段:", (await page.locator("body").innerText()).slice(0, 900));
  } catch {
    // ignore diagnostics
  }
  process.exitCode = 1;
} finally {
  await browser.close();
}
