#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把 Hey-sayiwanna/Surge-Modules 的 JDPure.sgmodule 同步成本仓库的 Loon 插件。

流程：
  1. 取上游 Surge 模块原文（优先 git clone，失败回退 raw / 本仓库镜像）
  2. 解析模块引用的脚本，逐个镜像到 jdpure/
  3. 模块按源码级语义转换成 Loon 插件（convert.py）
  4. 脚本打 Loon 适配补丁（$argument 对象 + 文案），写 ?v= 版本参数
  5. 写出 JDPure.lpx / 脚本 / upstream.json / report.md，并自检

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

ROOT = os.environ.get("JDPURE_ROOT") or os.path.dirname(os.path.abspath(__file__))
REPO = "Yjwj205/loon-modules"
BRANCH = "main"
REPO_RAW = "https://raw.githubusercontent.com/%s/%s/jdpure" % (REPO, BRANCH)
UPSTREAM_REPO = "Hey-sayiwanna/Surge-Modules"
UPSTREAM_FILE = "JDPure.sgmodule"
UPSTREAM_RAW = "https://raw.githubusercontent.com/%s/main" % UPSTREAM_REPO
FALLBACK_REPO = "Yjwj205/surge-modules"
UA = "jdpure-loon-sync/1.0 (+https://github.com/%s)" % REPO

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


def git_clone_upstream(tmp):
    """浅克隆上游，返回 (模块原文, 文件清单, commit sha, 提交时间)。失败返回 None。"""
    dst = os.path.join(tmp, "upstream")
    url = "https://github.com/%s.git" % UPSTREAM_REPO
    try:
        subprocess.run(["git", "clone", "--depth", "1", "-q", url, dst], check=True,
                       stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=180)
    except Exception as e:  # noqa: BLE001
        log("git clone 上游失败：%s" % e)
        return None
    with open(os.path.join(dst, UPSTREAM_FILE), "rb") as f:
        text = f.read().decode("utf-8")
    files = []
    for base, _, names in os.walk(dst):
        if ".git" in base:
            continue
        for n in names:
            files.append(os.path.relpath(os.path.join(base, n), dst))
    sha = subprocess.run(["git", "-C", dst, "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
    when = subprocess.run(["git", "-C", dst, "log", "-1", "--format=%cI"], capture_output=True, text=True).stdout.strip()
    return text, files, sha, when


def load_upstream(tmp):
    """拿到上游模块原文：本地 > git clone > raw > 本仓库镜像。"""
    if LOCAL:
        p = os.path.join(LOCAL, UPSTREAM_FILE)
        with open(p, encoding="utf-8") as f:
            text = f.read()
        return text, [], "local", ""
    got = git_clone_upstream(tmp)
    if got:
        return got
    try:
        text = http_get(UPSTREAM_RAW + "/" + UPSTREAM_FILE).decode("utf-8")
        return text, [], "raw", ""
    except Exception as e:  # noqa: BLE001
        log("上游 raw 也取不到（%s），回退到本仓库镜像" % e)
    local_mirror = os.path.join(ROOT, UPSTREAM_FILE + ".upstream")
    if os.path.exists(local_mirror):
        with open(local_mirror, encoding="utf-8") as f:
            return f.read(), [], "mirror", ""
    raise SystemExit("上游与本仓库镜像都不可用，保持现状")


def find_scripts(text):
    """从 [Script] 段里找出所有 script-path 的 URL 与文件名。"""
    urls = []
    for line in text.splitlines():
        s = line.strip()
        if not s or s.startswith("#"):
            continue
        m = re.search(r"script-path\s*=\s*([^,\s]+)", s)
        if m:
            u = m.group(1).rstrip(",")
            if u.startswith("http") and u not in urls:
                urls.append(u)
    return urls


def basename(url):
    return url.split("?")[0].rstrip("/").split("/")[-1]


def sha256(b):
    return hashlib.sha256(b).hexdigest()


def read_text(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


def write_text(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)


def _counts(surge_text, plugin):
    def sec_count(text, name, pred=lambda l: True):
        cur, n = None, 0
        for raw in text.splitlines():
            s = raw.strip()
            m = re.match(r"^\[([^\]]+)\]\s*$", s)
            if m:
                cur = m.group(1)
                continue
            if cur == name and s and not s.startswith(("#", "//")) and pred(s):
                n += 1
        return n

    mitm_s = 0
    for line in surge_text.splitlines():
        if line.strip().lower().startswith("hostname"):
            mitm_s = len([x for x in line.split("=", 1)[-1].replace("%APPEND%", "").split(",") if x.strip()])
    mitm_l = 0
    for line in plugin.splitlines():
        if line.strip().lower().startswith("hostname"):
            mitm_l = len([x for x in line.split("=", 1)[-1].split(",") if x.strip()])

    return [
        ("分流规则", "rule", (sec_count(surge_text, "Rule"), sec_count(plugin, "Rule"))),
        ("Header Rewrite 行", "header", (sec_count(surge_text, "Header Rewrite"),
                                         sec_count(plugin, "Rewrite", lambda s: "request.header." in s))),
        ("Map Local", "maplocal", (sec_count(surge_text, "Map Local"),
                                   sec_count(plugin, "Rewrite", lambda s: "response.body.mock(" in s))),
        ("Script", "script", (sec_count(surge_text, "Script"), sec_count(plugin, "Script"))),
        ("MITM 域名", "mitm", (mitm_s, mitm_l)),
    ]


def write_json(path, data):
    """写 upstream.json；如果除了 last_sync 之外什么都没变，就不动文件（避免每轮都产生提交）。"""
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


def main():
    tmp = tempfile.mkdtemp(prefix="jdpure-")
    try:
        text, files, sha, when = load_upstream(tmp)
        log("上游来源：%s %s" % (sha or "n/a", when or ""))
        meta_ver = re.search(r"^#!\s*version\s*=\s*(\S+)", text, re.M)
        meta_date = re.search(r"^#!\s*date\s*=\s*(\S+)", text, re.M)
        version = meta_ver.group(1) if meta_ver else "0"
        up_date = meta_date.group(1) if meta_date else ""

        # 1) 镜像脚本
        script_urls = find_scripts(text)
        if not script_urls:
            raise SystemExit("上游模块里没有找到 script-path")
        mirrored = {}
        for u in script_urls:
            name = basename(u)
            if LOCAL:
                cand = os.path.join(LOCAL, name)
                raw = open(cand, "rb").read() if os.path.exists(cand) else http_get(u)
            else:
                src = os.path.join(tmp, "upstream", name) if files and name in files else None
                if src and os.path.exists(src):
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
            try:
                js = raw.decode("utf-8")
            except UnicodeDecodeError:
                raise SystemExit("脚本不是 UTF-8：%s" % name)
            mirrored[name] = (js, sha256(raw), u)
            log("镜像脚本 %s（%d 字节）" % (name, len(raw)))

        # 2) 打 Loon 适配补丁
        patched = {}
        for name, (js, digest, u) in mirrored.items():
            tag = "%s / %s" % (u.split("/")[-1], version)
            out = convert.patch_js(js, upstream_label=u, version_tag=tag)
            patched[name] = out
            h8 = sha256(out.encode("utf-8"))[:8]
            log("适配脚本 %s → ?v=%s-%s" % (name, version, h8))

        # 3) 转换模块
        def rewrite(u):
            name = basename(u)
            h8 = sha256(patched[name].encode("utf-8"))[:8]
            return "%s/%s?v=%s-%s" % (REPO_RAW, name, version, h8)

        args_decl = re.findall(r"^#!\s*arguments\s*=\s*(.+)$", text, re.M)
        arg_expr = ""
        if args_decl and args_decl[0].strip():
            names = [convert.ARG_NAMES.get(p.split(":", 1)[0].strip(), p.split(":", 1)[0].strip())
                     for p in args_decl[0].split(",") if ":" in p]
            arg_expr = "{" + ", ".join("${%s}" % n for n in names) + "}"

        plugin, warnings = convert.convert_module(
            text,
            source_label="%s/%s" % (UPSTREAM_REPO, UPSTREAM_FILE),
            script_url_map=mirrored,
            arg_expr=arg_expr,
            url_rewrite=rewrite,
            data_note="转换说明：Surge 的 pre-matching / extended-matching 在 Loon 没有对应阶段，"
                      "已降级为普通规则（功能一致，匹配时机略晚）；REJECT-NO-DROP 映射为 REJECT；"
                      "Surge engine=webview 的本地设置页改由 request 脚本直接返回响应。",
        )

        # 4) 写文件
        write_text(os.path.join(ROOT, "JDPure.lpx"), plugin)
        for name, out in patched.items():
            write_text(os.path.join(ROOT, name), out)
        write_text(os.path.join(ROOT, UPSTREAM_FILE + ".upstream"), text)

        upstream = {
            "last_sync": time.strftime("%Y-%m-%d %H:%M:%S UTC", time.gmtime()),
            "upstream_repo": UPSTREAM_REPO,
            "upstream_url": UPSTREAM_RAW + "/" + UPSTREAM_FILE,
            "upstream_commit": sha,
            "upstream_commit_time": when,
            "upstream_version": version,
            "upstream_date": up_date,
            "upstream_sha256": sha256(text.encode("utf-8")),
            "scripts": {
                name: {
                    "source": u,
                    "upstream_sha256": mirrored[name][1],
                    "loon_sha256": sha256(patched[name].encode("utf-8")),
                    "url": rewrite(u),
                } for name, u in ((n, mirrored[n][2]) for n in mirrored)
            },
            "warnings": warnings,
        }
        write_json(os.path.join(ROOT, "upstream.json"), upstream)

        # 5) 体检
        from check_plugin import check  # 同目录
        ok, problems = check(plugin, text)
        report = ["# JDPure · Loon 转换体检", ""]
        report.append("- 上游版本：`%s`（%s）" % (version, up_date))
        report.append("- 上游提交：`%s` %s" % ((sha or "n/a")[:12], when))
        report.append("- 模块 SHA-256：`%s`" % upstream["upstream_sha256"][:16])
        report.append("- 镜像脚本：%s" % "、".join("`%s`" % n for n in mirrored))
        report.append("")
        counts = _counts(text, plugin)
        report.append("| 项目 | 上游 Surge | 生成 Loon |")
        report.append("| --- | ---: | ---: |")
        for label, key, unit in counts:
            report.append("| %s | %s | %s |" % (label, unit[0], unit[1]))
        report.append("")
        if warnings:
            report.append("## 降级 / 提示")
            report += ["- " + w for w in warnings]
            report.append("")
        report.append("## 自检")
        report.append("通过" if ok else "**未通过**")
        report += ["- " + p for p in problems]
        write_text(os.path.join(ROOT, "report.md"), "\n".join(report) + "\n")

        if not ok:
            for p in problems:
                log("自检失败：" + p)
            raise SystemExit(1)
        log("完成：JDPure.lpx（%d 字节）" % len(plugin.encode("utf-8")))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
