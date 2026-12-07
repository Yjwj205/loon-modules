// 校验生成出来的 Loon 插件（JDPure.lpx）：段结构、参数引用、正则可编译、mock JSON 可解析。
// 用法：node test_plugin.js JDPure.lpx
const fs = require("fs");
const assert = require("assert");

const file = process.argv[2] || "JDPure.lpx";
const text = fs.readFileSync(file, "utf8");

const sections = {};
let cur = null;
for (const raw of text.split(/\r?\n/)) {
  const line = raw.trim();
  const m = /^\[([^\]]+)\]$/.exec(line);
  if (m) { cur = m[1]; sections[cur] = []; continue; }
  if (cur) sections[cur].push(raw);
}

const body = (s) => (sections[s] || []).map((l) => l.trim()).filter((l) => l && !l.startsWith("#") && !l.startsWith("//"));

const tests = [];
const t = (name, fn) => tests.push([name, fn]);

const args = {};
for (const line of (sections["Argument"] || [])) {
  const s = line.trim();
  if (!s || s.startsWith("#")) continue;
  const m = /^([A-Za-z0-9_]+)\s*=\s*(switch|input|select),(.*)$/.exec(s);
  assert.ok(m, "Argument 行格式错误: " + s);
  args[m[1]] = m[3];
}

t("插件元数据完整", () => {
  for (const k of ["#!name", "#!desc", "#!author", "#!loon_version", "#!date"]) {
    assert.ok(text.includes(k + " = "), "缺少 " + k);
  }
  assert.ok(/^#!loon_version = 3\.5\.1\(983\)$/m.test(text));
});

t("三个开关都在", () => {
  assert.deepStrictEqual(Object.keys(args).sort(), ["KeepNew", "KeepTejia", "KeepWallet"]);
  const def = (k) => args[k].split(",")[0].trim();
  assert.strictEqual(def("KeepTejia"), "true");
  assert.strictEqual(def("KeepNew"), "false");
  assert.strictEqual(def("KeepWallet"), "false");
});

t("规则：括号平衡、无 Surge 专属策略/参数", () => {
  const rules = body("Rule");
  assert.ok(rules.length >= 30, "规则太少");
  for (const r of rules) {
    assert.strictEqual((r.match(/\(/g) || []).length, (r.match(/\)/g) || []).length, "括号不平衡: " + r);
    assert.ok(!/REJECT-NO-DROP|REJECT-TINYGIF/.test(r), "残留 Surge 策略: " + r);
    assert.ok(!/,pre-matching|,extended-matching/.test(r), "残留 Surge 参数: " + r);
    assert.ok(!/^\s*(FINAL|GEOIP)/.test(r));
  }
});

t("规则：逻辑规则策略合法", () => {
  for (const r of body("Rule")) {
    if (!/^(AND|OR|NOT),/.test(r)) continue;
    const m = /\),([A-Z-]+)(?:,|$)/.exec(r);
    assert.ok(m, "找不到策略: " + r);
    assert.ok(["DIRECT", "REJECT", "REJECT-DROP", "REJECT-IMG"].includes(m[1]), "策略不合法: " + r);
  }
});

t("Rewrite：正则可编译、动作合法", () => {
  const rw = body("Rewrite");
  assert.ok(rw.length >= 14, "Rewrite 太少: " + rw.length);
  for (const l of rw) {
    const m = /^(request|response) if \$\{url\} ~= \/(.+)\/ then (.+)$/.exec(l);
    assert.ok(m, "格式错误: " + l.slice(0, 80));
    new RegExp(m[2]); // 抛错即失败
    assert.ok(/^(request\.header\.(set|del)\(|response\.body\.mock\()/.test(m[3]), "动作不认识: " + l.slice(0, 80));
  }
});

t("Rewrite：mock JSON 内容可解析，状态码 200", () => {
  for (const l of body("Rewrite")) {
    const m = /response\.body\.mock\("json", `(.*?)`, (\d+)\)$/.exec(l);
    if (!m) continue;
    JSON.parse(m[1]);
    assert.strictEqual(m[2], "200");
  }
});

t("Script：URL / 参数 / 选项齐全", () => {
  const sc = body("Script");
  assert.strictEqual(sc.length, 3, "应为 3 条脚本");
  for (const l of sc) {
    const m = /^(request|response) if \$\{url\} ~= \/(.+)\/ then script\("(https?:\/\/[^"]+\?v=[^"]+)"(?:, \{(\$\{[^}]+\}(?:, \$\{[^}]+\})*)\})?\) with (.+)$/.exec(l);
    assert.ok(m, "格式错误: " + l.slice(0, 100));
    new RegExp(m[2]);
    assert.ok(/\?v=/.test(m[3]), "缺少版本参数");
    const used = (m[4] || "").split(",").map((x) => x.trim().replace(/^\$\{|\}$/g, "")).filter(Boolean);
    assert.deepStrictEqual(used.sort(), ["KeepNew", "KeepTejia", "KeepWallet"]);
    assert.ok(/requires_body=true/.test(m[5]), "缺少 requires_body");
    for (const kv of m[5].split(",")) {
      const k = kv.split("=")[0].trim();
      assert.ok(["enable", "tag", "img_url", "timeout", "debug", "requires_body", "binary_body_mode"].includes(k), "未知 with 字段: " + k);
    }
  }
});

t("Mitm：hostname 覆盖关键域名", () => {
  const mitm = (sections["Mitm"] || []).join(" ");
  for (const h of ["api.m.jd.com", "color.jddj.com", "pro.m.jd.com", "sh.jd.com", "ccc-x.jd.com"]) {
    assert.ok(mitm.includes(h), "MITM 缺少 " + h);
  }
});

t("没有残留 Surge 段名", () => {
  for (const bad of ["[Header Rewrite]", "[Map Local]", "[MITM]", "[Host]"]) {
    assert.ok(!new RegExp("^\\" + bad + "$", "m").test(text), "残留段名 " + bad);
  }
});

let pass = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log("ok   " + name); pass++; }
  catch (e) { console.log("FAIL " + name + "\n     " + (e && e.message)); }
}
console.log(`\n${pass}/${tests.length} 通过`);
process.exit(pass === tests.length ? 0 : 1);
