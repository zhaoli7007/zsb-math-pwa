import { readFileSync, readdirSync } from "node:fs";
const dir="./public/js"; const files=readdirSync(dir).filter(f=>f.endsWith(".js")); const exportsBy={};
for(const f of files){const t=readFileSync(`${dir}/${f}`,"utf8"); const names=new Set(); for(const m of t.matchAll(/export\s+(?:async\s+)?(?:function|class|const|let|var)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1]); for(const m of t.matchAll(/export\s*\{([^}]+)\}/g)) for(const p of m[1].split(',')){ const n=p.trim().split(/\s+as\s+/).pop().trim(); if(n) names.add(n); } exportsBy[f]=names; }
let bad=0;
for(const f of files){const t=readFileSync(`${dir}/${f}`,"utf8"); for(const m of t.matchAll(/import\s*\{([\s\S]*?)\}\s*from\s*["']\.\/([^"']+)["']/g)){const wanted=m[1].split(',').map(s=>s.trim().split(/\s+as\s+/)[0].trim()).filter(Boolean); const target=m[2]; const ex=exportsBy[target]; if(!ex){console.log(`MISSING FILE ${f} -> ${target}`);bad++;continue;} for(const n of wanted) if(!ex.has(n)){console.log(`MISSING EXPORT ${f} imports ${n} from ${target}`);bad++;} } }
console.log(bad?`${bad} problems`:"all relative named imports resolve");
process.exitCode=bad?1:0;
