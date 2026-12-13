// 校验 jdpure/JDPure.lpx：段结构、参数引用、正则可编译、脚本地址与版本参数。
// 支持两种形态：镜像的上游 Loon 插件（旧版语法）、convert.py 生成的插件（新版语法）。
// 用法：node test_plugin.js jdpure/JDPure.lpx
const fs = require("fs");
const assert = require("assert");

const file = process.argv[2] || "JDPure.lpx";
const text = fs.readFileSync(file, "utf8");
const REPO_RAW = "https://raw.githubusercontent.com/Yjwj205/loon-modules/main/jdpure";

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

// 参数声明
const args = {};
for (const line of body("Argument")) {
  const m = /^([A-Za-z0-9_]+)\s*=\s*(switch|input|select),(.*)$/.exec(line);
  assert.ok(m, "Argument 行格式错误: " + line);
  args[m[1]] = m[3].split(",")[0].trim();
}

t("插件元数据完整", () => {
  for (const k of ["#!name", "#!desc", "#!author", "#!date"]) {
    assert.ok(new RegExp("^" + k + "\\s*=", "m").test(text), "缺少 " + k);
  }
});

t("参数声明合法", () => {
  assert.ok(Object.keys(args).length >= 3, "参数太少: " + Object.keys(args).join(","));
  for (const [k, v] of Object.entries(args)) {
    assert.ok(["true", "false"].includes(v), `switch ${k} 默认值应为 true/false，实际 ${v}`);
  }
});

t("规则：括号平衡、策略合法、无 Surge 专属写法", () => {
  const rules = body("Rule");
  assert.ok(rules.length >= 30, "规则太少: " + rules.length);
  for (const r of rules) {
    assert.strictEqual((r.match(/\(/g) || []).length, (r.match(/\)/g) || []).length, "括号不平衡: " + r);
    assert.ok(!/REJECT-TINYGIF|extended-matching|pre-matching,/.test(r), "残留 Surge 写法: " + r);
    if (!/^(AND|OR|NOT),/.test(r)) {
      const parts = r.split(",");
      assert.ok(["DIRECT", "PROXY", "REJECT", "REJECT-DROP",
        "REJECT-NO-DROP",
        "REJECT-IMG", "REJECT-IMG-NO-DROP",
        "REJECT-VIDEO", "REJECT-VIDEO-NO-DROP",
        "REJECT-DICT", "REJECT-DICT-NO-DROP",
        "REJECT-ARRAY", "REJECT-ARRAY-NO-DROP"].includes(parts[2]),
        "策略不合法: " + r);
    }
  }
});

t("Rewrite：正则可编译、动作合法", () => {
  const rw = body("Rewrite");
  assert.ok(rw.length >= 5, "Rewrite 太少: " + rw.length);
  for (const l of rw) {
    let re;
    if (/^(request|response) if /.test(l)) {
      const m = /^(?:request|response) if \$\{url\} ~= \/(.+)\/ then (.+)$/.exec(l);
      assert.ok(m, "新版格式错误: " + l.slice(0, 80));
      re = m[1];
      assert.ok(/^(request\.header\.|response\.body\.mock\()/.test(m[2]), "动作不认识: " + l.slice(0, 80));
    } else {
      re = l.split(/\s+/)[0];
      assert.ok(l.split(/\s+/).length >= 2, "旧版缺少动作: " + l.slice(0, 80));
    }
    new RegExp(re); // 抛错即失败
  }
});

t("Script：地址指向本仓库、带 ?v=、参数已声明", () => {
  const sc = body("Script");
  assert.ok(sc.length >= 3, "Script 太少: " + sc.length);
  for (const l of sc) {
    let url, argStr = "", pattern;
    let m = /^(http-request|http-response)\s+(\S+)\s+script-path=([^,\s]+)/.exec(l);
    if (m) {
      pattern = m[2]; url = m[3];
      const a = /argument=\{([^}]*)\}/.exec(l);
      if (a) argStr = a[1];
    } else {
      m = /^(request|response) if \$\{url\} ~= \/(.+)\/ then script\("([^"]+)"(?:, \{(\$\{[^}]+\}(?:, \$\{[^}]+\})*)\})?\)/.exec(l);
      assert.ok(m, "Script 行无法解析: " + l.slice(0, 100));
      pattern = m[2]; url = m[3]; argStr = m[4] || "";
      const wm = /\bwith (.+)$/.exec(l);
      if (wm) {
        for (const kv of wm[1].split(",")) {
          const k = kv.split("=")[0].trim();
          assert.ok(["enable", "tag", "img_url", "timeout", "debug", "requires_body", "binary_body_mode"].includes(k),
            "未知 with 字段: " + k);
        }
      }
    }
    new RegExp(pattern);
    assert.ok(url.startsWith(REPO_RAW + "/"), "脚本地址没指向本仓库: " + url);
    assert.ok(/\?v=/.test(url), "缺少 ?v= 版本参数: " + url);
    for (const n of argStr.split(",").map((x) => x.trim().replace(/^\$\{|\}$/g, "")).filter(Boolean)) {
      assert.ok(n in args, "Script 引用了未声明参数: " + n);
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
  for (const bad of ["[Header Rewrite]", "[Map Local]", "[MITM]"]) {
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
