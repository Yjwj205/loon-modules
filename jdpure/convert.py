#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把 Surge 的 .sgmodule 按源码级语义转换成 Loon 的 .lpx 插件。

不是简单改后缀：规则、Header Rewrite、Map Local、Script、MITM 都翻译成
Loon 的原生语法（新版 Rewrite + 新版 Script），并记录无法一比一对应的降级项。

只依赖标准库。
"""

import json
import re

# ── 元数据 / 参数名映射：ASCII 参数名 ← Surge 参数名（Loon 的 {${x}} 用 ASCII 更稳）
ARG_NAMES = {
    "顶栏保留特价": "KeepTejia",
    "顶栏保留新品": "KeepNew",
    "我的保留钱包": "KeepWallet",
}

POLICY_MAP = {
    # Loon 3.2 起支持 NO-DROP 系列：语义与 Surge 一致（保留原拒绝行为，
    # 不会被短时间内反复命中而自动升级成静默丢弃），直接沿用。
    "REJECT-NO-DROP": "REJECT-NO-DROP",
    "REJECT-TINYGIF": "REJECT-IMG",
    "REJECT-DROP": "REJECT-DROP",
    "REJECT": "REJECT",
}

# Surge 规则参数 → Loon：保留 / 丢弃（Loon 没有对应阶段）
RULE_KEEP_OPTS = {"no-resolve", "dns-failed"}
RULE_DROP_OPTS = {"extended-matching", "pre-matching", "include-children", "requires-resolve"}

LOON_MIN = "3.5.1(983)"

WARNINGS = []


def warn(msg):
    WARNINGS.append(msg)


# ─────────────────────────── 通用解析 ───────────────────────────

def split_sections(text):
    """返回 (preamble_lines, [(name, [lines])])，保留顺序与注释。"""
    pre, secs, cur = [], [], None
    for raw in text.splitlines():
        line = raw.rstrip("\n")
        m = re.match(r"^\[([^\]]+)\]\s*$", line.strip())
        if m:
            cur = [m.group(1), []]
            secs.append(cur)
        elif cur is None:
            pre.append(line)
        else:
            cur[1].append(line)
    return pre, secs


def split_commas(s):
    """按逗号切分，忽略括号内与引号内的逗号。"""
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
        elif ch == "(":
            depth += 1
            buf.append(ch)
        elif ch == ")":
            depth -= 1
            buf.append(ch)
        elif ch == "," and depth == 0:
            out.append("".join(buf).strip())
            buf = []
        else:
            buf.append(ch)
    if buf:
        out.append("".join(buf).strip())
    return out


def unquote(v):
    v = v.strip()
    if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
        return v[1:-1]
    return v


def loon_str(v):
    """把任意文本安全地变成 Loon 字符串字面量：优先反引号 RawString。"""
    if v == "":
        return '""'
    if "`" not in v and "\n" not in v:
        return "`" + v + "`"
    return '"' + v.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n") + '"'


# ─────────────────────────── Rule ───────────────────────────

def convert_rule(line):
    s = line.strip()
    if not s or s.startswith("#") or s.startswith("//"):
        return line
    parts = split_commas(s)
    if len(parts) < 3:
        warn("规则行无法解析：%s" % s)
        return line
    rtype = parts[0].upper()

    if rtype in ("AND", "OR", "NOT"):
        # VALUE 是 ((...),(...))；之后才是 policy
        idx = s.find("(")
        depth, end = 0, None
        for i in range(idx, len(s)):
            if s[i] == "(":
                depth += 1
            elif s[i] == ")":
                depth -= 1
                if depth == 0:
                    end = i + 1
                    break
        if end is None:
            warn("逻辑规则括号不平衡：%s" % s)
            return line
        value = s[idx:end]
        rest = split_commas(s[end + 1:])
        policy = rest[0] if rest else "DIRECT"
        opts = rest[1:]
        # 子规则里的 REJECT 策略不变（子规则本身不带策略）
        value = value.replace(",extended-matching", "")
    else:
        value = parts[1]
        policy = parts[2]
        opts = parts[3:]

    policy = POLICY_MAP.get(policy.strip().upper(), policy.strip())
    keep = []
    for o in opts:
        key = o.strip()
        if not key:
            continue
        if key in RULE_DROP_OPTS:
            continue
        if key.split("=")[0] in ("update-interval", "notification-text", "notification-interval",
                                 "always-capture", "requires-resolve"):
            continue
        keep.append(key)
    out = ",".join([rtype if rtype in ("AND", "OR", "NOT") else parts[0], value, policy] + keep)
    return out


# ─────────────────────────── Header Rewrite ───────────────────────────

def convert_header_rewrites(lines):
    """Surge [Header Rewrite] → Loon [Rewrite] request.header.del(...)

    同一 URL 正则的多个动作合并成一条（Loon 用 | 串联）。
    """
    groups = []  # [(pattern, [actions])]
    index = {}
    for raw in lines:
        s = raw.strip()
        if not s or s.startswith("#") or s.startswith("//"):
            continue
        toks = s.split()
        pattern = toks[0]
        action = toks[1] if len(toks) > 1 else ""
        args = toks[2:]
        if action.startswith("header-del"):
            act = "".join('request.header.del(%s)' % json.dumps(a) for a in args)
        elif action.startswith("header-add") or action.startswith("header-replace"):
            # header-add Name Value  /  header-replace Name Value
            pairs = list(zip(args[0::2], args[1::2]))
            fn = "set" if action.startswith("header-add") else "set"
            act = "".join("request.header.%s(%s, %s)" % (fn, json.dumps(k), json.dumps(v)) for k, v in pairs)
        else:
            warn("Header Rewrite 未支持的动作：%s" % s)
            continue
        if pattern in index:
            groups[index[pattern]][1].append(act)
        else:
            index[pattern] = len(groups)
            groups.append((pattern, [act]))

    out = []
    for idx, (pattern, acts) in enumerate(groups):
        if idx == 0:
            out.append("# 请求头：剥离京东网关响应加密协商头与字典压缩协商头（对应 Surge [Header Rewrite]）")
        out.append("request if ${url} ~= /%s/ then %s" % (pattern, " | ".join(acts)))
    return out


# ─────────────────────────── Map Local ───────────────────────────

def _tokenize_kv(s):
    """把 `data-type=text data="{\"a\":1}" status-code=200` 拆成 [(k, v)]。"""
    toks, buf, q = [], [], None
    for ch in s:
        if q:
            buf.append(ch)
            if ch == q:
                q = None
            continue
        if ch in "\"'":
            q = ch
            buf.append(ch)
        elif ch.isspace():
            if buf:
                toks.append("".join(buf))
                buf = []
        else:
            buf.append(ch)
    if buf:
        toks.append("".join(buf))
    out = []
    for t in toks:
        if "=" in t:
            k, v = t.split("=", 1)
            out.append((k.strip(), unquote(v.strip())))
        else:
            out.append((t, ""))
    return out


def _surge_unescape(v):
    out, i = [], 0
    while i < len(v):
        if v[i] == "\\" and i + 1 < len(v) and v[i + 1] in "\\\"'":
            out.append(v[i + 1])
            i += 2
        else:
            out.append(v[i])
            i += 1
    return "".join(out)


CT_ALIAS = {
    "application/json": "json",
    "text/html": "html",
    "text/plain": "plain",
    "text/css": "css",
    "application/javascript": "javascript",
    "image/png": "png",
    "image/gif": "gif",
    "image/jpeg": "jpeg",
    "image/svg+xml": "svg",
}


def convert_map_local(lines):
    out = []
    for raw in lines:
        s = raw.strip()
        if not s or s.startswith("#") or s.startswith("//"):
            continue
        pattern, rest = s.split(None, 1) if " " in s else (s, "")
        kv = dict(_tokenize_kv(rest))
        b64 = kv.get("data-type", "") in ("base64", "bin")
        body = _surge_unescape(kv.get("data", ""))
        status = kv.get("status-code", "200")
        ctype = "text/plain"
        header = kv.get("header", "")
        for h in header.split(","):
            if ":" in h:
                n, v = h.split(":", 1)
                if n.strip().lower() == "content-type":
                    ctype = v.strip()
        if b64:
            m = re.search(r"image/(png|gif|jpeg)", ctype, re.I)
            kind = m.group(1) if m else "png"
            call = 'response.body.mock("%s", "%s", %s, true)' % (kind, body, status)
        else:
            kind = CT_ALIAS.get(ctype.split(";")[0].strip().lower(), "text")
            call = 'response.body.mock("%s", %s, %s)' % (kind, loon_str(body), status)
        out.append("response if ${url} ~= /%s/ then %s" % (pattern, call))
    return out


# ─────────────────────────── Script ───────────────────────────

def parse_script_line(line):
    name, _, rest = line.partition("=")
    name = name.strip()
    rest = rest.strip()
    # 用「,key=」边界切分，避免 pattern 里的逗号被误切
    keys = [(m.start(), m.group(1)) for m in re.finditer(r"(?:^|,)\s*([A-Za-z][\w-]*)=", rest)]
    kv = {}
    for i, (pos, key) in enumerate(keys):
        start = pos + (1 if rest[pos:pos + 1] == "," else 0)
        start = rest.index("=", start) + 1
        end = keys[i + 1][0] if i + 1 < len(keys) else len(rest)
        kv[key] = unquote(rest[start:end].strip().rstrip(","))
    return name, kv


def convert_scripts(lines, arg_expr, url_rewrite=None):
    out = []
    for raw in lines:
        s = raw.strip()
        if not s or s.startswith("#") or s.startswith("//"):
            continue
        name, kv = parse_script_line(s)
        typ = kv.get("type", "")
        pattern = kv.get("pattern", "")
        url = kv.get("script-path", "")
        if url_rewrite:
            url = url_rewrite(url)
        phase = {"http-response": "response", "http-request": "request"}.get(typ)
        if not phase:
            warn("Script 未支持的类型 %s（%s）" % (typ, name))
            continue
        if not pattern or not url:
            warn("Script 缺少 pattern / script-path：%s" % name)
            continue
        opts = []
        if kv.get("timeout"):
            opts.append("timeout=%s" % kv["timeout"])
        if kv.get("requires-body") in ("1", "true", "True"):
            opts.append("requires_body=true")
        opts.append('tag="%s"' % name.replace('"', "'"))
        args = ""
        if kv.get("argument"):
            args = ", %s" % arg_expr
        if kv.get("engine") and kv["engine"] != "jsc":
            warn("Script %s 使用 Surge engine=%s；Loon 无此概念，按普通脚本处理（脚本自身需支持 $done({response})）"
                 % (name, kv["engine"]))
        out.append('%s if ${url} ~= /%s/ then script(%s%s) with %s'
                   % (phase, pattern, json.dumps(url), args, ", ".join(opts)))
    return out


# ─────────────────────────── 主转换 ───────────────────────────

def convert_module(text, *, source_label, script_url_map, arg_expr, data_note="", url_rewrite=None):
    WARNINGS.clear()
    pre, secs = split_sections(text)
    meta = {}
    for line in pre:
        m = re.match(r"^#!\s*([\w-]+)\s*=\s*(.*)$", line.strip())
        if m:
            meta[m.group(1).lower()] = m.group(2).strip()

    args = []
    for pair in meta.get("arguments", "").split(","):
        if ":" not in pair:
            continue
        n, d = pair.split(":", 1)
        args.append((n.strip(), d.strip()))

    sec = {n: lines for n, lines in secs}
    body = []

    # [Argument]
    arg_lines = []
    for name, default in args:
        ascii_name = ARG_NAMES.get(name, re.sub(r"[^A-Za-z0-9_]", "", name) or "Arg")
        on = default.strip() in ("1", "true", "True")
        arg_lines.append("%s = switch,%s,tag=%s" % (ascii_name, "true" if on else "false", name))
    body.append("[Argument]")
    body.append("# 三个开关：与 Surge 模块的 #!arguments 一一对应（1 → true / 0 → false）")
    body += arg_lines
    body.append("")

    # [Rule]
    body.append("[Rule]")
    for line in sec.get("Rule", []):
        body.append(convert_rule(line))
    body.append("")

    # [Rewrite]
    rewrite = []
    if sec.get("Header Rewrite"):
        rewrite += convert_header_rewrites(sec["Header Rewrite"])
    if sec.get("Map Local"):
        if rewrite:
            rewrite.append("")
        rewrite.append("# 本地造响应（对应 Surge [Map Local]）：Loon 在请求发出前就生成响应，不连网")
        rewrite += convert_map_local(sec["Map Local"])
    if rewrite:
        while body and body[-1] == "":
            body.pop()
        body.append("[Rewrite]")
        body += rewrite
        body.append("")

    # [Script]
    scripts = convert_scripts(sec.get("Script", []), arg_expr, url_rewrite)
    if scripts:
        body.append("[Script]")
        body.append("# 远程脚本已镜像到本仓库，地址带 ?v= 版本参数（Loon 按 URL 缓存远程脚本）")
        body += scripts
        body.append("")

    # [Host] → 规则已覆盖，丢弃并说明
    for line in sec.get("Host", []):
        s = line.strip()
        if not s or s.startswith("#"):
            continue
        if re.match(r"^\*?\S+\s*=\s*0\.0\.0\.0\s*$", s):
            warn("Surge [Host] `%s` 在 Loon 用 REJECT 规则替代（不写死 0.0.0.0）" % s)
        else:
            warn("Surge [Host] 行未转换：%s" % s)

    # [Mitm]
    mitm = []
    for line in sec.get("MITM", []):
        s = line.strip()
        if s.lower().startswith("hostname"):
            v = s.split("=", 1)[1] if "=" in s else ""
            v = v.replace("%APPEND%", "").strip()
            mitm += [x.strip() for x in v.split(",") if x.strip()]
    if mitm:
        body.append("[Mitm]")
        body.append("hostname = " + ", ".join(mitm))

    # 元数据
    up_date = meta.get("date", "")
    head = [
        "#!name = %s" % (meta.get("name", "JDPure")),
        "#!desc = %s" % _loon_desc(meta, source_label, data_note),
        "#!author = %s（原作） / Yjwj205（Loon 转换）" % meta.get("author", "未知"),
        "#!homepage = https://github.com/Yjwj205/loon-modules",
        "#!date = %s" % (meta.get("date") or up_date),
        "#!loon_version = %s" % LOON_MIN,
        "#!tag = %s" % (meta.get("category", "去广告").replace("Surge", "").strip() or "去广告"),
        "#!type = normal",
        "",
    ]
    plugin = "\n".join(head + body).rstrip() + "\n"
    return plugin, list(WARNINGS)


def _loon_desc(meta, source_label, data_note):
    desc = meta.get("desc", "")
    desc = desc.replace("Surge", "Loon")
    parts = []
    if desc:
        parts.append(desc)
    parts.append("源码级转换自 %s，仓库自带同步脚本，自动跟随上游更新（上游删库也会保留最后版本）。" % source_label)
    if data_note:
        parts.append(data_note)
    text = " ".join(parts)
    # 插件 desc 不使用英文逗号分隔字段，这里把半角逗号换成全角，避免被误解析
    return text.replace(",", "，")


# ─────────────────────────── JS 适配 ───────────────────────────

JS_PATCHES = [
    # 插件参数是 Object（Loon {${KeepTejia}}）→ 转成内部 args；原来的字符串参数继续支持
    (
        "  if (typeof $argument === \"string\" && $argument) {",
        """  // 【Loon】插件参数是对象（{${KeepTejia}, ...}），先按对象读取；旧式字符串参数继续走下面的分支
  if ($argument && typeof $argument === "object") {
    const LOON_MAP = { KeepTejia: "top_keep_tejia", KeepNew: "top_keep_new", KeepWallet: "keep_wallet" };
    for (const k of Object.keys($argument)) {
      const key = LOON_MAP[k] || ARG_MAP[k];
      if (key) args[key] = Number($argument[k]) ? 1 : 0;
    }
  } else if (typeof $argument === "string" && $argument) {""",
    ),
]


def patch_js(text, *, upstream_label, version_tag):
    header = (
        "// 【Loon 转换版】由 Yjwj205/loon-modules 的 jdpure/sync.py 自动生成，请勿手改。\n"
        "// 上游：%s（版本 %s）\n"
    ) % (upstream_label, version_tag)
    # 上游脚本自己已经适配 Loon（会判断 $loon、支持对象型 $argument）时，逻辑一个字都不动
    if "IS_LOON" in text or "typeof $loon" in text:
        return header + text

    out = text
    for old, new in JS_PATCHES:
        if old not in out:
            raise RuntimeError("JS 适配锚点丢失，上游脚本结构变了：%r" % old[:60])
        out = out.replace(old, new, 1)
    # 文案里的 Surge → Loon（只动展示文字，不动逻辑）
    for old, new in [
        ("这个设置优先于 Surge 里的模块参数", "这个设置优先于 Loon 里的模块参数"),
        ("当前用的是 Surge 模块参数", "当前用的是 Loon 模块参数"),
        ("保存失败：Surge 没接住请求", "保存失败：Loon 没接住请求"),
        ("写进 Surge 本地存储", "写进 Loon 本地存储"),
    ]:
        if old in out:
            out = out.replace(old, new)
    return header + out
