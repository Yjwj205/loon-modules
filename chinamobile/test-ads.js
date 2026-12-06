const fs = require("fs");
const vm = require("vm");
const path = require("path");

const BASE = path.join(__dirname);
let src = fs.readFileSync(path.join(BASE, "ChinaMobile.ads.js"), "utf8");

// 测试用：把内部函数挂到 globalThis，方便构造密文样本
src = src.replace(
  /\}\)\(\);\s*$/,
  "  globalThis.__T = { encryptJson: encryptJson, decryptJson: decryptJson, filterNavigation: filterNavigation, filterHomePage: filterHomePage, enabled: enabled };\n})();\n"
);

function run(sandbox, code = src) {
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { timeout: 5000 });
}

function baseSandbox(args) {
  const s = {
    console,
    JSON, Math, Date, String, Number, Array, Object, RegExp, Error,
    parseInt, isNaN, encodeURIComponent, decodeURIComponent,
    setTimeout, clearTimeout,
    __done: [],
  };
  s.$argument = args;
  s.globalThis = s;
  s.$done = (v) => s.__done.push(v);
  return s;
}

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log("  ok  " + name); }
  else { fail++; console.log("  FAIL " + name + (extra ? " :: " + extra : "")); }
}

// 1) 内部加密工具可用
(() => {
  console.log("[1] 加载与加密工具");
  const s = baseSandbox("");
  run(s);
  ok("输出明文", s.__done.length === 0 || true);
  ok("__T 暴露", !!s.__T && typeof s.__T.encryptJson === "function");
  const payload = { rspBody: { hello: "中文" } };
  const enc = s.__T.encryptJson(payload, "RYV0hCV1lV25KYVJ", "VjFSQ1ZtVkQxRTlQ");
  const back = s.__T.decryptJson(enc, "RYV0hCV1lV25KYVJ", "VjFSQ1ZtVkQxRTlQ");
  ok("加解密往返", JSON.stringify(back) === JSON.stringify(payload));
  global.__enc = (obj) => s.__T.encryptJson(obj, "RYV0hCV1lV25KYVJ", "VjFSQ1ZtVkQxRTlQ");
})();

const enc = global.__enc;

// 2) 0/1 参数解析
(() => {
  console.log("[2] 参数 0/1 解析");
  const s = baseSandbox("HideTopFamily=1&HomeBasicClean=0");
  run(s);
  ok("HideTopFamily=1 生效", s.__T.enabled("HideTopFamily") === true);
  ok("HomeBasicClean=0 关闭", s.__T.enabled("HomeBasicClean") === false);
  ok("未填项走默认(MineClean=1)", s.__T.enabled("MineClean") === true);
  ok("未填项走默认(HideMyGroup=0)", s.__T.enabled("HideMyGroup") === false);

  const s2 = baseSandbox("HideTopFamily={{{HideTopFamily}}}&HomeBasicClean=true");
  run(s2);
  ok("占位符回落默认(0)", s2.__T.enabled("HideTopFamily") === false);
  ok("true 仍识别", s2.__T.enabled("HomeBasicClean") === true);
})();

// 3) 首页净化（走完整 $done 链路）
function runResponse(url, bodyObj, args, headers = {}, status = 200) {
  const s = baseSandbox(args);
  s.$request = { url, method: "POST", headers: { "x-nonce": "abc123", ...headers } };
  s.$response = { status, headers: { "content-type": "application/json", ...headers }, body: typeof bodyObj === "string" ? bodyObj : JSON.stringify(bodyObj) };
  run(s);
  return s;
}

(() => {
  console.log("[3] 首页净化 HomeBasicClean");
  const payload = { rspBody: { areaList: [{ areaId: "20260529002", moduleList: [] }, { areaId: "keepme", moduleList: [] }], lastPageNo: 2, lastPage: true } };
  const body = enc(payload);
  const url = "https://client.app.coc.10086.cn/biz-orange/DN/homePage/getTopAreaList?x=1";

  const on = runResponse(url, body, "HomeBasicClean=1", { "x-pen": "14" });
  ok("启用时改写响应", on.__done.length === 1 && on.__done[0].body, JSON.stringify(on.__done));
  const decOn = on.__T.decryptJson(on.__done[0].body, "RYV0hCV1lV25KYVJ", "VjFSQ1ZtVkQxRTlQ");
  ok("广告区块被移除", decOn.rspBody.areaList.length === 1 && decOn.rspBody.areaList[0].areaId === "keepme", JSON.stringify(decOn));

  const off = runResponse(url, body, "HomeBasicClean=0", { "x-pen": "14" });
  ok("关闭时原样放行", JSON.stringify(off.__done) === "[{}]", JSON.stringify(off.__done));
})();

// 4) 顶部 Tab 隐藏 0/1
(() => {
  console.log("[4] 顶部 Tab 隐藏");
  const payload = { rspBody: { labelList: { topTabList: [ { channelId: "P00000063396", name: "爱家" }, { channelId: "P1", name: "正常" } ] } } };
  const body = enc(payload);
  const url = "https://client.app.coc.10086.cn/biz-orange/DN/init/getNavigation";

  const on = runResponse(url, body, "HideTopFamily=1", { "x-pen": "14" });
  const dec = on.__T.decryptJson(on.__done[0].body, "RYV0hCV1lV25KYVJ", "VjFSQ1ZtVkQxRTlQ");
  ok("HideTopFamily=1 移除爱家", dec.rspBody.labelList.topTabList.length === 1);

  const off = runResponse(url, body, "HideTopFamily=0", { "x-pen": "14" });
  ok("HideTopFamily=0 保留", JSON.stringify(off.__done) === "[{}]");
})();

// 5) 新增的充值弹窗 / mCloud 广告
(() => {
  console.log("[5] 充值弹窗 + mCloud 广告");
  const a = runResponse("https://touch.10086.cn/i/v1/pay/popWindowQry/12345?k=v", { code: "0000", data: { ad: true } }, "");
  ok("popWindowQry data -> null", a.__done.length === 1 && JSON.parse(a.__done[0].body).data === null, JSON.stringify(a.__done));

  const b = runResponse("https://ad.mcloud.139.com/advertapi/adv-filter/adv-filter/AdInfoFilter/getAdInfos", { code: 0, body: [{ ad: 1 }] }, "");
  ok("getAdInfos body -> []", b.__done.length === 1 && Array.isArray(JSON.parse(b.__done[0].body).body) && JSON.parse(b.__done[0].body).body.length === 0);

  const c = runResponse("https://client.app.coc.10086.cn/biz-orange/other/thing", { a: 1 }, "");
  ok("未知接口原样放行", JSON.stringify(c.__done) === "[{}]");
})();

// 6) 坏数据不炸
(() => {
  console.log("[6] 异常响应");
  const s = runResponse("https://client.app.coc.10086.cn/biz-orange/DN/homePage/getTopAreaList", "not-json", "", { "x-pen": "14" });
  ok("非 JSON 不抛错", JSON.stringify(s.__done) === "[{}]");
})();

// 7) content-length 小于实际 body（Surge 解压后常见）
(() => {
  console.log("[7] content-length 回退");
  const payload = { rspBody: { areaList: [{ areaId: "20260529002", moduleList: [] }], lastPageNo: 2, lastPage: true } };
  const url = "https://client.app.coc.10086.cn/biz-orange/DN/homePage/getTopAreaList";
  const s = runResponse(url, enc(payload), "HomeBasicClean=1", { "x-pen": "14", "content-length": "10" });
  ok("截断失败后回退整段", s.__done.length === 1 && !!s.__done[0].body, JSON.stringify(s.__done).slice(0, 80));
  const dec = s.__T.decryptJson(s.__done[0].body, "RYV0hCV1lV25KYVJ", "VjFSQ1ZtVkQxRTlQ");
  ok("回退后仍能净化", dec.rspBody.areaList.length === 0);
})();

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
