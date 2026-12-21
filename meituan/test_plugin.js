// 校验 meituan/Meituan.lpx：元数据、段结构、规则 / Rewrite / Script 语法、脚本地址、Mitm 覆盖。
// 用法：node meituan/test_plugin.js meituan/Meituan.lpx
const fs = require("fs");
const path = require("path");
const assert = require("assert");

const file = process.argv[2] || "Meituan.lpx";
const text = fs.readFileSync(file, "utf8");
const dir = path.dirname(file);
const upstream = JSON.parse(fs.readFileSync(path.join(dir, "upstream.json"), "utf8"));
const REPO_RAW = "https://raw.githubusercontent.com/Yjwj205/loon-modules/main/meituan/";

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

function meta(key) {
  const m = new RegExp("^#!" + key + "\\s*=\\s*(.*)$", "m").exec(text);
  return m ? m[1].trim() : "";
}

t("元数据完整", () => {
  for (const k of ["name", "desc", "author", "date", "loon_version", "tag"]) {
    assert.ok(meta(k), "缺少 #!" + k);
  }
  assert.ok(/^美团/.test(meta("name")), "插件名应以「美团」开头: " + meta("name"));
  assert.strictEqual(meta("loon_version"), "3.5.3(1008)", "DOMAIN-WILDCARD 需要 3.5.3(1008)");
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(meta("date")), "date 格式不对: " + meta("date"));
  assert.ok(/ZenMoFiShi|ZenmoFeiShi/i.test(meta("author")), "作者应标注上游原作");
});

t("四个段都存在", () => {
  for (const s of ["Rule", "Rewrite", "Script", "Mitm"]) {
    assert.ok(Array.isArray(sections[s]), "缺少 [" + s + "] 段");
  }
});

t("Rule：类型合法、CIDR 合法、IP 规则带 no-resolve、无 QX 残留", () => {
  const rules = body("Rule");
  assert.strictEqual(rules.length, upstream.counts.rules, "规则数与 upstream.json 不一致");
  assert.ok(rules.length >= 40, "规则太少: " + rules.length);
  assert.ok(!/^host,|^host-wildcard,|^ip-cidr,|^ip6-cidr,/m.test(text), "残留 Quantumult X 规则写法");
  const types = { DOMAIN: 0, "DOMAIN-WILDCARD": 0, "IP-CIDR": 0, "IP-CIDR6": 0 };
  for (const r of rules) {
    const p = r.split(",");
    assert.ok(p.length >= 3, "字段不足: " + r);
    assert.ok(p[0] in types, "规则类型不对: " + r);
    types[p[0]]++;
    assert.strictEqual(p[2], "REJECT", "策略应为 REJECT: " + r);
    if (p[0].startsWith("IP-CIDR")) {
      assert.ok(/^[0-9a-fA-F:.]+(\/\d+)$/.test(p[1]), "CIDR 不合法: " + r);
      assert.strictEqual(p[p.length - 1], "no-resolve", "IP 规则缺 no-resolve: " + r);
      if (p[0] === "IP-CIDR") assert.ok(/^(\d{1,3}\.){3}\d{1,3}\/32$/.test(p[1]), "IPv4 格式不对: " + r);
      if (p[0] === "IP-CIDR6") assert.ok(p[1].includes(":") && /\/128$/.test(p[1]), "IPv6 格式不对: " + r);
    } else {
      assert.strictEqual(p.length, 3, "域名规则多了字段: " + r);
    }
  }
  assert.ok(types["DOMAIN-WILDCARD"] >= 1, "缺少 host-wildcard 转换出的 DOMAIN-WILDCARD");
  assert.ok(types["IP-CIDR6"] >= 1, "缺少 ip6-cidr 转换出的 IP-CIDR6");
  // 抽查几条上游原文对应的规则
  for (const r of ["DOMAIN,shark-mt.meituan.com,REJECT", "DOMAIN-WILDCARD,mquic-*.meituan.com,REJECT",
    "IP-CIDR,202.90.108.13/32,REJECT,no-resolve", "IP-CIDR6,2405:1480:3000:303b::303b/128,REJECT,no-resolve"]) {
    assert.ok(rules.includes(r), "缺少规则: " + r);
  }
});

t("Rewrite：新版语法、正则合法、reject 带状态码", () => {
  const rw = body("Rewrite");
  assert.strictEqual(rw.length, upstream.counts.rewrites, "Rewrite 数与 upstream.json 不一致");
  assert.ok(rw.length >= 2, "Rewrite 太少: " + rw.length);
  for (const l of rw) {
    const m = /^request if \$\{url\} ~= \/(.+)\/i then reject\(\d{3}\)$/.exec(l);
    assert.ok(m, "Rewrite 行格式不对: " + l.slice(0, 120));
    new RegExp(m[1]); // 抛错即失败
  }
  assert.ok(rw.some((l) => l.includes("httpdns|httpdnsvip")), "缺少 HTTPDNS 域名的 reject");
  assert.ok(rw.some((l) => l.includes("103\\.37\\.155\\.60\\/fetch")), "缺少 103.37.155.60/fetch 的 reject");
});

t("Script：新版 response 语法、指本仓库、带 ?v=、脚本地址与 upstream.json 一致", () => {
  const sc = body("Script");
  assert.strictEqual(sc.length, upstream.counts.scripts, "Script 数与 upstream.json 不一致");
  assert.ok(sc.length >= 8, "Script 太少: " + sc.length);
  const expectedUrl = upstream.scripts["MT.js"].url;
  const seenTags = new Set();
  for (const l of sc) {
    const m = /^response if \$\{url\} ~= \/(.+)\/i then script\("([^"]+)"\) with tag="([^"]+)", timeout=20, requires_body=true$/.exec(l);
    assert.ok(m, "Script 行格式不对: " + l.slice(0, 140));
    new RegExp(m[1]);
    assert.ok(m[2].startsWith(REPO_RAW), "脚本地址没指向本仓库: " + m[2]);
    assert.ok(m[2] === expectedUrl, "脚本地址与 upstream.json 不一致: " + m[2]);
    assert.ok(/\?v=\d{8}-[0-9a-f]{8}$/.test(m[2]), "?v= 版本参数格式不对: " + m[2]);
    assert.ok(!m[3].includes(",") && !m[3].includes('"'), "tag 含非法字符: " + m[3]);
    seenTags.add(m[3]);
  }
  assert.strictEqual(seenTags.size, sc.length, "存在重复 tag");
  assert.ok(!/ZenmoFeiShi\/Qx.*MT\.js/.test(text), "插件里还残留上游脚本地址");
  assert.ok(!/script-response-body|script-path=/.test(body("Script").join("\n")), "残留旧版 Script 写法");
});

t("Mitm：覆盖所有脚本域名", () => {
  const mitm = (sections["Mitm"] || []).join(" ");
  assert.ok(/^hostname\s*=/m.test(mitm.trim()), "缺少 hostname 行");
  const hostnames = mitm.replace(/hostname\s*=/, "").split(",").map((s) => s.trim()).filter(Boolean);
  assert.strictEqual(hostnames.length, upstream.counts.mitm, "Mitm 域名数与 upstream.json 不一致");
  for (const l of body("Script")) {
    const m = /~= \/(.+)\/i then/.exec(l);
    const plain = m[1].replace(/\\(.)/g, "$1");
    const re = /(?:[a-z0-9-]+\.)+(?:com|cn)/g;
    let d;
    while ((d = re.exec(plain))) {
      assert.ok(hostnames.includes(d[0]), "Mitm 缺少脚本域名 " + d[0]);
    }
  }
  for (const h of ["apimobile.meituan.com", "feedguess.meituan.com", "mop.meituan.com", "mt-personalcenter.meituan.com", "assistify.meituan.com"]) {
    assert.ok(hostnames.includes(h), "Mitm 缺少 " + h);
  }
});

t("镜像脚本 MT.js 存在且语法有效", () => {
  const js = fs.readFileSync(path.join(dir, "MT.js"), "utf8");
  assert.ok(js.length > 1000, "MT.js 太小");
  new Function(js); // 语法检查
  assert.ok(js.includes("$response") && js.includes("$done"), "MT.js 不是 Loon 可用的响应脚本？");
});

let failed = 0;
for (const [name, fn] of tests) {
  try {
    fn();
    console.log("  ✓ " + name);
  } catch (e) {
    failed++;
    console.log("  ✗ " + name);
    console.log("    " + (e && e.message ? e.message : e));
  }
}
console.log(failed ? `\n${failed} 项失败` : `\n全部 ${tests.length} 项通过`);
process.exitCode = failed ? 1 : 0;
