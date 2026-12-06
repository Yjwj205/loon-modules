// 回归：请求缺少 x-nonce 时也应能改写响应（r-token 可缺省）
const fs = require("fs");
const vm = require("vm");

let src = fs.readFileSync("/var/minis/workspace/chinamobile/ChinaMobile.ads.js", "utf8");
src = src.replace(/\}\)\(\);\s*$/, "  globalThis.__T = { encryptJson: encryptJson, decryptJson: decryptJson };\n})();\n");
const KEY = "RYV0hCV1lV25KYVJ";
const IV = "VjFSQ1ZtVkQxRTlQ";

function base(arg) {
  const s = {
    console, JSON, Math, Date, String, Number, Array, Object, RegExp, Error,
    parseInt, isNaN, encodeURIComponent, decodeURIComponent, setTimeout, clearTimeout, __done: [],
  };
  s.$argument = arg;
  s.globalThis = s;
  s.$done = v => s.__done.push(v);
  return s;
}
const boot = base({});
vm.createContext(boot);
vm.runInContext(src, boot, { timeout: 5000 });

const payload = { rspBody: { areaList: [{ areaId: "20260529002", moduleList: [] }, { areaId: "keepme", moduleList: [] }] } };
const body = boot.__T.encryptJson(payload, KEY, IV);

function run(withNonce) {
  const s = base({ HomeBasicClean: true });
  const headers = { "x-nonce": "abc123" };
  if (!withNonce) delete headers["x-nonce"];
  s.$request = { url: "https://client.app.coc.10086.cn/biz-orange/DN/homePage/getTopAreaList", method: "POST", headers };
  s.$response = { status: 200, headers: { "content-type": "application/json", "x-pen": "14" }, body };
  vm.createContext(s);
  vm.runInContext(src, s, { timeout: 5000 });
  return s;
}

let pass = 0, fail = 0;
function ok(n, c, extra) { if (c) { pass++; console.log("  ok  " + n); } else { fail++; console.log("  FAIL " + n + (extra ? " :: " + extra : "")); } }

const noNonce = run(false);
ok("无 nonce 也返回改写后的 body", noNonce.__done.length === 1 && !!noNonce.__done[0].body, JSON.stringify(noNonce.__done[0] || {}).slice(0, 80));
if (noNonce.__done[0] && noNonce.__done[0].body) {
  const dec = noNonce.__T.decryptJson(noNonce.__done[0].body, KEY, IV);
  ok("广告区块已移除", dec.rspBody.areaList.length === 1, JSON.stringify(dec).slice(0, 80));
  const hs = noNonce.__done[0].headers || {};
  ok("没有 nonce 时不写 r-token", !Object.keys(hs).some(k => k.toLowerCase() === "r-token"), JSON.stringify(Object.keys(hs)));
}

const withNonce = run(true);
const hs2 = (withNonce.__done[0] || {}).headers || {};
ok("有 nonce 时写 r-token", Object.keys(hs2).some(k => k.toLowerCase() === "r-token"), JSON.stringify(Object.keys(hs2)));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
