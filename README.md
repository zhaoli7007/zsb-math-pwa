# 数径 · 专升本数学个性化辅导 PWA

> 课题“生成式 AI 赋能专升本数学个性化辅导的应用研究”的完整可运行应用。  
> 单一 Cloudflare Workers 全栈项目：Worker API + Static Assets 前端 + D1 数据库 + DeepSeek 学习报告 + PWA 离线壳。

- **生产地址**：<https://zsb-math-pwa.383919995.workers.dev>
- **GitHub 仓库**：<https://github.com/zhaoli7007/zsb-math-pwa>
- **Cloudflare 项目名**：`zsb-math-pwa`
- **D1 数据库**：`zsb-math-db`（binding：`DB`）
- **`wrangler.toml` 中的 database_id**：`0b90d006-a373-4446-8aeb-b26cdb0c88c2`

> `DEEPSEEK_API_KEY` 只通过 Cloudflare Secret 或本地 `.dev.vars` 提供，不在仓库、前端代码或任何公开文件中。

---

## 一、功能一览

### 教师端

- 使用教师口令进入教师工作台（`TEACHER_CODE` 未设置时沿用课程口令）。
- 上传 `.docx`：Worker 解压 ZIP、读取 `word/document.xml`、按题号拆分，并尽量把 OMML 转为 LaTeX。
- 无法可靠转换的图片、文本框、复杂公式对象保留占位符，并在预览中提示补录 LaTeX 或填写公式图片地址。
- 支持粘贴/上传结构化 JSON 兜底导入。
- 导入后进入**预览与人工校对**：可改题干、选项、答案、解析、知识点、难度、公式图片地址，可增删选项。
- “仅保存为草稿”调用 `POST /api/questions/import`；“确认并批量发布”调用 `POST /api/questions/publish`。
- 题库管理：状态/知识点筛选、搜索、下架与重新发布。

### 学生端

- 课程口令 + 姓名/学号（`student_id`）极简进入，无完整注册登录；`student_id` 与课程口令保存在 `localStorage`。
- 七类知识点筛选或整套题库自测；题量 5 / 10 / 全部，随机排序。
- 本地 KaTeX 渲染公式；题干可带 `formula_image_url` 作为降级图；KaTeX 或单条公式失败时保留 LaTeX 原文并提示。
- 每次提交由 **Worker 读取 D1 标准答案判分**，生成独立 `session_id`，不信任前端传来的分数，不覆盖历史记录。
- 成绩详情：得分率、用时、知识点表现、错题逐题回顾与解析。
- 学习轨迹：最近至多 20 次自测得分率折线图 + 按知识点切换的正确率趋势 + 可展开数据表 + 历史成绩列表。
- 学习报告：在成绩页点击“查看学习报告”时按需调用 DeepSeek；同一 `session_id` 默认复用 D1 缓存；支持重新生成、复制 Markdown、保存 `.md`、打印/存为 PDF。

### PWA

- `manifest.json`：名称、短名称、主题色、`display: standalone`、192/512/maskable 图标、快捷方式。
- `sw.js`：缓存应用壳、CSS/JS、本地 KaTeX/Chart.js/marked/DOMPurify 和 KaTeX 字体；**绝不缓存 `/api/*`**（含成绩提交和一切写请求）。
- 首页提供“把数径装到桌面”卡片；支持 `beforeinstallprompt`，无法自动唤起时展示 Chrome / Edge / Android / iOS Safari 的手动说明。
- 公式与图表依赖全部本地托管，不依赖外部 CDN。

---

## 二、技术架构

```text
浏览器
  ├─ 原生 ES Modules 前端（无前端构建步骤）
  ├─ 本地 vendor：KaTeX 0.19.1 / Chart.js 4.6.3 / marked 18.4.2 / DOMPurify 3.5.1
  └─ Service Worker 离线壳（只缓存同源 GET 静态资源）
              │ 同源 /api/*，携带 X-Course-Code
              ▼
Cloudflare Worker（worker/index.js）
  ├─ routes/questions.js  题库读取、导入、发布、下架
  ├─ routes/parse.js      .docx 解压、OMML → LaTeX、拆题
  ├─ routes/sessions.js   判分、独立成绩、趋势与知识点聚合
  ├─ routes/reports.js    D1 历史 → session_history → DeepSeek → reports
  └─ utils/               auth / db / http / llm
              │ env.DB.prepare(...)
              ▼
Cloudflare D1：questions / test_sessions / reports
```

**关键边界**

1. `wrangler.toml` 使用 `run_worker_first = ["/api/*"]`，保证 API 先进入 Worker，而不是被 SPA 回退成 `index.html`。
2. D1 binding 名为 `DB`，Worker 全部通过 `env.DB.prepare(...)` 访问。
3. `DEEPSEEK_API_KEY` 只在 Worker 的 `env.DEEPSEEK_API_KEY` 中读取，前端永远拿不到。
4. 学生端 `GET /api/questions` 默认只返回公开字段（id、题型、知识点、难度、题干、选项、公式图片、发布时间），**不返回 `answer_latex` 和 `analysis_latex`**。
5. 学习报告结论只从 D1 中该学生的 `session_history` 推导；同一 `session_id` 默认读缓存，手动重新生成才覆盖。

---

## 三、快速开始

### 0. 环境要求

- Node.js **≥ 22**（在 Node.js 24.22.3、Wrangler 4.174.0 上验证）
- npm 或 pnpm
- Cloudflare 账户；D1 数据库 `zsb-math-db` 已存在，或按下述步骤创建
- 可选：系统 Chrome + `playwright-core`（仅本地 E2E 验收）

### 1. 安装依赖

```bash
npm install
# 或 pnpm install
```

`wrangler` 是开发依赖；`fflate` 与 `fast-xml-parser` 由 Wrangler 打包进 Worker。前端第三方库已同步到 `public/vendor/` 并提交；刷新可执行 `npm run vendor`。

### 2. 准备 D1 数据库

本仓库已经写入题目给出的数据库 ID（见 `wrangler.toml`），正常无需修改。  
若要在另一个 Cloudflare 账户/数据库重来：

```bash
npx wrangler login
npx wrangler d1 create zsb-math-db
```

把输出里的 `database_id` 替换到 `wrangler.toml` 的 `[[d1_databases]]` 节。保持 `binding = "DB"`、`database_name = "zsb-math-db"`。

然后初始化远程表结构与种子题：

```bash
npm run db:init
```

等价于：

```bash
npx wrangler d1 execute zsb-math-db --remote --file=./schema.sql
npx wrangler d1 execute zsb-math-db --remote --file=./seed.sql
```

本地开发使用**本地 D1**（与远程数据库互相独立）：

```bash
npm run db:init:local
```

种子题库在 `seed.sql`：**14 道题，覆盖全部七类知识点**，含 7 道选择题、6 道填空题、1 道解答题。修改 `scripts/generate-seed.mjs` 后执行 `npm run seed:build` 可重新生成。七类知识点：函数、极限与连续；一元函数微分学；一元函数积分学；多元函数微积分学；无穷级数；常微分方程；向量代数与空间解析几何。

### 3. 配置环境变量与 Secret

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `DEEPSEEK_API_KEY` | Cloudflare Secret / 本地 `.dev.vars` | 生成 AI 报告必填 | 只从 `env.DEEPSEEK_API_KEY` 读取，绝不写进代码或仓库 |
| `COURSE_CODE` | Secret / Variable / `.dev.vars` | 否 | 学生课程口令，默认 `zsb2026`（演示用，生产请修改） |
| `TEACHER_CODE` | Secret / Variable / `.dev.vars` | 否 | 教师写操作口令；未设置时沿用 `COURSE_CODE` |
| `DEEPSEEK_MODEL` | Variable / `.dev.vars` | 否 | 默认 `deepseek-chat` |
| `DEEPSEEK_BASE_URL` | Variable / `.dev.vars` | 否 | 默认 `https://api.deepseek.com`，可兼容其他 OpenAI 兼容服务 |

**Cloudflare 远程 Secret：**

```bash
npx wrangler secret put DEEPSEEK_API_KEY
npx wrangler secret put COURSE_CODE
npx wrangler secret put TEACHER_CODE
```

按提示粘贴密钥/口令。Secret 不写入仓库，也不会出现在 Worker 日志和前端响应中。正式使用务必把 `COURSE_CODE` 和 `TEACHER_CODE` 设置为不同口令。

**本地 `.dev.vars`：**

```bash
cp .dev.vars.example .dev.vars
```

编辑 `.dev.vars` 填入本地值。它已被 `.gitignore` 忽略，**不要提交**。本地不填 `DEEPSEEK_API_KEY` 时，其余功能正常，学习报告会显示“尚未配置密钥”的可操作说明页。

### 4. 本地运行

```bash
npm run db:init:local
npm run dev
```

默认地址：<http://127.0.0.1:8787>（以终端输出为准）。

- 健康检查：`GET /api/health`，返回 `llm_configured: true/false`。
- 本地 `.wrangler/state/v3/d1` 保存本地 D1 数据。
- 修改前端静态文件后若 `wrangler dev` 未加载新文件，重启一次 `npm run dev`。
- 课程口令默认 `zsb2026`；在欢迎页输入课程口令和姓名/学号即可进入。

### 5. 部署到 Cloudflare

```bash
npx wrangler login
npx wrangler deploy
```

或 `npm run deploy`。Wrangler 读取 `wrangler.toml`：项目名 `zsb-math-pwa`、入口 `worker/index.js`、静态资源 `./public`、D1 binding `DB`，发布到：

<https://zsb-math-pwa.383919995.workers.dev>

首次部署后设置远程 Secret：

```bash
npx wrangler secret put DEEPSEEK_API_KEY
npx wrangler secret put COURSE_CODE
npx wrangler secret put TEACHER_CODE
```

验证：

```bash
curl https://zsb-math-pwa.383919995.workers.dev/api/health
```

返回 `"status":"ok"` 且 `"llm_configured":true` 表示密钥已在 Worker 中生效。`DEEPSEEK_BASE_URL` 不要指向本地模拟服务到生产环境。

> 请勿改变 `compatibility_date = "2026-12-16"`、`run_worker_first = ["/api/*"]`、`not_found_handling = "single-page-application"`，以及把 `/api/*` 交给 SPA 回退的配置。

---

## 四、教师端使用说明

入口：右上角“教师端”或欢迎页底部“进入教师工作台”。

### Word 导入格式

推荐每题用“题号.”开头（逐题递增），例如：

```text
1. 当 x→0 时，下列无穷小中与 x 等价的是（ ）。
A. sin x
B. 1-cos x
C. tan 2x
D. ln(1+2x)
答案：A
解析：sin x ~ x，……
知识点：函数、极限与连续
难度：简单
题型：选择题

2. 计算定积分 ∫₀¹ eˣ dx。
答案：e-1
解析：eˣ 的原函数是 eˣ，……
知识点：一元函数积分学
难度：中等
题型：解答题
```

解析规则：

- 题号：`1.`、`1．`、`1、`，也接受“第 1 题”。
- 选项：每行一个 `A. …`，或跟在题干后写在同一行；支持 `A．`、`A、`、`A：`、`A)`。
- 字段：`答案：`、`解析：`、`知识点：`、`难度：`、`题型：`（支持全角冒号和部分同义写法）；多个字段可写在同一段，用空格/分号隔开。
- 字段值可以延续到下一题或下一个字段之前的多段文本（尤其“解析”可多行）。
- 知识点可用规定的七类之一或常见简称（如“极限与连续”“二重积分”“幂级数”“空间解析几何”）；未识别时进入预览后由教师选择。
- 难度：`easy/medium/hard` 或 `简单/中等/困难`、`基础/中档/提高` 等；未识别时暂设为“中等”并提示。
- 题型：`choice/blank/solution` 或 `选择题/填空题/解答题`。未写时根据选项数量推断；选择题答案需为选项字母。
- OMML 常见结构会转成 LaTeX：分式、上下标、根式、括号/定界符、求和/积分等 n 元运算符、函数、极限上下标、重音、上/下划线、花括号组、矩阵、方程组。
- 图片、文本框、`w:object`、`mc:AlternateContent` 等会显示占位符 `[[图/公式对象：请人工核对或补录]]` 并提示；可改写为 `$...$` LaTeX 或填写“公式图片地址”。
- `.doc` 旧格式不支持，请先在 Word 中另存为 `.docx`。
- **复杂排版、公式占位符、未识别元数据必须由教师在预览中校对后再发布。**

仓库提供示例：[`public/samples/sample-questions.docx`](public/samples/sample-questions.docx)、[`public/samples/sample-questions.json`](public/samples/sample-questions.json)，教师端页面内也有下载链接。

### JSON 兜底格式

```json
{
  "questions": [
    {
      "type": "choice",
      "knowledge_point": "函数、极限与连续",
      "difficulty": "easy",
      "stem_latex": "当 $x\\to0$ 时，$\\lim\\limits_{x\\to0}\\frac{\\sin x}{x}=$（　）。",
      "options": [
        { "label": "A", "text": "$0$" },
        { "label": "B", "text": "$1$" }
      ],
      "answer_latex": "B",
      "analysis_latex": "第一个重要极限。"
    }
  ]
}
```

`options` 也支持字符串数组 `["A. …", "B. …"]` 或 JSON 字符串。选择题需要至少 2 个有效选项、选项字母不重复、答案字母在选项中；填空题/解答题不需要 `options`。

### 改题、保存草稿与发布

- 预览卡片中所有字段可直接编辑；题型选为选择题时显示选项编辑器，可增删选项。
- 前端与 Worker 都会校验：题干、题型、知识点、难度、答案、解析必须完整；选择题至少 2 个有效选项；解析不能为空（报告需要据此做错题归因）。
- “仅保存为草稿”生成新 id 并写入 `questions.published = 0`，不会覆盖已发布题目。
- “确认并批量发布”直接以 `published = 1` 写入/更新题目；发布后可在“题库管理”下架。
- 一次最多导入/发布 200 道题；超过请拆分题库。

---

## 五、API 参考

统一响应：`{ "ok": true, "data": {} }` 或 `{ "ok": false, "error": { "code": "...", "message": "..." } }`。

除 `GET /api/health` 外，所有接口都要携带请求头 `X-Course-Code: <课程口令或教师口令>`。API 响应默认 `Cache-Control: no-store`。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 健康检查，无需口令；返回 `llm_configured` |
| GET | `/api/questions` | 学生端已发布题目（无答案/解析）；参数 `knowledge_point`、`type`、`difficulty`、`limit` |
| GET | `/api/questions?status=all&include_answers=1` | 教师读取全部题目与答案，需要教师口令 |
| POST | `/api/questions/import` | `{questions:[...]}`，校验后保存为草稿（`published=0`），生成新 ID；返回 201 |
| POST | `/api/questions/publish` | `{questions:[完整题目]}` 直接发布，或 `{ids:[...]}` 发布已有完整草稿；返回 200 |
| POST | `/api/questions/unpublish` | `{id}` 或 `{ids:[...]}`，下架回草稿；不删除历史成绩 |
| POST | `/api/parse-docx` | `multipart/form-data`，字段名 `file`，上传 `.docx`，返回解析草稿与 warnings；也接受 JSON `{documentXml}` 供调试/测试 |
| POST | `/api/sessions` | 提交自测：`{student_id, question_ids, answers, duration_seconds}`；Worker 判分并写入独立 `session_id`；返回 201 |
| GET | `/api/sessions?student_id=...` | 该学生所有成绩、整体趋势（最近至多 20 次）、知识点正确率序列与汇总；可加 `session_id` 只取某次成绩 |
| POST | `/api/reports` | `{session_id, student_id, regenerate?: false}`；无缓存时调用 DeepSeek，有缓存默认复用；`regenerate:true` 重新生成并覆盖 |
| GET | `/api/reports?session_id=...` | 读取已缓存报告；建议同时带 `student_id`（带了会校验归属）；不存在返回 404 `REPORT_NOT_FOUND` |

**POST `/api/sessions` 细节**

- `question_ids`：1–100 道不重复的已发布题目 ID；`answers`：以题目 ID 为键的字符串（数字会转字符串）。
- Worker 从 D1 读取题目与标准答案判分，返回 `score`（答对题数）、`score_rate`（0–1 小数）、`per_question_result`（含题干、选项、你的答案、正确答案、解析的不可变快照）、`per_knowledge_point`。
- `session_id` 由 Worker 用 `crypto.randomUUID()` 生成，前缀 `ses_`；每次提交都是新记录。

**GET `/api/sessions` 返回**

- `sessions` 按时间倒序，每个 session 带 `session_index`（该学生第几次）。
- `trend`：按时间升序最近至多 20 次，`score_rate_percent` 为百分数。
- `knowledge_point_series`：每个知识点在该学生历次自测中的正确率（由 D1 的 `per_knowledge_point` 聚合）。
- `knowledge_point_summary`：跨全部返回记录的知识点汇总（正确/总题数/正确率/覆盖自测数）。
- `stats`：累计次数、累计作答、平均得分率、最近得分率、最近用时等。全部值直接来自 D1 `test_sessions`，前端不伪造。

**POST `/api/reports` 细节**

- `session_id` 必须存在且属于 `student_id`。
- 读取该学生最近 20 次自测（含本次），把 `score_rate` 与知识点正确率转成**百分制**后组装为 `session_history`；`wrong_questions` 来自每题快照，含学生答案、正确答案、解析。
- 调用 `https://api.deepseek.com/chat/completions`（可由 `DEEPSEEK_BASE_URL` 覆盖），模型默认 `deepseek-chat`。
- System Prompt 常量在 `worker/utils/llm.js` 的 `REPORT_SYSTEM_PROMPT`，与需求文本一致；要求四部分，数据不足时写“当前数据不足以判断”。
- 模型输出若缺少规定部分，会追加一次纠正请求；仍不完整则返回 502，不写入坏报告。
- 报告按 `session_id` 缓存到 `reports` 表（`session_id` 唯一）；只有“重新生成”才替换。

常见错误码：`INVALID_COURSE_CODE`(401)、`TEACHER_ONLY`(403)、`INVALID_QUESTION`(400)、`QUESTION_NOT_AVAILABLE`(409)、`SESSION_NOT_FOUND`(404)、`REPORT_NOT_FOUND`(404)、`LLM_NOT_CONFIGURED`(503)、`LLM_TIMEOUT`(504)。消息为中文，前端统一展示。

---

## 六、数据库

初始化脚本：[`schema.sql`](schema.sql)；种子：[`seed.sql`](seed.sql)。

### `questions`

`id TEXT PRIMARY KEY`、`type`（`choice` / `blank` / `solution`）、`knowledge_point`、`difficulty`（`easy` / `medium` / `hard`）、`stem_latex`、`options_latex`（JSON 数组字符串，元素如 `{"label":"A","text":"$...$"}`）、`answer_latex`、`analysis_latex`、`formula_image_url`、`published`（0/1）、`created_at`。索引：`published`、`knowledge_point`。

### `test_sessions`

`session_id`、`student_id`、`question_ids`（JSON）、`answers`（JSON）、`per_question_result`（JSON 快照数组）、`per_knowledge_point`（JSON 对象）、`score`（答对题数）、`score_rate`（0–1 小数）、`duration_seconds`、`created_at`。

`per_knowledge_point` 示例：

```json
{
  "函数、极限与连续": { "correct": 1, "total": 2, "accuracy": 0.5 }
}
```

### `reports`

`id`、`session_id`（UNIQUE）、`student_id`、`content_md`、`model`、`created_at`。索引：`test_sessions(student_id, created_at DESC)`、`reports(student_id, created_at DESC)`。

> 成绩与报告是**快照**语义：题目之后被修改或下架，不改变已保存的历史成绩、错题快照和报告缓存。`score` 是答对题数，`score_rate` 是 0–1；发给 LLM 的报告数据会换算为 0–100 的 `score_rate` / `accuracy_percent` 并附 `unit_notes`。

---

## 七、判分与等价答案

- **选择题**：只能作答一个选项字母（A–H）；大小写与末尾标点会归一化。当前版本不支持多选。
- **填空题 / 解答题**：按最终结果自动判分，不是人工阅卷，也没有步骤分；解答题页面会提示填写最终结果。
- 标准答案可有多个可接受写法，用 ` || ` 分隔，例如 `\frac{e^{x}+e^{-x}}{2} || \cosh x`。
- 判分会去掉外层 `$`、空白与常见 LaTeX 装饰命令（`\left`、`\right`、`\dfrac`、`\tfrac`、`\,` 等），忽略花括号及大小写；并做安全的简单数值求值比较（例如 `\frac{1}{2}` 与 `0.5`、`e-1` 与 `e - 1`）。
- 不能把任意代数式都判等；如果学生可能写出本质不同的等价形式，请教师在标准答案中用 `||` 明确列出。
- 未作答按错误计分；不设负分。

---

## 八、PWA 与离线

| 项目 | 实现 |
| --- | --- |
| manifest | `public/manifest.json`：名称、主题色 `#143c37`、`display: standalone`、图标、快捷方式 |
| 图标 | `public/icons/icon.svg`、`icon-192.png`、`icon-512.png`、`icon-maskable-512.png`、`apple-touch-icon.png` |
| Service Worker | `public/sw.js`，缓存版本 `zsb-math-shell-v1.0.0`（每次修改静态资源后请更新该版本号） |
| 缓存范围 | 应用壳（`/`、`/index.html`）、CSS、JS 模块、manifest、图标、本地 vendor、KaTeX woff2 字体 |
| 不缓存 | **所有 `/api/*` 请求**、非 GET 请求、跨域请求 |
| 策略 | 页面导航网络优先，离线回退缓存应用壳；静态资源缓存优先并回填 |

离线时可打开已缓存的欢迎页/应用壳与静态界面；题库、成绩、学习报告必须联网读取，因为 API 不缓存。页面有离线提示，加载失败时也有重试按钮。安装提示在首页卡片与“学习身份与设置”菜单中。

---

## 九、安全与隐私

- 渲染动态文本前用 `esc()` 转义；学习报告 Markdown 先用 marked 解析，再由 DOMPurify 清洗；公式在 Markdown 解析前用占位符保护，避免 `_`/`*` 被 Markdown 误处理。**不对 LLM 输出做“完全可信”假设**。
- `public/_headers` 配置基本安全响应头：CSP（脚本仅同源、无 inline script；样式允许 inline 供图表使用）、`X-Frame-Options: DENY`、`nosniff`、Referrer-Policy、Permissions-Policy。
- 前端用 `localStorage` 保存 `zsb.profile.v1` 与 `zsb.courseCode.v1`；教师口令只在 `sessionStorage`（`zsb.teacherCode.v1`），关闭标签页即消失。
- Worker 比较口令时做长度无关的逐字符比较，避免明显时间差。
- 教师写接口需教师口令；`GET /api/questions?include_answers=1` 也需要教师口令。学生端响应不返回答案、解析。
- `DEEPSEEK_API_KEY` 只在 `worker/utils/llm.js` 中从 `env` 读取；错误信息与日志不含 API Key；报告错误页仅返回通用提示与错误码。
- API 响应 `Cache-Control: no-store`、`X-Content-Type-Options: nosniff`；报告查询带 `student_id` 时校验归属。

**极简身份方案的边界（请勿用于高利害正式考试）**

- 没有密码学意义上的学生登录：知道课程口令和任一 `student_id` 即可查看该 `student_id` 的成绩与报告。
- 课程口令与教师口令是共享口令；若未设置 `TEACHER_CODE`，学生也知道教师口令。正式使用务必设置不同的 `COURSE_CODE` 与 `TEACHER_CODE`。
- 没有限流、验证码、审计日志或权限管理后台；正式公开使用前应补充真实认证、限流与日志。
- 当前实现面向课程演示与课题研究。

---

## 十、测试与验收

### 单元测试

```bash
npm test
```

当前 21 个 Node 内置测试，覆盖：`options_latex` 解析、题目规范化与严格校验、选项/数值等价判分、多答案、题目 ID 安全、口令校验、DOCX XML/OMML 拆题（含真实示例 .docx）、报告 System Prompt、报告数据聚合与截断。

### API 冒烟测试（会写入数据）

先启动本地 Worker 与本地 D1：

```bash
npm run db:init:local
npm run dev
# 另开终端
npm run smoke
```

默认目标 `http://127.0.0.1:8787`，可用 `SMOKE_BASE_URL`、`SMOKE_COURSE_CODE` 覆盖。覆盖健康检查、未授权拦截、学生端不泄露答案、示例 DOCX 上传、草稿导入/发布、两次独立自测判分、D1 趋势聚合、报告生成/缓存（配置 Key 时）或 `LLM_NOT_CONFIGURED`（未配置时）。

### 浏览器 E2E（会写入数据）

```bash
npm run dev
# 另开终端；需要系统 Chrome，或设置 CHROME_PATH 指向 Chrome/Chromium
npm run test:e2e
```

`scripts/e2e-check.mjs` 用 `playwright-core` 驱动系统 Chrome（默认 `C:/Program Files/Google/Chrome/Application/chrome.exe`），覆盖欢迎页→课程口令→首页→两套自测（14 题与按知识点 2 题）→成绩详情→学习报告（未配置 Key 的错误页，或已配置时的四部分报告）→学习轨迹 Chart.js 与知识点切换→报告中心→教师口令→上传示例 .docx→预览校对→批量发布→JSON 兜底→题库搜索。截图写到 `.tmp/shots/`。
可以用 `E2E_BASE_URL` 指向其他本地端口。

### 不消耗真实 DeepSeek 额度地验收报告

仓库带一个只用于本地验收的模拟 OpenAI 兼容服务：

```bash
# 终端 A
npm run mock:llm

# 终端 B：在 .dev.vars 中加入（不要提交）
# DEEPSEEK_API_KEY=local-mock-key
# DEEPSEEK_BASE_URL=http://127.0.0.1:8899
# DEEPSEEK_MODEL=mock-deepseek-chat

npm run dev
```

模拟报告也包含四个规定部分、成绩表、知识点排序、错题归因和 3 条建议，但仅用于验证 UI/缓存/重新生成链路，不代表真实 LLM 质量。验收后请删除 `.dev.vars` 中的模拟配置。生产使用真实 Key 与默认 `DEEPSEEK_BASE_URL`。

### 维护命令

```bash
npm run check:imports   # 静态检查前端命名导入是否都有对应 export
npm run seed:build      # 修改 seed 题后重新生成 seed.sql
npm run vendor          # 重新同步本地 vendor 资源
```

---

## 十一、目录结构

```text
.
├── wrangler.toml
├── package.json
├── pnpm-lock.yaml
├── README.md
├── schema.sql
├── seed.sql
├── public/
│   ├── index.html
│   ├── manifest.json
│   ├── sw.js
│   ├── _headers
│   ├── css/styles.css
│   ├── js/
│   │   ├── app.js            # 路由、应用壳、欢迎页、身份菜单
│   │   ├── core.js           # API、存储、数学渲染、Markdown、Toast/Modal
│   │   ├── student.js        # 首页、自测设置、答题、成绩
│   │   ├── chart.js          # 学习轨迹 Chart.js
│   │   ├── report.js         # 报告中心、生成、渲染、复制/保存/重新生成
│   │   ├── teacher.js        # 教师工作台
│   │   └── docx-parser.js    # 教师导入适配、JSON 兜底与前端校验
│   ├── vendor/               # 本地 KaTeX / Chart.js / marked / DOMPurify 及许可证
│   ├── samples/              # 示例 Word / JSON 题库
│   └── icons/
├── worker/
│   ├── index.js
│   ├── routes/{questions,sessions,reports,parse}.js
│   └── utils/{auth,llm,db,http}.js
├── scripts/                  # vendor 同步、seed、图标、模拟 LLM、E2E、冒烟
└── tests/                    # Node 内置单元测试
```

> `public/vendor/licenses/` 保留各第三方库的许可证文本；版本见 `package.json` 与 `pnpm-lock.yaml`。

---

## 十二、已知边界与后续可扩展

1. **解答题无步骤分**：当前 Worker 只对最终结果做字符串/数值等价判分；如课题需要解题过程评价，可再接入人工阅卷或 LLM 分步评分，但应保留人工复核。
2. **知识点体系固定七类**：对应专升本高等数学复习框架；可在 `worker/utils/db.js`、`public/js/core.js` 与教师端同步扩展。
3. **DOCX 解析是规则解析**：不是通用 Word 版式理解；复杂表格、文本框、图片、公式编辑器旧对象会保留占位符或需人工校对。导入后一定经过预览校对。
4. **报告窗口为最近 20 次**：token 可控并聚焦近期趋势；更长历史仍在 D1，可在成绩页与轨迹页查看。
5. **报告缓存按 `session_id` 唯一**：重新生成会覆盖该次报告内容；如需多版本可另建版本表。
6. **无用户注册、无限流、无管理员后台**：极简口令 + `student_id` 方案适合课堂演示，不适合正式考试或高敏感数据。
7. **LLM 建议有不确定性**：报告是学习参考与假设，不替代教师指导；Prompt 与前端都强调基于真实数据、数据不足时明确说明。
8. **公式图片 URL 需能被浏览器访问**：允许 https/http 或站内路径；图片不经 Worker 代理，当前 CSP 允许 `https:` 图片。

---

## 十三、主要文件索引

- 路由入口：[`worker/index.js`](worker/index.js)
- 环境/权限：[`worker/utils/auth.js`](worker/utils/auth.js)
- 判分与规范化：[`worker/utils/db.js`](worker/utils/db.js)
- 报告 Prompt 与调用：[`worker/utils/llm.js`](worker/utils/llm.js)
- DOCX/OMML 解析：[`worker/routes/parse.js`](worker/routes/parse.js)
- 自测判分与趋势：[`worker/routes/sessions.js`](worker/routes/sessions.js)
- 报告缓存/组装：[`worker/routes/reports.js`](worker/routes/reports.js)
- 前端入口：[`public/js/app.js`](public/js/app.js)
- PWA：[`public/manifest.json`](public/manifest.json)、[`public/sw.js`](public/sw.js)
- 样式：[`public/css/styles.css`](public/css/styles.css)
