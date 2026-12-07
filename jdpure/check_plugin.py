#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""对生成出来的 Loon 插件做静态自检：结构、参数、规则、Rewrite、Script、MITM。"""

import re

RULE_POLICIES_OK = {"DIRECT", "REJECT", "REJECT-DROP", "REJECT-IMG", "REJECT-DICT", "REJECT-ARRAY", "PROXY"}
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


def count_surge(surge_text):
    secs, cur = {}, None
    for raw in surge_text.splitlines():
        m = re.match(r"^\[([^\]]+)\]\s*$", raw.strip())
        if m:
            cur = m.group(1)
            secs[cur] = []
        elif cur:
            secs[cur].append(raw)
    body = lambda n: [l for l in secs.get(n, []) if l.strip() and not l.strip().startswith(("#", "//"))]
    return {
        "rule": len(body("Rule")),
        "header": len(body("Header Rewrite")),
        "maplocal": len(body("Map Local")),
        "script": len(body("Script")),
    }


def check(plugin, surge_text):
    problems = []
    secs = split_sections(plugin)

    # 必需的段
    for need in ("Argument", "Rule", "Rewrite", "Script", "Mitm"):
        if need not in secs:
            problems.append("缺少 [%s] 段" % need)
    if problems:
        return False, problems

    # [Argument]
    args = {}
    for line in secs["Argument"]:
        s = line.strip()
        if not s or s.startswith("#"):
            continue
        m = re.match(r"^([A-Za-z0-9_]+)\s*=\s*(switch|input|select),(.*)$", s)
        if not m:
            problems.append("Argument 行格式不对：%s" % s)
            continue
        args[m.group(1)] = m.group(2)
        if m.group(2) == "switch" and split_commas(m.group(3))[0].strip() not in ("true", "false"):
            problems.append("switch 默认值必须是 true/false：%s" % s)
    if not args:
        problems.append("没有解析出任何参数")

    # [Rule]
    rules = [l.strip() for l in secs["Rule"] if l.strip() and not l.strip().startswith("#")]
    for r in rules:
        if r.count("(") != r.count(")"):
            problems.append("规则括号不平衡：%s" % r)
        parts = split_commas(r)
        if len(parts) < 3:
            problems.append("规则字段不足：%s" % r)
            continue
        policy = parts[2] if parts[0].upper() not in ("AND", "OR", "NOT") else None
        if policy and policy not in RULE_POLICIES_OK:
            problems.append("插件规则策略不在 Loon 允许范围：%s" % r)
    s_count = count_surge(surge_text)
    if len(rules) != s_count["rule"]:
        problems.append("规则数量不一致：上游 %d / 生成 %d" % (s_count["rule"], len(rules)))

    # [Rewrite]
    rw = [l.strip() for l in secs["Rewrite"] if l.strip() and not l.strip().startswith("#")]
    header_n = len([l for l in rw if "request.header." in l])
    mock_n = len([l for l in rw if "response.body.mock(" in l])
    for l in rw:
        if not re.match(r"^(request|response) if \$\{url\} ~= /.*?/ then ", l):
            problems.append("Rewrite 行格式不对：%s" % l[:80])
        if l.count("~= /") and l.count("/ then ") < 1:
            problems.append("Rewrite 正则未闭合：%s" % l[:80])
    if header_n != 1:
        problems.append("Header Rewrite 应合并成 1 条 request.header 行，实际 %d" % header_n)
    if mock_n != s_count["maplocal"]:
        problems.append("Map Local 数量不一致：上游 %d / 生成 %d" % (s_count["maplocal"], mock_n))

    # [Script]
    scripts = [l.strip() for l in secs["Script"] if l.strip() and not l.strip().startswith("#")]
    if len(scripts) != s_count["script"]:
        problems.append("Script 数量不一致：上游 %d / 生成 %d" % (s_count["script"], len(scripts)))
    for l in scripts:
        if not re.match(r"^(request|response) if \$\{url\} ~= /.*?/ then script\(\"https?://", l):
            problems.append("Script 行格式不对：%s" % l[:100])
            continue
        for n in re.findall(r"\$\{([^}]+)\}", l):
            if n != "url" and n not in args:
                problems.append("Script 引用了未声明参数 ${%s}" % n)
        m = re.search(r"\bwith (.+)$", l)
        if m:
            for kv in split_commas(m.group(1)):
                if "=" in kv:
                    k = kv.split("=", 1)[0].strip()
                    if k not in WITH_KEYS_OK:
                        problems.append("Script with 未知字段 %s" % k)
        if "requires_body=true" not in l and "requires_body = true" not in l:
            problems.append("Script 没有 requires_body=true：%s" % l[:60])
        if "?v=" not in l:
            problems.append("Script 地址缺少 ?v= 版本参数：%s" % l[:60])

    # [Mitm]
    mitm = " ".join(secs["Mitm"])
    if "hostname" not in mitm:
        problems.append("[Mitm] 缺少 hostname")

    # 元数据
    if "#!loon_version" not in plugin:
        problems.append("缺少 #!loon_version")
    if "#!name" not in plugin:
        problems.append("缺少 #!name")

    return (not problems), problems
