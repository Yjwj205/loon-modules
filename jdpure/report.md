# JDPure · Loon 转换体检

- 上游版本：`18`（2026-12-06）
- 上游提交：`1a56c85e6fc8` 2026-12-07T01:41:06+08:00
- 模块 SHA-256：`e7d237a4f0254a81`
- 镜像脚本：`JDPure.v17.js`

| 项目 | 上游 Surge | 生成 Loon |
| --- | ---: | ---: |
| 分流规则 | 38 | 38 |
| Header Rewrite 行 | 6 | 1 |
| Map Local | 13 | 13 |
| Script | 3 | 3 |
| MITM 域名 | 25 | 25 |

## 降级 / 提示
- Script JDPure-Settings 使用 Surge engine=webview；Loon 无此概念，按普通脚本处理（脚本自身需支持 $done({response})）
- Surge [Host] `*.jddebug.com = 0.0.0.0` 在 Loon 用 REJECT 规则替代（不写死 0.0.0.0）

## 自检
通过
