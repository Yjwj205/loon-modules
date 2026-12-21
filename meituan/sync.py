#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""跟随上游 ZenmoFeiShi/Qx 的 MT.snippet（Quantumult X 片段），生成 meituan/Meituan.lpx。

转换对应关系（QX → Loon）：
  host,<域名>,reject                        → [Rule]  DOMAIN,<域名>,REJECT
  host-wildcard,<通配>,reject                → [Rule]  DOMAIN-WILDCARD,<通配>,REJECT（Loon build 1008+）
  ip-cidr,<CIDR>,reject                      → [Rule]  IP-CIDR,<CIDR>,REJECT,no-resolve
  ip6-cidr,<CIDR>,reject                     → [Rule]  IP-CIDR6,<CIDR>,REJECT,no-resolve
  <正则> url reject                          → [Rewrite] request if ${url} ~= /<正则>/i then reject(404)
  <正则> url script-response-body <js URL>   → [Script]  response if ${url} ~= /<正则>/i then script("<本仓库地址>") with tag="…", timeout=20, requires_body=true
  hostname = a, b                            → [Mitm]  hostname = a, b

上游 MT.js 镜像到 meituan/MT.js，插件里的脚本地址指向本仓库 raw（带 ?v=版本-哈希8），
不依赖上游脚本是否还可用。只依赖标准库；GitHub Actions 和本地 iSH 都能跑。
"""

import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.abspath(__file__))
REPO = "Yjwj205/loon-modules"
BRANCH = "main"
REPO_RAW = "https://raw.githubusercontent.com/%s/%s/meituan" % (REPO, BRANCH)
UPSTREAM_REPO = "ZenmoFeiShi/Qx"
UPSTREAM_BRANCH = "main"
UPSTREAM_BASE = "https://raw.githubusercontent.com/%s/refs/heads/%s" % (UPSTREAM_REPO, UPSTREAM_BRANCH)
SNIPPET = "MT.snippet"
UA = "meituan-loon-sync/1.0 (+https://github.com/%s)" % REPO
LOCAL = os.environ.get("MEITUAN_LOCAL")  # 本地调试：直接读这个目录下的 MT.snippet / MT.js

# 上游用到了 host-wildcard → DOMAIN-WILDCARD，Loon 从 build 1008 起支持
LOON_MIN = "3.5.3(1008)"
TZ = timezone(timedelta(hours=8))

RE_REJECT = re.compile(r"^(\S+)\s+url\s+reject(?:\s|$)", re.I)
RE_SCRIPT = re.compile(r"^(\S+)\s+url\s+script-response-body\s+(\S+)\s*$", re.I)

# 脚本规则的中文 tag（按正则里出现的片段匹配；匹配不到时按域名兜底）
TAG_HINTS = [
    (r"aggroup\/indexTab", "首页Tab"),
    (r"lycoris\/scene", "信息流"),
    (r"usercenter\/display", "我的页"),
    (r"searchpage\/defaultword", "搜索默认词"),
    (r"hotrecommend", "搜索热词"),
    (r"getAppClientHornConfig", "AI技能"),
    (r"shoppingCartEntry", "购物车横幅"),
    (r"startupPicture", "开屏图"),
]

WARNINGS = []


def log(msg):
    print(msg, flush=True)


def warn(msg):
    WARNINGS.append(msg)
    log("提示：" + msg)


def sha256(b):
    return hashlib.sha256(b).hexdigest()


def http_get(url, tries=4):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Cache-Control": "no-cache"})
            with urllib.request.urlopen(req, timeout=40) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(2 * (i + 1))
    raise RuntimeError("下载失败 %s: %s" % (url, last))


def read_text(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)


def write_json(path, data):
    """只有内容真变了才写（忽略 last_sync），避免每轮都产生提交。"""
    new = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    if os.path.exists(path):
        try:
            old = json.load(open(path, encoding="utf-8"))
            a, b = dict(old), dict(data)
            a.pop("last_sync", None)
            b.pop("last_sync", None)
            if a == b:
                return
        except Exception:  # noqa: BLE001
            pass
    write(path, new)


# ─────────────────────────── 上游读取 ───────────────────────────

def load_upstream(tmp):
    """返回 {snippet, files: {相对路径: 文本}, sha, when, source}。"""
    if LOCAL:
        def rd(name):
            p = os.path.join(LOCAL, name)
            return read_text(p) if os.path.exists(p) else None
        return {"snippet": rd(SNIPPET), "rd": rd, "sha": "local", "when": "", "source": "local"}

    dst = os.path.join(tmp, "upstream")
    try:
        subprocess.run(["git", "clone", "--depth", "1", "-q", "-b", UPSTREAM_BRANCH,
                        "https://github.com/%s.git" % UPSTREAM_REPO, dst],
                       check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=240)
        sha = subprocess.run(["git", "-C", dst, "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
        when = subprocess.run(["git", "-C", dst, "log", "-1", "--format=%cI"], capture_output=True, text=True).stdout.strip()

        def rd(name):
            p = os.path.join(dst, name)
            return read_text(p) if os.path.exists(p) else None
        return {"snippet": rd(SNIPPET), "rd": rd, "sha": sha, "when": when, "source": "clone"}
    except Exception as e:  # noqa: BLE001
        log("git clone 上游失败：%s，改用 raw 直连" % e)

    try:
        snippet = http_get("%s/%s" % (UPSTREAM_BASE, SNIPPET)).decode("utf-8")
        return {"snippet": snippet, "rd": None, "sha": "", "when": "", "source": "raw"}
    except Exception as e:  # noqa: BLE001
        raise SystemExit("上游 %s 读取失败：%s" % (SNIPPET, e))


# ─────────────────────────── 解析与转换 ───────────────────────────

def parse_snippet(text):
    meta, rules, rewrites, scripts, mitm = {}, [], [], [], []
    for raw in text.splitlines():
        s = raw.strip()
        if not s:
            continue
        if s.startswith("#!"):
            k, _, v = s[2:].partition("=")
            meta[k.strip()] = v.strip()
            continue
        if s.startswith("#") or s.startswith("//"):
            continue
        low = s.lower()
        if (low.startswith("host,") or low.startswith("host-wildcard,")
                or low.startswith("ip-cidr,") or low.startswith("ip6-cidr,")):
            rules.append(s)
            continue
        if low.startswith("hostname"):
            _, _, v = s.partition("=")
            mitm += [h.strip() for h in v.split(",") if h.strip()]
            continue
        m = RE_REJECT.match(s)
        if m:
            rewrites.append(m.group(1))
            continue
        m = RE_SCRIPT.match(s)
        if m:
            scripts.append((m.group(1), m.group(2)))
            continue
        warn("没认出的片段行，已跳过：%s" % s[:120])
    return meta, rules, rewrites, scripts, mitm


def convert_rule(line):
    parts = [p.strip() for p in line.split(",")]
    if len(parts) < 3:
        warn("规则字段不足，已跳过：%s" % line)
        return None
    kind, value, action = parts[0].lower(), parts[1], parts[2].lower()
    if action != "reject":
        warn("规则动作不是 reject，已跳过：%s" % line)
        return None
    if kind == "host":
        return "DOMAIN,%s,REJECT" % value
    if kind == "host-wildcard":
        return "DOMAIN-WILDCARD,%s,REJECT" % value
    if kind == "ip-cidr":
        return "IP-CIDR,%s,REJECT,no-resolve" % value
    if kind == "ip6-cidr":
        return "IP-CIDR6,%s,REJECT,no-resolve" % value
    warn("不认识的规则类型，已跳过：%s" % line)
    return None


def pattern_tag(pattern, index):
    for frag, name in TAG_HINTS:
        if frag in pattern:
            return "美团·" + name
    plain = re.sub(r"\\(.)", r"\1", pattern)
    m = re.search(r"(?:[a-z0-9-]+\.)+(?:com|cn)", plain)
    if m:
        return "美团·" + m.group(0)
    return "美团·规则%d" % index


def domains_in_pattern(pattern):
    plain = re.sub(r"\\(.)", r"\1", pattern)
    out = []
    for m in re.finditer(r"(?:[a-z0-9-]+\.)+(?:com|cn)", plain):
        if m.group(0) not in out:
            out.append(m.group(0))
    return out


def build_plugin(meta, rules, rewrites, script_lines, mitm_hosts, date_str):
    """script_lines: [(pattern, tag, repo_url)]"""
    up_name = meta.get("name", "美团")
    up_author = meta.get("author", "")
    author = (up_author + "（原作） / " if up_author else "") + "Yjwj205（Loon 转制）"
    desc = ("转自 %s 的 Quantumult X 片段 MT.snippet：屏蔽 HTTPDNS 与广告域名，清空首页/我的信息流、"
            "搜索默认词与热词，隐藏首页「视频」「小团」Tab、开屏图、购物车横幅与 AI 技能入口。"
            "由 sync.py 自动从 QX 片段转换，跟随上游更新。" % UPSTREAM_REPO)

    out = [
        "#!name = 美团净化（%s）" % up_name,
        "#!desc = %s" % desc,
        "#!author = %s" % author,
        "#!homepage = https://github.com/%s" % UPSTREAM_REPO,
        "#!loon_version = %s" % LOON_MIN,
        "#!date = %s" % date_str,
        "#!tag = 去广告",
        "#!type = normal",
        "",
        "# 本文件由 meituan/sync.py 根据上游 %s/%s 自动生成，请勿手改。" % (UPSTREAM_REPO, SNIPPET),
        "",
        "[Rule]",
        "# 上游过滤段：host → DOMAIN · host-wildcard → DOMAIN-WILDCARD · ip-cidr → IP-CIDR · ip6-cidr → IP-CIDR6",
    ]
    out += rules
    out += ["", "[Rewrite]", "# 上游 url reject → 新版 Rewrite reject(404)（空响应）"]
    out += rewrites
    out += ["", "[Script]", "# 上游 url script-response-body → 新版 Script（requires_body=true）；脚本已镜像到本仓库"]
    for pat, tag, url in script_lines:
        out.append('response if ${url} ~= /%s/i then script("%s") with tag="%s", timeout=20, requires_body=true'
                   % (pat, url, tag))
    out += ["", "[Mitm]", "hostname = " + ", ".join(mitm_hosts), ""]
    return "\n".join(out)


def self_check(plugin, mitm_hosts):
    problems = []
    secs, cur = {}, None
    for raw in plugin.splitlines():
        m = re.match(r"^\[([^\]]+)\]$", raw.strip())
        if m:
            cur = m.group(1)
            secs[cur] = []
        elif cur is not None:
            secs[cur].append(raw.strip())
    body = lambda name: [l for l in secs.get(name, []) if l and not l.startswith("#")]  # noqa: E731

    for need in ("Rule", "Rewrite", "Script", "Mitm"):
        if need not in secs:
            problems.append("缺少 [%s] 段" % need)
    if problems:
        return problems

    for r in body("Rule"):
        parts = r.split(",")
        if len(parts) < 3 or parts[2] != "REJECT":
            problems.append("规则格式不对：%s" % r)
            continue
        if parts[0] not in ("DOMAIN", "DOMAIN-WILDCARD", "IP-CIDR", "IP-CIDR6"):
            problems.append("规则类型不对：%s" % r)
        if parts[0].startswith("IP-CIDR") and not re.match(r"^[0-9a-fA-F:.]+/\d+$", parts[1]):
            problems.append("CIDR 不合法：%s" % r)
        if parts[0].startswith("IP-CIDR") and parts[-1] != "no-resolve":
            problems.append("IP 规则缺少 no-resolve：%s" % r)
    if not body("Rule"):
        problems.append("[Rule] 是空的")

    for w in body("Rewrite"):
        m = re.match(r"^request if \$\{url\} ~= \/(.+)\/i then reject\(\d{3}\)$", w)
        if not m:
            problems.append("Rewrite 行格式不对：%s" % w[:120])
            continue
        try:
            re.compile(m.group(1).replace("\\/", "/"))
        except re.error as e:
            problems.append("Rewrite 正则不合法（%s）：%s" % (e, w[:80]))
    if not body("Rewrite"):
        problems.append("[Rewrite] 是空的")

    for s in body("Script"):
        m = re.match(r'^response if \$\{url\} ~= \/(.+)\/i then script\("([^"]+)"\) with tag="([^"]+)", timeout=20, requires_body=true$', s)
        if not m:
            problems.append("Script 行格式不对：%s" % s[:140])
            continue
        pat, url, tag = m.groups()
        if not url.startswith(REPO_RAW + "/"):
            problems.append("Script 地址没指向本仓库：%s" % url)
        if "?v=" not in url:
            problems.append("Script 地址缺少 ?v= 版本参数：%s" % url)
        if "," in tag or '"' in tag:
            problems.append("Script tag 含非法字符：%s" % tag)
        if UPSTREAM_BASE in url:
            problems.append("Script 仍指向上游：%s" % url)
        try:
            re.compile(pat.replace("\\/", "/"))
        except re.error as e:
            problems.append("Script 正则不合法（%s）：%s" % (e, s[:80]))
        for d in domains_in_pattern(pat):
            if d not in mitm_hosts:
                problems.append("Mitm 缺少脚本域名 %s" % d)
    if not body("Script"):
        problems.append("[Script] 是空的")

    mitm = " ".join(secs.get("Mitm", []))
    if "hostname" not in mitm:
        problems.append("[Mitm] 缺少 hostname")
    return problems


def main():
    tmp = tempfile.mkdtemp(prefix="meituan-")
    try:
        up = load_upstream(tmp)
        text = up["snippet"]
        if not text:
            raise SystemExit("上游没有 MT.snippet")
        text = text.replace("\r\n", "\n").replace("\r", "\n")
        meta, qx_rules, qx_rewrites, qx_scripts, mitm_hosts = parse_snippet(text)
        if not qx_rules or not qx_scripts:
            raise SystemExit("MT.snippet 结构变了：规则 %d 条，脚本 %d 条" % (len(qx_rules), len(qx_scripts)))

        # 1. 规则
        rules = [r for r in (convert_rule(x) for x in qx_rules) if r]
        # 2. Rewrite
        rewrites = ["request if ${url} ~= /%s/i then reject(404)" % p for p in qx_rewrites]
        # 3. 脚本：镜像到本仓库
        up_date = meta.get("update", "")
        ver = re.sub(r"[^0-9]", "", up_date) or "0"
        script_files = {}  # 文件名 → 内容
        url_map = {}  # 上游 URL → 本仓库 URL
        src_map = {}  # 文件名 → 上游 URL
        for _, js_url in qx_scripts:
            if js_url in url_map:
                continue
            name = js_url.split("?")[0].rstrip("/").split("/")[-1]
            blob = None
            if up["rd"] is not None:
                rel = js_url.split("/%s/" % UPSTREAM_BRANCH)[-1] if ("/%s/" % UPSTREAM_BRANCH) in js_url else name
                blob = up["rd"](rel)
            if blob is None:
                blob = http_get(js_url).decode("utf-8")
            blob = blob.replace("\r\n", "\n").replace("\r", "\n")
            script_files[name] = blob
            src_map[name] = js_url
            url_map[js_url] = "%s/%s?v=%s-%s" % (REPO_RAW, name, ver, sha256(blob.encode("utf-8"))[:8])

        script_lines = []
        for i, (pat, js_url) in enumerate(qx_scripts, 1):
            script_lines.append((pat, pattern_tag(pat, i), url_map[js_url]))

        # 4. 渲染插件（#!date 只在内容真的变了时才更新）
        date_str = datetime.now(TZ).strftime("%Y-%m-%d")
        probe = build_plugin(meta, rules, rewrites, script_lines, mitm_hosts, "1970-01-01")
        lpx_path = os.path.join(ROOT, "Meituan.lpx")
        if os.path.exists(lpx_path):
            old = read_text(lpx_path)
            old_date = re.search(r"^#!date\s*=\s*(\S+)", old, re.M)
            norm_old = re.sub(r"^#!date\s*=.*$", "#!date = 1970-01-01", old, flags=re.M)
            if old_date and norm_old.rstrip("\n") == probe.rstrip("\n"):
                date_str = old_date.group(1)
        plugin = build_plugin(meta, rules, rewrites, script_lines, mitm_hosts, date_str)
        write(lpx_path, plugin)
        for name, blob in script_files.items():
            write(os.path.join(ROOT, name), blob)

        # 5. 自检
        problems = self_check(plugin, mitm_hosts)
        for p in problems:
            log("自检失败：" + p)

        # 6. upstream.json
        info = {
            "last_sync": time.strftime("%Y-%m-%d %H:%M:%S UTC", time.gmtime()),
            "upstream_repo": UPSTREAM_REPO,
            "upstream_url": "%s/%s" % (UPSTREAM_BASE, SNIPPET),
            "upstream_script_url": qx_scripts[0][1],
            "upstream_commit": up["sha"],
            "upstream_commit_time": up["when"],
            "upstream_version": up_date,
            "upstream_name": meta.get("name", ""),
            "upstream_author": meta.get("author", ""),
            "source_kind": "convert-qx",
            "upstream_sha256": sha256(text.encode("utf-8")),
            "scripts": {
                n: {
                    "source": src_map[n],
                    "upstream_sha256": sha256(b.encode("utf-8")),
                    "loon_sha256": sha256(b.encode("utf-8")),
                    "url": url_map[src_map[n]],
                } for n, b in script_files.items()
            },
            "counts": {
                "rules": len(rules),
                "rewrites": len(rewrites),
                "scripts": len(script_lines),
                "mitm": len(mitm_hosts),
            },
        }
        write_json(os.path.join(ROOT, "upstream.json"), info)

        # 7. report.md
        rtypes = {}
        for r in rules:
            k = r.split(",")[0]
            rtypes[k] = rtypes.get(k, 0) + 1
        type_txt = " / ".join("%s %d" % (k, v) for k, v in rtypes.items())
        report = [
            "# 美团净化 · Loon 版体检",
            "",
            "- 上游：`%s/%s`（%s）· 上游日期 %s" % (UPSTREAM_REPO, SNIPPET, meta.get("name", ""), up_date or "-"),
            "- 上游提交：`%s` %s" % ((up["sha"] or "-")[:12], up["when"]),
            "- 生成方式：Quantumult X 片段 → Loon 插件自动转换（`meituan/sync.py`）",
            "- 统计：规则 %d 条（%s）· Rewrite %d 条 · Script %d 条 · Mitm %d 个域名"
            % (len(rules), type_txt, len(rewrites), len(script_lines), len(mitm_hosts)),
            "- 镜像脚本：%s" % "、".join("`%s`" % n for n in script_files),
            "- 最低 Loon：`%s`（`DOMAIN-WILDCARD` 需要 build 1008+）" % LOON_MIN,
            "",
        ]
        if WARNINGS:
            report += ["## 提示"] + ["- " + w for w in WARNINGS] + [""]
        report += ["## 自检", "通过" if not problems else "**未通过**"]
        report += ["- " + p for p in problems]
        write(os.path.join(ROOT, "report.md"), "\n".join(report) + "\n")

        if problems:
            raise SystemExit(1)
        log("完成：Meituan.lpx（%d 字节）规则 %d · Rewrite %d · Script %d · Mitm %d"
            % (len(plugin.encode("utf-8")), len(rules), len(rewrites), len(script_lines), len(mitm_hosts)))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
