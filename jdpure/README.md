# JDPure · Loon 版（镜像上游 Loon 插件）

> 上游：[Hey-sayiwanna/Surge-Modules](https://github.com/Hey-sayiwanna/Surge-Modules) ·
> 镜像与自托管：Yjwj205

## 安装

```
https://raw.githubusercontent.com/Yjwj205/loon-modules/main/jdpure/JDPure.lpx
```

Loon → 配置 → 插件 → 右上角 `+` → 粘贴地址。需要 **MITM 开启**并信任证书。

## 现在是怎么来的

上游从 **v19（2026-12-07）** 起自带 Loon 插件 `JDPure.plugin`，脚本也原生支持 Loon
（`$loon` 平台识别、对象型 `$argument`、`$persistentStore.write(null, key)` 标准重置）。
所以本仓库**直接镜像它**：

- 插件正文保留，只改 `script-path` 换成本仓库 raw 地址并追加 `?v=<版本>-<脚本哈希8位>`
- 脚本 `JDPure.v24.js` 原样镜像（一个字节没改）

> **v24（2026-12-29）起上游把插件参数全部去掉**：不再有 `[Argument]` 段，开关统一放进
> 京东「我的 → 设置 → 去广告设置」（本地设置页，存 Loon `$persistentStore`），
> 所以也没有旧版 `argument=` 需要升级了。

之前那版「把 `.sgmodule` 源码级转换成 Loon 插件」的做法仍然保留：如果哪天上游把
`JDPure.plugin` 删了，`sync.py` 会自动回退到 `convert.py` 转换 `.sgmodule`，安装地址不变。

## 开关

v24 起不再有插件参数，所有开关统一在京东「我的 → 设置 → 去广告设置」里改
（本地设置页，保存在 Loon 的 `$persistentStore`）：

| 开关 | 含义 | 默认 |
| --- | --- | --- |
| 顶栏保留「特价」 | 首页顶栏保留「特价」 | 开 |
| 顶栏保留「新品」 | 首页顶栏加上「新品」 | 关 |
| 保留钱包 | 「我的」页保留钱包（白条 / 金条 / 银行卡 / 钱包） | 关 |

## 文件

| 文件 | 说明 |
| --- | --- |
| `JDPure.lpx` | **生成文件**，别手改（下次同步会覆盖） |
| `JDPure.v24.js` | 上游脚本镜像（逐字节一致） |
| `JDPure.plugin.upstream` | 上游插件原文备份（脚本地址未改写，上游删库时的回退源） |
| `JDPure.sgmodule.upstream` | 上游 Surge 模块备份（转换模式的回退源） |
| `JDPure.v17.js` | 旧版脚本，保留给还缓存着旧插件的设备 |
| `sync.py` | 同步：取上游 → 镜像脚本 → 改写 `script-path` → 自检 → 写文件 |
| `convert.py` | 上游没有 Loon 插件时的 Surge→Loon 转换器 |
| `check_plugin.py` | 静态体检（段结构、参数引用、正则、数量守恒） |
| `test_plugin.js` | 插件体检（正则用 JS 编译一遍、脚本地址与参数） |
| `test_loon.js` | 脚本功能测试（模拟 Loon 环境跑 10 个用例） |
| `upstream.json` / `report.md` | 同步记录与体检报告 |

## 跟随上游

GitHub Actions 每 3 小时检查一次上游（`.github/workflows/sync-jdpure.yml`，转换后会跑
`test_plugin.js` + `test_loon.js`，校验不过就不提交）；另一台同步机每天 07:47 / 19:47 兜底。

上游删库/改名时用 `JDPure.plugin.upstream` + 已镜像脚本继续工作，插件不会失效。

手动：

```bash
python3 jdpure/sync.py
JS=$(python3 -c "import json;print(list(json.load(open('jdpure/upstream.json'))['scripts'])[0])")
node jdpure/test_plugin.js jdpure/JDPure.lpx
node jdpure/test_loon.js "jdpure/$JS"
```

## 与上游的差异

只有 `script-path` 指向本仓库（带 `?v=`），其余一模一样。上游更新了脚本但没动插件时，
`?v=` 里的脚本哈希会变，插件文件也会跟着变一次，用户更新插件后脚本才会重新下载
（Loon 按 URL 缓存远程脚本）。

### 拒绝策略 `-NO-DROP`

上游从 v20 起把拒绝策略换成 `REJECT-NO-DROP`。这不是 Surge 专属写法：Loon 官方
[Policy 文档](https://nsloon.app/docs/Policy/) 明确列出 `REJECT-NO-DROP` /
`REJECT-IMG-NO-DROP` / `REJECT-VIDEO-NO-DROP` / `REJECT-DICT-NO-DROP` /
`REJECT-ARRAY-NO-DROP`，语义是「保留原拒绝行为，短时间反复命中时不自动降级成
`REJECT-DROP`」。`check_plugin.py` 与 `test_plugin.js` 的白名单已包含这些策略，
不要把它们当成残留的 Surge 写法删掉。

## 相关

Surge 侧镜像（同样只改 `script-path`）：
[surge-modules/jdpure](https://github.com/Yjwj205/surge-modules/tree/main/jdpure)
