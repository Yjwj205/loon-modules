# 途虎养车 净化（Loon 插件）

去掉途虎养车 App 的开屏广告、首页弹窗、消息广告与订单页推广。

## 安装

Loon → 配置 → 插件 → 右上角 `+` → 输入：

```
https://raw.githubusercontent.com/Yjwj205/loon-modules/main/tuhu/TuhuAdblock.lpx
```

安装后在「插件 → 途虎养车 净化」里按需开关。

> 需要开启 MitM 并信任 Loon 证书，否则 HTTPS 响应无法解密，脚本不生效。

## 开关

| 开关 | 默认 | 作用 |
|---|---|---|
| 开屏广告 | 开 | 拦截启动开屏广告，直接进入首页 |
| 首页弹窗 | 开 | 拦截首页、活动页、生日等弹窗 |
| 消息广告 | 开 | 拦截消息中心的广告与推广卡片 |
| 订单页推广 | 开 | 拦截订单列表与订单详情页的推广弹窗 |
| 频道横幅 | 关 | 移除我的页、美容、轮胎列表等 Banner（可能影响活动入口） |

## 处理的接口

所有接口都在途虎自有域名下（`api.tuhu.cn`、`cl-gateway.tuhu.cn` 等），
**不涉及第三方广告 SDK**，不会影响其他 App。

| 接口 | 说明 |
|---|---|
| `POST /cl-common-api/api/flashScreen/getFlashScreen` | 开屏广告（`AdInfoData` 列表） |
| `POST /Prime/SelectHomePagePopup` | 首页弹窗 |
| `POST /User/GetPopupInfo` | 弹窗信息 |
| `POST /User/GetPopupPage` / `GetPopupReward` / `GetUserBirthdayPopupImage` | 弹窗页面、奖励、生日弹窗 |
| `POST /Order/GetPopUpAds` | 订单页弹窗 |
| `POST /User/GetMessageBoxAdInfo` | 消息盒子广告 |
| `POST /User/GetUserCenterBannerList` | 我的页 Banner（可选） |
| `POST /Beautify/GetBeautyBanners` | 美容页 Banner（可选） |
| `POST /Product/GetTireListBanners` | 轮胎列表 Banner（可选） |
| `POST /Action/GetBannerList` | Banner 列表（可选） |
| `POST /Order/GetConfigBanners` | 订单配置 Banner（可选） |

脚本只把广告字段置空（`data = null`、`Banner = []`、`AdInfo = {}`），
保留 `Code` / `message` / `success` 等状态字段，避免 App 把响应当成网络错误。

## 说明

- 开屏广告数据会缓存在 App 本地（`adInfoKey_0` / `adInfoKey_1`）。首次启用插件后，
  如果仍然看到一次旧开屏，属于本地缓存，等缓存过期或清除 App 数据后就会消失。
- 如果开启后 App 无法联网，说明该域名存在 SSL Pinning。可在 Loon 的
  「设置 → MitM → 跳过证书验证的域名」里把对应域名排除，或关闭本插件。
- 途虎 App 更新后接口可能变化。如果发现新的广告位，可以把「Loon → 日志」里
  对应请求的 URL 发到仓库 Issue，我再补规则。

## 文件

- `TuhuAdblock.lpx` — Loon 插件
- `TuhuAdblock.js` — 响应处理脚本
- `test-adblock.js` — 单元测试（`node test-adblock.js`）
