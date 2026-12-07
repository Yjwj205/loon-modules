/*
 * 途虎养车 去广告 — Loon 插件脚本
 * 版本：2026-12-07.1
 *
 * 处理的接口（按路径匹配，不依赖具体域名）：
 *   POST /cl-common-api/api/flashScreen/getFlashScreen   开屏广告（AdInfoData 列表）
 *   POST /Prime/SelectHomePagePopup                      首页弹窗
 *   POST /User/GetPopupInfo                              弹窗信息
 *   POST /User/GetPopupPage                              弹窗页面
 *   POST /User/GetPopupReward                            弹窗奖励
 *   POST /User/GetUserBirthdayPopupImage                 生日弹窗
 *   POST /Order/GetPopUpAds                              订单页弹窗
 *   POST /User/GetMessageBoxAdInfo                       消息盒子广告
 *   POST /User/GetUserCenterBannerList                   我的页 banner
 *   POST /Beautify/GetBeautyBanners                      美容页 banner
 *   POST /Product/GetTireListBanners                     轮胎列表 banner
 *   POST /Action/GetBannerList                           banner 列表
 *   POST /Order/GetConfigBanners                         订单配置 banner
 *
 * 设计原则：只把广告字段置空 / 置 []，保留 Code、Message、success 等状态字段，
 * 避免 App 把响应当成网络错误而弹出加载失败或卡住开屏。
 */
(function () {
  "use strict";

  var VERSION = "2026-12-07.1";

  // 脚本版本通知：更新后首次运行提示一次，确认 Loon 没有继续用旧缓存
  try {
    if (
      typeof $persistentStore === "object" &&
      $persistentStore &&
      $persistentStore.read("tuhu_adblock_version") !== VERSION
    ) {
      $persistentStore.write(VERSION, "tuhu_adblock_version");
      if (typeof $notification === "object" && $notification && $notification.post) {
        $notification.post("途虎养车 净化", "脚本已更新", VERSION);
      }
    }
  } catch (versionError) {}

  // 参数解析：Loon 新版 Script 传入对象，旧版 / 其他客户端传入 "K=V&K=V" 字符串
  function parseArguments(raw) {
    if (raw && typeof raw === "object") return raw;
    var out = {};
    if (typeof raw === "string" && raw) {
      raw.split("&").forEach(function (pair) {
        var index = pair.indexOf("=");
        if (index <= 0) return;
        out[pair.slice(0, index).trim()] = pair.slice(index + 1).trim();
      });
    }
    return out;
  }

  var A = parseArguments(typeof $argument === "undefined" ? "" : $argument);

  function flag(name, def) {
    if (!(name in A)) return def;
    var v = A[name];
    if (typeof v === "boolean") return v;
    return String(v).toLowerCase() === "true" || String(v) === "1";
  }

  var url = ($request && $request.url) || "";
  var body = $response && $response.body;

  if (!body) {
    $done({});
    return;
  }

  var obj;
  try {
    obj = JSON.parse(body);
  } catch (parseError) {
    $done({});
    return;
  }
  if (!obj || typeof obj !== "object") {
    $done({});
    return;
  }

  var changed = false;

  function finish() {
    if (changed) {
      $done({ body: JSON.stringify(obj) });
    } else {
      $done({});
    }
  }

  // 广告特征字段（只在明确是广告容器的 key 上操作，避免误删业务数据）
  var AD_KEY = /^(ad|ads|adlist|adinfo|adinfos|advert|adverts|advertise|advertisement|advertisements|advertisementlist|banner|banners|bannerlist|popup|popups|popupinfo|popupinfos|popupads|popupimage|popupimages|popuppagedata)$/i;

  function scrub(node, depth) {
    var hit = false;
    if (!node || typeof node !== "object" || depth > 6) return false;
    Object.keys(node).forEach(function (key) {
      var value = node[key];
      if (AD_KEY.test(key)) {
        if (Array.isArray(value)) {
          if (value.length) {
            node[key] = [];
            hit = true;
          }
        } else if (value && typeof value === "object") {
          if (Object.keys(value).length) {
            node[key] = {};
            hit = true;
          }
        } else if (typeof value === "string" && value) {
          node[key] = "";
          hit = true;
        } else if (typeof value === "number" && value !== 0) {
          node[key] = 0;
          hit = true;
        } else if (value === true) {
          node[key] = false;
          hit = true;
        }
      } else if (value && typeof value === "object") {
        if (scrub(value, depth + 1)) hit = true;
      }
    });
    return hit;
  }

  function nullKey(key) {
    if (key in obj && obj[key] !== null) {
      obj[key] = null;
      changed = true;
    }
  }

  function emptyArrayKey(key) {
    if (Array.isArray(obj[key]) && obj[key].length) {
      obj[key] = [];
      changed = true;
    }
  }

  // 1. 开屏广告
  // 响应形如：{"code":10000,"message":"操作成功","data":[...],"success":true}
  if (/\/cl-common-api\/api\/flashScreen\/getFlashScreen/i.test(url)) {
    if (!flag("RemoveSplash", true)) {
      $done({});
      return;
    }
    nullKey("data");
    nullKey("Data");
    finish();
    return;
  }

  // 2. 首页弹窗
  // 响应形如：{"Code":1,"Message":null,"Error":null,"Data":{}}
  if (/\/Prime\/SelectHomePagePopup/i.test(url)) {
    if (!flag("RemovePopup", true)) {
      $done({});
      return;
    }
    ["data", "Data"].forEach(function (key) {
      if (key in obj) {
        var value = obj[key];
        var isEmptyObject =
          value &&
          typeof value === "object" &&
          !Array.isArray(value) &&
          Object.keys(value).length === 0;
        if (value !== null && !isEmptyObject) {
          obj[key] = null;
          changed = true;
        }
      }
    });
    if (scrub(obj, 0)) changed = true;
    finish();
    return;
  }

  // 3. 弹窗信息
  // 响应形如：{"Code":1,"ServerTime":"...","PopupInfo":[]}
  if (/\/User\/GetPopupInfo/i.test(url)) {
    if (!flag("RemovePopup", true)) {
      $done({});
      return;
    }
    emptyArrayKey("PopupInfo");
    emptyArrayKey("PopupInfos");
    if (obj.Data && typeof obj.Data === "object") {
      if (scrub(obj.Data, 0)) changed = true;
    }
    finish();
    return;
  }

  // 4. 弹窗页面 / 奖励 / 生日弹窗
  if (
    /\/User\/GetPopupPage/i.test(url) ||
    /\/User\/GetPopupReward/i.test(url) ||
    /\/User\/GetUserBirthdayPopupImage/i.test(url)
  ) {
    if (!flag("RemovePopup", true)) {
      $done({});
      return;
    }
    if (scrub(obj, 0)) changed = true;
    ["data", "Data"].forEach(function (key) {
      if (
        Array.isArray(obj[key]) ||
        (obj[key] && typeof obj[key] === "object" && Object.keys(obj[key]).length)
      ) {
        obj[key] = Array.isArray(obj[key]) ? [] : {};
        changed = true;
      }
    });
    finish();
    return;
  }

  // 5. 订单页弹窗
  if (/\/Order\/GetPopUpAds/i.test(url)) {
    if (!flag("RemoveOrderAd", true)) {
      $done({});
      return;
    }
    if (scrub(obj, 0)) changed = true;
    ["data", "Data"].forEach(function (key) {
      if (Array.isArray(obj[key]) && obj[key].length) {
        obj[key] = [];
        changed = true;
      }
    });
    finish();
    return;
  }

  // 6. 消息盒子广告
  if (/\/User\/GetMessageBoxAdInfo/i.test(url)) {
    if (!flag("RemoveMsgAd", true)) {
      $done({});
      return;
    }
    if (scrub(obj, 0)) changed = true;
    ["AdInfo", "adInfo"].forEach(function (key) {
      if (obj[key] && typeof obj[key] === "object" && Object.keys(obj[key]).length) {
        obj[key] = Array.isArray(obj[key]) ? [] : {};
        changed = true;
      }
    });
    finish();
    return;
  }

  // 7. Banner 类（默认关闭，避免误伤业务活动入口）
  if (
    /\/(User\/GetUserCenterBannerList|Beautify\/GetBeautyBanners|Product\/GetTireListBanners|Action\/GetBannerList|Order\/GetConfigBanners)/i.test(
      url
    )
  ) {
    if (!flag("RemoveBanner", false)) {
      $done({});
      return;
    }
    if (scrub(obj, 0)) changed = true;
    finish();
    return;
  }

  // 未命中的接口原样放行
  $done({});
})();
