const fs = require('fs');
const lines = fs.readFileSync('/var/minis/workspace/chinamobile/ChinaMobile.lpx', 'utf8').split('\n');
let section = '';
const args = new Map();
const scripts = [];
const rewrites = [];
for (const raw of lines) {
  const line = raw.trim();
  if (!line || line.startsWith('#')) continue;
  if (/^\[.+\]$/.test(line)) { section = line.slice(1, -1).toLowerCase(); continue; }
  if (section === 'argument') {
    const m = /^([A-Za-z0-9_]+)\s*=\s*(.*)$/.exec(line);
    if (!m) { console.log('BAD ARG LINE:', line); continue; }
    const parts = m[2].split(',');
    const kind = parts[0].trim();
    const hasDesc = parts.some(p => p.trim().startsWith('desc='));
    args.set(m[1], { kind, hasDesc });
  } else if (section === 'script') scripts.push(line);
  else if (section === 'rewrite') rewrites.push(line);
}
console.log('开关数量:', args.size, 'Script 行:', scripts.length, 'Rewrite 行:', rewrites.length);
let bad = 0;
// 1) 每个 switch 有默认值
for (const [name, v] of args) {
  if (v.kind !== 'switch') { console.log('非 switch 参数:', name, v.kind); bad++; }
  if (!v.hasDesc) { console.log('缺少 desc:', name); bad++; }
}
// 2) script 里引用的参数都已声明；参数都被引用
const used = new Set();
for (const s of scripts) {
  for (const m of s.matchAll(/\$\{([^}]+)\}/g)) {
    const n = m[1];
    used.add(n);
    if (n === 'url') continue;
    if (!args.has(n)) { console.log('未声明参数:', n, '于', s.slice(0, 60)); bad++; }
  }
}
for (const n of args.keys()) if (!used.has(n)) { console.log('参数未使用:', n); bad++; }
// 3) 正则是否可编译（提取 ~= /.../i）
for (const s of scripts.concat(rewrites)) {
  const m = /~=\s*\/(.+)\/([a-z]*)\s+then/.exec(s);
  if (!m) { console.log('正则提取失败:', s.slice(0, 100)); bad++; continue; }
  try { new RegExp(m[1], m[2]); } catch (e) { console.log('正则无效:', e.message, s.slice(0, 80)); bad++; }
}
// 4) 检查 Argument desc 中是否含 ASCII 逗号（会被解析截断）
for (const [name, v] of args) {
  const line = lines.find(l => l.trim().startsWith(name + ' ='));
  const desc = /desc=(.*)$/.exec(line);
  if (desc && desc[1].includes(',')) { console.log('desc 含英文逗号:', name); bad++; }
}
console.log(bad === 0 ? 'STATIC OK' : 'STATIC FAIL: ' + bad);
