/**
 * 将前端使用的开源库从 node_modules 复制到 public/vendor。
 * 这些文件会随仓库提交，因此生产部署与离线壳不依赖外部 CDN。
 */
import { cpSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const nm = join(root, "node_modules");
const out = join(root, "public", "vendor");
const licenses = join(out, "licenses");

mkdirSync(join(out, "katex"), { recursive: true });
mkdirSync(licenses, { recursive: true });

const files = [
  ["katex/dist/katex.min.js", "katex/katex.min.js"],
  ["katex/dist/katex.min.css", "katex/katex.min.css"],
  ["katex/dist/contrib/auto-render.min.js", "katex/auto-render.min.js"],
  ["chart.js/dist/chart.umd.js", "chart.umd.js"],
  ["marked/lib/marked.umd.js", "marked.umd.js"],
  ["dompurify/dist/purify.min.js", "dompurify.min.js"],
];

for (const [from, to] of files) {
  const source = join(nm, ...from.split("/"));
  if (!existsSync(source)) {
    throw new Error(`缺少依赖文件：${from}，请先执行 pnpm install`);
  }
  cpSync(source, join(out, ...to.split("/")), { force: true });
}

cpSync(join(nm, "katex", "dist", "fonts"), join(out, "katex", "fonts"), {
  recursive: true,
  force: true,
});

const licenseFiles = [
  ["katex/LICENSE", "katex.LICENSE"],
  ["chart.js/LICENSE.md", "chart.js.LICENSE.md"],
  ["marked/LICENSE.md", "marked.LICENSE.md"],
  ["dompurify/LICENSE", "dompurify.LICENSE"],
  ["fflate/LICENSE", "fflate.LICENSE"],
  ["fast-xml-parser/LICENSE", "fast-xml-parser.LICENSE"],
];

for (const [from, to] of licenseFiles) {
  const source = join(nm, ...from.split("/"));
  if (existsSync(source)) cpSync(source, join(licenses, to), { force: true });
}

console.log("vendor 资源已同步到 public/vendor");
