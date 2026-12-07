#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""跟随上游 Hey-sayiwanna/Surge-Modules，生成 jdpure/JDPure.lpx。

上游从 2026-12-07（v19）起自带 Loon 插件 JDPure.plugin，所以默认**直接镜像**它：
插件正文逐字节保留，只把 script-path 换成本仓库 raw 地址（带 ?v= 版本参数）。

如果哪天上游把 JDPure.plugin 删了，自动回退到「把 JDPure.sgmodule 源码级转换成
Loon 插件」的老路径（convert.py），插件照样能用。

只依赖标准库；GitHub Actions 和本地 iSH 都能跑。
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

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import convert  # noqa: E402
from check_plugin import check  # noqa: E402

ROOT = os.environ.get("JDPURE_ROOT") or os.path.dirname(os.path.abspath(__file__))
REPO = "Yjwj205/loon-modules"
BRANCH = "main"
REPO_RAW = "https://raw.githubusercontent.com/%s/%s/jdpure" % (REPO, BRANCH)
UPSTREAM_REPO = "Hey-sayiwanna/Surge-Modules"
UPSTREAM_PLUGIN = "JDPure.plugin"
UPSTREAM_MODULE = "JDPure.sgmodule"
UPSTREAM_RAW = "https://raw.githubusercontent.com/%s/main" % UPSTREAM_REPO
UA = "jdpure-loon-sync/2.0 (+https://github.com/%s)" % REPO

LOCAL = os.environ.get("JDPURE_LOCAL")  # 本地调试：直接读这个目录下的上游文件


def log(msg):
    print(msg, flush=True)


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


def sha256(b):
    return hashlib.sha256(b).hexdigest()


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


def read_text(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


def load_upstream(tmp):
    """返回 dict：plugin/module 原文（可能为 None）、文件清单、commit、来源。"""
    if LOCAL:
        def rd(name):
            p = os.path.join(LOCAL, name)
            return read_text(p) if os.path.exists(p) else None
        return {"plugin": rd(UPSTREAM_PLUGIN), "module": rd(UPSTREAM_MODULE),
                "files": [], "sha": "local", "when": "", "source": "local"}

    dst = os.path.join(tmp, "upstream")
    try:
        subprocess.run(["git", "clone", "--depth", "1", "-q", "https://github.com/%s.git" % UPSTREAM_REPO, dst],
                       check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=180)
        files = []
        for base, _, names in os.walk(dst):
            if ".git" in base:
                continue
            for n in names:
                files.append(os.path.relpath(os.path.join(base, n), dst))
        sha = subprocess.run(["git", "-C", dst, "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
        when = subprocess.run(["git", "-C", dst, "log", "-1", "--format=%cI"], capture_output=True, text=True).stdout.strip()

        def rd(name):
            p = os.path.join(dst, name)
            return read_text(p) if os.path.exists(p) else None
        return {"plugin": rd(UPSTREAM_PLUGIN), "module": rd(UPSTREAM_MODULE),
                "files": files, "sha": sha, "when": when, "source": "clone"}
    except Exception as e:  # noqa: BLE001
        log("git clone 上游失败：%s" % e)

    try:
        plugin = http_get(UPSTREAM_RAW + "/" + UPSTREAM_PLUGIN).decode("utf-8")
        return {"plugin": plugin, "module": None, "files": [], "sha": "", "when": "", "source": "raw"}
    except Exception as e:  # noqa: BLE001
        log("上游 raw 取不到（%s）" % e)

    # 全都取不到：用本地备份（上游删库也能继续产出）
    bak = os.path.join(ROOT, UPSTREAM_PLUGIN + ".upstream")
    if os.path.exists(bak):
        log("使用本地备份 %s" % os.path.basename(bak))
        return {"plugin": read_text(bak), "module": None, "files": [], "sha": "", "when": "", "source": "mirror"}
    bak = os.path.join(ROOT, UPSTREAM_MODULE + ".upstream")
    if os.path.exists(bak):
        log("使用本地备份 %s" % os.path.basename(bak))
        return {"plugin": None, "module": read_text(bak), "files": [], "sha": "", "when": "", "source": "mirror"}
    raise SystemExit("上游与本仓库备份都不可用，保持现状")


def script_urls(text):
    """抓出 script-path=... 里的 URL（顺序保留、去重）。"""
    out = []
    for line in text.splitlines():
        s = line.strip()
        if not s or s.startswith("#"):
            continue
        for m in re.finditer(r"script-path\s*=\s*([^,\s]+)", s):
            u = m.group(1)
            if u.startswith("http") and u not in out:
                out.append(u)
    return out


def mirror_scripts(urls, up, tmp, patch):
    """把脚本镜像到本目录，返回 {文件名: (内容, 上游 sha, 来源 URL)}。"""
    got = {}
    for u in urls:
        name = u.split("?")[0].rstrip("/").split("/")[-1]
        raw = None
        src = os.path.join(tmp, "upstream", name)
        if up["source"] == "clone" and os.path.exists(src):
            raw = open(src, "rb").read()
        else:
            try:
                raw = http_get(u)
            except Exception:  # noqa: BLE001
                bak = os.path.join(ROOT, name)
                if not os.path.exists(bak):
                    raise
                log("上游脚本取不到，使用本地备份 %s" % name)
                raw = open(bak, "rb").read()
        js = raw.decode("utf-8")
        if patch:
            js = convert.patch_js(js, upstream_label=u, version_tag="%s / %s" % (name, up.get("version", "")))
        got[name] = (js, sha256(raw), u)
        log("镜像脚本 %s（%d 字节）" % (name, len(raw)))
    return got


def split_opts(s):
    """按逗号切分，忽略 {} "" 里的逗号（argument={a,b,c} 不能被切开）。"""
    out, buf, depth, q = [], [], 0, None
    for ch in s:
        if q:
            buf.append(ch)
            if ch == q:
                q = None
            continue
        if ch in "\"'":
            q = ch
            buf.append(ch)
        elif ch == "{":
            depth += 1
            buf.append(ch)
        elif ch == "}":
            depth -= 1
            buf.append(ch)
        elif ch == "," and depth == 0:
            out.append("".join(buf).strip())
            buf = []
        else:
            buf.append(ch)
    if buf:
        out.append("".join(buf).strip())
    return [x for x in out if x]


def upgrade_script_args(text):
    """Loon 的对象型插件参数只在「新版 Script」里生效；上游插件用的是旧版
    `script-path=..., argument={a,b,c}`（旧版只传字符串，开关会失效）。
    这里只把带 argument={...} 的行改成新版写法，其他行原样保留。
    """
    out, changed = [], 0
    for line in text.splitlines():
        s = line.strip()
        m = re.match(r"^(http-request|http-response)\s+(\S+)\s+script-path=([^,\s]+)(.*)$", s)
        if not m or "argument={" not in m.group(4):
            out.append(line)
            continue
        phase = "request" if m.group(1) == "http-request" else "response"
        pattern, url, rest = m.group(2), m.group(3), m.group(4).lstrip(", ")
        names, opts = [], []
        for part in split_opts(rest):
            k, _, v = part.partition("=")
            k, v = k.strip(), v.strip()
            if k == "argument":
                names = [x.strip() for x in v.strip("{}").split(",") if x.strip()]
            elif k == "requires-body":
                opts.append("requires_body=%s" % ("true" if v in ("true", "1") else "false"))
            elif k == "timeout":
                opts.append("timeout=%s" % v)
            elif k == "tag":
                opts.append('tag="%s"' % v.strip('"'))
            elif k in ("enable", "debug", "binary-body-mode", "img-url"):
                key = {"binary-body-mode": "binary_body_mode", "img-url": "img_url"}.get(k, k)
                opts.append("%s=%s" % (key, v))
            elif k:
                opts.append(part)
        if not names:
            out.append(line)
            continue
        out.append('%s if ${url} ~= /%s/ then script("%s", {%s}) with %s'
                   % (phase, pattern, url, ", ".join("${%s}" % n for n in names), ", ".join(opts)))
        changed += 1
    return "\n".join(out) + ("\n" if text.endswith("\n") else ""), changed


def main():
    tmp = tempfile.mkdtemp(prefix="jdpure-")
    try:
        up = load_upstream(tmp)
        text = up["plugin"] or up["module"]
        if not text:
            raise SystemExit("上游既没有 JDPure.plugin 也没有 JDPure.sgmodule")
        ver = re.search(r"^#!\s*version\s*=\s*(\S+)", text, re.M)
        date = re.search(r"^#!\s*date\s*=\s*(\S+)", text, re.M)
        up["date"] = date.group(1) if date else ""
        # 上游插件不带 #!version，就从 #!desc 里找第一个 vNN
        if ver:
            up["version"] = ver.group(1)
        else:
            desc = re.search(r"^#!\s*desc\s*=\s*(.*)$", text, re.M)
            m = re.search(r"\bv(\d{1,3})\b", desc.group(1)) if desc else None
            up["version"] = m.group(1) if m else (up["date"] or "0")
        log("上游来源：%s，类型 %s，版本 %s" % (up["sha"] or "-", "plugin" if up["plugin"] else "sgmodule", up["version"]))

        mode = "mirror" if up["plugin"] else "convert"
        upgraded = 0
        urls = script_urls(text)
        if not urls:
            raise SystemExit("没找到 script-path，上游结构可能变了")
        scripts = mirror_scripts(urls, up, tmp, patch=(mode == "convert"))

        def repo_url(name):
            return "%s/%s?v=%s-%s" % (REPO_RAW, name, up["version"], sha256(scripts[name][0].encode("utf-8"))[:8])

        if mode == "mirror":
            out = text
            for u in urls:
                name = u.split("?")[0].rstrip("/").split("/")[-1]
                out = re.sub(r"script-path\s*=\s*" + re.escape(u) + r"(?=[,\s]|$)",
                             "script-path=" + repo_url(name), out)
            out, upgraded = upgrade_script_args(out)
            if upgraded:
                log("Loon 语法适配：%d 条旧版 argument={} 升级为新版对象参数" % upgraded)
            write(os.path.join(ROOT, UPSTREAM_PLUGIN + ".upstream"), text)
        else:
            args_decl = re.findall(r"^#!\s*arguments\s*=\s*(.+)$", text, re.M)
            arg_expr = ""
            if args_decl and args_decl[0].strip():
                names = [convert.ARG_NAMES.get(p.split(":", 1)[0].strip(), p.split(":", 1)[0].strip())
                         for p in args_decl[0].split(",") if ":" in p]
                arg_expr = "{" + ", ".join("${%s}" % n for n in names) + "}"
            out, warnings = convert.convert_module(
                text,
                source_label="%s/%s" % (UPSTREAM_REPO, UPSTREAM_MODULE),
                script_url_map=scripts,
                arg_expr=arg_expr,
                url_rewrite=repo_url,
                data_note="上游没有提供 Loon 插件时的自动转换，转换说明见 jdpure/README.md。",
            )
        write(os.path.join(ROOT, "JDPure.lpx"), out)
        for name, (js, _, _) in scripts.items():
            write(os.path.join(ROOT, name), js)

        info = {
            "last_sync": time.strftime("%Y-%m-%d %H:%M:%S UTC", time.gmtime()),
            "upstream_repo": UPSTREAM_REPO,
            "upstream_url": "%s/%s" % (UPSTREAM_RAW, UPSTREAM_PLUGIN if mode == "mirror" else UPSTREAM_MODULE),
            "upstream_commit": up["sha"],
            "upstream_commit_time": up["when"],
            "upstream_version": up["version"],
            "upstream_date": up["date"],
            "source_kind": mode,
            "upstream_sha256": sha256(text.encode("utf-8")),
            "scripts": {
                n: {
                    "source": u,
                    "upstream_sha256": scripts[n][1],
                    "loon_sha256": sha256(scripts[n][0].encode("utf-8")),
                    "url": repo_url(n),
                } for n, (_, _, u) in scripts.items()
            },
        }
        write_json(os.path.join(ROOT, "upstream.json"), info)

        ok, problems = check(out, text, kind=mode)
        if mode == "mirror":
            how = ("**镜像**上游自带的 `JDPure.plugin`（只改两处：script-path 指向本仓库；"
                   "%d 条带 `argument={...}` 的旧版 Script 升级为新版对象参数，否则 Loon 开关不生效）" % upgraded)
        else:
            how = "上游没有 Loon 插件，`convert.py` 自动转换 `JDPure.sgmodule`"
        report = ["# JDPure · Loon 版体检", "",
                  "- 上游版本：`%s`（%s）" % (up["version"], up["date"]),
                  "- 上游提交：`%s` %s" % ((up["sha"] or "-")[:12], up["when"]),
                  "- 生成方式：" + how,
                  "- 镜像脚本：%s" % "、".join("`%s`" % n for n in scripts), ""]
        if mode == "convert" and warnings:
            report.append("## 降级 / 提示")
            report += ["- " + w for w in warnings]
            report.append("")
        report.append("## 自检")
        report.append("通过" if ok else "**未通过**")
        report += ["- " + p for p in problems]
        write(os.path.join(ROOT, "report.md"), "\n".join(report) + "\n")

        if not ok:
            for p in problems:
                log("自检失败：" + p)
            raise SystemExit(1)
        log("完成：JDPure.lpx（%d 字节，%s）" % (len(out.encode("utf-8")), mode))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
