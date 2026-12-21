// 在 Node 里模拟 Loon 的响应脚本环境，跑 meituan/MT.js 的 8 个接口用例。
// 用法：node meituan/test_loon.js meituan/MT.js
const fs = require("fs");
const vm = require("vm");
const assert = require("assert");

const file = process.argv[2] || "MT.js";
const src = fs.readFileSync(file, "utf8");

// 模拟 Loon：$request / $response / $done；返回 $done 的参数
function run(url, respBody) {
  let out = null;
  const body = typeof respBody === "string" ? respBody : JSON.stringify(respBody);
  const ctx = {
    $request: { url, method: "POST", headers: {} },
    $response: { status: 200, headers: { "Content-Type": "application/json" }, body },
    $done: (v) => { out = v; },
  };
  vm.createContext(ctx);
  vm.runInContext(src, ctx, { timeout: 3000 });
  return out;
}

// 断言返回了改过的 JSON，并取回对象
function changed(url, respBody) {
  const r = run(url, respBody);
  assert.ok(r && typeof r.body === "string", "应返回 {body}，实际 " + JSON.stringify(r));
  return JSON.parse(r.body);
}

function unchanged(url, respBody) {
  const r = run(url, respBody);
  assert.ok(r && r.body === undefined, "不应改响应，实际 " + JSON.stringify(r));
}

const tests = [];
const t = (name, fn) => tests.push([name, fn]);

t("首页 Tab：隐藏「视频」「小团」, 保留首页和我的", () => {
  const r = run("https://apimobile.meituan.com/aggroup/indexTab?x=1", {
    data: { resource: { tabArea: [{ tabName: "homepage" }, { tabName: "video" }, { tabName: "mine" }, { tabName: "xiaotuan" }] } },
  });
  const j = JSON.parse(r.body);
  assert.deepStrictEqual(j.data.resource.tabArea.map((x) => x.tabName), ["homepage", "mine"]);
});

t("首页 Tab：没有可隐藏项时不动响应", () => {
  unchanged("https://apimobile.meituan.com/aggroup/indexTab", {
    data: { resource: { tabArea: [{ tabName: "homepage" }, { tabName: "mine" }] } },
  });
});

t("首页信息流：清空 data 并标记底部/屏蔽", () => {
  const j = changed("https://feedguess.meituan.com/lycoris/scene/gwc_feed1_2265?foo=1", { data: [{ id: 1 }, { id: 2 }], bottom: false });
  assert.deepStrictEqual(j.data, []);
  assert.strictEqual(j.bottom, true);
  assert.strictEqual(j.ext.forbidByExp, true);
});

t("我的页信息流：personalcenter_2154 也清空", () => {
  const j = changed("https://feedguess.meituan.com/lycoris/scene/personalcenter_2154", { data: [{ id: 1 }] });
  assert.deepStrictEqual(j.data, []);
});

t("信息流：其他 scene 不动", () => {
  unchanged("https://feedguess.meituan.com/lycoris/scene/other_9999", { data: [{ id: 1 }] });
});

t("我的页：移除「跨页推荐」", () => {
  const j = changed("https://mt-personalcenter.meituan.com/usercenter/display", {
    children: [{ name: "mine_cross_recommend", cells: [] }, { name: "order", cells: [] }, { name: "wallet" }],
  });
  assert.deepStrictEqual(j.children.map((x) => x.name), ["order", "wallet"]);
});

t("搜索默认词：清空 defaultWordItems 和 HotWordInfos", () => {
  const j = changed("https://apimobile.meituan.com/group/v1/deal/searchpage/defaultword", {
    searchIntroduceResponse: { defaultWordRes: { defaultWordItems: [{ w: "a" }] }, HotWordInfos: [{ w: "b" }], other: 1 },
  });
  assert.deepStrictEqual(j.searchIntroduceResponse.defaultWordRes.defaultWordItems, []);
  assert.deepStrictEqual(j.searchIntroduceResponse.HotWordInfos, []);
  assert.strictEqual(j.searchIntroduceResponse.other, 1);
});

t("搜索热词：过滤两个热词片段并清空 AI 气泡", () => {
  const j = changed("https://apimobile.meituan.com/group/v1/deal/searchpage/hotword/city/divide/hotrecommend/?cityId=1", {
    data: {
      segmentsV2: [
        { hotwordSegments: [{ pageName: "EntranceHotwordsV2Hotwords" }, { pageName: "KeepMe" }], t: 1 },
        { hotwordSegments: [{ pageName: "EntranceHotwordsV2ContentCard" }], t: 2 },
        { plain: true },
      ],
      aiSearchBubble: { bubbleTexts: ["x"], keep: 1 },
    },
  });
  assert.strictEqual(j.data.segmentsV2.length, 2);
  assert.deepStrictEqual(j.data.segmentsV2[0].hotwordSegments.map((x) => x.pageName), ["KeepMe"]);
  assert.strictEqual(j.data.segmentsV2[1].plain, true);
  assert.deepStrictEqual(j.data.aiSearchBubble.bubbleTexts, []);
  assert.strictEqual(j.data.aiSearchBubble.keep, 1);
});

t("AI 技能：清空 skills 保留其余字段", () => {
  const inner = { skills: { a: { name: "skill" } }, title: "keep", count: 3 };
  const j = changed("https://assistify.meituan.com/assistant/getAppClientHornConfig", { data: JSON.stringify(inner) });
  const d = JSON.parse(j.data);
  assert.deepStrictEqual(d.skills, {});
  assert.strictEqual(d.title, "keep");
  assert.strictEqual(d.count, 3);
});

t("购物车：清空 topBannerArea（resourcesMap 和 resource）", () => {
  const j = changed("https://mop.meituan.com/mop/entry/shoppingCartEntry", {
    data: { resourcesMap: { topBannerArea: [{ a: 1 }], keep: 1 }, resource: { topBannerArea: [{ b: 2 }] } },
  });
  assert.deepStrictEqual(j.data.resourcesMap.topBannerArea, []);
  assert.strictEqual(j.data.resourcesMap.keep, 1);
  assert.deepStrictEqual(j.data.resource.topBannerArea, []);
});

t("开屏图：清空 startupPicArea", () => {
  const j = changed("https://mop.meituan.com/api/entryModule/startupPicture", {
    data: { resource: { startupPicArea: [{ a: 1 }], other: 1 } },
  });
  assert.deepStrictEqual(j.data.resource.startupPicArea, []);
  assert.strictEqual(j.data.resource.other, 1);
});

t("非 JSON 响应 / 未知 URL：原样放行", () => {
  unchanged("https://apimobile.meituan.com/aggroup/indexTab", "<html>oops</html>");
  unchanged("https://apimobile.meituan.com/something/else", { data: { resource: { tabArea: [{ tabName: "video" }] } } });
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
