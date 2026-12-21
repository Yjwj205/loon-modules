# 美团净化（Loon 版 · 自动跟随上游）

文件：`meituan/Meituan.lpx` + `meituan/MT.js`（由 `meituan/sync.py` 生成，别手改）

上游：[ZenmoFeiShi/Qx](https://github.com/ZenmoFeiShi/Qx) 的 `MT.snippet`（Quantumult X 片段）+ `MT.js`。

## 安装

```
https://raw.githubusercontent.com/Yjwj205/loon-modules/main/meituan/Meituan.lpx
```

要求 **Loon 3.5.3 (1008)** 及以上（上游的 `host-wildcard` 转成 `DOMAIN-WILDCARD`，需要这个版本）。

## 做什么

| 上游（QX） | 作用 |
| --- | --- |
| 6 个 `shark-*.meituan.com` / `shark-*.sankuai.com` / `shark.dianping.com` | 屏蔽埋点 / 监控域名 |
| 4 个 `httpdns*.meituan.com` + 2 个 `dnspod.meituan.httpdns.*.qcloud.com` | 屏蔽美团 HTTPDNS，防止绕过 MITM |
| `host-wildcard mquic-*.meituan.com` | 屏蔽 QUIC 多路复用域名 |
| 29 条 `ip-cidr` + 4 条 `ip6-cidr` | 屏蔽 HTTPDNS 解析到的直连 IP |
| 2 条 `url reject` | HTTPDNS 接口 & `103.37.155.60/fetch` 直接拒绝 |
| 8 条 `url script-response-body` + `MT.js` | 清空信息流 / 搜索默认词 / 搜索热词 / 我的页跨页推荐 / AI 技能入口 / 购物车横幅 / 开屏图；隐藏首页「视频」「小团」Tab |

和 QX 原版逻辑完全一致，只做语法转换，不改过滤内容。

## QX → Loon 转换对照

| Quantumult X | Loon（本插件） |
| --- | --- |
| `host, a.com, reject` | `[Rule]` `DOMAIN,a.com,REJECT` |
| `host-wildcard, mquic-*.meituan.com, reject` | `[Rule]` `DOMAIN-WILDCARD,mquic-*.meituan.com,REJECT` |
| `ip-cidr, 1.2.3.4/32, reject` | `[Rule]` `IP-CIDR,1.2.3.4/32,REJECT,no-resolve` |
| `ip6-cidr, 2405:…/128, reject` | `[Rule]` `IP-CIDR6,2405:…/128,REJECT,no-resolve` |
| `<正则> url reject` | `[Rewrite]` `request if ${url} ~= /<正则>/i then reject(404)` |
| `<正则> url script-response-body <MT.js>` | `[Script]` `response if ${url} ~= /<正则>/i then script("…/MT.js?v=…") with tag="…", timeout=20, requires_body=true` |
| `hostname = …` | `[Mitm]` `hostname = …` |

- Loon 的 `reject(404)` 返回 404 空响应体，对应 QX 的 `url reject`。
- QX 的 URL 正则默认忽略大小写，转成 Loon 新版语法时保留 `/i`。
- IP 规则统一加 `no-resolve`：这些 IP 都是 HTTPDNS 直连的裸 IP，不需要也不应该为域名做 DNS 查询。
- 新版 Script（v2）每条 response 都带 `requires_body=true`，否则 `$response.body` 是空的。

## 自动跟随上游

`.github/workflows/sync-meituan.yml` 每 3 小时跑一次：

1. `git clone --depth 1` 拉上游 `ZenmoFeiShi/Qx`（拉不到就用 raw 直连兜底）；
2. `sync.py` 解析 `MT.snippet` → 生成 `Meituan.lpx`，并把 `MT.js` 镜像到 `meituan/MT.js`；
3. 插件里的脚本地址指向本仓库 raw，带 `?v=<上游日期>-<脚本哈希8>`，上游脚本一变 URL 就变，Loon 会重新拉；
4. `node meituan/test_plugin.js` + `node meituan/test_loon.js` 跑校验，不过就不提交；
5. 有变化才 commit（`upstream.json` 的 `last_sync` 不参与比较，避免空跑提交）。

上游删库 / 改名也不影响已装插件：脚本已镜像在本仓库，注释和规则都在插件正文里。

本地手动跑一次：

```bash
python3 meituan/sync.py
node meituan/test_plugin.js meituan/Meituan.lpx
node meituan/test_loon.js meituan/MT.js
```

本地调试读一份改过的上游文件：`MEITUAN_LOCAL=/path/to/qx python3 meituan/sync.py`。

## 文件

| 文件 | 用途 |
| --- | --- |
| `Meituan.lpx` | Loon 插件（生成物） |
| `MT.js` | 上游脚本镜像 |
| `sync.py` | 抓上游 → 转换 → 校验 → 写 `upstream.json` / `report.md` |
| `test_plugin.js` | 插件静态校验（元数据、规则、Rewrite / Script 语法、Mitm 覆盖） |
| `test_loon.js` | 模拟 Loon 环境跑 `MT.js` 的 12 个用例 |
| `upstream.json` | 上游提交 / 版本 / 哈希记录 |
| `report.md` | 最近一次同步的体检结果 |

## 注意

- **不能和别的美团去广告插件同时开**（例如 `MT-Clean.plugin`），规则重复虽然不致命，但脚本可能互相覆盖结果。
- 只处理经过 MITM 的 HTTPS 请求：`[Mitm]` 的域名要生效，Loon 的证书必须已安装并信任。
- `httpdns*.meituan.com` 同时被 `[Rule]` 的 `DOMAIN … REJECT` 和 `[Rewrite]` 的 `reject(404)` 拦，和上游 QX 的双保险做法一致。
- 插件没有参数开关，装上即全部生效——上游就是这种「全量去广告」的片段。
