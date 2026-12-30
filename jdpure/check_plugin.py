#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""对 jdpure/JDPure.lpx 做静态自检。

支持两种来源：
  - mirror：镜像上游自带的 Loon 插件（新版 / 旧版 Script 语法都可能出现）
  - convert：上游没有 Loon 插件时，由 convert.py 从 .sgmodule 转换出来的（新版语法）
"""

import re

# Loon 官方 Policy 文档（2026-12 版）的拒绝策略：普通版 + NO-DROP 版。
# NO-DROP = 保留原拒绝行为，不会被 Loon 在短时间内反复命中时自动升级成静默丢弃。
POLICIES_OK = {"DIRECT", "PROXY", "REJECT", "REJECT-DROP",
               "REJECT-NO-DROP",
               "REJECT-IMG", "REJECT-IMG-NO-DROP",
               "REJECT-VIDEO", "REJECT-VIDEO-NO-DROP",
               "REJECT-DICT", "REJECT-DICT-NO-DROP",
               "REJECT-ARRAY", "REJECT-ARRAY-NO-DROP"}
SURGE_ONLY = ("REJECT-TINYGIF", "extended-matching", "pre-matching",
              "engine=webview", "engine=jsc")
WITH_KEYS_OK = {"enable", "tag", "img_url", "timeout", "debug", "requires_body", "binary_body_mode"}


def split_sections(text):
    secs, cur = {}, None
    for raw in text.splitlines():
        m = re.match(r"^\[([^\]]+)\]\s*$", raw.strip())
        if m:
            cur = m.group(1)
            secs[cur] = []
        elif cur:
            secs[cur].append(raw)
    return secs


def body(secs, name, drop_comments=True):
    out = []
    for l in secs.get(name, []):
        s = l.strip()
        if not s:
            continue
        if drop_comments and (s.startswith("#") or s.startswith("//")):
            continue
        out.append(s)
    return out


def split_commas(s):
    out, buf, depth, q = [], [], 0, None
    for ch in s:
        if q:
            buf.append(ch)
            if ch == q:
                q = None
            continue
        if ch in "\"'":
            q = ch
        elif ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
        if ch == "," and depth == 0 and q is None:
            out.append("".join(buf).strip())
            buf = []
        else:
            buf.append(ch)
    if buf:
        out.append("".join(buf).strip())
    return out


def count_surge(text):
    secs, cur = {}, None
    for raw in text.splitlines():
        m = re.match(r"^\[([^\]]+)\]\s*$", raw.strip())
        if m:
            cur = m.group(1)
            secs[cur] = []
        elif cur:
            secs[cur].append(raw)
    return {k: len(body(secs, k)) for k in ("Rule", "Header Rewrite", "Map Local", "Script")}


def check(plugin, source_text=None, kind="mirror"):
    problems = []
    secs = split_sections(plugin)

    # [Argument] 从 v24 起不再必需：上游把插件参数全部去掉、开关统一放进 App（京东「我的 → 设置 → 去广告设置」）
    for need in ("Rule", "Rewrite", "Script", "Mitm"):
        if need not in secs:
            problems.append("缺少 [%s] 段" % need)
    if problems:
        return False, problems

    # 参数（可选段）
    args = {}
    for line in body(secs, "Argument"):
        m = re.match(r"^([A-Za-z0-9_]+)\s*=\s*(switch|input|select),(.*)$", line)
        if not m:
            problems.append("Argument 行格式不对：%s" % line)
            continue
        args[m.group(1)] = m.group(2)
        if m.group(2) == "switch" and split_commas(m.group(3))[0].strip() not in ("true", "false"):
            problems.append("switch 默认值必须是 true/false：%s" % line)
    if "Argument" in secs and not args:
        problems.append("没有解析出任何参数")

    # 规则
    rules = body(secs, "Rule")
    for r in rules:
        if r.count("(") != r.count(")"):
            problems.append("规则括号不平衡：%s" % r)
        parts = split_commas(r)
        if len(parts) < 3:
            problems.append("规则字段不足：%s" % r)
            continue
        if parts[0].upper() not in ("AND", "OR", "NOT"):
            if parts[2] not in POLICIES_OK:
                problems.append("插件规则策略不在 Loon 允许范围：%s" % r)
        for bad in ("REJECT-TINYGIF", "extended-matching", "pre-matching"):
            if bad in r:
                problems.append("残留 Surge 专属写法 %s：%s" % (bad, r))

    # Rewrite（旧版 `^regex action ...` 或新版 `request if ... then ...`）
    rw = body(secs, "Rewrite")
    for l in rw:
        if l.startswith("request if ") or l.startswith("response if "):
            m = re.match(r"^(?:request|response) if \$\{url\} ~= \/(.+)\/ then ", l)
            if not m:
                problems.append("新版 Rewrite 行格式不对：%s" % l[:100])
                continue
            regex = m.group(1)
        else:
            regex = l.split()[0]
            if not l.split()[1:]:
                problems.append("旧版 Rewrite 缺少动作：%s" % l[:100])
        try:
            re.compile(regex)
        except re.error as e:
            problems.append("Rewrite 正则不合法（%s）：%s" % (e, regex[:80]))
        for bad in ("REJECT-NO-DROP", "REJECT-TINYGIF"):
            if bad in l:
                problems.append("残留 Surge 策略：%s" % l[:100])

    # Script
    scripts = body(secs, "Script")
    if not scripts:
        problems.append("[Script] 是空的")
    for l in scripts:
        if l.startswith("http-request ") or l.startswith("http-response "):
            m = re.match(r"^(http-request|http-response)\s+(\S+)\s+script-path=([^,\s]+)", l)
            if not m:
                problems.append("旧版 Script 行格式不对：%s" % l[:120])
                continue
            try:
                re.compile(m.group(2))
            except re.error as e:
                problems.append("Script 正则不合法（%s）：%s" % (e, m.group(2)[:80]))
            url = m.group(3)
            argm = re.search(r"argument=\{([^}]*)\}", l)
            if argm:
                for n in [x.strip() for x in argm.group(1).split(",") if x.strip()]:
                    n = n.replace("${", "").replace("}", "")
                    if n not in args:
                        problems.append("Script 引用了未声明参数 %s" % n)
        else:
            m = re.match(r"^(request|response) if \$\{url\} ~= \/(.+)\/ then script\(\"([^\"]+)\"", l)
            if not m:
                problems.append("Script 行格式不对：%s" % l[:120])
                continue
            try:
                re.compile(m.group(2))
            except re.error as e:
                problems.append("Script 正则不合法（%s）：%s" % (e, m.group(2)[:80]))
            url = m.group(3)
            argm = re.search(r", \{([^}]*)\}\)", l)
            if argm:
                for n in re.findall(r"\$\{([^}]+)\}", argm.group(1)):
                    if n not in args:
                        problems.append("Script 引用了未声明参数 %s" % n)
            if l.count("{") != l.count("}"):
                problems.append("Script 行花括号不平衡：%s" % l[:100])
            wm = re.search(r"\bwith (.+)$", l)
            if wm:
                for kv in split_commas(wm.group(1)):
                    if "=" not in kv:
                        problems.append("Script with 里有不认识的片段 %r" % kv)
                    elif kv.split("=", 1)[0].strip() not in WITH_KEYS_OK:
                        problems.append("Script with 未知字段 %s" % kv.split("=", 1)[0].strip())
        if REPO_RAW not in url:
            problems.append("Script 地址没有指向本仓库：%s" % url[:90])
        if "?v=" not in url:
            problems.append("Script 地址缺少 ?v= 版本参数：%s" % url[:90])

    # MITM
    mitm = " ".join(secs.get("Mitm", []))
    if "hostname" not in mitm:
        problems.append("[Mitm] 缺少 hostname")
    for h in ("api.m.jd.com", "pro.m.jd.com"):
        if h not in mitm:
            problems.append("MITM 缺少 %s" % h)

    # 元数据
    for k in ("#!name", "#!desc", "#!date"):
        if k + " =" not in plugin and k + "=" not in plugin:
            problems.append("缺少 %s" % k)

    # 转换模式：数量守恒
    if kind == "convert" and source_text:
        s = count_surge(source_text)
        if len(rules) != s["Rule"]:
            problems.append("规则数量不一致：上游 %d / 生成 %d" % (s["Rule"], len(rules)))
        mock_n = len([l for l in rw if "response.body.mock(" in l])
        if mock_n != s["Map Local"]:
            problems.append("Map Local 数量不一致：上游 %d / 生成 %d" % (s["Map Local"], mock_n))
        if len(scripts) != s["Script"]:
            problems.append("Script 数量不一致：上游 %d / 生成 %d" % (s["Script"], len(scripts)))

    return (not problems), problems


REPO_RAW = "https://raw.githubusercontent.com/Yjwj205/loon-modules/main/jdpure"
