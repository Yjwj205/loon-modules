/**
 * 途虎去广告脚本测试
 * 运行：node test-adblock.js
 *
 * 用 vm 模拟 Loon 的脚本运行环境（$request / $response / $argument / $done）。
 */
const fs = require("fs");
const vm = require("vm");
const path = require("path");

const SCRIPT = fs.readFileSync(path.join(__dirname, "TuhuAdblock.js"), "utf8");

function runScript({ url, body, argument }) {
  const doneCalls = [];
  const sandbox = {
    console,
    JSON, Math, Date, String, Number, Array, Object, RegExp, Error,
    parseInt, parseFloat, isNaN, encodeURIComponent, decodeURIComponent,
    setTimeout, clearTimeout,
    $request: { url, method: "POST", headers: {} },
    $response: { status: 200, headers: { "Content-Type": "application/json" }, body },
    $argument: argument,
    $persistentStore: { read: () => "2026-12-07.1", write: () => {} },
    $notification: { post: () => {} },
    $done: (v) => doneCalls.push(v),
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SCRIPT, sandbox, { timeout: 5000 });
  return doneCalls;
}

function parse(doneCalls) {
  if (doneCalls.length === 0) throw new Error("$done 未被调用");
  const v = doneCalls[0];
  if (!v || !v.body) return null; // 未修改
  return JSON.parse(v.body);
}

let pass = 0;
let fail = 0;

function check(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    pass++;
    console.log("  ✓ " + name);
  } else {
    fail++;
    console.log("  ✗ " + name);
    console.log("    期望: " + e);
    console.log("    实际: " + a);
  }
}

const DEFAULT_ARGS = {
  RemoveSplash: true,
  RemovePopup: true,
  RemoveMsgAd: true,
  RemoveOrderAd: true,
  RemoveBanner: false,
};

console.log("途虎去广告脚本测试\n");

// 1. 开屏：有广告 → data 置 null
{
  const body = JSON.stringify({
    code: 10000,
    message: "操作成功",
    data: [
      {
        flashId: "235",
        roundId: "235",
        title: "618活动",
        type: 3,
        jumpUrl: "tuhu:///webView?url=xxx",
        cacheImageUrl: "https://img1.tuhu.org/ad.png",
        startDateTime: "2021-06-01 00:00:00",
        endDateTime: "2021-06-18 23:59:59",
        frequency: 2,
        priority: 1,
      },
    ],
    success: true,
  });
  const r = parse(
    runScript({
      url: "https://cl-gateway.tuhu.cn/cl-common-api/api/flashScreen/getFlashScreen",
      body,
      argument: DEFAULT_ARGS,
    })
  );
  check("开屏有广告 → data=null", r, {
    code: 10000,
    message: "操作成功",
    data: null,
    success: true,
  });
}

// 2. 开屏：本来就是 null → 不修改
{
  const body = JSON.stringify({
    code: 10000,
    message: "操作成功",
    data: null,
    success: true,
  });
  const r = parse(
    runScript({
      url: "https://cl-gateway.tuhu.cn/cl-common-api/api/flashScreen/getFlashScreen",
      body,
      argument: DEFAULT_ARGS,
    })
  );
  check("开屏无广告 → 原样放行", r, null);
}

// 3. 开屏：开关关闭 → 不修改
{
  const body = JSON.stringify({
    code: 10000,
    message: "操作成功",
    data: [{ flashId: "1" }],
    success: true,
  });
  const r = parse(
    runScript({
      url: "https://cl-gateway.tuhu.cn/cl-common-api/api/flashScreen/getFlashScreen",
      body,
      argument: { ...DEFAULT_ARGS, RemoveSplash: false },
    })
  );
  check("开屏开关关闭 → 原样放行", r, null);
}

// 4. 开屏：旧网关用 Data 大写
{
  const body = JSON.stringify({ Code: 1, Data: [{ flashId: "1" }] });
  const r = parse(
    runScript({
      url: "https://maint-api.tuhu.cn/cl-common-api/api/flashScreen/getFlashScreen",
      body,
      argument: DEFAULT_ARGS,
    })
  );
  check("开屏大写 Data → null", r, { Code: 1, Data: null });
}

// 5. 首页弹窗
{
  const body = JSON.stringify({
    Code: 0,
    Message: null,
    Error: null,
    Data: { mImageurl: "https://img1.tuhu.org/popup.png", mLinkurl: "tuhu://x" },
  });
  const r = parse(
    runScript({
      url: "https://api.tuhu.cn/Prime/SelectHomePagePopup",
      body,
      argument: DEFAULT_ARGS,
    })
  );
  check("首页弹窗 → Data=null", r, {
    Code: 0,
    Message: null,
    Error: null,
    Data: null,
  });
}

// 6. 首页弹窗：空对象不动
{
  const body = JSON.stringify({ Code: 1, Message: null, Error: null, Data: {} });
  const r = parse(
    runScript({
      url: "https://api.tuhu.cn/Prime/SelectHomePagePopup",
      body,
      argument: DEFAULT_ARGS,
    })
  );
  check("首页弹窗空对象 → 原样放行", r, null);
}

// 7. 弹窗信息
{
  const body = JSON.stringify({
    Code: 1,
    ServerTime: "2026-12-07 17:55:32",
    PopupInfo: [{ ImageUrl: "x", JumpUrl: "y" }],
  });
  const r = parse(
    runScript({
      url: "https://api.tuhu.cn/User/GetPopupInfo",
      body,
      argument: DEFAULT_ARGS,
    })
  );
  check("GetPopupInfo → PopupInfo=[]", r, {
    Code: 1,
    ServerTime: "2026-12-07 17:55:32",
    PopupInfo: [],
  });
}

// 8. 消息盒子广告
{
  const body = JSON.stringify({
    Code: 1,
    AdInfo: { AdTitle: "推广", JumpUrl: "tuhu://x", ImageUrl: "y" },
  });
  const r = parse(
    runScript({
      url: "https://api.tuhu.cn/User/GetMessageBoxAdInfo",
      body,
      argument: DEFAULT_ARGS,
    })
  );
  check("消息广告 → AdInfo={}", r, { Code: 1, AdInfo: {} });
}

// 9. 订单页弹窗
{
  const body = JSON.stringify({
    Code: 0,
    Data: [{ ImageUrl: "x", JumpUrl: "y" }],
    Message: "ok",
  });
  const r = parse(
    runScript({
      url: "https://api.tuhu.cn/Order/GetPopUpAds",
      body,
      argument: DEFAULT_ARGS,
    })
  );
  check("订单弹窗 → Data=[]", r, { Code: 0, Data: [], Message: "ok" });
}

// 10. Banner 默认关闭 → 不修改
{
  const body = JSON.stringify({ Code: 1, Banner: [{ ImageUrl: "x" }] });
  const r = parse(
    runScript({
      url: "https://api.tuhu.cn/User/GetUserCenterBannerList",
      body,
      argument: DEFAULT_ARGS,
    })
  );
  check("Banner 默认关闭 → 原样放行", r, null);
}

// 11. Banner 开启 → 清空
{
  const body = JSON.stringify({ Code: 1, Banner: [{ ImageUrl: "x" }] });
  const r = parse(
    runScript({
      url: "https://api.tuhu.cn/User/GetUserCenterBannerList",
      body,
      argument: { ...DEFAULT_ARGS, RemoveBanner: true },
    })
  );
  check("Banner 开启 → Banner=[]", r, { Code: 1, Banner: [] });
}

// 12. 非目标接口 → 不修改
{
  const body = JSON.stringify({ Code: 1, Data: { productId: 123 } });
  const r = parse(
    runScript({
      url: "https://api.tuhu.cn/Product/GetProductDetail",
      body,
      argument: { ...DEFAULT_ARGS, RemoveBanner: true },
    })
  );
  check("非目标接口 → 原样放行", r, null);
}

// 13. 非法 JSON → 不崩溃
{
  const doneCalls = runScript({
    url: "https://api.tuhu.cn/User/GetPopupInfo",
    body: "<html>502 Bad Gateway</html>",
    argument: DEFAULT_ARGS,
  });
  check("非法 JSON → 原样放行", doneCalls, [{}]);
}

// 14. 字符串形式参数（兼容旧语法）
{
  const body = JSON.stringify({ Code: 1, PopupInfo: [{ a: 1 }] });
  const r = parse(
    runScript({
      url: "https://api.tuhu.cn/User/GetPopupInfo",
      body,
      argument: "RemoveSplash=true&RemovePopup=true&RemoveMsgAd=true&RemoveOrderAd=true&RemoveBanner=false",
    })
  );
  check("字符串参数 → PopupInfo=[]", r, { Code: 1, PopupInfo: [] });
}

// 15. 弹窗总开关关闭 → GetPopupInfo 不修改
{
  const body = JSON.stringify({ Code: 1, PopupInfo: [{ a: 1 }] });
  const r = parse(
    runScript({
      url: "https://api.tuhu.cn/User/GetPopupInfo",
      body,
      argument: { ...DEFAULT_ARGS, RemovePopup: false },
    })
  );
  check("弹窗开关关闭 → 原样放行", r, null);
}

console.log(`\n结果：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
