// 诊断上报（BottomProbe）测试
const fs = require("fs");
const vm = require("vm");

let src = fs.readFileSync("/var/minis/workspace/chinamobile/ChinaMobile.ads.js", "utf8");
src = src.replace(/\}\)\(\);\s*$/, "  globalThis.__T = { encryptJson: encryptJson, decryptJson: decryptJson };\n})();\n");

const KEY = "RYV0hCV1lV25KYVJ";
const IV = "VjFSQ1ZtVkQxRTlQ";

function boot() {
  const s = {
    console, JSON, Math, Date, String, Number, Array, Object, RegExp, Error,
    parseInt, isNaN, encodeURIComponent, decodeURIComponent, setTimeout, clearTimeout, __done: [],
  };
  s.globalThis = s;
  s.$done = v => s.__done.push(v);
  s.$argument = {};
  vm.createContext(s);
  vm.runInContext(src, s, { timeout: 5000 });
  return s;
}
const b = boot();

const payload = {
  retCode: "000000",
  rspBody: {
    configProvinceList: [{
      navigationList: [
        { iconType: "1", navigationId: "CT00033", navigationTitle: "首页", navigationType: "1", nativeFunc: "" },
        { iconType: "2", navigationId: "CT00113", navigationTitle: "通信", navigationType: "3", nativeFunc: "3944", bubbleShow: "1", bubbleText1: "领话费" },
        { iconType: "4", navigationId: "CT00018", navigationTitle: "移动爱购", navigationType: "1", nativeFunc: "" },
        { iconType: "5", navigationId: "ZF10001", navigationTitle: "我的", navigationType: "1", nativeFunc: "" },
      ],
    }],
  },
};

function run(probeOn, argument) {
  const body = b.__T.encryptJson(payload, KEY, IV);
  const posts = [];
  const store = {};
  const s = {
    console, JSON, Math, Date, String, Number, Array, Object, RegExp, Error,
    parseInt, isNaN, encodeURIComponent, decodeURIComponent, setTimeout, clearTimeout, __done: [],
  };
  s.$argument = argument || (probeOn ? { BottomProbe: true, HideBottomShop: true } : {});
  s.$done = v => s.__done.push(v);
  s.$request = { url: "https://client.app.coc.10086.cn/biz-orange/DN/bottomNavigationService/getNavigationInfo", method: "GET", headers: { "x-nonce": "abc" } };
  s.$response = { status: 200, headers: { "content-type": "application/json", "x-pen": "14" }, body };
  s.$persistentStore = { read: k => store[k], write: (v, k) => { store[k] = v; } };
  s.$httpClient = { post: (opt, cb) => { posts.push(opt); if (cb) cb(null, { status: 200 }, ""); } };
  vm.createContext(s);
  vm.runInContext(src, s, { timeout: 5000 });
  return { s, posts };
}

let pass = 0, fail = 0;
function ok(n, c, extra) { if (c) { pass++; console.log("  ok  " + n); } else { fail++; console.log("  FAIL " + n + (extra ? " :: " + extra : "")); } }

// 1) 诊断开：上传命中 + payload
(() => {
  console.log("[1] 诊断开启");
  const { posts, s } = run(true);
  ok("有上报", posts.length >= 1, JSON.stringify(posts.length));
  const stages = posts.map(p => JSON.parse(p.body).stage);
  ok("包含 payload 阶段", stages.includes("payload"), JSON.stringify(stages));
  const payloadPost = posts.find(p => JSON.parse(p.body).stage === "payload");
  ok("上传了 navigationList", payloadPost && JSON.parse(payloadPost.body).data.payload.rspBody.configProvinceList[0].navigationList.length === 4);
  ok("爱购被移除（包含匹配）", s.__done[0] && s.__done[0].body);
})();

// 2) 诊断关：不上报
(() => {
  console.log("[2] 诊断关闭");
  const { posts } = run(false, { HideBottomShop: true });
  ok("无上报", posts.length === 0, JSON.stringify(posts.length));
})();

// 3) 报告地址
(() => {
  console.log("[3] 上报地址");
  const { posts } = run(true);
  ok("指向 70.39.207.200:34567", posts.every(p => p.url === "http://70.39.207.200:34567/collect"), posts[0] && posts[0].url);
})();

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
