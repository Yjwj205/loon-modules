// 底栏 Tab 精简 / 角标清理测试
const fs = require("fs");
const vm = require("vm");

let src = fs.readFileSync("/var/minis/workspace/chinamobile/ChinaMobile.ads.js", "utf8");
src = src.replace(/\}\)\(\);\s*$/, "  globalThis.__T = { encryptJson: encryptJson, decryptJson: decryptJson, filterNavigation: filterNavigation };\n})();\n");

function base(arg) {
  const s = {
    console, JSON, Math, Date, String, Number, Array, Object, RegExp, Error,
    parseInt, isNaN, encodeURIComponent, decodeURIComponent, setTimeout, clearTimeout, __done: [],
  };
  s.$argument = arg;
  s.globalThis = s;
  s.$done = (v) => s.__done.push(v);
  return s;
}

function load(arg) {
  const s = base(arg);
  vm.createContext(s);
  vm.runInContext(src, s, { timeout: 5000 });
  return s;
}

const KEY = "RYV0hCV1lV25KYVJ";
const IV = "VjFSQ1ZtVkQxRTlQ";

function tabs(nativeShop = false) {
  return [
    { iconType: "1", navigationId: "CT00033", navigationTitle: "首页", navigationType: "1", nativeFunc: "" },
    { iconType: "2", navigationId: "CT00115", navigationTitle: "通信", navigationType: "1", nativeFunc: "", bubbleShow: "1", bubbleText1: "领话费" },
    { iconType: "4", navigationId: "CT00018", navigationTitle: "爱购", navigationType: nativeShop ? "3" : "1", nativeFunc: nativeShop ? "3944" : "" },
    { iconType: "7", navigationId: "CT00032", navigationTitle: "娱乐", navigationType: "1", nativeFunc: "" },
    { iconType: "5", navigationId: "ZF10001", navigationTitle: "我的", navigationType: "1", nativeFunc: "" },
  ];
}

function navPayload(list) {
  return { retCode: "000000", rspBody: { configProvinceList: [{ provinceCode: "0851", navigationList: JSON.parse(JSON.stringify(list)) }] } };
}

function run(payload, args) {
  const boot = load({});
  const body = boot.__T.encryptJson(payload, KEY, IV);
  const s = base(args);
  s.$request = { url: "https://client.app.coc.10086.cn/biz-orange/DN/bottomNavigationService/getNavigationInfo", method: "GET", headers: { "x-nonce": "abc" } };
  s.$response = { status: 200, headers: { "content-type": "application/json", "x-pen": "14" }, body };
  vm.createContext(s);
  vm.runInContext(src, s, { timeout: 5000 });
  const done = s.__done[0];
  return done && done.body ? { decrypt: s.__T.decryptJson, payload: s.__T.decryptJson(done.body, KEY, IV) } : null;
}

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log("  ok  " + name); }
  else { fail++; console.log("  FAIL " + name + (extra ? " :: " + extra : "")); }
}

// 1) 删除爱购 + 娱乐，通信（H5）保留
(() => {
  console.log("[1] 删除 爱购 / 娱乐");
  const r = run(navPayload(tabs(false)), "HideBottomShop=1&HideBottomVideo=1");
  const list = r.payload.rspBody.configProvinceList[0].navigationList;
  ok("剩 3 个 tab", list.length === 3, JSON.stringify(list.map(t => t.navigationTitle)));
  ok("保留首页/通信/我的", list.map(t => t.navigationTitle).join(",") === "首页,通信,我的");
})();

// 2) 爱购是原生 tab 时不删
(() => {
  console.log("[2] 原生 tab 保护");
  const r = run(navPayload(tabs(true)), "HideBottomShop=1&HideBottomVideo=1");
  const list = r.payload.rspBody.configProvinceList[0].navigationList;
  ok("爱购保留", list.some(t => t.navigationTitle === "爱购"));
  ok("娱乐被删", !list.some(t => t.navigationTitle === "娱乐"));
})();

// 3) 关开关不动
(() => {
  console.log("[3] 默认关闭");
  const r = run(navPayload(tabs(false)), "");
  ok("全部保留", r === null || r.payload.rspBody.configProvinceList[0].navigationList.length === 5);
})();

// 4) 角标清理
(() => {
  console.log("[4] 底栏角标");
  const r = run(navPayload(tabs(false)), "BottomBadgeClean=1");
  const comm = r.payload.rspBody.configProvinceList[0].navigationList.find(t => t.navigationTitle === "通信");
  ok("bubbleShow -> 0", comm.bubbleShow === "0", JSON.stringify(comm.bubbleShow));
  ok("bubbleText1 清空", comm.bubbleText1 === "", JSON.stringify(comm.bubbleText1));
  ok("图标换成干净版", /comm-selected\.png$/.test(comm.imgSelected) && /comm-unselected\.png$/.test(comm.imgUnSelected), comm.imgSelected + " | " + comm.imgUnSelected);
  ok("探索图标不动", r.payload.rspBody.configProvinceList[0].navigationList.every(t => t.navigationTitle !== "探索" || !String(t.imgSelected).includes("comm-")));
})();

// 5) 删除会导致缺少「我的」时放弃删除
(() => {
  console.log("[5] 保底保护");
  const list = tabs(false).filter(t => t.navigationTitle !== "我的");
  const r = run(navPayload(list), "HideBottomShop=1&HideBottomVideo=1");
  const out = r ? r.payload.rspBody.configProvinceList[0].navigationList : list;
  ok("缺少我的时不动", out.length === 4, JSON.stringify(out.map(t => t.navigationTitle)));
})();

// 6) init/getNavigation 的 bnavigationService 结构
(() => {
  console.log("[6] bnavigationService 结构");
  const payload = { retCode: "000000", rspBody: { bnavigationService: { navigationList: tabs(false) } } };
  const r = run(payload, "HideBottomShop=1&HideBottomVideo=1");
  const out = r.payload.rspBody.bnavigationService.navigationList;
  ok("同样生效", out.map(t => t.navigationTitle).join(",") === "首页,通信,我的", JSON.stringify(out.map(t => t.navigationTitle)));
})();

// 7) 通信（H5）可删，默认关
(() => {
  console.log("[7] 隐藏通信");
  const off = run(navPayload(tabs(false)), "HideBottomShop=1&HideBottomVideo=1");
  ok("默认保留通信", off.payload.rspBody.configProvinceList[0].navigationList.some(t => t.navigationTitle === "通信"));
  const on = run(navPayload(tabs(false)), "HideBottomShop=1&HideBottomVideo=1&HideBottomComm=1");
  const out = on.payload.rspBody.configProvinceList[0].navigationList;
  ok("通信被移除", !out.some(t => t.navigationTitle === "通信") && out.length === 2, JSON.stringify(out.map(t => t.navigationTitle)));
})();

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
