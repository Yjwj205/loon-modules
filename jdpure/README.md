# JDPure · Loon 版（Surge 模块源码级转换）

> 上游：[Hey-sayiwanna/Surge-Modules/JDPure.sgmodule](https://github.com/Hey-sayiwanna/Surge-Modules)（Surge）
> 转换与镜像：Yjwj205

## 安装

```
https://raw.githubusercontent.com/Yjwj205/loon-modules/main/jdpure/JDPure.lpx
```

Loon → 配置 → 插件 → 右上角 `+` → 粘贴地址。需要 **MITM 开启**并信任证书；
最低 Loon `3.5.1(983)`（用到新版 Rewrite 与新版 Script）。

## 这是什么

不是换后缀、也不是塞个兼容层，而是把 Surge 模块**按 Loon 的原生语法重写**：

| Surge | Loon | 说明 |
| --- | --- | --- |
| `[Rule]`（含 `AND` / `NOT` / `PROTOCOL` / `DEST-PORT` / `URL-REGEX`） | `[Rule]` | 一一对应；`REJECT-NO-DROP` → `REJECT` |
| `[Header Rewrite] header-del` | `[Rewrite] request.header.del(...)` | 同一 URL 正则的 6 个动作合并成一条 `\|` 管道 |
| `[Map Local] data-type=...` | `[Rewrite] response.body.mock(...)` | Loon 在请求发出前就生成响应，不连网 |
| `[Script] type=http-response/request` | `[Script] response/request if ... then script(...)` | 新版 Script 语法，`requires_body=true` |
| `#!arguments` | `[Argument] switch` | 三个 0/1 开关 → 三个 `true/false` 开关 |
| `[MITM] hostname = %APPEND% ...` | `[Mitm] hostname = ...` | 插件自动并入主配置 |
| `[Host] *.jddebug.com = 0.0.0.0` | 规则 `DOMAIN-SUFFIX,jddebug.com,REJECT` | Loon 不写死 0.0.0.0，靠规则秒拒 |

### 降级项（功能一致，时机略有差别）

- `pre-matching`：Loon 没有预匹配阶段，规则按普通规则尽早匹配（少一层 DNS/TCP 阶段的提前拒绝，结果一致）
- `extended-matching`：Loon 的域名规则本来就匹配 SNI / Host，直接去掉该参数
- `REJECT-NO-DROP`：Loon 无此策略，映射为 `REJECT`（Surge 那边它是「永不升级为 DROP」的保护，Loon 不存在自动升级）
- `engine=webview`：Loon 无 webview 引擎，本地设置页改由 request 脚本 `$done({response:{...}})` 直接返回 HTML
- `max-size`：Loon 脚本没有该选项，走 Loon 自身的 Body 上限（本模块最大响应是商详约 200 KB，安全）
- `script-update-interval`：Loon 按 URL 缓存远程脚本，用 `?v=<版本>-<哈希>` 强制刷新

### 开关

| 插件参数 | 对应 Surge 参数 | 默认 |
| --- | --- | --- |
| `KeepTejia` | 顶栏保留特价 | 开 |
| `KeepNew` | 顶栏保留新品 | 关 |
| `KeepWallet` | 我的保留钱包 | 关 |

也可以在京东「我的 → 设置 → 去广告设置」里改（本地设置页，保存在 Loon 的 `$persistentStore`，优先于插件参数）。

## 文件

| 文件 | 说明 |
| --- | --- |
| `JDPure.lpx` | **生成文件**，别手改（下次同步会覆盖） |
| `JDPure.v17.js` | 上游脚本 + Loon 适配（对象参数 + 文案），差异见下 |
| `JDPure.sgmodule.upstream` | 上游模块原文备份（上游删库时的回退源） |
| `convert.py` | Surge → Loon 转换器（规则 / 复写 / 脚本 / MITM） |
| `sync.py` | 同步：取上游 → 转换 → 打补丁 → 自检 → 写文件 |
| `check_plugin.py` | 静态体检（段结构、参数引用、规则策略、数量守恒、`?v=`） |
| `test_plugin.js` | 插件体检（正则全部用 JS 编译一遍、mock JSON 可解析、with 字段合法） |
| `test_loon.js` | 脚本功能测试（模拟 Loon 环境跑 9 个用例） |
| `upstream.json` / `report.md` | 同步记录与体检报告 |

## 脚本改动（相对上游，只有两处）

1. `$argument` 增加**对象**分支（Loon 插件参数 `{${KeepTejia},...}` 是 Object），原来的字符串参数分支保留
2. 设置页文案 `Surge` → `Loon`

`sync.py` 用锚点打补丁，上游要是改了这段结构会直接报错退出（不会静默产出坏的插件）。

## 跟随上游

GitHub Actions 每 3 小时检查一次上游（`.github/workflows/sync-jdpure.yml`，转换后会跑插件与脚本校验，校验不过就不提交）；
另有一台同步机每天 07:47 / 19:47 兜底。上游删库/改名时使用
`JDPure.sgmodule.upstream` + 已镜像脚本继续工作，插件不会失效。

手动：

```bash
python3 jdpure/sync.py          # 转换 + 自检，失败退出码非 0
node jdpure/test_plugin.js jdpure/JDPure.lpx
node jdpure/test_loon.js jdpure/JDPure.v17.js
```

## 相关

Surge 侧镜像（只改 `script-path`，正文与上游逐字节一致）：
[surge-modules/jdpure](https://github.com/Yjwj205/surge-modules/tree/main/jdpure)
