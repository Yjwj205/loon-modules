// 验证 Loon 插件对象参数（Boolean）路径
const fs = require('fs');
const vm = require('vm');
let src = fs.readFileSync('/var/minis/workspace/chinamobile/ChinaMobile.ads.js', 'utf8');
src = src.replace(/\}\)\(\);\s*$/, '  globalThis.__T = { enabled: enabled };\n})();\n');

function run(args) {
  const s = { console, JSON, Math, Date, String, Number, Array, Object, RegExp, Error, parseInt, isNaN, encodeURIComponent, decodeURIComponent, setTimeout, clearTimeout, __done: [] };
  s.$argument = args;
  s.globalThis = s;
  s.$done = v => s.__done.push(v);
  vm.createContext(s);
  vm.runInContext(src, s, { timeout: 5000 });
  return s;
}
let pass = 0, fail = 0;
function ok(n, c) { if (c) { pass++; console.log('  ok  ' + n); } else { fail++; console.log('  FAIL ' + n); } }

const s = run({ HideTopFamily: true, HomeBasicClean: false, HideMyGroup: false });
ok('对象参数 true 生效', s.__T.enabled('HideTopFamily') === true);
ok('对象参数 false 生效', s.__T.enabled('HomeBasicClean') === false);
ok('未传项回落默认 true', s.__T.enabled('MineClean') === true);
ok('未传项回落默认 false', s.__T.enabled('HideMyGroup') === false);
ok('无响应时安全放行', s.__done.length === 1 && !s.__done[0].body);
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
