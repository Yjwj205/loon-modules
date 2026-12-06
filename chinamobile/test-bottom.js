// 底栏软隐藏 / 图标清理测试（不再删除 tab，避免槽位断裂闪退）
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

// 模拟贵州 851：7 个对象，其中 3/6 是空的灵犀占位
function tab(iconType, id, title, type, nativeFunc, extra) {
  const t = {
    iconType, navigationId: id, navigationTitle: title, navigationName: title,
    navigationType: type, nativeFunc, nativeVersion: nativeFunc ? "2.0" : "",
    navigationUrl: "https://example.com/tab" + iconType,
    imgSelected: "https://res.app.coc.10086.cn/sel" + iconType + ".png",
    imgUnSelected: "https://res.app.coc.10086.cn/unsel" + iconType + ".png",
    bubble: "0", bubbleShow: "0", bubbleText1: "", bubbleText2: "", bubbleText3: "",
    bubbleText4: "", bubbleText5: "", lingxiFlag: "0", lingxiPicture: "", lingxiPictureGlobal: "",
    mobileFileUrl: "", filePath: "", weight: "1",
  };
  return Object.assign(t, extra || {});
}

function tabs(nativeShop = false) {
  return [
    tab("1", "CT00033", "首页", "3", "7"),
    tab("2", "CT00115", "通信", "1", "", { bubbleShow: "1", bubbleText1: "领话费" }),
    tab("3", "qw2305190519", "", "3", "3944"),
    tab("4", "CT00038", "移动爱购", nativeShop ? "3" : "1", nativeShop ? "3944" : ""),
    tab("5", "ZF10001", "我的", "3", "1"),
    tab("6", "qw2305190519", "", "3", "3944"),
    tab("7", "CT00115", "探索", "1", ""),
  ];
}
function navPayload(list) {
  return { retCode: "000000", rspBody: { configProvinceList: [{ provinceCode: "851", navigationList: JSON.parse(JSON.stringify(list)) }] } };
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
  return done && done.body ? s.__T.decryptJson(done.body, KEY, IV) : null;
}

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log("  ok  " + name); }
  else { fail++; console.log("  FAIL " + name + (extra ? " :: " + extra : "")); }
}

// 1) 爱购 / 娱乐：软隐藏，数组长度不变
(() => {
  console.log("[1] 软隐藏 爱购 / 娱乐");
  const out = run(navPayload(tabs(false)), "HideBottomShop=1&HideBottomVideo=1").rspBody.configProvinceList[0].navigationList;
  ok("对象数量仍是 7（没有删）", out.length === 7, String(out.length));
  const shop = out.find(t => t.iconType === "4");
  const fun = out.find(t => t.iconType === "7");
  ok("标题用零宽字符", shop.navigationTitle === "\u200B" && shop.navigationName === "\u200B");
  ok("爱购图标用透明图", /blank\.png$/.test(shop.imgSelected) && /blank\.png$/.test(shop.imgUnSelected));
  ok("保留有效 URL/类型", shop.navigationUrl === "https://127.0.0.1/" && shop.navigationType === "1" && shop.nativeFunc === "");
  ok("探索标题用零宽字符", fun.navigationTitle === "\u200B");
  ok("首页/通信/我的标题保留", ["首页", "通信", "我的"].every(n => out.some(t => t.navigationTitle === n)));
})();

// 2) 原生 tab 不软隐藏
(() => {
  console.log("[2] 原生 tab 保护");
  const changed = run(navPayload(tabs(true)), "HideBottomShop=1");
  const out = changed ? changed.rspBody.configProvinceList[0].navigationList : tabs(true);
  const shop = out.find(t => t.iconType === "4");
  ok("原生爱购保持原样", shop.navigationTitle === "移动爱购" && shop.nativeFunc === "3944", JSON.stringify(shop.navigationTitle));
})();

// 3) 关开关不动
(() => {
  console.log("[3] 默认关闭");
  const out = run(navPayload(tabs(false)), "");
  ok("未改写（$done 空）", out === null);
})();

// 4) 角标清理：通信换干净图标
(() => {
  console.log("[4] 底栏角标");
  const out = run(navPayload(tabs(false)), "BottomBadgeClean=1").rspBody.configProvinceList[0].navigationList;
  const comm = out.find(t => t.navigationTitle === "通信");
  ok("bubbleShow -> 0", comm.bubbleShow === "0", comm.bubbleShow);
  ok("bubbleText1 清空", comm.bubbleText1 === "");
  ok("图标换成干净版", /comm-selected\.png$/.test(comm.imgSelected) && /comm-unselected\.png$/.test(comm.imgUnSelected));
})();

// 5) 首页/我的 永远不动
(() => {
  console.log("[5] 首页/我的保护");
  const out = run(navPayload(tabs(false)), "HideBottomShop=1&HideBottomVideo=1&HideBottomComm=1").rspBody.configProvinceList[0].navigationList;
  ok("首页保留", out.some(t => t.navigationTitle === "首页" && t.navigationType === "3"));
  ok("我的保留", out.some(t => t.navigationTitle === "我的" && t.navigationType === "3"));
})();

// 6) bnavigationService 结构
(() => {
  console.log("[6] bnavigationService 结构");
  const payload = { retCode: "000000", rspBody: { bnavigationService: { navigationList: tabs(false) } } };
  const out = run(payload, "HideBottomShop=1").rspBody.bnavigationService.navigationList;
  ok("同样软隐藏", out.find(t => t.iconType === "4").navigationTitle === "\u200B" && out.length === 7);
})();

// 7) 通信软隐藏
(() => {
  console.log("[7] 隐藏通信");
  const out0 = run(navPayload(tabs(false)), "HideBottomShop=1").rspBody.configProvinceList[0].navigationList;
  ok("默认保留通信", out0.some(t => t.navigationTitle === "通信"));
  const out = run(navPayload(tabs(false)), "HideBottomComm=1").rspBody.configProvinceList[0].navigationList;
  ok("通信被隐藏", !out.some(t => t.navigationTitle === "通信") && out.length === 7);
})();

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
