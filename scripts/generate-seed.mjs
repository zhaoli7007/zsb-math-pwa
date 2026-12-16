/**
 * 生成可重复执行的 seed.sql。题目内容覆盖七类知识点、三种题型，
 * 不使用外部请求，便于在 D1 初始化后直接体验完整流程。
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const seed = [
  {
    id: "seed-func-01",
    type: "choice",
    knowledge_point: "函数、极限与连续",
    difficulty: "easy",
    stem_latex: "当 $x \\to 0$ 时，下列无穷小中与 $x$ 等价的是（　）。",
    options: [
      { label: "A", text: "$\\sin x$" },
      { label: "B", text: "$1-\\cos x$" },
      { label: "C", text: "$\\tan 2x$" },
      { label: "D", text: "$\\ln(1+2x)$" },
    ],
    answer_latex: "A",
    analysis_latex:
      "当 $x \\to 0$ 时，$\\sin x \\sim x$；而 $1-\\cos x \\sim \\frac{x^2}{2}$，$\\tan 2x \\sim 2x$，$\\ln(1+2x) \\sim 2x$。因此只有 A 与 $x$ 等价。",
  },
  {
    id: "seed-func-02",
    type: "blank",
    knowledge_point: "函数、极限与连续",
    difficulty: "medium",
    stem_latex: "若 $\\lim_{x\\to\\infty}\\left(1+\\frac{2}{x}\\right)^{x}=e^{a}$，则 $a=\\underline{\\hspace{2em}}$。",
    options: [],
    answer_latex: "2",
    analysis_latex:
      "由第二个重要极限，$\\lim_{x\\to\\infty}\\left(1+\\frac{2}{x}\\right)^{x}=\\lim_{x\\to\\infty}\\left[\\left(1+\\frac{2}{x}\\right)^{\\frac{x}{2}}\\right]^{2}=e^{2}$，所以 $a=2$。",
  },
  {
    id: "seed-diff-01",
    type: "choice",
    knowledge_point: "一元函数微分学",
    difficulty: "easy",
    stem_latex: "设 $y=x^{2}e^{x}$，则 $y'(1)=$（　）。",
    options: [
      { label: "A", text: "$e$" },
      { label: "B", text: "$2e$" },
      { label: "C", text: "$3e$" },
      { label: "D", text: "$4e$" },
    ],
    answer_latex: "C",
    analysis_latex:
      "由乘积求导法则，$y'=2xe^{x}+x^{2}e^{x}=e^{x}(x^{2}+2x)$，代入 $x=1$ 得 $y'(1)=3e$。",
  },
  {
    id: "seed-diff-02",
    type: "blank",
    knowledge_point: "一元函数微分学",
    difficulty: "medium",
    stem_latex: "函数 $f(x)=x^{3}-3x$ 的极小值点为 $x=\\underline{\\hspace{2em}}$。",
    options: [],
    answer_latex: "1",
    analysis_latex:
      "$f'(x)=3x^{2}-3=3(x-1)(x+1)$，驻点为 $x=\\pm1$。$f''(x)=6x$，$f''(1)=6>0$，故 $x=1$ 为极小值点；$f''(-1)<0$，故 $x=-1$ 为极大值点。",
  },
  {
    id: "seed-int-01",
    type: "choice",
    knowledge_point: "一元函数积分学",
    difficulty: "easy",
    stem_latex: "$\\int_{0}^{1} 2x\\,dx=$（　）。",
    options: [
      { label: "A", text: "$\\frac{1}{2}$" },
      { label: "B", text: "$1$" },
      { label: "C", text: "$2$" },
      { label: "D", text: "$4$" },
    ],
    answer_latex: "B",
    analysis_latex:
      "$2x$ 的一个原函数为 $x^{2}$，由牛顿—莱布尼茨公式，$\\int_{0}^{1}2x\\,dx=\\left.x^{2}\\right|_{0}^{1}=1$。",
  },
  {
    id: "seed-int-02",
    type: "solution",
    knowledge_point: "一元函数积分学",
    difficulty: "medium",
    stem_latex: "计算定积分 $\\int_{0}^{1} e^{x}\\,dx$。请在作答框中填写最终结果。",
    options: [],
    answer_latex: "e-1",
    analysis_latex:
      "$e^{x}$ 的原函数为 $e^{x}$，所以 $\\int_{0}^{1}e^{x}\\,dx=\\left.e^{x}\\right|_{0}^{1}=e-1$。",
  },
  {
    id: "seed-multi-01",
    type: "choice",
    knowledge_point: "多元函数微积分学",
    difficulty: "easy",
    stem_latex: "设 $z=x^{2}y$，则 $\\frac{\\partial z}{\\partial x}=$（　）。",
    options: [
      { label: "A", text: "$2xy$" },
      { label: "B", text: "$x^{2}$" },
      { label: "C", text: "$2x$" },
      { label: "D", text: "$y$" },
    ],
    answer_latex: "A",
    analysis_latex:
      "对 $x$ 求偏导时把 $y$ 看作常数，$\\frac{\\partial z}{\\partial x}=\\frac{\\partial}{\\partial x}(x^{2}y)=2xy$。",
  },
  {
    id: "seed-multi-02",
    type: "blank",
    knowledge_point: "多元函数微积分学",
    difficulty: "medium",
    stem_latex: "设 $z=x^{2}+y^{2}$，则 $\\left.dz\\right|_{(1,2)}=\\underline{\\hspace{2em}}$。",
    options: [],
    answer_latex: "2dx+4dy || 4dy+2dx",
    analysis_latex:
      "$dz=\\frac{\\partial z}{\\partial x}dx+\\frac{\\partial z}{\\partial y}dy=2x\\,dx+2y\\,dy$，代入 $(x,y)=(1,2)$ 得 $dz=2dx+4dy$。",
  },
  {
    id: "seed-series-01",
    type: "choice",
    knowledge_point: "无穷级数",
    difficulty: "easy",
    stem_latex: "等比级数 $\\sum_{n=0}^{\\infty}\\left(\\frac{1}{3}\\right)^{n}$ 的和为（　）。",
    options: [
      { label: "A", text: "$\\frac{1}{2}$" },
      { label: "B", text: "$1$" },
      { label: "C", text: "$\\frac{3}{2}$" },
      { label: "D", text: "$2$" },
    ],
    answer_latex: "C",
    analysis_latex:
      "这是首项 $a=1$、公比 $q=\\frac{1}{3}$ 的等比级数，$|q|<1$，其和为 $S=\\frac{a}{1-q}=\\frac{1}{1-\\frac{1}{3}}=\\frac{3}{2}$。",
  },
  {
    id: "seed-series-02",
    type: "blank",
    knowledge_point: "无穷级数",
    difficulty: "medium",
    stem_latex: "幂级数 $\\sum_{n=0}^{\\infty}x^{n}$ 的收敛半径为 $R=\\underline{\\hspace{2em}}$。",
    options: [],
    answer_latex: "1",
    analysis_latex:
      "由比值判别法，$\\lim_{n\\to\\infty}\\left|\\frac{x^{n+1}}{x^{n}}\\right|=|x|$。当 $|x|<1$ 时级数绝对收敛，故收敛半径 $R=1$。",
  },
  {
    id: "seed-ode-01",
    type: "choice",
    knowledge_point: "常微分方程",
    difficulty: "easy",
    stem_latex: "微分方程 $y'=2y$ 的通解是（　）。",
    options: [
      { label: "A", text: "$y=Ce^{2x}$" },
      { label: "B", text: "$y=Ce^{-2x}$" },
      { label: "C", text: "$y=Ce^{x^{2}}$" },
      { label: "D", text: "$y=Cx^{2}$" },
    ],
    answer_latex: "A",
    analysis_latex:
      "分离变量得 $\\frac{dy}{y}=2\\,dx$，两边积分 $\\ln|y|=2x+C_1$，整理得通解 $y=Ce^{2x}$（$C$ 为任意常数）。",
  },
  {
    id: "seed-ode-02",
    type: "blank",
    knowledge_point: "常微分方程",
    difficulty: "medium",
    stem_latex: "已知 $y''-y=0$，且 $y(0)=1,\\ y'(0)=0$，则 $y=\\underline{\\hspace{2em}}$。",
    options: [],
    answer_latex: "\\frac{e^{x}+e^{-x}}{2} || \\cosh x",
    analysis_latex:
      "特征方程 $r^{2}-1=0$ 的根为 $r=\\pm1$，通解 $y=C_1e^{x}+C_2e^{-x}$。由 $y(0)=1$、$y'(0)=0$ 得 $C_1=C_2=\\frac{1}{2}$，所以 $y=\\frac{e^{x}+e^{-x}}{2}$。",
  },
  {
    id: "seed-vec-01",
    type: "choice",
    knowledge_point: "向量代数与空间解析几何",
    difficulty: "easy",
    stem_latex: "向量 $\\boldsymbol{a}=(1,2,-1)$ 与 $\\boldsymbol{b}=(2,1,0)$ 的数量积 $\\boldsymbol{a}\\cdot\\boldsymbol{b}=$（　）。",
    options: [
      { label: "A", text: "$2$" },
      { label: "B", text: "$3$" },
      { label: "C", text: "$4$" },
      { label: "D", text: "$5$" },
    ],
    answer_latex: "C",
    analysis_latex:
      "数量积按对应坐标相乘再相加：$\\boldsymbol{a}\\cdot\\boldsymbol{b}=1\\times2+2\\times1+(-1)\\times0=4$。",
  },
  {
    id: "seed-vec-02",
    type: "blank",
    knowledge_point: "向量代数与空间解析几何",
    difficulty: "medium",
    stem_latex: "过点 $(1,0,-1)$ 且以 $\\boldsymbol{n}=(2,1,1)$ 为法向量的平面方程为 $\\underline{\\hspace{2em}}$。",
    options: [],
    answer_latex: "2x+y+z-1=0 || 2x+y+z=1",
    analysis_latex:
      "平面的点法式方程为 $2(x-1)+1\\cdot(y-0)+1\\cdot(z+1)=0$，展开整理得 $2x+y+z-1=0$。",
  },
];

const sqlQuote = (value) => `'${String(value ?? "").replaceAll("'", "''")}'`;

const lines = [
  "-- 由 scripts/generate-seed.mjs 生成。重复执行不会覆盖同 id 的已有题目。",
  "-- 覆盖全部七类知识点，共 14 道题：7 道选择题、6 道填空题、1 道解答题。",
  "",
];

for (const q of seed) {
  lines.push(
    "INSERT OR IGNORE INTO questions " +
      "(id, type, knowledge_point, difficulty, stem_latex, options_latex, answer_latex, analysis_latex, formula_image_url, published, created_at) VALUES (" +
      [
        q.id,
        q.type,
        q.knowledge_point,
        q.difficulty,
        q.stem_latex,
        JSON.stringify(q.options),
        q.answer_latex,
        q.analysis_latex,
        null,
        1,
        "2026-12-16T00:00:00.000Z",
      ]
        .map((value) => (value === null ? "NULL" : typeof value === "number" ? String(value) : sqlQuote(value)))
        .join(", ") +
      ");",
  );
  lines.push("");
}

writeFileSync(join(root, "seed.sql"), `${lines.join("\n")}\n`, "utf8");
console.log(`seed.sql 已生成，共 ${seed.length} 道种子题。`);
