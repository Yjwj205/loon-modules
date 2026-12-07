// JDPure Loon 版功能自检：用 vm 模拟 Loon 的 Script 环境跑真实逻辑。
// 用法：node test_loon.js path/to/JDPure.v17.js
const fs = require("fs");
const vm = require("vm");
const assert = require("assert");

const file = process.argv[2] || "JDPure.v17.js";
const code = fs.readFileSync(file, "utf8");

function run({ url, method = "GET", argument, response, body, store }) {
  const writes = {};
  const state = { called: false, result: undefined };
  const kv = Object.assign({}, store || {});
  const storeObj = {
    read: (k) => (k in kv ? kv[k] : null),
    write: (v, k) => { if (k === undefined) { k = "loon_store_key"; } writes[k] = v; kv[k] = v; return true; },
  };
  const sandbox = {
    console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    JSON, Math, Date, String, Number, Boolean, Object, Array, RegExp, Error, parseInt, parseFloat,
    encodeURIComponent, decodeURIComponent, escape, unescape,
    $persistentStore: storeObj,
    $notification: { post: () => {} },
    $script: { name: "JDPure", startTime: new Date(0) },
    $argument: argument === undefined ? null : argument,
    $request: { url, method, headers: { "user-agent": "jdapp" }, body },
    $done: (r) => { state.called = true; state.result = r; },
  };
  if (response !== undefined) sandbox.$response = response;
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { timeout: 10000 });
  return { state, writes };
}

function resp(json) {
  return { status: 200, headers: { "Content-Type": "application/json" }, body: JSON.stringify(json) };
}

function replyJSON(res) {
  const r = res.state.result || {};
  if (r.body === undefined) return null;
  return JSON.parse(r.body);
}

const tests = [];
function t(name, fn) { tests.push([name, fn]); }

// 1. 插件对象参数生效：去掉「特价」，保留「新品」
t("welcomeHome：KeepTejia=false / KeepNew=true", () => {
  const data = { multipleTabs: { content: { data: [
    { tabName: "首页", tabType: "0" },
    { tabName: "秒送", tabType: "1" },
    { tabName: "特价", tabType: "1" },
    { tabName: "新品", tabType: "1" },
  ] } } };
  const res = run({
    url: "https://api.m.jd.com/client.action?functionId=welcomeHome",
    argument: { KeepTejia: false, KeepNew: true, KeepWallet: false },
    response: resp(data),
  });
  const out = replyJSON(res);
  const names = out.multipleTabs.content.data.map((x) => x.tabName);
  assert.deepStrictEqual(names, ["首页", "秒送", "新品"]);
});

// 2. 旧式字符串参数仍然生效（兼容）
t("welcomeHome：字符串参数 顶栏保留新品=1", () => {
  const data = { multipleTabs: { content: { data: [
    { tabName: "首页", tabType: "0" },
    { tabName: "特价", tabType: "1" },
    { tabName: "新品", tabType: "1" },
  ] } } };
  const res = run({
    url: "https://api.m.jd.com/client.action?functionId=welcomeHome",
    argument: "顶栏保留特价=0&顶栏保留新品=1",
    response: resp(data),
  });
  const names = replyJSON(res).multipleTabs.content.data.map((x) => x.tabName);
  assert.deepStrictEqual(names, ["首页", "新品"]);
});

// 3. 我的页钱包：KeepWallet=true 保留 walletList
t("personinfo：KeepWallet=true 保留钱包", () => {
  const data = { floors: [{ mId: "cardList", data: { tnData: { walletList: { a: 1 }, cardList: {} } } }] };
  const res = run({
    url: "https://api.m.jd.com/client.action?functionId=personinfoBusiness",
    argument: { KeepTejia: true, KeepNew: false, KeepWallet: true },
    response: resp(data),
  });
  const out = replyJSON(res);
  assert.ok(out.floors[0].data.tnData.walletList, "walletList 应保留");
  assert.ok(!("cardList" in out.floors[0].data.tnData), "cardList 应删除");
});

// 4. 我的页钱包：默认去掉 walletList
t("personinfo：KeepWallet=false 去掉钱包", () => {
  const data = { floors: [{ mId: "cardList", data: { tnData: { walletList: { a: 1 } } } }] };
  const res = run({
    url: "https://api.m.jd.com/client.action?functionId=personinfoBusiness",
    argument: { KeepTejia: true, KeepNew: false, KeepWallet: false },
    response: resp(data),
  });
  const out = replyJSON(res);
  assert.ok(!("walletList" in out.floors[0].data.tnData), "walletList 应删除");
});

// 5. 本地设置页：GET 返回 HTML，文案是 Loon
t("settings：请求阶段直接返回 HTML", () => {
  const res = run({ url: "https://pro.m.jd.com/jdpure/settings", method: "GET",
    argument: { KeepTejia: true, KeepNew: false, KeepWallet: false } });
  const r = res.state.result;
  assert.ok(r && r.response, "应返回 response");
  assert.strictEqual(r.response.status, 200);
  assert.ok(/text\/html/.test(r.response.headers["Content-Type"]));
  assert.ok(r.response.body.includes("去广告设置"));
  assert.ok(r.response.body.includes("Loon 模块参数"), "文案应已改成 Loon");
  assert.ok(!r.response.body.includes("Surge 没接住"), "不应残留 Surge 文案");
});

// 6. 本地设置页：POST 保存写进 $persistentStore
t("settings：POST /jdpure/save 写入存储", () => {
  const res = run({
    url: "https://pro.m.jd.com/jdpure/save", method: "POST",
    body: JSON.stringify({ top_keep_tejia: 1, top_keep_new: 1, keep_wallet: 1 }),
    argument: { KeepTejia: true, KeepNew: false, KeepWallet: false },
  });
  assert.strictEqual(res.state.result.response.status, 200);
  const saved = JSON.parse(res.writes.JDPure_settings);
  assert.deepStrictEqual(saved, { top_keep_tejia: 1, top_keep_new: 1, keep_wallet: 1 });
});

// 7. 存储优先于插件参数
t("settings 保存值优先于插件参数", () => {
  const data = { floors: [{ mId: "cardList", data: { tnData: { walletList: { a: 1 } } } }], titleBarIconBubble: 1 };
  const res = run({
    url: "https://api.m.jd.com/client.action?functionId=personinfoBusiness",
    argument: { KeepTejia: true, KeepNew: false, KeepWallet: false },
    response: resp(data),
    store: { JDPure_settings: JSON.stringify({ keep_wallet: 1 }) },
  });
  const out = replyJSON(res);
  assert.ok(out.floors[0].data.tnData.walletList, "本地设置应覆盖插件参数");
});

// 8. 未处理的接口放行
t("未知 functionId：原样放行", () => {
  const res = run({ url: "https://api.m.jd.com/client.action?functionId=noSuchThing",
    argument: {}, response: resp({ a: 1 }) });
  assert.strictEqual(JSON.stringify(res.state.result), "{}");
});

// 9. 非 JSON 响应不解析、不报错
t("非 JSON 响应：原样放行", () => {
  const res = run({ url: "https://api.m.jd.com/client.action?functionId=basicConfig",
    argument: {}, response: { status: 200, headers: {}, body: "<html>oops</html>" } });
  assert.strictEqual(JSON.stringify(res.state.result), "{}");
});

let pass = 0;
for (const [name, fn] of tests) {
  try {
    fn();
    console.log("ok   " + name);
    pass++;
  } catch (e) {
    console.log("FAIL " + name + "\n     " + (e && e.message));
  }
}
console.log(`\n${pass}/${tests.length} 通过`);
process.exit(pass === tests.length ? 0 : 1);
