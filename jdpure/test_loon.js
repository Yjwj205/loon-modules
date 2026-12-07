// JDPure Loon 版功能自检：用 vm 模拟 Loon 的 Script 环境跑真实逻辑。
// 上游脚本从 v18 起原生支持 Loon（$loon + 对象型 $argument），这里按 Loon 方式调用。
// 用法：node test_loon.js path/to/JDPure.v18.js
const fs = require("fs");
const vm = require("vm");
const assert = require("assert");

const file = process.argv[2] || "JDPure.v18.js";
const code = fs.readFileSync(file, "utf8");

function run({ url, method = "GET", argument, response, body, store }) {
  const writes = {};
  const state = { called: false, result: undefined };
  const kv = Object.assign({}, store || {});
  const storeObj = {
    read: (k) => (k in kv ? kv[k] : null),
    // 脚本重置时写 null（上游的空值写法）
    write: (v, k) => { if (k === undefined) k = "loon_store_key"; writes[k] = v; if (v === null) delete kv[k]; else kv[k] = v; return true; },
  };
  const sandbox = {
    console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    JSON, Math, Date, String, Number, Boolean, Object, Array, RegExp, Error, parseInt, parseFloat,
    encodeURIComponent, decodeURIComponent, escape, unescape,
    TextDecoder, Uint8Array,
    $loon: {},
    $persistentStore: storeObj,
    $notification: { post: () => {} },
    $argument: argument === undefined ? null : argument,
    $request: { url, method, headers: { "user-agent": "jdapp" }, body },
    $done: (r) => { state.called = true; state.result = r; },
  };
  if (response !== undefined) sandbox.$response = response;
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { timeout: 10000 });
  return { state, writes };
}

const resp = (json) => ({ status: 200, headers: { "Content-Type": "application/json" }, body: JSON.stringify(json) });
const replyJSON = (res) => {
  const r = res.state.result || {};
  return r.body === undefined ? null : JSON.parse(r.body);
};

const tests = [];
const t = (name, fn) => tests.push([name, fn]);

t("welcomeHome：top_keep_tejia=false / top_keep_new=true", () => {
  const data = { multipleTabs: { content: { data: [
    { tabName: "首页", tabType: "0" },
    { tabName: "秒送", tabType: "1" },
    { tabName: "特价", tabType: "1" },
    { tabName: "新品", tabType: "1" },
  ] } } };
  const res = run({
    url: "https://api.m.jd.com/client.action?functionId=welcomeHome",
    argument: { top_keep_tejia: false, top_keep_new: true, keep_wallet: false },
    response: resp(data),
  });
  assert.deepStrictEqual(replyJSON(res).multipleTabs.content.data.map((x) => x.tabName), ["首页", "秒送", "新品"]);
});

t("welcomeHome：字符串参数仍然生效", () => {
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
  assert.deepStrictEqual(replyJSON(res).multipleTabs.content.data.map((x) => x.tabName), ["首页", "新品"]);
});

t("personinfo：keep_wallet=true 保留钱包", () => {
  const data = { floors: [{ mId: "cardList", data: { tnData: { walletList: { a: 1 }, cardList: {} } } }] };
  const res = run({
    url: "https://api.m.jd.com/client.action?functionId=personinfoBusiness",
    argument: { top_keep_tejia: true, top_keep_new: false, keep_wallet: true },
    response: resp(data),
  });
  const out = replyJSON(res);
  assert.ok(out.floors[0].data.tnData.walletList, "walletList 应保留");
  assert.ok(!("cardList" in out.floors[0].data.tnData), "cardList 应删除");
});

t("personinfo：keep_wallet=false 去掉钱包", () => {
  const data = { floors: [{ mId: "cardList", data: { tnData: { walletList: { a: 1 } } } }] };
  const res = run({
    url: "https://api.m.jd.com/client.action?functionId=personinfoBusiness",
    argument: { top_keep_tejia: true, top_keep_new: false, keep_wallet: false },
    response: resp(data),
  });
  assert.ok(!("walletList" in replyJSON(res).floors[0].data.tnData), "walletList 应删除");
});

t("settings：请求阶段直接返回 HTML", () => {
  const res = run({ url: "https://pro.m.jd.com/jdpure/settings", method: "GET",
    argument: { top_keep_tejia: true, top_keep_new: false, keep_wallet: false } });
  const r = res.state.result;
  assert.ok(r && r.response, "应返回 response");
  assert.strictEqual(r.response.status, 200);
  assert.ok(/text\/html/.test(r.response.headers["Content-Type"]));
  assert.ok(r.response.body.includes("去广告设置"));
});

t("settings：POST /jdpure/save 写入存储", () => {
  const res = run({
    url: "https://pro.m.jd.com/jdpure/save?top_keep_tejia=1&top_keep_new=1&keep_wallet=1&_t=1",
    method: "POST",
    body: JSON.stringify({ top_keep_tejia: 1, top_keep_new: 1, keep_wallet: 1 }),
    argument: { top_keep_tejia: true, top_keep_new: false, keep_wallet: false },
  });
  const r = res.state.result.response;
  assert.strictEqual(r.status, 200, "保存应成功：" + r.body);
  assert.deepStrictEqual(JSON.parse(res.writes.JDPure_settings), { top_keep_tejia: 1, top_keep_new: 1, keep_wallet: 1 });
});

t("settings：保存值优先于插件参数", () => {
  const data = { floors: [{ mId: "cardList", data: { tnData: { walletList: { a: 1 } } } }], titleBarIconBubble: 1 };
  const res = run({
    url: "https://api.m.jd.com/client.action?functionId=personinfoBusiness",
    argument: { top_keep_tejia: true, top_keep_new: false, keep_wallet: false },
    response: resp(data),
    store: { JDPure_settings: JSON.stringify({ keep_wallet: 1 }) },
  });
  assert.ok(replyJSON(res).floors[0].data.tnData.walletList, "本地设置应覆盖插件参数");
});

t("请求阶段本地应答：queryPagePopWindow 不连网", () => {
  const res = run({ url: "https://api.m.jd.com/client.action?functionId=queryPagePopWindow",
    argument: { top_keep_tejia: true } });
  const r = res.state.result.response;
  assert.strictEqual(r.status, 200);
  assert.strictEqual(JSON.parse(r.body).isShow, "0");
});

t("未知 functionId：原样放行", () => {
  const res = run({ url: "https://api.m.jd.com/client.action?functionId=noSuchThing",
    argument: {}, response: resp({ a: 1 }) });
  assert.strictEqual(JSON.stringify(res.state.result), "{}");
});

t("非 JSON 响应：原样放行", () => {
  const res = run({ url: "https://api.m.jd.com/client.action?functionId=basicConfig",
    argument: {}, response: { status: 200, headers: {}, body: "<html>oops</html>" } });
  assert.strictEqual(JSON.stringify(res.state.result), "{}");
});

let pass = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log("ok   " + name); pass++; }
  catch (e) { console.log("FAIL " + name + "\n     " + (e && e.message)); }
}
console.log(`\n${pass}/${tests.length} 通过`);
process.exit(pass === tests.length ? 0 : 1);
