#!/usr/bin/env python3
"""同步上游 xingjiu29/Freshippo 的 Freeshippo.js → Loon 版 freeshippo.js

上游更新时重新生成 Loon 版：
1. 参数键改英文（Loon 对象参数用）：mine_hide_member_card→hideMemberCard 等
2. 注入 Loon 专属分支（原版没有）：querychannelpage(pageType=216 白名单) + shopdecideapi(底栏精简)
3. 输出根目录 freeshippo.js；无变化不动文件
"""
import sys
import urllib.request
from pathlib import Path

UPSTREAM = "https://raw.githubusercontent.com/xingjiu29/Freshippo/refs/heads/main/Freeshippo.js"
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "freeshippo.js"

KEY_MAP = {
    "mine_hide_member_card": "hideMemberCard",
    "mine_hide_saving_card": "hideSavingCard",
    "mine_hide_toolbar": "hideToolbar",
}

# 插入点（杏九原版 re() 里 querysinglepage 分支结尾）后面接 Loon 专属分支
INSERT_AFTER = 'E(l,Z)&&o.splice(c,1)}a=!0}'
BRANCHES = (
    'if(!a&&r.toLowerCase().indexOf("querychannelpage")>=0&&t?.data?.pageType=="216")'
    '{if(Array.isArray(t?.data?.scenes))t.data.scenes=t.data.scenes.filter(_s=>_s&&["shop_walk_top_picture","shop_walk_shop_util","shop_walk_bistro"].indexOf(_s.bizCode)>=0);a=!0}'
    'if(!a&&(r.indexOf("decideformain")>=0||r.indexOf("decidebygeocode")>=0)){'
    'if(Array.isArray(t?.data?.groupList)){t.data.groupList.forEach(function(_g){'
    'var _tc=_g&&_g.ext&&_g.ext.tabConfig;if(_tc){'
    'if(Array.isArray(_tc.normalTabList))_tc.normalTabList=_tc.normalTabList.filter(function(_x){return _x&&["HOME","CLASSIFY","CART","MY"].indexOf(_x.code)>=0});'
    'if(Array.isArray(_tc.normalTabListB))_tc.normalTabListB=_tc.normalTabListB.filter(function(_x){return _x&&["HOME","CLASSIFY","CART","MY"].indexOf(_x.code)>=0})'
    '}})}a=!0}'
)


def main():
    try:
        raw = urllib.request.urlopen(UPSTREAM, timeout=30).read().decode("utf-8")
    except Exception as e:
        print(f"下载上游失败: {e}", file=sys.stderr)
        sys.exit(1)

    s = raw
    for k, v in KEY_MAP.items():
        s = s.replace(k, v)

    if BRANCHES not in s:
        if INSERT_AFTER not in s:
            print("上游结构变化，找不到插入点，放弃同步", file=sys.stderr)
            sys.exit(1)
        s = s.replace(INSERT_AFTER, INSERT_AFTER + BRANCHES, 1)

    if OUT.exists() and OUT.read_text(encoding="utf-8") == s:
        print("上游无变化，freeshippo.js 保持不变")
        return

    OUT.write_text(s, encoding="utf-8")
    print(f"已更新 freeshippo.js ({len(s)} 字节)")


if __name__ == "__main__":
    main()
