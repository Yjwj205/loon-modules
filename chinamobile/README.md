# 中国移动 净化（Loon）

过滤中国移动 App 首页、搜索、消息、我的、通讯录等页面广告。原插件
[`ChinaMobile.lpx`](https://loon.103516.xyz/Plugin/ChinaMobile.lpx) 的作者仓库已删除，
本版按原逻辑重建，**脚本全部放在本仓库，不再依赖任何第三方地址**。

## 安装

```
https://raw.githubusercontent.com/Yjwj205/loon-modules/main/chinamobile/ChinaMobile.lpx
```

Loon → 插件 → 右上角 `+` → URL → 粘贴上面的地址 → 保存。
要求 **Loon 3.5.1 (983)** 及以上（新版 Rewrite + Script v2 语法）。

> 如果你还装着原作者那份旧插件，先把它删除或关闭，避免两套规则同时生效。

## 参数

全部是开关（默认值见表）。在 Loon → 插件 → 中国移动 净化 → 参数里修改。

| 分类 | 参数 | 默认 | 说明 |
| --- | --- | --- | --- |
| 首页 | `HomeBasicClean` | 开 | 首页信息流、弹窗等基础广告 |
| 底栏 | `BottomClean` | 开 | 隐藏底栏 AI 灵犀入口 |
| 底栏 | `HideBottomShop` | 关 | 隐藏底栏「爱购」（软隐藏，不删对象） |
| 底栏 | `HideBottomVideo` | 关 | 隐藏底栏「娱乐 / 视频 / 探索」（软隐藏） |
| 底栏 | `HideBottomComm` | 关 | 隐藏底栏「通信」（通话/短信入口，默认关） |
| 底栏 | `BottomBadgeClean` | 关 | 清除底栏气泡与「领话费」等角标 |
| 底栏 | `BottomProbe` | 关 | 开发排查用，正式使用请保持关闭 |
| 搜索 | `SearchPageClean` | 开 | 搜索页广告与推荐词 |
| 消息 | `MessageAdClean` | 开 | 消息页广告与推荐 |
| 通信 | `CommunicationAdClean` | 开 | 通讯录页广告 |
| 我的 | `MineClean` | 开 | 「我的」页面基础广告 |
| 我的 | `ServicePageClean` | 开 | 「我的服务」子模块广告 |
| 顶部 Tab | `HideTopFamily` | 关 | 隐藏「爱家」 |
| 顶部 Tab | `HideTopAge` | 关 | 隐藏「网龄」 |
| 顶部 Tab | `HideTopPhone` | 关 | 隐藏「手机」 |
| 顶部 Tab | `HideTopNearby` | 关 | 隐藏「附近厅」 |
| 顶部 Tab | `HideTopAI` | 关 | 隐藏「AI 尝鲜」 |
| 顶部 Tab | `HideTopEnterprise` | 关 | 隐藏「政企」 |
| 我的模块 | `HideMyCheckIn` | 关 | 隐藏「签到浮窗」 |
| 我的模块 | `HideMyMarketing` | 关 | 隐藏「营销区域」 |
| 我的模块 | `HideMyServices` | 关 | 隐藏「我的服务」入口 |
| 我的模块 | `HideMyFamilyCube` | 关 | 隐藏「我的家庭」 |
| 我的模块 | `HideMyDevicesCube` | 关 | 隐藏「我的设备」 |
| 我的模块 | `HideMyMiniProgram` | 关 | 隐藏「我的账户」 |
| 我的模块 | `HideMyDigitalHuman` | 关 | 隐藏「AI 智能助理」 |
| 我的模块 | `HideMySelections` | 关 | 隐藏「我的优选」 |
| 我的模块 | `HideMyGroup` | 关 | 隐藏「我的集团」 |
| 我的模块 | `HideMyRingtone` | 关 | 隐藏「我的彩铃」 |
| 我的模块 | `HideMyCloudDrive` | 关 | 隐藏「我的云盘」 |
| 我的模块 | `HideMyToolbox` | 关 | 隐藏「百宝箱」 |
| 我的模块 | `HideMyLifeServices` | 关 | 隐藏「生活服务」 |
| 小组件 | `CMCC_Cookie` | 关 | 抓取登录 Cookie（抓一次后改回关） |

## 底栏说明

底栏由 `bottomNavigationService/getNavigationInfo`（`configProvinceList[].navigationList`）
和 `init/getNavigation`（`bnavigationService.navigationList`）下发，改动风险比其他页面高：

- **首页 / 我的 恒定保留**，任何开关都不会动（不删除也不软隐藏）。
- 各地下发的「通信」类型不一样：贵州 851 是 H5（`navigationType=1`、`nativeFunc` 为空），
  可以被 `HideBottomComm` 软隐藏；部分省份是原生页（`nativeFunc` 非空 / `navigationType=3`），
  脚本会自动跳过，避免闪退和风控。
- 「通信」的「领话费」角标不是文字气泡，而是直接画在图标 GIF 里（180×180，含图标和「通信」文字）。
  清 `bubbleText` 字段没有用，所以 `BottomBadgeClean` 会把通信的 `imgSelected` / `imgUnSelected`
  换成仓库 `icons/comm-selected.png`、`icons/comm-unselected.png`（从原图去掉红色角标后重新生成）。
- **不能删除 tab 对象**。2026-12-06 在贵州 851 实测：把「通信 / 爱购 / 探索」从
  `navigationList` 里整条删掉后，App 启动直接闪退。原因是客户端按 `iconType` 槽位取对象，
  中间槽位缺失就会越界。现在的做法是**软隐藏**（2026-12-06.9 回退版）：保留对象和
  `iconType`，套用 App 自带「灵犀占位」字段组合（`navigationType=3`、`nativeFunc=3944`、
  `lingxiFlag=1`、图标与标题留空）。
- 已知问题：部分 App 版本会把这些空槽位当成“缺失”，自动补内置探索/爱购页，底栏可能出现
  两个「爱购」。这是客户端槽位逻辑决定的，目前没有既能彻底移除、又不会闪退的方案。
- 2026-12-06 贵州 851 实测：软隐藏后图标和文字直接消失，但空白槽位仍可点击，
  会打开一个空白页；这是客户端槽位逻辑决定的，没有既能彻底移除、又不会闪退的方案。
- 原生 tab（`nativeFunc` 非空 / `navigationType=3`）即使命中开关也不会软隐藏。
- 改完底栏后建议先从后台划掉中国移动 App 再重新打开，让客户端重新拉取导航配置。


## MITM

插件只申请以下域名：

```
client.app.coc.10086.cn, h.app.coc.10086.cn, app.10086.cn, touch.10086.cn, ad.mcloud.139.com
```

需要先在 Loon 里生成并信任 MITM 证书（Loon → 配置 → MitM）。

`CMCC_Cookie` 的主要抓取点是登录接口 `client.app.coc.10086.cn`，已在 MITM 列表内。
另外两条抓取点（`clientaccess.10086.cn`、`h5.bj.10086.cn`）和原版一样没有加入 MITM，
如果你需要这两处也能抓，把域名补到插件 `[Mitm]` 行（或 Loon 全局 MITM）即可。

## 实现要点

- 原版的两条 `reject` 复写 → 本版 `request ... then reject(200)` / `reject_dict(200)`。
- 原版的 6 条 response 脚本 → 合并为 1 条 `ChinaMobile.ads.js`（按 URL 自行分发，逻辑未改）。
- 原版内联的充值弹窗、mCloud 广告两条 JSON 改写 → 已并入 `ChinaMobile.ads.js`。
- `ChinaMobile.cookie.js` 是上游 MaYIHEI/paperclip `cmcc.js`（2026-11-19.r13）快照，
  外层包了一层开关判断：`CMCC_Cookie` 关闭时直接 `$done({})`。

## 文件

| 文件 | 说明 |
| --- | --- |
| `ChinaMobile.lpx` | 插件本体 |
| `ChinaMobile.ads.js` | 去广告主脚本 |
| `ChinaMobile.cookie.js` | Cookie 抓取脚本 |
| `test-ads.js` | 主脚本 Node 测试（20 项） |
| `test-cookie.js` | Cookie 脚本冒烟测试（4 项） |
| `test-loon-args.js` | Loon 对象参数测试（5 项） |
| `check-plugin.js` | 插件静态检查（参数声明/引用、正则、desc） |

```
cd chinamobile && node test-ads.js && node test-cookie.js && node test-loon-args.js && node check-plugin.js
```
