#!/usr/bin/env python3
"""board.py：从一份方向数据生成洞察页、风格对比板与定稿页。只用 Python 标准库。

  python3 design/tools/board.py insights design/directions.json -o public/design/boards
      洞察、五条滑杆、三个圆                      →  insights.html
  python3 design/tools/board.py boards   design/directions.json -o public/design/boards
      总览（并排加对照表）、每个方向一页          →  index.html, dir-<key>.html
  python3 design/tools/board.py lock     design/directions.json --key A -o design/spec
      定稿                                        →  tokens.css, spec.html
      tokens.css 已存在时保留不动（它从此是唯一来源），加 --force 才从方向数据重新生成。
  python3 design/tools/board.py fields
      列出数据的全部字段和可选值。

约定：

- 默认对比四件产品界面（bounties、status、login、mobile），只要其中几件可在最外层写 applications。
  所有方向共用 content 里的同一套文案与同一副版面骨架，方向之间只差颜色、字、形状、取景装置、图形语法、图。
- 评审外壳只用中性的灰和黑（变量都以 --c- 开头）。方向的样式套在 .d-<key> 作用域里，
  变量名和 tokens.css 一样，所以同一段样机 CSS 在定稿页里直接吃 tokens.css。
- 写错的键、不在可选值里的取值、找不到的文件都不报错，画占位或按默认值画，
  并在末尾的「注意」里列出来。
"""
import argparse
import html
import json
import os
import re
import shutil
import sys

# ───────────────────────── 基础工具 ─────────────────────────

def esc(s):
    return html.escape(str(s), quote=True)


def strip_notes(x):
    """去掉以下划线开头的注释键。"""
    if isinstance(x, dict):
        return {k: strip_notes(v) for k, v in x.items() if not str(k).startswith("_")}
    if isinstance(x, list):
        return [strip_notes(v) for v in x]
    return x


def parse_hex(h):
    h = str(h).strip().lstrip("#")
    if len(h) in (3, 4):
        h = "".join(c * 2 for c in h)
    if len(h) not in (6, 8) or not re.fullmatch(r"[0-9a-fA-F]+", h):
        raise ValueError(f"不是合法的色值：#{h}")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def to_hex(rgb):
    return "#%02x%02x%02x" % tuple(max(0, min(255, round(v))) for v in rgb)


def mix(a, b, t):
    """a 向 b 混入 t（0 到 1）。"""
    ra, rb = parse_hex(a), parse_hex(b)
    return to_hex(tuple(x + (y - x) * t for x, y in zip(ra, rb)))


def luminance(h):
    def ch(v):
        v /= 255
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    r, g, b = (ch(v) for v in parse_hex(h))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(fg, bg):
    a, b = luminance(fg), luminance(bg)
    hi, lo = max(a, b), min(a, b)
    return (hi + 0.05) / (lo + 0.05)


def text_len(s):
    """粗略的版面长度：汉字等全角字算 2。"""
    return sum(2 if ord(ch) >= 0x2E80 else 1 for ch in str(s))


def slug(s):
    return re.sub(r"[^A-Za-z0-9_-]+", "-", str(s)).strip("-") or "x"


# ───────────────────────── 外壳文案（zh / en） ─────────────────────────

STR = {
    "zh": {
        "gate1": "门一 · 洞察、性格、策略词",
        "gate1_ask": "这一页请只判断三件事：定位这句对不对；滑杆位置要不要挪；十二个词里有没有要换的。这时还没有色板，所以页面只有黑和灰。",
        "positioning": "定位", "values": "独特价值", "cues": "三个 cue", "metaphor": "名字或机制的隐喻",
        "character": "性格：五条滑杆", "circles": "策略词：三个圆，十二个评判词",
        "circle_names": ["大圆 · 品牌层的感觉", "中圆 · 机制怎么被看见", "小圆 · 执行层的精度"],
        "gate2": "门二 · 方向总览",
        "gate2_ask": "这一页请只判断一件事：留哪一两个方向。所有方向用的是同一套内容和同一副版面，差别只在风格。圆角、灰度深浅这类执行细节先记下，定稿时再改。",
        "baseline": "基线", "compare": "对照表", "sliders_cmp": "各方向在滑杆上的位置",
        "sliders_cmp_note": "灰色带是洞察页定下的范围，带字母的圆点是各个方向。",
        "r_idea": "一句话", "r_for": "为谁", "r_lead": "领头的圆", "r_tone": "明暗", "r_accent": "强调色",
        "r_fonts": "字体", "r_device": "取景装置", "r_family": "图的家族", "r_contrast": "字对底的对比度",
        "light": "浅底", "dark": "深底", "open": "看这个方向 →", "back": "← 回总览", "direction": "方向",
        "sec_character": "性格位置", "ref_note": "灰色带是洞察页定下的范围，黑点是这个方向的位置。",
        "sec_palette": "色板与对比度", "n_colors": "全板 {n} 个颜色，上限 9 个。", "too_many": "超过 9 个了，砍掉几个。",
        "role": {"ground": "底", "ground_alt": "次底", "ink": "字", "ink_soft": "次字", "hairline": "细线", "accent": "强调", "extra": "扩展"},
        "role_use": {"ground": "页面主背景", "ground_alt": "交替区块、卡片、代码块", "ink": "标题与正文",
                     "ink_soft": "说明、图注、次要信息", "hairline": "分隔线、表格线、边框", "accent": "只给小东西：一个编号、一个词、一个小方块、一条线、悬停"},
        "pair": "组合", "ratio": "对比度", "need": "要求", "verdict": "判定",
        "p_ink_ground": "字 / 底", "p_ink_alt": "字 / 次底", "p_soft_ground": "次字 / 底", "p_soft_alt": "次字 / 次底",
        "p_acc_ground": "强调 / 底（当文字用）", "p_on_acc": "强调色上的字", "p_acc_inv": "强调 / 反色底",
        "must": "至少 4.5", "advice": "建议 4.5", "as_text": "当文字用要 4.5",
        "v_aaa": "AAA", "v_aa": "AA", "v_large": "只够大字与图形", "v_fail": "不达标",
        "acc_graphic_only": "强调色当文字用对比度不够，只用在图形和大字上。",
        "sec_type": "字体", "substitute": "替代字体：只供评审，定稿前换成拿得到授权的正式字体。", "why": "为什么选它",
        "t_display": "展示", "t_text": "正文", "t_label": "标签", "t_numbers": "数字",
        "sec_grammar": "图形语法", "levels": ["基本单元 Primitive", "组合 Module", "层 Layer"], "not_drawn": "还没画",
        "device": "取景装置", "device_demo": "框一张图，框一个数字。它不是 logo，也不铺成壁纸。",
        "dev": {"rule": "规则线", "box": "细框", "ticks": "刻度", "dot": "定位点", "none": "无"},
        "sec_images": "图", "family": "家族", "no_image": "图位 · 还没出图", "recipe": "配方",
        "rk": {"subject": "主体模板", "material": "材质与光", "background": "背景", "color_lock": "颜色锁",
               "format": "画幅与构图", "negative": "否定项", "tool": "工具与参数", "cost": "费用"},
        "sec_apps": "应用：同一套内容",
        "app": {"bounties": "任务大厅（桌面端） · 1440×900", "status": "我的状态与数据管线 · 1440×900",
                "login": "登录与眼镜配对引导 · 1440×900", "mobile": "任务大厅（手机端适配） · 430×900"},
        "sec_rules": "规则", "use": "用", "avoid": "不用",
        "no_rules": "还没写。写不出「不用」这一栏，说明风格还没定住。",
        "sec_words": "十二个评判词", "words_note": "黑底的是这个方向最占的词。",
        "sketch": "示意", "missing": "未填", "image_missing": "找不到图片",
        "gate3": "门三 · 风格定稿",
        "gate3_ask": "这一页请判断：这套规则能不能锁。锁定之后，网站、deck、文档、社媒模板都只引用 tokens.css；要改颜色和字号，只改那一个文件。",
        "sec_tokens": "Tokens", "tk_color": "颜色", "tk_type": "字号阶梯", "tk_space": "间距", "tk_lines": "线、圆角、动效",
        "tk_token": "变量", "tk_value": "值", "tk_use": "用在哪", "tk_name": "名字", "tk_sample": "样子",
        "inverted": "反色面：在容器上加 data-surface=\"inverted\"，底和字对调，用于封面、章节页、页脚。",
        "sec_kit": "组件与状态", "st": ["默认", "悬停", "焦点", "禁用"],
        "kit": {"btn1": "主按钮", "btn2": "次按钮", "input": "输入框", "tag": "标签", "link": "链接", "table": "表格", "card": "卡片"},
        "kit_note": "组件只用 tokens 里的值。组件里要用一个 tokens 之外的值，先回去给 tokens 加一项。",
        "sec_sample": "应用示例", "sec_visual": "视觉语言",
        "sec_usage": "怎么用",
        "usage": ["网页直接引用 tokens.css；deck、文档、社媒模板引用同一份，或按换算表生成各自的值。",
                  "样式里只出现 tokens 的变量，不写死色值和尺寸。",
                  "每个衍生物用一页 STYLE.md 写它和主规则的差异。"],
        "kept": "tokens.css 已存在，保留不动（它是唯一来源）。要从方向数据重新生成，加 --force。",
        "font_src": "字体来源", "self_host": "评审时在线加载；上线前改成自托管或确认授权。",
        "placeholder_cell": "占位", "of": "共",
        "fontwarn": "网络字体没有加载出来：{}。现在看到的是回退字体，先别据此判断字形。联网后刷新，或把字体装到本机。",
    },
    "en": {
        "gate1": "Gate 1 · Insights, character, strategy words",
        "gate1_ask": "Judge three things only: is the positioning line right; should any slider move; should any of the twelve words change. There is no palette yet, so this page is black and grey.",
        "positioning": "Positioning", "values": "What only this product does", "cues": "Three cues", "metaphor": "Metaphors in the name or mechanism",
        "character": "Character: five sliders", "circles": "Strategy words: three circles, twelve judging words",
        "circle_names": ["Outer · how the brand feels", "Middle · how the mechanism shows", "Inner · precision of execution"],
        "gate2": "Gate 2 · Directions",
        "gate2_ask": "Judge one thing only: which one or two directions stay. Every direction uses the same content and the same layout; only the style differs. Execution details (radius, shades of grey) are noted now and fixed at lock.",
        "baseline": "Baseline", "compare": "Side by side", "sliders_cmp": "Where each direction sits",
        "sliders_cmp_note": "The grey band is the range set on the insights page; lettered dots are the directions.",
        "r_idea": "In one line", "r_for": "For", "r_lead": "Leading circle", "r_tone": "Tone", "r_accent": "Accent",
        "r_fonts": "Type", "r_device": "Framing device", "r_family": "Image family", "r_contrast": "Ink on ground",
        "light": "Light", "dark": "Dark", "open": "Open →", "back": "← Overview", "direction": "Direction",
        "sec_character": "Character", "ref_note": "Grey band: the range from the insights page. Black dot: this direction.",
        "sec_palette": "Palette and contrast", "n_colors": "{n} colours on the board; the limit is 9.", "too_many": "More than 9. Cut some.",
        "role": {"ground": "Ground", "ground_alt": "Ground alt", "ink": "Ink", "ink_soft": "Ink soft", "hairline": "Hairline", "accent": "Accent", "extra": "Extra"},
        "role_use": {"ground": "Page background", "ground_alt": "Alternating sections, cards, code", "ink": "Headings and body",
                     "ink_soft": "Captions, secondary text", "hairline": "Dividers, table lines, borders", "accent": "Small things only: a number, a word, a small square, a line, hover"},
        "pair": "Pair", "ratio": "Contrast", "need": "Needs", "verdict": "Verdict",
        "p_ink_ground": "Ink / ground", "p_ink_alt": "Ink / ground alt", "p_soft_ground": "Ink soft / ground", "p_soft_alt": "Ink soft / ground alt",
        "p_acc_ground": "Accent / ground (as text)", "p_on_acc": "Text on accent", "p_acc_inv": "Accent / inverted ground",
        "must": "4.5 minimum", "advice": "4.5 advised", "as_text": "4.5 if used as text",
        "v_aaa": "AAA", "v_aa": "AA", "v_large": "Large text and graphics only", "v_fail": "Fails",
        "acc_graphic_only": "The accent is too light for text; use it for graphics and large type only.",
        "sec_type": "Type", "substitute": "Substitute font: for review only. Replace with a licensed font before lock.", "why": "Why this one",
        "t_display": "Display", "t_text": "Text", "t_label": "Label", "t_numbers": "Numbers",
        "sec_grammar": "Graphic grammar", "levels": ["Primitive", "Module", "Layer"], "not_drawn": "Not drawn yet",
        "device": "Framing device", "device_demo": "It frames a picture or a number. It is not the logo and not wallpaper.",
        "dev": {"rule": "Rule", "box": "Box", "ticks": "Ticks", "dot": "Dot", "none": "None"},
        "sec_images": "Images", "family": "Family", "no_image": "Image slot · not made yet", "recipe": "Recipe",
        "rk": {"subject": "Subject template", "material": "Material and light", "background": "Background", "color_lock": "Colour lock",
               "format": "Format and composition", "negative": "Negatives", "tool": "Tool and settings", "cost": "Cost"},
        "sec_apps": "Applications: same content",
        "app": {"bounties": "Bounty Hall (Desktop) · 1440×900", "status": "My Status & Data Pipeline · 1440×900",
                "login": "Sign-In & Onboarding · 1440×900", "mobile": "Mobile Bounty View · 430×900"},
        "sec_rules": "Rules", "use": "Use", "avoid": "Avoid",
        "no_rules": "Not written yet. If the Avoid column cannot be written, the style is not settled.",
        "sec_words": "Twelve judging words", "words_note": "Filled words are the ones this direction hits hardest.",
        "sketch": "Sketch", "missing": "missing", "image_missing": "Image not found",
        "gate3": "Gate 3 · Style lock",
        "gate3_ask": "Judge one thing: can these rules be locked. After lock, the site, decks, documents and social templates all read tokens.css; colours and sizes change in that one file.",
        "sec_tokens": "Tokens", "tk_color": "Colour", "tk_type": "Type scale", "tk_space": "Spacing", "tk_lines": "Lines, radius, motion",
        "tk_token": "Token", "tk_value": "Value", "tk_use": "Used for", "tk_name": "Name", "tk_sample": "Sample",
        "inverted": "Inverted surface: add data-surface=\"inverted\" to a container to swap ground and ink, for covers, section pages and footers.",
        "sec_kit": "Components and states", "st": ["Default", "Hover", "Focus", "Disabled"],
        "kit": {"btn1": "Primary button", "btn2": "Secondary button", "input": "Input", "tag": "Tag", "link": "Link", "table": "Table", "card": "Card"},
        "kit_note": "Components use token values only. If a component needs a value that is not a token, add the token first.",
        "sec_sample": "Application sample", "sec_visual": "Visual language",
        "sec_usage": "How to use",
        "usage": ["Web pages link tokens.css directly; decks, documents and social templates read the same file or derive their values from it.",
                  "Styles reference tokens only; no hard-coded colours or sizes.",
                  "Each derivative keeps a one-page STYLE.md listing only its differences."],
        "kept": "tokens.css exists and was left untouched (it is the single source). Use --force to regenerate it from the direction data.",
        "font_src": "Font source", "self_host": "Loaded online for review; self-host or confirm the licence before launch.",
        "placeholder_cell": "Placeholder", "of": "of",
        "fontwarn": "Web fonts did not load: {}. You are looking at fallback fonts, so do not judge the type yet. Reload when online, or install the fonts locally.",
    },
}

DEFAULT_AXES = [("Masculine", "Feminine"), ("Mature", "Young"), ("Professional", "Playful"),
                ("Calm", "Energetic"), ("Elegant", "Approachable")]

# ───────────────────────── 方向 → 变量 ─────────────────────────

ROLES = ["ground", "ground_alt", "ink", "ink_soft", "hairline", "accent"]
FALLBACK = {"ground": "#ffffff", "ground_alt": "#f2f2f2", "ink": "#111111", "ink_soft": "#555555",
            "hairline": "#dddddd", "accent": "#000000"}
SYS_SANS = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
SYS_MONO = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace"

# 有固定可选值的字段；每组的第一个是默认值。
ENUMS = {
    "shape.button": ("solid", "outline", "accent", "underline"),
    "shape.labels": ("mono-caps", "caps", "plain"),
    "shape.card": ("rule", "fill", "box"),
    "shape.display_case": ("none", "uppercase"),
    "device": ("none", "rule", "box", "ticks", "dot"),
}
# 脚本认识的键。不在这里的键会被忽略，并在「注意」里列出来。
KNOWN = {
    "top": ("project", "tagline", "date", "chrome_lang", "applications", "insights", "content", "directions"),
    "insights": ("positioning", "values", "cues", "metaphor", "sliders", "slider_notes", "axes", "circles"),
    "content": ("wordmark", "logo", "nav", "device_badge", "sensor_spec", "hw_status", "eyebrow", "headline", "sub", "cta", "cta2",
                "section", "status_section", "cards", "stats", "bounties", "submissions"),
    "direction": ("key", "name", "baseline", "idea", "for", "lead", "sliders", "hits", "colors", "names", "extra_colors", "fonts",
                  "shape", "device", "grammar", "images", "image_family", "image_recipe", "rules", "tokens"),
    "colors": tuple(ROLES),
    "fonts": ("display", "text", "mono", "webfonts", "why", "substitute"),
    "shape": ("radius", "rule", "button", "labels", "card", "display_weight", "display_tracking", "display_case"),
}
LOGO_EXT = (".svg", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif")


def colors_of(d):
    c = dict(FALLBACK)
    for k, v in (d.get("colors") or {}).items():
        k = k.replace("-", "_")
        if k in c and v:
            parse_hex(v)
            c[k] = "#" + str(v).strip().lstrip("#").lower()
    return c


def on_accent(c):
    return c["ground"] if contrast(c["ground"], c["accent"]) >= contrast(c["ink"], c["accent"]) else c["ink"]


def inverted(c):
    return {
        "ground": c["ink"],
        "ground_alt": mix(c["ink"], c["ground"], 0.09),
        "ink": c["ground"],
        "ink_soft": mix(c["ground"], c["ink"], 0.28),
        "hairline": mix(c["ink"], c["ground"], 0.24),
    }


def fonts_of(d):
    f = d.get("fonts") or {}
    text = f.get("text") or f.get("display") or SYS_SANS
    return {"display": f.get("display") or text, "text": text, "mono": f.get("mono") or SYS_MONO,
            "webfonts": [w for w in (f.get("webfonts") or []) if w], "why": f.get("why") or "",
            "substitute": bool(f.get("substitute"))}


def px_num(v, dflt=None):
    """像素值：认数字，也认 "6"、"6px" 这样的写法；认不出来返回 dflt。"""
    if isinstance(v, bool):
        return dflt
    if isinstance(v, (int, float)):
        return float(v)
    if isinstance(v, str):
        m = re.fullmatch(r"\s*(\d+(?:\.\d+)?)\s*(?:px)?\s*", v)
        if m:
            return float(m.group(1))
    return dflt


def shape_of(d):
    s = d.get("shape") or {}
    pick = lambda k: s.get(k) if s.get(k) in ENUMS["shape." + k] else ENUMS["shape." + k][0]
    return {
        "radius": px_num(s.get("radius"), 0.0),
        "rule": px_num(s.get("rule"), 2.0),
        "button": pick("button"),
        "labels": pick("labels"),
        "card": pick("card"),
        "display_weight": s.get("display_weight", 500),
        "display_tracking": s.get("display_tracking", "-0.02em"),
        "display_case": pick("display_case"),
    }


def device_of(d):
    return d.get("device") if d.get("device") in ENUMS["device"] else ENUMS["device"][0]


def is_dark(h):
    """这个底色上该放浅色的字和 logo 吗。"""
    return contrast("#ffffff", h) > contrast("#000000", h)


def px(v):
    return ("%g" % v) + ("px" if v else "")


def dir_tokens(d):
    """一个方向的全部 tokens：[(变量名, 值, 注释)]，顺序即 tokens.css 里的顺序。段落之间用 None 分隔并带标题。"""
    c, f, s = colors_of(d), fonts_of(d), shape_of(d)
    names = d.get("names") or {}
    nm = lambda r: (" · " + str(names.get(r) or names.get(r.replace("_", "-")))) if (names.get(r) or names.get(r.replace("_", "-"))) else ""
    t = [
        (None, "color：按角色命名，换色只改这里", None),
        ("--ground", c["ground"], "底：页面主背景" + nm("ground")),
        ("--ground-alt", c["ground_alt"], "次底：交替区块、卡片、代码块" + nm("ground_alt")),
        ("--ink", c["ink"], "字：标题与正文" + nm("ink")),
        ("--ink-soft", c["ink_soft"], "次字：说明、图注" + nm("ink_soft")),
        ("--hairline", c["hairline"], "细线：分隔线、表格线、边框" + nm("hairline")),
        ("--accent", c["accent"], "强调：只有一个，只给小东西" + nm("accent")),
        ("--on-accent", on_accent(c), "强调色上的字"),
    ]
    for i, e in enumerate(d.get("extra_colors") or [], 1):
        if isinstance(e, dict) and e.get("hex"):
            parse_hex(e["hex"])
            sl = slug(e.get("name") or "").lower()
            name = "--x-" + (sl if sl != "x" and re.fullmatch(r"[a-z0-9-]+", sl) else str(i))
            t.append((name, "#" + str(e["hex"]).lstrip("#").lower(), "扩展：" + " · ".join(str(x) for x in (e.get("name"), e.get("role")) if x)))
    t += [
        (None, "type：最多两个家族", None),
        ("--font-display", f["display"], None),
        ("--font-text", f["text"], None),
        ("--font-mono", f["mono"], None),
        ("--text-xs", "0.75rem", "12：标签、页脚"),
        ("--text-sm", "0.875rem", "14：说明、表格、卡片正文"),
        ("--text-base", "1.0625rem", "17：正文"),
        ("--text-md", "1.375rem", "22：导语、卡片标题"),
        ("--text-lg", "2rem", "32：区块标题"),
        ("--text-xl", "clamp(2.5rem, 5.4vw, 4.25rem)", "页面与首屏标题"),
        ("--weight-text", "400", None),
        ("--weight-display", str(s["display_weight"]), None),
        ("--leading-tight", "1.06", None),
        ("--leading-snug", "1.3", None),
        ("--leading-body", "1.6", None),
        ("--tracking-wide", "0.14em", "大写的小标签"),
        ("--tracking-tight", str(s["display_tracking"]), "大标题"),
        ("--case-display", s["display_case"], "标题的大小写：none 或 uppercase"),
        (None, "space：8 点制", None),
        ("--space-1", "0.5rem", None), ("--space-2", "1rem", None), ("--space-3", "1.75rem", None),
        ("--space-4", "3rem", None), ("--space-5", "5rem", None),
        ("--space-6", "clamp(6rem, 14vh, 10rem)", "区块之间"),
        ("--measure", "38rem", "正文行宽上限"),
        ("--page-max", "78rem", None),
        ("--page-pad", "clamp(1.25rem, 5vw, 4rem)", None),
        (None, "lines", None),
        ("--hair", "1px", "细线"),
        ("--rule", px(s["rule"]) or "0", "规则线、按钮边、装置"),
        ("--radius", px(s["radius"]) or "0", "全局一个圆角值"),
        (None, "motion：只用在状态变化上", None),
        ("--ease-out", "cubic-bezier(0.22, 1, 0.36, 1)", None),
        ("--dur-fast", "180ms", None),
    ]
    over = d.get("tokens") or {}
    seen = set()
    out = []
    for name, val, note in t:
        if name and name in over:
            val = str(over[name])
        if name:
            seen.add(name)
        out.append((name, val, note))
    extra = [(k, str(v), None) for k, v in over.items() if k.startswith("--") and k not in seen]
    if extra:
        out += [(None, "项目自己加的", None)] + extra
    return out


def inv_tokens(d):
    i = inverted(colors_of(d))
    return [("--ground", i["ground"]), ("--ground-alt", i["ground_alt"]), ("--ink", i["ink"]),
            ("--ink-soft", i["ink_soft"]), ("--hairline", i["hairline"])]


def scope_css(d):
    """风格板里一个方向的作用域：.d-<key> 下定义和 tokens.css 同名的变量。"""
    k = slug(d.get("key", "x"))
    base = ";".join(f"{n}:{v}" for n, v, _ in dir_tokens(d) if n)
    inv = ";".join(f"{n}:{v}" for n, v in inv_tokens(d))
    return (f".d-{k}{{{base}}}\n"
            f".d-{k}[data-surface=\"inverted\"],.d-{k} [data-surface=\"inverted\"]{{{inv}}}\n")


def tokens_css(data, d):
    lines = []
    rules = d.get("rules") or {}
    head = [f"{data.get('project', 'Project')} — design tokens · v0.1 ({data.get('date', '')})",
            f"方向：{d.get('key', '')} {d.get('name', '')}。{d.get('idea', '')}".rstrip(),
            "规矩（写给以后改这个文件的人）：",
            "- 强调色只给小东西：一个编号、一个词、一个小方块、一条线、悬停。不做大面积底色。",
            "- 取景装置用来框东西，不是 logo，不铺成壁纸。"]
    if d.get("image_family"):
        head.append(f"- 图片只用一个家族：{d['image_family']}")
    for a in (rules.get("avoid") or [])[:6]:
        head.append(f"- 不用：{a}")
    head.append("- 任何页面、deck、模板都只引用这里的变量；缺什么先加到这里。")
    f = fonts_of(d)
    if f["webfonts"]:
        head.append("字体来源（评审时在线加载，上线前改成自托管或确认授权）：")
        head.append("  " + webfont_url(f["webfonts"]))
    if f["substitute"]:
        head.append("注意：现在用的是替代字体，定稿前换成拿得到授权的正式字体。")
    lines.append("/* " + "\n   ".join(h.replace("*/", "* /") for h in head) + " */")
    lines.append(":root {")
    first = True
    for name, val, note in dir_tokens(d):
        if name is None:
            if not first:
                lines.append("")
            lines.append(f"  /* {val} */")
        else:
            cm = f"  /* {note} */" if note else ""
            lines.append(f"  {name}: {val};{cm}")
        first = False
    lines.append("}")
    lines.append("")
    lines.append("/* 反色面：深浅对调的页面或区块（封面、章节页、页脚）。在容器上加 data-surface=\"inverted\"，")
    lines.append("   并给它 background: var(--ground); color: var(--ink)。深底上强调色要重新验一次对比度。 */")
    lines.append("[data-surface=\"inverted\"] {")
    for name, val in inv_tokens(d):
        lines.append(f"  {name}: {val};")
    lines.append("}")
    return "\n".join(lines) + "\n"


def parse_tokens(css):
    """读 tokens.css 的 :root 块，返回 {变量名: 值}。"""
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    m = re.search(r":root\s*\{([^}]*)\}", css)
    out = {}
    if m:
        for name, val in re.findall(r"(--[A-Za-z0-9_-]+)\s*:\s*([^;]+);", m.group(1)):
            out[name] = val.strip()
    return out


def webfont_url(fams):
    return "https://fonts.googleapis.com/css2?" + "&".join("family=" + f for f in fams) + "&display=swap"


# ───────────────────────── CSS ─────────────────────────

CHROME_CSS = r"""
:root{--c-bg:#e9e9e7;--c-card:#fff;--c-ink:#111;--c-soft:#5f5f5f;--c-line:#b9b9b7;--c-faint:#d7d7d4;
--c-sans:system-ui,-apple-system,"Segoe UI","PingFang SC","Hiragino Sans GB","Noto Sans CJK SC","Microsoft YaHei",sans-serif;
--c-mono:ui-monospace,"SF Mono",Menlo,Consolas,monospace}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body.chrome{margin:0;background:var(--c-bg);color:var(--c-ink);font:15px/1.6 var(--c-sans)}
.c-wrap{width:min(1760px,94vw);margin:0 auto;padding:26px 0 110px}
.c-top{display:flex;justify-content:space-between;gap:24px;flex-wrap:wrap;font:12px/1.4 var(--c-mono);letter-spacing:.08em;text-transform:uppercase;color:var(--c-soft);padding-bottom:12px;border-bottom:1px solid var(--c-line)}
.c-top a{color:var(--c-ink);text-decoration:none;margin-left:18px}.c-top a:hover{text-decoration:underline}
.c-h1{font-size:clamp(26px,2.6vw,40px);line-height:1.15;font-weight:650;margin:34px 0 8px;letter-spacing:-.01em}
.c-lead{font-size:17px;color:#333;max-width:70em;margin:0}
.c-ask{margin:22px 0 0;padding:14px 18px;background:#111;color:#fff;font-size:15px;max-width:74em}
.c-sec{margin-top:58px}
.c-sec>h2{font:12px/1.4 var(--c-mono);letter-spacing:.1em;text-transform:uppercase;color:var(--c-ink);border-top:1px solid var(--c-ink);padding-top:10px;margin:0 0 20px;font-weight:600}
.c-sec>h2 small{font:inherit;color:var(--c-soft);font-weight:400;margin-left:14px;text-transform:none;letter-spacing:.02em}
.c-note{font-size:13px;color:var(--c-soft);margin:10px 0 0}
.c-warn{font-size:13px;margin:10px 0 0;font-weight:600}
.c-fontwarn{margin:14px 0 0;padding:10px 14px;background:#fff;border:1.5px dashed var(--c-ink);max-width:74em}
.c-k{font:11px/1.4 var(--c-mono);letter-spacing:.1em;text-transform:uppercase;color:var(--c-soft);margin-bottom:8px}
.c-card{background:var(--c-card);padding:22px 24px}
.c-g4{display:grid;grid-template-columns:repeat(4,1fr);gap:18px}
.c-g3{display:grid;grid-template-columns:repeat(3,1fr);gap:18px}
.c-g2{display:grid;grid-template-columns:repeat(2,1fr);gap:18px}
@media(max-width:1100px){.c-g4{grid-template-columns:repeat(2,1fr)}.c-g3{grid-template-columns:1fr}}
@media(max-width:720px){.c-g4,.c-g2{grid-template-columns:1fr}}
.c-card p{margin:0 0 8px}.c-card ul{margin:0;padding-left:1.1em}.c-card li{margin:0 0 8px}
.c-big{font-size:21px;line-height:1.35;font-weight:600;margin:0 0 10px}
.c-cue b{display:block;font-size:19px}
.c-chip{display:inline-block;border:1px solid var(--c-ink);padding:2px 10px;margin:0 6px 6px 0;font-size:13px;background:#fff}
.c-chip.on{background:#111;color:#fff}
.c-tag{display:inline-block;font:11px/1 var(--c-mono);letter-spacing:.08em;text-transform:uppercase;border:1px solid var(--c-ink);padding:4px 7px;margin-left:10px;vertical-align:middle}
table.c-t{border-collapse:collapse;width:100%;background:#fff;font-size:14px}
table.c-t th,table.c-t td{text-align:left;vertical-align:top;padding:10px 14px;border-bottom:1px solid var(--c-faint)}
table.c-t th{font:11px/1.4 var(--c-mono);letter-spacing:.08em;text-transform:uppercase;color:var(--c-soft);font-weight:500;white-space:nowrap}
table.c-t td.n{font-family:var(--c-mono);white-space:nowrap}
table.c-t td.bad{font-weight:700}
table.c-t code{font:12px var(--c-mono);color:#444}
.c-dot{display:inline-block;width:14px;height:14px;border:1px solid rgba(0,0,0,.25);vertical-align:-2px;margin-right:8px}
/* 滑杆 */
.sl{display:grid;grid-template-columns:120px minmax(160px,460px) 120px 1fr;gap:14px;align-items:center;margin:6px 0}
.sl .l,.sl .r{font:12px/1.3 var(--c-mono);letter-spacing:.06em;text-transform:uppercase;color:#333}.sl .l{text-align:right}
.sl .tr{position:relative;height:26px}
.sl .tr::before{content:"";position:absolute;left:0;right:0;top:50%;border-top:1px solid #8a8a8a}
.sl .tr::after{content:"";position:absolute;left:50%;top:7px;bottom:7px;border-left:1px solid #b5b5b5}
.sl .pt{position:absolute;top:50%;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;background:#111;z-index:2}
.sl .sp{position:absolute;top:50%;height:8px;margin-top:-4px;border-radius:4px;background:#111;z-index:2}
.sl .ref{position:absolute;top:50%;height:18px;margin-top:-9px;border-radius:9px;background:#111;opacity:.16;min-width:18px;transform:translateX(0)}
.sl .ref.p{margin-left:-9px}
.sl .nt{font-size:13px;color:var(--c-soft)}
.sl.multi .tr::before{display:none}.sl.multi .tr::after{top:0;bottom:0}
.sl.multi .ln{position:absolute;left:0;right:0;border-top:1px solid #c4c4c4}
.sl.multi .kp{position:absolute;width:20px;height:20px;margin:-10px 0 0 -10px;border-radius:50%;background:#fff;border:1.5px solid #111;font:600 11px/17px var(--c-sans);text-align:center;z-index:2}
.sl.multi .ref{top:0;bottom:0;height:auto;margin-top:0;border-radius:6px}
@media(max-width:900px){.sl{grid-template-columns:90px 1fr 90px}.sl .nt{grid-column:1/-1;padding-left:104px}}
/* 三个圆 */
.circles{display:flex;align-items:flex-start;gap:56px;flex-wrap:wrap}
.circ{display:flex;flex-direction:column;align-items:center;gap:14px}
.circ .hold{height:300px;display:flex;align-items:center;justify-content:center}
.circ .o{border:1.5px solid #111;border-radius:50%;display:flex;align-items:center;justify-content:center;text-align:center;padding:26px;font-weight:650;line-height:1.2;background:#fff}
.circ.c1 .o{width:300px;height:300px;font-size:25px}.circ.c2 .o{width:236px;height:236px;font-size:20px}.circ.c3 .o{width:184px;height:184px;font-size:17px}
.circ .w{text-align:center;white-space:nowrap}
/* 色卡 */
.sw{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:14px}
.sw .s{background:#fff}.sw .s .c{height:96px;border-bottom:1px solid rgba(0,0,0,.08)}
.sw .s .t{padding:10px 12px 12px;font-size:13px;line-height:1.45}.sw .s .t b{display:block;font-size:14px}
.sw .s .t code{font:12px var(--c-mono);color:#444}.sw .s .t span{display:block;color:var(--c-soft)}
.strip{display:flex;height:26px;border:1px solid rgba(0,0,0,.18)}.strip i{flex:1}.strip i.a{flex:.45}
/* 样机的外框：按容器宽度缩放 */
.fit{position:relative;overflow:hidden;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.16)}
.cap{font:11px/1.4 var(--c-mono);letter-spacing:.08em;text-transform:uppercase;color:var(--c-soft);margin:0 0 8px}
.apps{display:grid;gap:30px}.apps .two{display:grid;grid-template-columns:1.6fr 0.478fr;gap:30px;align-items:start}
.apps .cap1{max-width:1440px}
@media(max-width:900px){.apps .two{grid-template-columns:1fr}}
/* 总览 */
.ov{display:grid;gap:26px}
.ov-row{display:grid;grid-template-columns:var(--ov-cols,260px 1.6fr 1.6fr 0.478fr);gap:20px;align-items:start;text-decoration:none;color:inherit;padding-top:18px;border-top:1px solid var(--c-line)}
.ov-row:hover .ov-open{text-decoration:underline}
.ov-key{font:600 13px/1 var(--c-mono);letter-spacing:.08em}
.ov-meta h3{font-size:24px;line-height:1.15;margin:8px 0 8px;font-weight:650}
.ov-meta p{margin:0 0 12px;font-size:14px;color:#333}
.ov-open{font:12px var(--c-mono);letter-spacing:.06em;text-transform:uppercase;margin-top:12px;display:inline-block}
@media(max-width:1000px){.ov-row{grid-template-columns:1fr 1fr}.ov-meta{grid-column:1/-1}}
/* 语法格 */
.gram{display:grid;grid-template-columns:repeat(3,1fr);gap:18px}
@media(max-width:900px){.gram{grid-template-columns:1fr}}
.gram .cell{display:flex;flex-direction:column;gap:8px}
.rules2{display:grid;grid-template-columns:1fr 1fr;gap:18px}
@media(max-width:800px){.rules2{grid-template-columns:1fr}}
.c-pre{background:#fff;padding:14px 16px;font:13px/1.6 var(--c-mono);overflow:auto;margin:0}
.c-scroll{overflow-x:auto;-webkit-overflow-scrolling:touch}
.c-scroll>table.c-t{min-width:680px}
@media print{body.chrome{background:#fff}.c-ask{background:#fff;color:#111;border:1px solid #111}}
"""

# 样机与活样张：只用 tokens 的变量名。.sk 是皮肤根，.mock 是按像素定位的画框，.live 是随文流的样张。
SKIN_CSS = r"""
.sk,.sk *{box-sizing:border-box;margin:0;padding:0;border:0}
.sk{background:var(--ground);color:var(--ink);font-family:var(--font-text);font-size:17px;line-height:1.5;text-align:left;-webkit-font-smoothing:antialiased}
.sk [data-surface]{background:var(--ground);color:var(--ink)}
.mock{position:absolute;left:0;top:0;transform-origin:0 0;overflow:hidden}
.live{position:relative;padding:34px 36px}
.sk .dsp{font-family:var(--font-display);font-weight:var(--weight-display);letter-spacing:var(--tracking-tight);text-transform:var(--case-display);line-height:1.05}
.sk .soft{color:var(--ink-soft)}
.sk .lab{font-family:var(--font-mono);font-size:13px;letter-spacing:.14em;text-transform:uppercase;line-height:1.3;white-space:nowrap}
.sk.labels-caps .lab{font-family:var(--font-text);font-weight:600;letter-spacing:.12em}
.sk.labels-plain .lab{font-family:var(--font-text);font-size:14px;letter-spacing:.01em;text-transform:none;font-weight:500}
.sk .num{font-family:var(--font-mono);font-variant-numeric:tabular-nums}
.sk .n{font-family:var(--font-mono);font-size:13px;letter-spacing:.12em}
.sk.acc-ok .n{color:var(--accent)}
.sk .n.muted,.sk.acc-ok .n.muted{color:var(--ink-soft)}
.sk .miss{display:inline-block;outline:1.5px dashed currentColor;outline-offset:3px;opacity:.6;font-family:var(--font-mono);font-size:14px;line-height:1.4;letter-spacing:0;text-transform:none;font-weight:400;white-space:normal}
.sk h1,.sk h2,.sk h3,.sk p{overflow-wrap:anywhere}
.sk .mark{display:inline-block;width:9px;height:9px;background:var(--accent);flex:none}
.sk .btn{display:inline-flex;align-items:center;justify-content:center;height:52px;padding:0 26px;font-family:var(--font-text);font-size:15px;font-weight:600;line-height:1;border-radius:var(--radius);white-space:nowrap}
.sk .btn.sm{height:44px;padding:0 20px;font-size:14px}
.sk.labels-mono-caps .btn{font-family:var(--font-mono);font-size:13px;font-weight:500;letter-spacing:.1em;text-transform:uppercase}
.sk.labels-caps .btn{font-size:13px;letter-spacing:.08em;text-transform:uppercase}
.sk.btn-solid .btn{background:var(--ink);color:var(--ground)}
.sk.btn-outline .btn{border:var(--rule) solid var(--ink);color:var(--ink)}
.sk.btn-accent .btn{background:var(--accent);color:var(--on-accent)}
.sk.btn-underline .btn{height:auto;padding:0 0 8px;border-bottom:var(--rule) solid var(--ink);border-radius:0}
.sk .lnk{font-size:16px;font-weight:500;white-space:nowrap}
.sk .lnk i{font-style:normal;color:var(--accent);margin-left:8px}
/* 图位与取景装置 */
.sk .shot{position:absolute;inset:0}
.sk .panel{position:absolute;inset:0;background:var(--ground-alt);border-radius:var(--radius)}
.sk .panel .gfx{position:absolute;inset:9%;display:flex;align-items:center;justify-content:center}
.sk .gfx svg{width:100%;height:100%;display:block;overflow:visible}
.sk .panel img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:inherit;display:block}
.sk .ph{position:absolute;inset:0;border:2px dashed var(--ink-soft);opacity:.6;display:flex;align-items:center;justify-content:center;text-align:center;padding:24px;font-family:var(--font-mono);font-size:14px;line-height:1.5;letter-spacing:.04em;color:var(--ink-soft);border-radius:var(--radius)}
.sk .tagx{position:absolute;right:14px;top:12px;font-family:var(--font-mono);font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--ink-soft);opacity:.85}
.sk .dev-box .panel{border:var(--hair) solid var(--ink)}
.sk .dev-rule .panel{border-top:var(--rule) solid var(--ink);border-bottom:var(--hair) solid var(--ink);border-radius:0}
.sk .dev-ticks .panel::before{content:"";position:absolute;left:0;right:0;bottom:0;height:12px;opacity:.75;background:repeating-linear-gradient(90deg,var(--ink) 0 1px,transparent 1px 64px) left bottom/100% 12px no-repeat,repeating-linear-gradient(90deg,var(--ink) 0 1px,transparent 1px 16px) left bottom/100% 6px no-repeat}
.sk .dev-ticks .panel::after{content:"";position:absolute;left:0;top:0;bottom:0;width:12px;opacity:.75;background:repeating-linear-gradient(0deg,var(--ink) 0 1px,transparent 1px 64px) left bottom/12px 100% no-repeat,repeating-linear-gradient(0deg,var(--ink) 0 1px,transparent 1px 16px) left bottom/6px 100% no-repeat}
.sk .dev-dot .panel{border:var(--hair) solid var(--hairline)}
.sk .dev-dot .panel::before{content:"";position:absolute;left:-6px;top:-6px;width:12px;height:12px;border-radius:50%;background:var(--accent)}
.sk .wm{font-family:var(--font-display);font-weight:var(--weight-display);font-size:22px;letter-spacing:var(--tracking-tight);text-transform:var(--case-display);white-space:nowrap;line-height:1}
.sk .logo{display:block;width:auto;max-width:320px;object-fit:contain;object-position:left center}
.mock .eyebrow{display:flex;align-items:center;gap:10px}
/* 氛围背景大图与仪器细网格层 */
.mock .amb{position:absolute;left:0;right:0;top:0;height:340px;overflow:hidden;pointer-events:none}
.mock .amb img{position:absolute;right:0;top:0;width:62%;height:100%;object-fit:cover;object-position:right 68%;opacity:.36}
.mock .amb::before{content:"";position:absolute;inset:0;background-image:linear-gradient(var(--hairline) 1px,transparent 1px),linear-gradient(90deg,var(--hairline) 1px,transparent 1px);background-size:64px 64px;opacity:.24}
.mock .amb::after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,var(--ground) 0%,var(--ground) 42%,color-mix(in srgb,var(--ground) 72%,transparent) 58%,color-mix(in srgb,var(--ground) 28%,transparent) 82%,var(--ground) 100%),linear-gradient(180deg,color-mix(in srgb,var(--ground) 22%,transparent) 0%,var(--ground) 95%)}
/* 产品顶栏 + 居中 Tab */
.mock .app-top{position:absolute;left:72px;right:72px;top:0;height:82px;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;border-bottom:var(--hair) solid var(--hairline);z-index:2}
.mock .tabs{display:inline-flex;align-items:center;gap:6px;padding:5px;background:color-mix(in srgb,var(--ground-alt) 88%,transparent);backdrop-filter:blur(12px);border:var(--hair) solid var(--hairline);border-radius:var(--radius)}
.mock .tab{padding:9px 22px;border-radius:var(--radius);color:var(--ink-soft);display:inline-flex;align-items:center;gap:8px}
.mock .tab.on{background:var(--ground);color:var(--ink);border:var(--hair) solid var(--hairline)}
.mock .top-r{justify-self:end;display:inline-flex;align-items:center;gap:10px}
.mock .dev-pill{display:inline-flex;align-items:center;gap:9px;padding:8px 14px;background:color-mix(in srgb,var(--ground) 80%,transparent);backdrop-filter:blur(10px);border:var(--hair) solid var(--hairline);border-radius:var(--radius);color:var(--ink-soft)}
.mock .dev-pill i{width:7px;height:7px;border-radius:50%;background:var(--ink)}
/* 居中单区块容器 */
.mock .app-main{position:absolute;left:156px;right:156px;top:102px;bottom:36px;display:flex;flex-direction:column;gap:16px;z-index:2}
.mock .blk-hd{display:flex;align-items:flex-end;justify-content:space-between;gap:24px;padding-bottom:14px;border-bottom:var(--hair) solid var(--hairline)}
.mock .blk-hd-l{display:flex;flex-direction:column;gap:8px}
/* 细微进度条与步骤胶囊 */
.mock .sbar{display:inline-block;width:64px;height:4px;background:var(--hairline);border-radius:2px;overflow:hidden;vertical-align:middle}
.mock .sbar i{display:block;height:100%;background:var(--ink)}
.mock .b-row.feat .sbar i{background:var(--accent)}
.mock .step-pills{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
.mock .sp-pill{font-family:var(--font-mono);font-size:11px;letter-spacing:.02em;padding:4px 9px;background:var(--ground);border:var(--hair) solid var(--hairline);border-radius:var(--radius);color:var(--ink-soft);white-space:nowrap}
/* 任务大厅列表 */
.mock .b-list{display:flex;flex-direction:column;gap:11px}
.mock .b-row{display:grid;grid-template-columns:132px 1fr auto 164px;gap:22px;align-items:center;padding:12px 18px;background:color-mix(in srgb,var(--ground) 90%,var(--ground-alt))}
.mock .b-row.feat{grid-template-columns:244px 1fr auto 176px;padding:16px 20px}
.mock.card-rule .b-row{padding:12px 6px;background:transparent;border-bottom:var(--hair) solid var(--hairline)}
.mock.card-rule .b-row.feat{padding:16px 20px;background:color-mix(in srgb,var(--ground-alt) 92%,transparent);border-top:var(--rule) solid var(--ink);border-bottom:var(--hair) solid var(--hairline)}
.mock.card-fill .b-row{background:var(--ground-alt);border-radius:var(--radius)}
.mock.card-fill .b-row.feat{background:var(--ground-alt);border:var(--rule) solid var(--ink)}
.mock.card-box .b-row{background:color-mix(in srgb,var(--ground) 86%,var(--ground-alt));border:var(--hair) solid var(--hairline);border-radius:var(--radius)}
.mock.card-box .b-row.feat{background:var(--ground-alt);border:var(--rule) solid var(--ink)}
.mock .b-thumb{position:relative;width:132px;height:82px;flex:none}
.mock .b-row.feat .b-thumb{width:244px;height:146px}
.mock .b-thumb .quiet{border:var(--hair) solid var(--hairline);--accent:var(--ink-soft)}
.mock .b-thumb .gfx{inset:14%}
.mock .cam-chip{position:absolute;left:8px;top:8px;z-index:2;padding:4px 8px;font-family:var(--font-mono);font-size:10px;letter-spacing:.1em;text-transform:uppercase;background:color-mix(in srgb,var(--ground) 84%,transparent);backdrop-filter:blur(6px);border:var(--hair) solid var(--hairline);border-radius:var(--radius);color:var(--ink);display:inline-flex;align-items:center;gap:6px}
.mock .b-info{display:flex;flex-direction:column;gap:5px;min-width:0}
.mock .b-meta{display:flex;align-items:center;gap:10px}
.mock .b-title{font-family:var(--font-display);font-weight:var(--weight-display);letter-spacing:var(--tracking-tight);text-transform:var(--case-display);font-size:21px;line-height:1.18}
.mock .b-row.feat .b-title{font-size:26px}
.mock .b-pay{display:flex;flex-direction:column;align-items:flex-end;gap:4px;padding-right:6px}
.mock .b-pay b{font-size:36px;line-height:1;letter-spacing:-.03em}
.mock .b-row.feat .b-pay b{font-size:46px}
.mock .b-act{display:flex;justify-content:flex-end}
.mock .b-go{display:inline-flex;align-items:center;justify-content:center;height:40px;padding:0 18px;border:var(--hair) solid var(--hairline);border-radius:var(--radius);color:var(--ink);background:var(--ground)}
/* 我的状态与数据管线 */
.mock .st-kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:18px}
.mock .st-kpi{display:flex;flex-direction:column;gap:8px;padding:20px 22px;background:var(--ground-alt);border:var(--hair) solid var(--hairline);border-radius:var(--radius)}
.mock .st-kpi b{font-size:48px;line-height:1;letter-spacing:-.03em}
.mock .st-sub{font-family:var(--font-mono);font-size:12px;color:var(--ink-soft);display:flex;align-items:center;gap:10px;margin-top:2px}
.mock .s-list{display:flex;flex-direction:column;gap:12px}
.mock .s-row{display:grid;grid-template-columns:132px 1fr auto 124px;gap:22px;align-items:center;padding:14px 20px}
.mock.card-rule .s-row{padding:14px 6px;border-bottom:var(--hair) solid var(--hairline)}
.mock.card-fill .s-row{background:var(--ground-alt);border-radius:var(--radius)}
.mock.card-box .s-row{background:color-mix(in srgb,var(--ground) 86%,var(--ground-alt));border:var(--hair) solid var(--hairline);border-radius:var(--radius)}
.mock .qc-track{font-family:var(--font-mono);font-size:12px;color:var(--ink-soft);margin-top:3px;letter-spacing:.03em}
.mock .s-badge{display:inline-flex;align-items:center;gap:8px;padding:8px 14px;border:var(--hair) solid var(--hairline);border-radius:var(--radius);color:var(--ink-soft)}
.mock .s-badge.ready{border-color:var(--ink);color:var(--ink);background:var(--ground)}
.mock .s-badge.live{border:var(--rule) solid var(--ink);color:var(--ink);background:var(--ground)}
.mock .s-amt{text-align:right;font-size:30px;font-weight:600}
/* 登录与全幅主视觉引导页 */
.mock .lg-bg{position:absolute;inset:0;overflow:hidden}
.mock .lg-bg img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:right center}
.mock .lg-scrim{position:absolute;inset:0;background:linear-gradient(90deg,var(--ground) 0%,var(--ground) 41%,color-mix(in srgb,var(--ground) 76%,transparent) 55%,color-mix(in srgb,var(--ground) 12%,transparent) 76%,transparent 100%),linear-gradient(180deg,color-mix(in srgb,var(--ground) 72%,transparent) 0%,transparent 18%,transparent 80%,color-mix(in srgb,var(--ground) 88%,transparent) 100%)}
.mock .lg-wm{position:absolute;left:80px;top:48px;z-index:2;display:flex;align-items:center;gap:16px}
.mock .lg-l{position:absolute;left:80px;top:116px;bottom:56px;width:580px;display:flex;flex-direction:column;justify-content:center;gap:24px;z-index:2}
.mock .lg-l .sub{font-size:20px;line-height:1.45;color:var(--ink-soft);max-width:510px}
.mock .lg-steps{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
.mock .lg-step{display:flex;flex-direction:column;gap:6px;padding:16px;background:color-mix(in srgb,var(--ground-alt) 90%,transparent);backdrop-filter:blur(10px);border:var(--hair) solid var(--hairline);border-radius:var(--radius)}
.mock .lg-step b{font-family:var(--font-display);font-weight:var(--weight-display);font-size:17px;line-height:1.2;text-transform:var(--case-display)}
.mock .lg-step span.d{font-size:13px;line-height:1.4;color:var(--ink-soft)}
.mock .acts{display:flex;align-items:center;gap:28px;margin-top:4px}
.mock .lg-hud{position:absolute;right:64px;top:48px;bottom:56px;width:620px;z-index:2;pointer-events:none;display:flex;flex-direction:column;justify-content:space-between;align-items:flex-end}
.mock .lg-spec{padding:8px 14px;background:color-mix(in srgb,var(--ground) 78%,transparent);backdrop-filter:blur(10px);border:var(--hair) solid var(--hairline);border-radius:var(--radius);color:var(--ink)}
.mock .hw-card{width:360px;padding:16px 20px;background:color-mix(in srgb,var(--ground) 84%,var(--ground-alt));backdrop-filter:blur(14px);border:var(--hair) solid var(--hairline);border-radius:var(--radius);display:flex;align-items:center;justify-content:space-between;gap:16px}
.mock .hw-g{width:54px;height:40px;flex:none;display:flex;align-items:center;justify-content:center}
.mock .hw-g svg{width:100%;height:100%}
/* 手机端适配 (430x900) */
.mock .m-amb{position:absolute;left:0;right:0;top:0;height:210px;overflow:hidden;pointer-events:none}
.mock .m-amb img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:right 68%;opacity:.3}
.mock .m-amb::after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,var(--ground) 0%,color-mix(in srgb,var(--ground) 55%,transparent) 55%,color-mix(in srgb,var(--ground) 35%,transparent) 100%),linear-gradient(180deg,color-mix(in srgb,var(--ground) 35%,transparent) 0%,var(--ground) 95%)}
.mock .m-top{position:absolute;left:22px;right:22px;top:0;height:62px;display:flex;align-items:center;justify-content:space-between;border-bottom:var(--hair) solid var(--hairline);z-index:2}
.mock .m-main{position:absolute;left:22px;right:22px;top:76px;bottom:86px;display:flex;flex-direction:column;gap:12px;z-index:2}
.mock .m-hd{display:flex;align-items:baseline;justify-content:space-between;gap:10px;padding-bottom:6px}
.mock .m-card{padding:14px;display:flex;flex-direction:column;gap:12px}
.mock.card-rule .m-card{padding:12px 2px;border-bottom:var(--hair) solid var(--hairline)}
.mock.card-rule .m-card.feat{padding:14px;background:var(--ground-alt);border-top:var(--rule) solid var(--ink)}
.mock.card-fill .m-card{background:var(--ground-alt);border-radius:var(--radius)}
.mock.card-fill .m-card.feat{border:var(--rule) solid var(--ink)}
.mock.card-box .m-card{background:color-mix(in srgb,var(--ground) 88%,var(--ground-alt));border:var(--hair) solid var(--hairline);border-radius:var(--radius)}
.mock.card-box .m-card.feat{background:var(--ground-alt);border:var(--rule) solid var(--ink)}
.mock .m-hero-shot{position:relative;width:100%;height:142px}
.mock .m-row{display:flex;align-items:center;justify-content:space-between;gap:12px}
.mock .m-mini{position:relative;width:76px;height:52px;flex:none}
.mock .m-title{font-family:var(--font-display);font-weight:var(--weight-display);letter-spacing:var(--tracking-tight);text-transform:var(--case-display);font-size:18px;line-height:1.2;margin-top:3px}
.mock .m-card.feat .m-title{font-size:20px}
.mock .m-pay{font-size:28px;line-height:1;letter-spacing:-.03em;flex:none}
.mock .m-card.feat .m-pay{font-size:34px}
.mock .m-dock{position:absolute;left:0;right:0;bottom:0;height:72px;background:color-mix(in srgb,var(--ground-alt) 92%,var(--ground));backdrop-filter:blur(12px);border-top:var(--hair) solid var(--hairline);display:grid;grid-template-columns:repeat(3,1fr);align-items:center;padding:0 14px;z-index:2}
.mock .m-tab{display:flex;align-items:center;justify-content:center;gap:7px;height:44px;border-radius:var(--radius);color:var(--ink-soft)}
.mock .m-tab.on{background:var(--ground);color:var(--ink);border:var(--hair) solid var(--hairline)}
/* 随文流的样张 */
.live .row{display:grid;grid-template-columns:110px 1fr;gap:20px;align-items:baseline;padding:16px 0;border-top:var(--hair) solid var(--hairline)}
.live .row:first-child{border-top:0;padding-top:0}
.live .gcell{position:relative;aspect-ratio:3/2}
.live.flat{padding:0}
.live .demo{display:grid;grid-template-columns:1.2fr 1fr;gap:28px;align-items:stretch;max-width:980px}
.live .demo .a{position:relative;aspect-ratio:16/10}
.live .demo .b{position:relative;min-height:180px}
.live .demo .b .in{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:center;padding:26px 30px;gap:6px}
.live .spec-d{font-size:clamp(30px,6.4vw,60px)}
.live .spec-n{font-size:clamp(20px,4.4vw,30px);overflow-wrap:anywhere}
@media(max-width:800px){.live{padding:22px 18px}.live .row{grid-template-columns:1fr;gap:6px}.live .demo{grid-template-columns:1fr}.live .lab{white-space:normal}.live .demo .b .in{padding:20px}}
"""

# 定稿页里的组件：只用 tokens。
KIT_CSS = r"""
.kit{background:var(--ground);color:var(--ink);font-family:var(--font-text);font-size:var(--text-base);line-height:var(--leading-body);padding:var(--space-3)}
.kit,.kit *{box-sizing:border-box}
.kit-row{display:grid;grid-template-columns:120px repeat(4,1fr);gap:var(--space-2);align-items:center;padding:var(--space-2) 0;border-top:var(--hair) solid var(--hairline)}
.kit-row.head{border-top:0;padding-top:0}
.kit-row.wide{grid-template-columns:120px 1fr}
.kit-k{font:var(--text-xs)/1.3 var(--font-mono);letter-spacing:var(--tracking-wide);text-transform:uppercase;color:var(--ink-soft)}
.k-btn{display:inline-flex;align-items:center;justify-content:center;gap:.5em;font:600 var(--text-sm)/1 var(--font-text);padding:.9em 1.4em;border-radius:var(--radius);border:var(--rule) solid var(--ink);background:var(--ink);color:var(--ground);cursor:pointer;transition:background var(--dur-fast) var(--ease-out),color var(--dur-fast) var(--ease-out),border-color var(--dur-fast) var(--ease-out);white-space:nowrap}
.kit.labels-mono-caps .k-btn{font-family:var(--font-mono);font-weight:500;font-size:var(--text-xs);letter-spacing:.1em;text-transform:uppercase}
.kit.labels-caps .k-btn{font-size:var(--text-xs);letter-spacing:.08em;text-transform:uppercase}
.k-btn.is-hover{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}
.k-btn.v-outline{background:transparent;color:var(--ink)}
.k-btn.v-outline.is-hover{background:var(--ink);border-color:var(--ink);color:var(--ground)}
.k-btn.v-accent{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}
.k-btn.v-accent.is-hover{background:var(--ink);border-color:var(--ink);color:var(--ground)}
.k-btn.v-underline{background:transparent;color:var(--ink);border-width:0 0 var(--rule) 0;border-radius:0;padding:.3em 0 .5em}
.k-btn.v-underline.is-hover{background:transparent;border-color:var(--accent);color:var(--ink)}
.k-btn.sec{background:transparent;color:var(--ink);border:var(--hair) solid var(--ink)}
.k-btn.sec.is-hover{background:var(--ground-alt);border-color:var(--ink);color:var(--ink)}
.k-btn.is-focus,.k-in.is-focus,.k-link.is-focus{outline:var(--rule) solid var(--accent);outline-offset:3px}
.k-btn.is-disabled{opacity:.38;cursor:not-allowed}
.k-in{font:var(--text-sm)/1.2 var(--font-text);color:var(--ink);background:var(--ground);border:var(--hair) solid var(--ink-soft);border-radius:var(--radius);padding:.8em .9em;width:100%;min-width:0}
.k-in.is-hover{border-color:var(--ink)}
.k-in.is-disabled{background:var(--ground-alt);color:var(--ink-soft);border-color:var(--hairline)}
.k-tag{display:inline-block;font:var(--text-xs)/1 var(--font-mono);letter-spacing:var(--tracking-wide);text-transform:uppercase;border:var(--hair) solid var(--ink);border-radius:var(--radius);padding:.5em .7em}
.k-tag.on{background:var(--ink);color:var(--ground)}
.k-tag.is-disabled{opacity:.38}
.k-link{color:var(--ink);text-decoration:underline;text-decoration-thickness:var(--hair);text-underline-offset:.2em}
.k-link.is-hover{text-decoration-color:var(--accent);text-decoration-thickness:var(--rule)}
.k-link.is-disabled{color:var(--ink-soft);text-decoration:none}
.k-table{border-collapse:collapse;width:100%;font-size:var(--text-sm)}
.k-table th{font:var(--text-xs)/1.3 var(--font-mono);letter-spacing:var(--tracking-wide);text-transform:uppercase;color:var(--ink-soft);text-align:left;font-weight:400;padding:.7em .8em;border-bottom:var(--rule) solid var(--ink)}
.k-table td{padding:.7em .8em;border-bottom:var(--hair) solid var(--hairline)}
.k-table td.num,.k-table th.num{text-align:right;font-family:var(--font-mono);font-variant-numeric:tabular-nums}
.k-cards{display:grid;grid-template-columns:repeat(3,1fr);gap:var(--space-3)}
.k-card h3{font:var(--weight-display) var(--text-md)/var(--leading-snug) var(--font-display);letter-spacing:var(--tracking-tight);text-transform:var(--case-display);margin:0 0 .4em}
.k-card p{margin:0;font-size:var(--text-sm);color:var(--ink-soft)}
.k-card.v-rule{border-top:var(--rule) solid var(--ink);padding-top:var(--space-2)}
.k-card.v-fill{background:var(--ground-alt);padding:var(--space-3);border-radius:var(--radius)}
.k-card.v-box{border:var(--hair) solid var(--hairline);padding:var(--space-3);border-radius:var(--radius)}
.tk-live{background:var(--ground);color:var(--ink);padding:26px 28px;font-family:var(--font-text)}
.tk-live .r{display:grid;grid-template-columns:170px minmax(0,1fr);gap:20px;align-items:baseline;padding:12px 0;border-top:var(--hair) solid var(--hairline);overflow-wrap:anywhere}
@media(max-width:800px){.tk-live{padding:18px}.tk-live .r{grid-template-columns:1fr;gap:6px}}
.tk-live .r:first-child{border-top:0}
.tk-live code{font:12px/1.4 var(--font-mono);color:var(--ink-soft)}
.tk-bar{display:inline-block;height:14px;background:var(--ink);vertical-align:middle}
"""

FIT_JS = r"""
(function(){
  function fit(){
    document.querySelectorAll('.fit').forEach(function(w){
      var f=w.firstElementChild, fw=+w.dataset.w, fh=+w.dataset.h;
      if(!f||!fw||!w.clientWidth) return;
      var s=w.clientWidth/fw; f.style.transform='scale('+s+')'; w.style.height=(fh*s)+'px';
    });
  }
  window.addEventListener('resize',fit); window.addEventListener('load',fit); fit();
  document.addEventListener('keydown',function(e){
    if(e.metaKey||e.ctrlKey||e.altKey) return;
    var a=e.key==='ArrowLeft'?document.querySelector('a[rel=prev]'):e.key==='ArrowRight'?document.querySelector('a[rel=next]'):null;
    if(a) location.href=a.href;
  });
})();
"""

# 网络字体没加载出来时，在页眉下面说出来：评审的人不该对着回退字体判断字形。
FONT_JS = r"""
(function(){
  var want=window.__webfonts||[], msg=document.body.getAttribute('data-fontwarn');
  if(!want.length||!document.fonts||!msg) return;
  var el=null, t0=Date.now();
  function bad(){
    var st={};
    document.fonts.forEach(function(f){ var k=f.family.replace(/["']/g,''); (st[k]=st[k]||{})[f.status]=1; });
    return want.filter(function(n){ var s=st[n]; return !s||(!s.loaded&&(s.error||s.loading)); });
  }
  function show(list){
    if(list.length){
      if(!el){ el=document.createElement('p'); el.className='c-warn c-fontwarn'; var top=document.querySelector('.c-top');
        if(top&&top.parentNode) top.parentNode.insertBefore(el,top.nextSibling); else document.body.insertBefore(el,document.body.firstChild); }
      el.textContent=msg.replace('{}',list.join(', '));
    } else if(el){ el.parentNode.removeChild(el); el=null; }
  }
  function tick(){
    var list=bad(), age=Date.now()-t0;
    if(age>3000||!list.length) show(list);
    if(list.length&&age<90000) setTimeout(tick,1000);
  }
  tick();
})();
"""

# ───────────────────────── 上下文 ─────────────────────────

class Ctx:
    def __init__(self, data, data_path, out_dir):
        self.data = data
        self.dir = os.path.dirname(os.path.abspath(data_path))
        self.out = out_dir
        lang = data.get("chrome_lang", "zh")
        self.lang = lang if lang in STR else "zh"
        self.s = STR[self.lang]
        self.warn = []
        self.missing = []
        self._img = {}
        self._logo = {}
        self._names = {}
        self._apps = None
        ins = data.get("insights") or {}
        ax = ins.get("axes")
        if ax and all(isinstance(a, (list, tuple)) and len(a) == 2 for a in ax):
            self.axes = [(str(a[0]), str(a[1])) for a in ax]
        else:
            self.axes = list(DEFAULT_AXES)
        self.axis_keys = [re.sub(r"[^a-z0-9]+", "_", f"{l}_{r}".lower()).strip("_") for l, r in self.axes]

    def t(self, key):
        return self.s.get(key, key)

    def note(self, msg):
        """记一条给操作的人看的提醒（终端里列出，一律中文）。"""
        if msg not in self.warn:
            self.warn.append(msg)

    def miss(self, path):
        if path not in self.missing:
            self.missing.append(path)

    def slider(self, sl, i):
        """取第 i 条轴的位置：返回 None，或 (a, b)，点则 a == b。"""
        v = None
        if isinstance(sl, dict):
            v = sl.get(self.axis_keys[i])
        elif isinstance(sl, list) and i < len(sl):
            v = sl[i]
        if v is None:
            return None
        try:
            if isinstance(v, (list, tuple)):
                a, b = float(v[0]), float(v[-1])
            else:
                a = b = float(v)
        except (TypeError, ValueError, IndexError):
            return None
        a, b = max(0.0, min(1.0, min(a, b))), max(0.0, min(1.0, max(a, b)))
        return (a, b)

    def image(self, d, slot):
        """把方向的第 slot 张图拷到输出目录，返回相对地址；没有则 None。"""
        imgs = d.get("images") or []
        if slot >= len(imgs):
            return None
        it = imgs[slot]
        src = it.get("src") if isinstance(it, dict) else it
        if not src:
            return None
        if re.match(r"^(https?:|data:)", src):
            return src
        key = (d.get("key"), src)
        if key not in self._img:
            self._img[key] = self._copy(src, slug(d.get("key", "x")),
                                        f"方向 {d.get('key')}：找不到图片 {src}，板上画了占位。")
        return self._img[key]

    def _copy(self, src, prefix, missing_msg):
        """把一个本地文件拷进输出目录的 assets/，返回相对地址；找不到就记一条提醒并返回 None。"""
        p = os.path.abspath(src if os.path.isabs(src) else os.path.join(self.dir, src))
        if not os.path.isfile(p):
            self.note(missing_msg)
            return None
        stem, ext = os.path.splitext(os.path.basename(p))
        name, i = f"{prefix}_{slug(stem)}{ext.lower()}", 1
        while self._names.get(name, p) != p:      # 不同的文件撞了名字
            i += 1
            name = f"{prefix}_{slug(stem)}-{i}{ext.lower()}"
        self._names[name] = p
        dest = os.path.abspath(os.path.join(self.out, "assets", name))
        if dest != p:
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            shutil.copyfile(p, dest)
        return "assets/" + name

    def apps(self):
        """这次要比的应用（数据最外层的 applications；不写就是全部）。"""
        if self._apps is None:
            raw = self.data.get("applications")
            names = "、".join(APP_KEYS)
            if raw is None:
                self._apps = list(APP_KEYS)
            else:
                if not isinstance(raw, list) or not raw:
                    raise SystemExit(f"applications 应当是一个非空的列表。可选：{names}。")
                bad = [str(a) for a in raw if a not in APP_KEYS]
                if bad:
                    raise SystemExit(f"applications 里有不认识的应用：{'、'.join(bad)}。可选：{names}。"
                                     "要比别的东西（产品界面、文档页），把 board.py 复制到项目的 design/tools/，改「应用清单」那一段。")
                self._apps = list(dict.fromkeys(raw))
        return self._apps

    def logo(self, d, dark):
        """这一面该放的 logo 文件：返回 (相对地址, 缩放)。没有可用的返回 None，样机改用 wordmark 的文字。"""
        spec = (self.data.get("content") or {}).get("logo")
        if not spec:
            return None
        if isinstance(spec, str):
            spec = {"on_light": spec}
        if not isinstance(spec, dict):
            self.note("content.logo 应当是一个路径，或 {\"on_light\": 路径, \"on_dark\": 路径}。样机里用文字代替。")
            return None
        side = "on_dark" if dark else "on_light"
        src = spec.get(side)
        if not src or not isinstance(src, str):
            if spec.get("on_light" if dark else "on_dark"):
                self.note(f"方向 {d.get('key')}：有{'深' if dark else '浅'}色底的样机，content.logo 没给 {side} 的版本，这些地方用文字代替 logo。")
            return None
        if src not in self._logo:
            if re.match(r"^(https?:|data:)", src):
                self._logo[src] = src
            elif os.path.splitext(src)[1].lower() not in LOGO_EXT:
                self.note(f"content.logo：{src} 不是图片文件（认 {' '.join(LOGO_EXT)}），样机里用文字代替。")
                self._logo[src] = None
            else:
                self._logo[src] = self._copy(src, "logo", f"content.logo：找不到文件 {src}，样机里用文字代替。")
        try:
            scale = float(spec.get("scale", 1) or 1)
        except (TypeError, ValueError):
            scale = 1.0
        return (self._logo[src], max(0.3, min(4.0, scale))) if self._logo[src] else None


# ───────────────────────── 小部件 ─────────────────────────

LEVELS = ["primitive", "module", "layer"]
LEVEL_ALIASES = {"primitive": 0, "基本单元": 0, "module": 1, "组合": 1, "layer": 2, "层": 2}


def svg_norm(s):
    """去掉根 svg 上写死的宽高（没有 viewBox 时用它们补一个），让 CSS 来定尺寸。"""
    s = (s or "").strip()
    m = re.match(r"<svg\b[^>]*>", s)
    if not m:
        return None
    tag = m.group(0)
    w = re.search(r"(?<![\w-])width=[\"']([\d.]+)(?:px)?[\"']", tag)
    h = re.search(r"(?<![\w-])height=[\"']([\d.]+)(?:px)?[\"']", tag)
    new = re.sub(r"\s(?:width|height)=(\"[^\"]*\"|'[^']*')", "", tag)
    if "viewBox" not in new and w and h:
        new = new[:-1].rstrip("/") + f' viewBox="0 0 {w.group(1)} {h.group(1)}">'
    return new + s[m.end():]


def grammar_of(d):
    """返回三级：[None 或 {name, note, svg}] × 3。"""
    out = [None, None, None]
    for i, g in enumerate(d.get("grammar") or []):
        if not isinstance(g, dict):
            continue
        idx = LEVEL_ALIASES.get(str(g.get("label", "")).strip().lower(), i if i < 3 else None)
        if idx is None:
            continue
        svg = svg_norm(g.get("svg"))
        out[idx] = {"name": g.get("name") or "", "note": g.get("note") or "", "svg": svg}
    return out


def txt(ctx, obj, key, path, br=False):
    """取文案；没填就画一个虚线占位。"""
    v = (obj or {}).get(key)
    if v is None or str(v).strip() == "":
        ctx.miss(path)
        return f'<span class="miss">〔{esc(path)} {esc(ctx.t("missing"))}〕</span>'
    v = esc(v)
    return v.replace("\n", "<br>") if br else v


def wordmark(ctx, d, dark, h):
    """品牌名的位置：有可用的 logo 文件就原样放 logo（不改色、不重画），否则用 content.wordmark 的文字。"""
    c = ctx.data.get("content") or {}
    lg = ctx.logo(d, dark)
    if lg:
        alt = esc(c.get("wordmark") or ctx.data.get("project") or "logo")
        return f'<img class="logo" src="{esc(lg[0])}" alt="{alt}" style="height:{h * lg[1]:g}px">'
    return txt(ctx, c, "wordmark", "content.wordmark")


def size_for(text, table, upper=False):
    n = text_len(text or "") * (1.18 if upper else 1)
    for mx, pxv in table:
        if n <= mx:
            return pxv
    return table[-1][1]


def panel(ctx, d, slot, level, label=None):
    """图位：有图用图，没有图用图形语法的示意，再没有就画占位。外面套取景装置。"""
    dev = device_of(d)
    img = ctx.image(d, slot)
    g = grammar_of(d)[level]
    if img:
        inner = f'<img src="{esc(img)}" alt="">'
    elif g and g["svg"]:
        inner = f'<div class="gfx">{g["svg"]}</div><span class="tagx">{esc(ctx.t("sketch"))}</span>'
    else:
        fam = d.get("image_family") or ""
        inner = f'<div class="ph">{esc(label or ctx.t("no_image"))}{("<br>" + esc(fam)) if fam else ""}</div>'
    return f'<div class="shot dev-{dev}"><div class="panel">{inner}</div></div>'


def skin_classes(d):
    s = shape_of(d)
    c = colors_of(d)
    cls = [f"labels-{s['labels']}", f"btn-{s['button']}", f"card-{s['card']}"]
    if contrast(c["accent"], c["ground"]) >= 4.5:
        cls.append("acc-ok")
    return " ".join(cls)


def frame(ctx, d, inner, w, h, scope=True):
    sc = f"d-{slug(d.get('key', 'x'))} " if scope else ""
    return (f'<div class="fit" data-w="{w}" data-h="{h}" style="aspect-ratio:{w}/{h}">'
            f'<div class="sk mock {sc}{skin_classes(d)}" style="width:{w}px;height:{h}px">{inner}</div></div>')


# ───────────────────────── 应用清单（所有方向同构） ─────────────────────────
# 每件一个函数，返回 (内部 HTML, 宽, 高)。内容逐字取自 content。

APP_SIZE = {"bounties": (1440, 900), "status": (1440, 900), "login": (1440, 900), "mobile": (430, 900)}


def _nav_labels(ctx, c):
    raw = c.get("nav")
    if not isinstance(raw, list) or not raw:
        ctx.miss("content.nav")
        return [f'<span class="miss">〔content.nav[{i}] {esc(ctx.t("missing"))}〕</span>' for i in (1, 2, 3)]
    return [esc(x) for x in raw[:3]]


def _ambient_band(ctx, d, cls="amb"):
    hero = ctx.image(d, 0)
    img = f'<img src="{esc(hero)}" alt="">' if hero else ""
    return f'<div class="{cls}">{img}</div>'


def _app_topbar(ctx, d, active_idx):
    c = ctx.data.get("content") or {}
    tabs = ""
    for i, label_html in enumerate(_nav_labels(ctx, c)):
        on = " on" if i == active_idx else ""
        mark = '<i class="mark"></i>' if i == active_idx else ""
        tabs += f'<span class="tab lab{on}">{mark}{label_html}</span>'
    badge = txt(ctx, c, "device_badge", "content.device_badge")
    wm = wordmark(ctx, d, is_dark(colors_of(d)["ground"]), 26)
    return (f'<div class="app-top"><div class="wm">{wm}</div>'
            f'<div class="tabs">{tabs}</div>'
            f'<div class="top-r"><div class="dev-pill lab"><i></i><span>{badge}</span></div></div></div>')


def _mini_thumb(ctx, d, slot, level, framed=False, cam_tag="", cls="b-thumb", miss_path=""):
    if slot is None:
        inner = f'<div class="ph" style="padding:4px;font-size:11px"><span class="miss">〔{esc(miss_path)}〕</span></div>'
    else:
        img = ctx.image(d, slot)
        g = grammar_of(d)[level]
        if img:
            inner = f'<img src="{esc(img)}" alt="">'
        elif g and g["svg"]:
            inner = f'<div class="gfx">{g["svg"]}</div>'
        else:
            inner = f'<div class="ph" style="padding:4px;font-size:11px">{esc(ctx.t("placeholder_cell"))}</div>'
    chip = f'<span class="cam-chip"><i class="mark" style="width:6px;height:6px"></i>{cam_tag}</span>' if cam_tag else ""
    if framed:
        dev = device_of(d)
        return f'<div class="{cls}"><div class="shot dev-{dev}"><div class="panel">{inner}{chip}</div></div></div>'
    return f'<div class="{cls}"><div class="shot"><div class="panel quiet">{inner}{chip}</div></div></div>'


def _bar_html(ctx, obj, key, path):
    v = (obj or {}).get(key)
    if v is None:
        ctx.miss(path)
        return f'<span class="miss">〔{esc(path)} {esc(ctx.t("missing"))}〕</span>'
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        ctx.note(f"{path} 写的是「{v}」，要写 0 到 100 的数字。")
        return f'<span class="miss">〔{esc(path)}〕</span>'
    pct = max(0, min(100, round(float(v))))
    return f'<span class="sbar"><i style="width:{pct}%"></i></span>'


def app_bounties(ctx, d):
    c = ctx.data.get("content") or {}
    s = c.get("section") or {}
    items = [x for x in (c.get("bounties") or []) if isinstance(x, dict)][:4] or [{}, {}, {}, {}]
    rows = ""
    for i, b in enumerate(items, 1):
        feat = " feat" if i == 1 else ""
        idx_cls = "n" if i == 1 else "n muted"
        bar = _bar_html(ctx, b, "fill", f"content.bounties[{i}].fill")
        cam = txt(ctx, b, "cam_tag", f"content.bounties[{i}].cam_tag") if i == 1 else ""
        steps_html = ""
        if i == 1:
            raw_steps = b.get("steps")
            spath = f"content.bounties[{i}].steps"
            if raw_steps is None:
                ctx.miss(spath)
                pills = f'<span class="miss">〔{esc(spath)} {esc(ctx.t("missing"))}〕</span>'
            elif not isinstance(raw_steps, list) or not raw_steps or not all(isinstance(st, str) and st.strip() for st in raw_steps):
                ctx.note(f"{spath} 应当是非空字符串列表。")
                pills = f'<span class="miss">〔{esc(spath)}〕</span>'
            else:
                pills = "".join(f'<span class="sp-pill">{esc(st)}</span>' for st in raw_steps[:3])
            steps_html = f'<div class="step-pills">{pills}</div>'
        act = (f'<span class="btn sm">{txt(ctx, b, "action", f"content.bounties[{i}].action")}</span>' if i == 1
               else f'<span class="b-go lab">{txt(ctx, b, "action", f"content.bounties[{i}].action")}</span>')
        rows += (f'<div class="b-row{feat}">{_mini_thumb(ctx, d, slot=i, level=(0 if i % 2 else 1), framed=(i == 1), cam_tag=cam)}'
                 f'<div class="b-info"><div class="b-meta"><span class="{idx_cls}">{i:02d}</span>'
                 f'<span class="lab soft">{txt(ctx, b, "meta", f"content.bounties[{i}].meta")}</span>'
                 f'{bar}</div>'
                 f'<h3 class="b-title">{txt(ctx, b, "title", f"content.bounties[{i}].title")}</h3>{steps_html}</div>'
                 f'<div class="b-pay"><b class="dsp num">{txt(ctx, b, "payout", f"content.bounties[{i}].payout")}</b>'
                 f'<span class="lab soft">{txt(ctx, b, "unit", f"content.bounties[{i}].unit")}</span></div>'
                 f'<div class="b-act">{act}</div></div>')
    inner = (_ambient_band(ctx, d)
             + _app_topbar(ctx, d, 0)
             + f'<div class="app-main"><div class="blk-hd"><div class="blk-hd-l">'
             + f'<div class="eyebrow"><i class="mark"></i><span class="lab">{txt(ctx, s, "label", "content.section.label")}</span></div>'
             + f'<h2 class="dsp" style="font-size:36px">{txt(ctx, s, "title", "content.section.title")}</h2></div>'
             + f'<span class="lab soft">{txt(ctx, s, "line", "content.section.line")}</span></div>'
             + f'<div class="b-list">{rows}</div></div>')
    w, h = APP_SIZE["bounties"]
    return inner, w, h


def app_status(ctx, d):
    c = ctx.data.get("content") or {}
    st_sec = c.get("status_section") or {}
    stats = [x for x in (c.get("stats") or []) if isinstance(x, dict)][:3] or [{}, {}, {}]
    kpis = ""
    for i, k in enumerate(stats, 1):
        det = txt(ctx, k, "detail", f"content.stats[{i}].detail")
        kpis += (f'<div class="st-kpi"><span class="lab soft">{txt(ctx, k, "label", f"content.stats[{i}].label")}</span>'
                 f'<b class="dsp num">{txt(ctx, k, "value", f"content.stats[{i}].value")}</b>'
                 f'<span class="st-sub">{det}</span></div>')
    subs = [x for x in (c.get("submissions") or []) if isinstance(x, dict)][:3] or [{}, {}, {}]
    rows = ""
    for i, sb in enumerate(subs, 1):
        raw_kind = sb.get("kind")
        if raw_kind is None or str(raw_kind).strip() == "":
            ctx.miss(f"content.submissions[{i}].kind")
            kind = ""
        else:
            kind = str(raw_kind)
            if kind not in ("live", "ready", "retry"):
                ctx.note(f"content.submissions[{i}].kind 写的是「{kind}」，可选 live | ready | retry。")
        raw_slot = sb.get("slot")
        slot_path = f"content.submissions[{i}].slot"
        if raw_slot is None:
            ctx.miss(slot_path)
            slot = None
        elif isinstance(raw_slot, bool) or not isinstance(raw_slot, int) or raw_slot < 0:
            ctx.note(f"{slot_path} 写的是「{raw_slot}」，要写非负整数下标。")
            slot = None
        else:
            slot = raw_slot
        mark = '<i class="mark"></i>' if kind == "live" else ""
        cls = " live" if kind == "live" else (" ready" if kind == "ready" else "")
        amt_cls = " soft" if kind == "retry" else ""
        gate = txt(ctx, sb, "gate", f"content.submissions[{i}].gate")
        rows += (f'<div class="s-row">{_mini_thumb(ctx, d, slot=slot, level=(1 if kind == "live" else 0), framed=(kind == "live"), miss_path=slot_path)}'
                 f'<div class="b-info"><div class="b-meta"><span class="lab soft">{txt(ctx, sb, "meta", f"content.submissions[{i}].meta")}</span></div>'
                 f'<h3 class="b-title">{txt(ctx, sb, "title", f"content.submissions[{i}].title")}</h3>'
                 f'<div class="qc-track">{gate}</div></div>'
                 f'<div><span class="s-badge lab{cls}">{mark}{txt(ctx, sb, "badge", f"content.submissions[{i}].badge")}</span></div>'
                 f'<div class="s-amt num{amt_cls}">{txt(ctx, sb, "payout", f"content.submissions[{i}].payout")}</div></div>')
    inner = (_ambient_band(ctx, d)
             + _app_topbar(ctx, d, 1)
             + f'<div class="app-main"><div class="blk-hd"><div class="blk-hd-l">'
             + f'<div class="eyebrow"><i class="mark"></i><span class="lab">{txt(ctx, st_sec, "label", "content.status_section.label")}</span></div>'
             + f'<h2 class="dsp" style="font-size:36px">{txt(ctx, st_sec, "title", "content.status_section.title")}</h2></div>'
             + f'<span class="lab soft">{txt(ctx, st_sec, "line", "content.status_section.line")}</span></div>'
             + f'<div class="st-kpis">{kpis}</div><div class="s-list">{rows}</div></div>')
    w, h = APP_SIZE["status"]
    return inner, w, h


def app_login(ctx, d):
    c = ctx.data.get("content") or {}
    up = shape_of(d)["display_case"] == "uppercase"
    size = size_for(c.get("headline"), [(18, 76), (32, 62), (52, 50), (999, 42)], up)
    cards = [x for x in (c.get("cards") or []) if isinstance(x, dict)][:3] or [{}, {}, {}]
    steps = ""
    for i, k in enumerate(cards, 1):
        idx_cls = "n" if i == 1 else "n muted"
        steps += (f'<div class="lg-step"><span class="{idx_cls}">{i:02d}</span>'
                  f'<b>{txt(ctx, k, "title", f"content.cards[{i}].title")}</b>'
                  f'<span class="d">{txt(ctx, k, "line", f"content.cards[{i}].line")}</span></div>')
    cta2 = f'<span class="lnk">{esc(c["cta2"])}<i>→</i></span>' if c.get("cta2") else ""
    hero = ctx.image(d, 0)
    if hero:
        bg_html = f'<div class="lg-bg"><img src="{esc(hero)}" alt=""><div class="lg-scrim"></div></div>'
    else:
        bg_html = f'<div style="position:absolute;right:72px;top:84px;bottom:84px;width:560px">{panel(ctx, d, 0, 2)}</div>'
    g0 = grammar_of(d)[0]
    g_svg = f'<div class="hw-g">{g0["svg"]}</div>' if g0 and g0["svg"] else ""
    hw = c.get("hw_status") or {}
    hud_html = (f'<div class="lg-hud"><span class="lg-spec lab">{txt(ctx, c, "sensor_spec", "content.sensor_spec")}</span>'
                f'<div class="hw-card"><div><span class="lab soft">{txt(ctx, c, "device_badge", "content.device_badge")}</span>'
                f'<div style="font-weight:600;margin-top:3px">{txt(ctx, hw, "title", "content.hw_status.title")}</div>'
                f'<span class="lab soft" style="font-size:11px">{txt(ctx, hw, "sub", "content.hw_status.sub")}</span></div>{g_svg}</div></div>')
    inner = (bg_html
             + f'<div class="lg-wm"><div class="wm">{wordmark(ctx, d, is_dark(colors_of(d)["ground"]), 26)}</div></div>'
             + f'<div class="lg-l"><div class="eyebrow"><i class="mark"></i><span class="lab">{txt(ctx, c, "eyebrow", "content.eyebrow")}</span></div>'
             + f'<h1 class="dsp" style="font-size:{size}px">{txt(ctx, c, "headline", "content.headline", br=True)}</h1>'
             + f'<p class="sub">{txt(ctx, c, "sub", "content.sub")}</p>'
             + f'<div class="lg-steps">{steps}</div>'
             + f'<div class="acts"><span class="btn">{txt(ctx, c, "cta", "content.cta")}</span>{cta2}</div></div>'
             + hud_html)
    w, h = APP_SIZE["login"]
    return inner, w, h


def app_mobile(ctx, d):
    c = ctx.data.get("content") or {}
    s = c.get("section") or {}
    items = [x for x in (c.get("bounties") or []) if isinstance(x, dict)][:3] or [{}, {}, {}]
    stats = [x for x in (c.get("stats") or []) if isinstance(x, dict)] or [{}]
    bal = txt(ctx, stats[0], "value", "content.stats[1].value")
    badge = txt(ctx, c, "device_badge", "content.device_badge")
    cards = ""
    for i, b in enumerate(items, 1):
        feat = " feat" if i == 1 else ""
        idx_cls = "n" if i == 1 else "n muted"
        if i == 1:
            cam = txt(ctx, b, "cam_tag", f"content.bounties[{i}].cam_tag")
            shot = _mini_thumb(ctx, d, slot=1, level=0, framed=True, cam_tag=cam, cls="m-hero-shot")
            btn = f'<span class="btn sm" style="width:100%">{txt(ctx, b, "action", f"content.bounties[{i}].action")}</span>'
            cards += (f'<div class="m-card feat">{shot}<div class="m-row"><div>'
                      f'<span class="{idx_cls}">{i:02d}</span> <span class="lab soft">{txt(ctx, b, "meta", f"content.bounties[{i}].meta")}</span>'
                      f'<h3 class="m-title">{txt(ctx, b, "title", f"content.bounties[{i}].title")}</h3></div>'
                      f'<b class="dsp num m-pay">{txt(ctx, b, "payout", f"content.bounties[{i}].payout")}</b></div>{btn}</div>')
        else:
            mini = _mini_thumb(ctx, d, slot=i, level=1, framed=False, cls="m-mini")
            cards += (f'<div class="m-card"><div class="m-row">{mini}<div style="flex:1;min-width:0">'
                      f'<span class="{idx_cls}">{i:02d}</span> <span class="lab soft">{txt(ctx, b, "meta", f"content.bounties[{i}].meta")}</span>'
                      f'<h3 class="m-title">{txt(ctx, b, "title", f"content.bounties[{i}].title")}</h3></div>'
                      f'<b class="dsp num m-pay">{txt(ctx, b, "payout", f"content.bounties[{i}].payout")}</b></div></div>')
    dock = ""
    for i, label_html in enumerate(_nav_labels(ctx, c)):
        on = " on" if i == 0 else ""
        mark = '<i class="mark"></i>' if i == 0 else ""
        dock += f'<span class="m-tab lab{on}">{mark}{label_html}</span>'
    inner = (_ambient_band(ctx, d, cls="m-amb")
             + f'<div class="m-top"><div class="wm" style="font-size:18px">{wordmark(ctx, d, is_dark(colors_of(d)["ground"]), 22)}</div>'
             + f'<span class="lab num">{bal}</span></div>'
             + f'<div class="m-main"><div class="m-hd"><h2 class="dsp" style="font-size:25px">{txt(ctx, s, "title", "content.section.title")}</h2>'
             + f'<span class="lab soft">{badge}</span></div>{cards}</div>'
             + f'<div class="m-dock">{dock}</div>')
    w, h = APP_SIZE["mobile"]
    return inner, w, h


APPLICATIONS = [("bounties", app_bounties), ("status", app_status), ("login", app_login), ("mobile", app_mobile)]
APP_KEYS = [k for k, _ in APPLICATIONS]


def overview_apps(ctx):
    """总览页每个方向并排放哪几件：桌面任务大厅 + 状态与数据管线 + 手机端适配同高并排。"""
    apps = ctx.apps()
    return [a for a in ("bounties", "status", "mobile", "login") if a in apps][:3]


def render_app(ctx, d, name, scope=True):
    fn = dict(APPLICATIONS)[name]
    inner, w, h = fn(ctx, d)
    return frame(ctx, d, inner, w, h, scope=scope)


# ───────────────────────── 页面外壳 ─────────────────────────

def shell(ctx, title, body, extra_css="", head=""):
    return ("<!doctype html>\n<html lang=\"" + ("zh-CN" if ctx.lang == "zh" else "en") + "\">\n<head>\n<meta charset=\"utf-8\">\n"
            "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n"
            f"<title>{esc(title)}</title>\n{head}"
            f"<style>{CHROME_CSS}{SKIN_CSS}{extra_css}</style>\n</head>\n"
            f"<body class=\"chrome\" data-fontwarn=\"{esc(ctx.t('fontwarn'))}\">\n<div class=\"c-wrap\">\n"
            f"{body}\n</div>\n<script>{FIT_JS}{FONT_JS}</script>\n</body>\n</html>\n")


def topbar(ctx, kind, links=""):
    p = ctx.data
    left = " · ".join(esc(x) for x in (p.get("project"), kind, p.get("date")) if x)
    return f'<div class="c-top"><span>{left}</span><span>{links}</span></div>'


def font_links(dirs):
    fams = []
    for d in dirs:
        for w in fonts_of(d)["webfonts"]:
            if w not in fams:
                fams.append(w)
    if not fams:
        return ""
    url = esc(webfont_url(fams))
    names = json.dumps([str(f).split(":")[0].replace("+", " ") for f in fams]).replace("<", "\\u003c")
    # media=print 再切回 all：字体的样式表不挡页面渲染，连不上时页面照样出来，由 FONT_JS 提醒。
    return ('<link rel="preconnect" href="https://fonts.googleapis.com">\n'
            '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n'
            f'<link rel="stylesheet" href="{url}" media="print" onload="this.media=\'all\'">\n'
            f'<noscript><link rel="stylesheet" href="{url}"></noscript>\n'
            f'<script>window.__webfonts={names};</script>\n')


def slider_rows(ctx, mark=None, ref=None, notes=None):
    """单方向或洞察页的滑杆：mark 是黑点，ref 是灰色带。"""
    rows = ""
    for i, (l, r) in enumerate(ctx.axes):
        tr = ""
        rv = ctx.slider(ref, i) if ref is not None else None
        if rv:
            a, b = rv
            tr += (f'<i class="ref" style="left:{a * 100:.1f}%;width:{(b - a) * 100:.1f}%"></i>' if b - a > 0.001
                   else f'<i class="ref p" style="left:{a * 100:.1f}%"></i>')
        mv = ctx.slider(mark, i) if mark is not None else None
        if mv:
            a, b = mv
            tr += (f'<i class="sp" style="left:{a * 100:.1f}%;width:{(b - a) * 100:.1f}%"></i>' if b - a > 0.001
                   else f'<i class="pt" style="left:{a * 100:.1f}%"></i>')
        nt = ""
        if isinstance(notes, dict):
            nt = notes.get(ctx.axis_keys[i]) or ""
        elif isinstance(notes, list) and i < len(notes):
            nt = notes[i] or ""
        rows += (f'<div class="sl"><span class="l">{esc(l)}</span><span class="tr">{tr}</span>'
                 f'<span class="r">{esc(r)}</span><span class="nt">{esc(nt)}</span></div>')
    return rows


def slider_multi(ctx, dirs, ref=None):
    """总览页的对照：每条轴一行，每个方向一条泳道。"""
    n = max(1, len(dirs))
    lane, pad = 24, 6
    hgt = pad * 2 + lane * n
    rows = ""
    for i, (l, r) in enumerate(ctx.axes):
        tr = ""
        rv = ctx.slider(ref, i) if ref is not None else None
        if rv:
            a, b = rv
            wd = max((b - a) * 100, 1.2)
            tr += f'<i class="ref" style="left:{max(0, a * 100 - (0.6 if b - a < 0.001 else 0)):.1f}%;width:{wd:.1f}%"></i>'
        for j, d in enumerate(dirs):
            y = pad + lane * j + lane / 2
            tr += f'<i class="ln" style="top:{y:.0f}px"></i>'
            mv = ctx.slider(d.get("sliders"), i)
            if mv:
                tr += f'<i class="kp" style="left:{(mv[0] + mv[1]) / 2 * 100:.1f}%;top:{y:.0f}px">{esc(str(d.get("key", ""))[:2])}</i>'
        rows += (f'<div class="sl multi"><span class="l">{esc(l)}</span><span class="tr" style="height:{hgt}px">{tr}</span>'
                 f'<span class="r">{esc(r)}</span><span class="nt"></span></div>')
    return rows


def verdict(ctx, r):
    return ctx.t("v_aaa") if r >= 7 else ctx.t("v_aa") if r >= 4.5 else ctx.t("v_large") if r >= 3 else ctx.t("v_fail")


def contrast_rows(ctx, d):
    """返回 [(组合的键, 前景, 背景, 比值, 要求的键, 是否硬要求)]。键在 STR 里查名字。"""
    c = colors_of(d)
    s = shape_of(d)
    rows = [
        ("p_ink_ground", c["ink"], c["ground"], "must", True),
        ("p_ink_alt", c["ink"], c["ground_alt"], "must", True),
        ("p_soft_ground", c["ink_soft"], c["ground"], "must", True),
        ("p_soft_alt", c["ink_soft"], c["ground_alt"], "advice", False),
        ("p_acc_ground", c["accent"], c["ground"], "as_text", False),
    ]
    if s["button"] == "accent":
        rows.append(("p_on_acc", on_accent(c), c["accent"], "must", True))
    return [(n, fg, bg, contrast(fg, bg), need, hard) for n, fg, bg, need, hard in rows]


def contrast_table(ctx, d):
    body = ""
    for key, fg, bg, r, need, hard in contrast_rows(ctx, d):
        bad = hard and r < 4.5
        if bad:
            ctx.note(f"方向 {d.get('key')}：「{STR['zh'][key]}」的对比度只有 {r:.2f}（{fg} 对 {bg}），要求至少 4.5。回到色板改。")
        name, need = ctx.t(key), ctx.t(need)
        body += (f'<tr><td>{esc(name)}</td>'
                 f'<td><i class="c-dot" style="background:{fg}"></i><code>{fg}</code> / <i class="c-dot" style="background:{bg}"></i><code>{bg}</code></td>'
                 f'<td class="n">{r:.2f}</td><td>{esc(need)}</td><td class="{"bad" if bad else ""}">{esc(verdict(ctx, r))}</td></tr>')
    c = colors_of(d)
    extra = f'<p class="c-note">{esc(ctx.t("acc_graphic_only"))}</p>' if contrast(c["accent"], c["ground"]) < 4.5 else ""
    return (f'<div class="c-scroll"><table class="c-t"><tr><th>{esc(ctx.t("pair"))}</th><th></th><th>{esc(ctx.t("ratio"))}</th>'
            f'<th>{esc(ctx.t("need"))}</th><th>{esc(ctx.t("verdict"))}</th></tr>{body}</table></div>{extra}')


def swatches(ctx, d):
    c = colors_of(d)
    names = d.get("names") or {}
    cells = ""
    n = 0
    for r in ROLES:
        n += 1
        nm = names.get(r) or names.get(r.replace("_", "-")) or ""
        cells += (f'<div class="s"><div class="c" style="background:{c[r]}"></div><div class="t">'
                  f'<b>{esc(nm or ctx.t("role")[r])}</b><code>{c[r]}</code>'
                  f'<span>{esc(ctx.t("role")[r])} · {esc(ctx.t("role_use")[r])}</span></div></div>')
    for e in d.get("extra_colors") or []:
        if isinstance(e, dict) and e.get("hex"):
            n += 1
            hx = "#" + str(e["hex"]).lstrip("#").lower()
            cells += (f'<div class="s"><div class="c" style="background:{hx}"></div><div class="t">'
                      f'<b>{esc(e.get("name") or "")}</b><code>{hx}</code>'
                      f'<span>{esc(ctx.t("role")["extra"])}{(" · " + esc(e.get("role"))) if e.get("role") else ""}</span></div></div>')
    note = f'<p class="c-note">{esc(ctx.t("n_colors").format(n=n))}</p>'
    if n > 9:
        ctx.note(f"方向 {d.get('key')}：色板有 {n} 个颜色，上限 9 个，砍掉几个。")
        note += f'<p class="c-warn">{esc(ctx.t("too_many"))}</p>'
    return f'<div class="sw">{cells}</div>{note}'


def strip(d):
    c = colors_of(d)
    return ('<div class="strip">' + "".join(f'<i class="{"a" if r == "accent" else ""}" style="background:{c[r]}"></i>'
                                              for r in ("ground", "ground_alt", "hairline", "ink_soft", "ink", "accent")) + "</div>")


def scope_cls(d, scope=True):
    return (f"d-{slug(d.get('key', 'x'))} " if scope else "") + skin_classes(d)


def type_specimen(ctx, d, scope=True):
    c = ctx.data.get("content") or {}
    f = fonts_of(d)
    head = c.get("headline") or c.get("wordmark") or ctx.data.get("project") or "Aa"
    sub = c.get("sub") or (c.get("section") or {}).get("line") or ""
    label = c.get("eyebrow") or (c.get("section") or {}).get("label") or "Label"
    nums = " · ".join(str(s.get("value")) for s in (c.get("stats") or []) if isinstance(s, dict) and s.get("value") is not None) or "0123456789"
    rows = (f'<div class="row"><span class="lab soft">{esc(ctx.t("t_display"))}</span><div class="dsp spec-d">{esc(head)}</div></div>'
            f'<div class="row"><span class="lab soft">{esc(ctx.t("t_text"))}</span><p style="font-size:20px;max-width:34em">{esc(sub)}</p></div>'
            f'<div class="row"><span class="lab soft">{esc(ctx.t("t_label"))}</span><span class="lab">{esc(label)}</span></div>'
            f'<div class="row"><span class="lab soft">{esc(ctx.t("t_numbers"))}</span><span class="num spec-n">{esc(nums)} &nbsp; 0123456789</span></div>')
    fam = lambda s: esc(s.split(",")[0].strip().strip("'\""))
    meta = f'<p class="c-note">{fam(f["display"])}' + (f' / {fam(f["text"])}' if f["text"] != f["display"] else "") + f' + {fam(f["mono"])}'
    if f["why"]:
        meta += f' — {esc(ctx.t("why"))}：{esc(f["why"])}'
    meta += "</p>"
    if f["substitute"]:
        meta += f'<p class="c-warn">{esc(ctx.t("substitute"))}</p>'
    return f'<div class="sk live {scope_cls(d, scope)}">{rows}</div>{meta}'


def grammar_cells(ctx, d, scope=True):
    g = grammar_of(d)
    cells = ""
    for i, lv in enumerate(ctx.t("levels")):
        it = g[i]
        if it and it["svg"]:
            box = f'<div class="panel"><div class="gfx">{it["svg"]}</div></div>'
            cap = " · ".join(esc(x) for x in (it["name"], it["note"]) if x)
        else:
            box = f'<div class="ph">{esc(ctx.t("not_drawn"))}</div>'
            cap = esc(ctx.t("placeholder_cell"))
        cells += (f'<div class="cell"><div class="c-k">{esc(lv)}</div>'
                  f'<div class="sk live flat {scope_cls(d, scope)}"><div class="gcell">{box}</div></div>'
                  f'<div class="c-note" style="margin:0">{cap}</div></div>')
    return f'<div class="gram">{cells}</div>'


def device_demo(ctx, d, scope=True):
    dev = device_of(d)
    c = ctx.data.get("content") or {}
    st = next((s for s in (c.get("stats") or []) if isinstance(s, dict) and s.get("value") is not None), {"value": "1", "label": ""})
    a = panel(ctx, d, 1, 1)
    b = (f'<div class="shot dev-{dev}"><div class="panel"><div class="in"><b class="dsp" style="font-size:72px">{esc(st.get("value"))}</b>'
         f'<span class="lab">{esc(st.get("label") or "")}</span></div></div></div>')
    return (f'<div class="c-k" style="margin-top:26px">{esc(ctx.t("device"))} · {esc(ctx.t("dev")[dev])}</div>'
            f'<div class="sk live {scope_cls(d, scope)}"><div class="demo"><div class="a">{a}</div><div class="b">{b}</div></div></div>'
            f'<p class="c-note">{esc(ctx.t("device_demo"))}</p>')


def images_block(ctx, d, scope=True):
    out = f'<p class="c-lead" style="font-size:15px"><b>{esc(ctx.t("family"))}</b>：{esc(d.get("image_family") or "—")}</p>'
    imgs = [ctx.image(d, i) for i in range(len(d.get("images") or []))]
    imgs = [(i, u) for i, u in enumerate(imgs) if u]
    if imgs:
        cells = ""
        for i, u in imgs[:6]:
            it = (d.get("images") or [])[i]
            cap = it.get("caption") if isinstance(it, dict) else ""
            cells += f'<div><img src="{esc(u)}" alt="" style="width:100%;aspect-ratio:3/2;object-fit:cover;display:block;background:#fff"><div class="c-note">{esc(cap or "")}</div></div>'
        out += f'<div class="c-g3" style="margin-top:16px">{cells}</div>'
    else:
        out += (f'<div class="sk live flat {scope_cls(d, scope)}" style="margin-top:16px;max-width:520px"><div class="gcell">'
                f'<div class="ph">{esc(ctx.t("no_image"))}</div></div></div>')
    rc = d.get("image_recipe") or {}
    if rc:
        rows = "".join(f'<tr><th>{esc(ctx.t("rk").get(k, k))}</th><td>{esc(v)}</td></tr>' for k, v in rc.items())
        out += f'<div class="c-k" style="margin-top:22px">{esc(ctx.t("recipe"))}</div><div class="c-scroll" style="max-width:900px"><table class="c-t">{rows}</table></div>'
    return out


def rules_block(ctx, d):
    r = d.get("rules") or {}
    use, avoid = r.get("use") or [], r.get("avoid") or []
    li = lambda xs: "".join(f"<li>{esc(x)}</li>" for x in xs)
    a = f'<ul>{li(use)}</ul>' if use else f'<p class="c-note">{esc(ctx.t("no_rules"))}</p>'
    b = f'<ul>{li(avoid)}</ul>' if avoid else f'<p class="c-note">{esc(ctx.t("no_rules"))}</p>'
    return (f'<div class="rules2"><div class="c-card"><div class="c-k">{esc(ctx.t("use"))}</div>{a}</div>'
            f'<div class="c-card"><div class="c-k">{esc(ctx.t("avoid"))}</div>{b}</div></div>')


def words_block(ctx, d):
    circles = (ctx.data.get("insights") or {}).get("circles") or []
    hits = d.get("hits") or {}
    hit_keys = {str(k).lower(): v for k, v in (hits.items() if isinstance(hits, dict) else ((h, "") for h in hits))}
    chips, notes = "", ""
    for c in circles:
        for w in (c.get("words") or []):
            on = str(w).lower() in hit_keys
            chips += f'<span class="c-chip{" on" if on else ""}">{esc(w)}</span>'
            if on and hit_keys[str(w).lower()]:
                notes += f'<li><b>{esc(w)}</b>：{esc(hit_keys[str(w).lower()])}</li>'
    if not chips:
        return ""
    notes_html = ('<ul class="c-note" style="padding-left:1.2em">' + notes + "</ul>") if notes else ""
    return (f'<section class="c-sec"><h2>{esc(ctx.t("sec_words"))}<small>{esc(ctx.t("words_note"))}</small></h2>'
            f'<div>{chips}</div>{notes_html}</section>')


def lead_text(ctx, d):
    lead = d.get("lead")
    circles = (ctx.data.get("insights") or {}).get("circles") or []
    if isinstance(lead, int) and 1 <= lead <= len(circles):
        return str(circles[lead - 1].get("claim") or lead)
    return str(lead) if lead not in (None, "") else "—"


# ───────────────────────── 三种页面 ─────────────────────────

def page_insights(ctx):
    ins = ctx.data.get("insights") or {}
    pos = ins.get("positioning")
    if isinstance(pos, dict):
        pos_html = f'<p class="c-big">{esc(pos.get("line") or "")}</p><p>{esc(pos.get("note") or "")}</p>'
    else:
        pos_html = f'<p class="c-big">{esc(pos or "—")}</p>'
    li = lambda xs: "".join(f"<li>{esc(x)}</li>" for x in (xs or []))
    cues = ""
    for c in ins.get("cues") or []:
        if isinstance(c, dict):
            cues += f'<p class="c-cue"><b>{esc(c.get("word") or "")}</b>{esc(c.get("line") or "")}</p>'
        else:
            cues += f'<p class="c-cue"><b>{esc(c)}</b></p>'
    cells = (f'<div class="c-card"><div class="c-k">1 · {esc(ctx.t("positioning"))}</div>{pos_html}</div>'
             f'<div class="c-card"><div class="c-k">2 · {esc(ctx.t("values"))}</div><ul>{li(ins.get("values"))}</ul></div>'
             f'<div class="c-card"><div class="c-k">3 · {esc(ctx.t("cues"))}</div>{cues}</div>'
             f'<div class="c-card"><div class="c-k">4 · {esc(ctx.t("metaphor"))}</div><ul>{li(ins.get("metaphor"))}</ul></div>')
    circ = ""
    for i, c in enumerate((ins.get("circles") or [])[:3]):
        words = "".join(f'<span class="c-chip">{esc(w)}</span>' for w in (c.get("words") or []))
        nm = ctx.t("circle_names")[i] if i < 3 else ""
        circ += (f'<div class="circ c{i + 1}"><div class="hold"><div class="o">{esc(c.get("claim") or "")}</div></div>'
                 f'<div class="c-k" style="margin:0">{esc(nm)}</div><div class="w">{words}</div></div>')
    if not ins:
        ctx.note("数据里没有 insights 一节，洞察页是空的。字段写法见 board.py fields。")
    links = f'<a href="index.html">{esc(ctx.t("gate2"))} →</a>' if os.path.exists(os.path.join(ctx.out, "index.html")) else ""
    body = (topbar(ctx, ctx.t("gate1"), links)
            + f'<h1 class="c-h1">{esc(ctx.data.get("project") or "")}</h1>'
            + (f'<p class="c-lead">{esc(ctx.data["tagline"])}</p>' if ctx.data.get("tagline") else "")
            + f'<p class="c-ask">{esc(ctx.t("gate1_ask"))}</p>'
            + f'<section class="c-sec"><h2>01 · {esc(ctx.t("positioning"))} / {esc(ctx.t("values"))} / {esc(ctx.t("cues"))} / {esc(ctx.t("metaphor"))}</h2><div class="c-g4">{cells}</div></section>'
            + f'<section class="c-sec"><h2>02 · {esc(ctx.t("character"))}</h2>{slider_rows(ctx, mark=ins.get("sliders"), notes=ins.get("slider_notes"))}</section>'
            + f'<section class="c-sec"><h2>03 · {esc(ctx.t("circles"))}</h2><div class="circles">{circ}</div></section>')
    return shell(ctx, f'{ctx.data.get("project", "")} · {ctx.t("gate1")}', body)


def page_overview(ctx, dirs):
    ins = ctx.data.get("insights") or {}
    picks = overview_apps(ctx)
    ratios = [APP_SIZE[a][0] / APP_SIZE[a][1] for a in picks]
    cols = "260px " + " ".join(f"{r:.3f}fr" for r in ratios)
    ov_max = round(260 + 20 * len(picks) + 440 * sum(ratios))      # 样机最高 440px，件数少时不撑满整行
    rows = ""
    for d in dirs:
        k = slug(d.get("key", "x"))
        base = f'<span class="c-tag">{esc(ctx.t("baseline"))}</span>' if d.get("baseline") else ""
        rows += (f'<a class="ov-row" href="dir-{k}.html"><div class="ov-meta"><div class="ov-key">{esc(d.get("key", ""))}{base}</div>'
                 f'<h3>{esc(d.get("name") or "")}</h3><p>{esc(d.get("idea") or "")}</p>{strip(d)}'
                 f'<span class="ov-open">{esc(ctx.t("open"))}</span></div>'
                 + "".join(f'<div>{render_app(ctx, d, a)}</div>' for a in picks) + "</a>")
    # 对照表
    def row(label, fn):
        return f'<tr><th>{esc(label)}</th>' + "".join(f"<td>{fn(d)}</td>" for d in dirs) + "</tr>"
    fam = lambda s: s.split(",")[0].strip().strip("'\"")
    def fonts_cell(d):
        f = fonts_of(d)
        a = fam(f["display"])
        b = fam(f["text"])
        return esc(a + ("" if a == b else " / " + b) + " + " + fam(f["mono"])) + (f' <span class="c-tag">{esc(ctx.t("substitute").split("：")[0].split(":")[0])}</span>' if f["substitute"] else "")
    def tone(d):
        c = colors_of(d)
        return esc(ctx.t("dark") if luminance(c["ground"]) < 0.25 else ctx.t("light"))
    def acc(d):
        c = colors_of(d)
        nm = (d.get("names") or {}).get("accent") or ""
        return f'<i class="c-dot" style="background:{c["accent"]}"></i>{esc(nm)} <code>{c["accent"]}</code>'
    def con(d):
        c = colors_of(d)
        r = contrast(c["ink"], c["ground"])
        return f'{r:.1f} · {esc(verdict(ctx, r))}'
    dev = lambda d: esc(ctx.t("dev")[device_of(d)])
    head = "<tr><th></th>" + "".join(
        f'<th>{esc(d.get("key", ""))} · {esc(d.get("name") or "")}{(" · " + esc(ctx.t("baseline"))) if d.get("baseline") else ""}</th>' for d in dirs) + "</tr>"
    table = (f'<div class="c-scroll"><table class="c-t" style="min-width:{200 * len(dirs) + 120}px">{head}'
             + row(ctx.t("r_idea"), lambda d: esc(d.get("idea") or "—"))
             + row(ctx.t("r_for"), lambda d: esc(d.get("for") or "—"))
             + row(ctx.t("r_lead"), lambda d: esc(lead_text(ctx, d)))
             + row(ctx.t("r_tone"), tone) + row(ctx.t("r_accent"), acc) + row(ctx.t("r_fonts"), fonts_cell)
             + row(ctx.t("r_device"), dev)
             + row(ctx.t("r_family"), lambda d: esc(d.get("image_family") or "—"))
             + row(ctx.t("r_contrast"), con) + "</table></div>")
    links = f'<a href="insights.html">← {esc(ctx.t("gate1"))}</a>' if os.path.exists(os.path.join(ctx.out, "insights.html")) else ""
    body = (topbar(ctx, ctx.t("gate2"), links)
            + f'<h1 class="c-h1">{esc(ctx.data.get("project") or "")} · {len(dirs)} {esc(ctx.t("direction"))}</h1>'
            + (f'<p class="c-lead">{esc(ctx.data["tagline"])}</p>' if ctx.data.get("tagline") else "")
            + f'<p class="c-ask">{esc(ctx.t("gate2_ask"))}</p>'
            + f'<section class="c-sec"><h2>01 · {" / ".join(esc(ctx.t("app")[a].split(" · ")[0]) for a in picks)}</h2><div class="ov" style="--ov-cols:{cols};max-width:{ov_max}px">{rows}</div></section>'
            + f'<section class="c-sec"><h2>02 · {esc(ctx.t("compare"))}</h2>{table}</section>'
            + f'<section class="c-sec"><h2>03 · {esc(ctx.t("sliders_cmp"))}<small>{esc(ctx.t("sliders_cmp_note"))}</small></h2>{slider_multi(ctx, dirs, ref=ins.get("sliders"))}</section>')
    css = "".join(scope_css(d) for d in dirs)
    return shell(ctx, f'{ctx.data.get("project", "")} · {ctx.t("gate2")}', body, extra_css=css, head=font_links(dirs))


def page_direction(ctx, d, prev, nxt):
    ins = ctx.data.get("insights") or {}
    k = slug(d.get("key", "x"))
    links = f'<a href="index.html">{esc(ctx.t("back"))}</a>'
    if prev:
        links += f'<a rel="prev" href="dir-{slug(prev.get("key", "x"))}.html">← {esc(prev.get("key", ""))} {esc(prev.get("name") or "")}</a>'
    if nxt:
        links += f'<a rel="next" href="dir-{slug(nxt.get("key", "x"))}.html">{esc(nxt.get("key", ""))} {esc(nxt.get("name") or "")} →</a>'
    base = f'<span class="c-tag">{esc(ctx.t("baseline"))}</span>' if d.get("baseline") else ""
    meta = " · ".join(x for x in (
        (esc(ctx.t("r_for")) + "：" + esc(d["for"])) if d.get("for") else "",
        esc(ctx.t("r_lead")) + "：" + esc(lead_text(ctx, d))) if x)
    one = lambda a: f'<p class="cap">{esc(ctx.t("app")[a])}</p>{render_app(ctx, d, a)}'
    wide = [a for a in ctx.apps() if a in ("bounties", "status")]
    pair = [a for a in ctx.apps() if a in ("login", "mobile")]
    apps = '<div class="apps">' + "".join(f'<div class="cap1">{one(a)}</div>' for a in wide)
    if len(pair) == 2:
        apps += '<div class="two cap1">' + "".join(f"<div>{one(a)}</div>" for a in ("login", "mobile")) + "</div>"
    elif pair:
        apps += f'<div class="cap1" style="max-width:{1440 if pair[0] == "login" else 430}px">{one(pair[0])}</div>'
    apps += "</div>"
    body = (topbar(ctx, f'{ctx.t("direction")} {d.get("key", "")}', links)
            + f'<h1 class="c-h1">{esc(d.get("key", ""))} · {esc(d.get("name") or "")}{base}</h1>'
            + f'<p class="c-lead">{esc(d.get("idea") or "")}</p><p class="c-note">{meta}</p>'
            + f'<section class="c-sec"><h2>01 · {esc(ctx.t("sec_apps"))}</h2>{apps}</section>'
            + f'<section class="c-sec"><h2>02 · {esc(ctx.t("sec_palette"))}</h2>{swatches(ctx, d)}<div style="margin-top:18px;max-width:1100px">{contrast_table(ctx, d)}</div></section>'
            + f'<section class="c-sec"><h2>03 · {esc(ctx.t("sec_type"))}</h2>{type_specimen(ctx, d)}</section>'
            + f'<section class="c-sec"><h2>04 · {esc(ctx.t("sec_grammar"))}</h2>{grammar_cells(ctx, d)}{device_demo(ctx, d)}</section>'
            + f'<section class="c-sec"><h2>05 · {esc(ctx.t("sec_images"))}</h2>{images_block(ctx, d)}</section>'
            + f'<section class="c-sec"><h2>06 · {esc(ctx.t("sec_rules"))}</h2>{rules_block(ctx, d)}</section>'
            + f'<section class="c-sec"><h2>07 · {esc(ctx.t("sec_character"))}<small>{esc(ctx.t("ref_note"))}</small></h2>{slider_rows(ctx, mark=d.get("sliders"), ref=ins.get("sliders"))}</section>'
            + words_block(ctx, d))
    return shell(ctx, f'{ctx.data.get("project", "")} · {d.get("key", "")} {d.get("name", "")}', body,
                 extra_css=scope_css(d), head=font_links([d]))


def page_spec(ctx, d, tokens):
    """定稿页：直接引用同目录的 tokens.css，页面里不再写方向的色值。"""
    tk = lambda n: tokens.get(n, "")
    names = d.get("names") or {}
    s = shape_of(d)
    # 颜色表
    crow = ""
    for r in ROLES:
        var = "--" + r.replace("_", "-")
        crow += (f'<tr><td><i class="c-dot" style="background:var({var})"></i><code>{var}</code></td><td class="n">{esc(tk(var))}</td>'
                 f'<td>{esc(names.get(r) or names.get(r.replace("_", "-")) or "")}</td><td>{esc(ctx.t("role")[r])} · {esc(ctx.t("role_use")[r])}</td></tr>')
    for n, v in tokens.items():
        if n == "--on-accent" or n.startswith("--x-"):
            crow += f'<tr><td><i class="c-dot" style="background:var({n})"></i><code>{n}</code></td><td class="n">{esc(v)}</td><td></td><td>{esc(ctx.t("p_on_acc") if n == "--on-accent" else ctx.t("role")["extra"])}</td></tr>'
    ctable = (f'<div class="c-scroll"><table class="c-t"><tr><th>{esc(ctx.t("tk_token"))}</th><th>{esc(ctx.t("tk_value"))}</th><th>{esc(ctx.t("tk_name"))}</th><th>{esc(ctx.t("tk_use"))}</th></tr>{crow}</table></div>'
              f'<p class="c-note">{esc(ctx.t("inverted"))}</p>')
    # 字号阶梯
    c = ctx.data.get("content") or {}
    head = c.get("headline") or ctx.data.get("project") or "Aa"
    sub = c.get("sub") or head
    lab = c.get("eyebrow") or "Label"
    scale = [("--text-xl", "dsp", head), ("--text-lg", "dsp", (c.get("section") or {}).get("title") or head), ("--text-md", "", sub),
             ("--text-base", "", sub), ("--text-sm", "", sub), ("--text-xs", "lab", lab)]
    trow = ""
    for var, cls, sample in scale:
        if var not in tokens:
            continue
        style = f"font-size:var({var});line-height:1.25"
        if cls == "dsp":
            style += ";font-family:var(--font-display);font-weight:var(--weight-display);letter-spacing:var(--tracking-tight);text-transform:var(--case-display);line-height:var(--leading-tight)"
        elif cls == "lab":
            style += ";font-family:var(--font-mono);letter-spacing:var(--tracking-wide);text-transform:uppercase"
        trow += f'<div class="r"><code>{var}<br>{esc(tk(var))}</code><div style="{style}">{esc(sample)}</div></div>'
    fam = lambda v: esc(v.split(",")[0].strip().strip("'\""))
    f = fonts_of(d)
    fnote = f'<p class="c-note">--font-display: {fam(tk("--font-display"))} · --font-text: {fam(tk("--font-text"))} · --font-mono: {fam(tk("--font-mono"))}'
    if f["webfonts"]:
        fnote += f' — {esc(ctx.t("font_src"))}：Google Fonts。{esc(ctx.t("self_host"))}'
    fnote += "</p>" + (f'<p class="c-warn">{esc(ctx.t("substitute"))}</p>' if f["substitute"] else "")
    # 间距与线
    srow = "".join(f'<div class="r"><code>{n}<br>{esc(v)}</code><div><i class="tk-bar" style="width:var({n})"></i></div></div>'
                   for n, v in tokens.items() if re.fullmatch(r"--space-\d+", n))
    lrow = "".join(f'<tr><td><code>{n}</code></td><td class="n">{esc(tokens[n])}</td></tr>'
                   for n in ("--hair", "--rule", "--radius", "--measure", "--page-max", "--page-pad", "--ease-out", "--dur-fast") if n in tokens)
    # 组件与状态
    st = ctx.t("st")
    kit = ctx.t("kit")
    cta = c.get("cta") or "Action"
    cta2 = c.get("cta2") or "Secondary"
    states = ["", "is-hover", "is-focus", "is-disabled"]
    v = "" if s["button"] == "solid" else f"v-{s['button']}"
    kh = '<div class="kit-row head"><span></span>' + "".join(f'<span class="kit-k">{esc(x)}</span>' for x in st) + "</div>"
    b1 = f'<div class="kit-row"><span class="kit-k">{esc(kit["btn1"])}</span>' + "".join(f'<span><span class="k-btn {v} {x}">{esc(cta)}</span></span>' for x in states) + "</div>"
    b2 = f'<div class="kit-row"><span class="kit-k">{esc(kit["btn2"])}</span>' + "".join(f'<span><span class="k-btn sec {x}">{esc(cta2)}</span></span>' for x in states) + "</div>"
    inp = f'<div class="kit-row"><span class="kit-k">{esc(kit["input"])}</span>' + "".join(f'<span><span class="k-in {x}" style="display:block">{esc(lab)}</span></span>' for x in states) + "</div>"
    tag = f'<div class="kit-row"><span class="kit-k">{esc(kit["tag"])}</span><span><span class="k-tag">{esc(st[0])}</span></span><span><span class="k-tag on">{esc(st[1])}</span></span><span><span class="k-tag is-focus" style="outline:var(--rule) solid var(--accent);outline-offset:3px">{esc(st[2])}</span></span><span><span class="k-tag is-disabled">{esc(st[3])}</span></span></div>'
    lnk = f'<div class="kit-row"><span class="kit-k">{esc(kit["link"])}</span>' + "".join(f'<span><span class="k-link {x}">{esc(cta2)}</span></span>' for x in states) + "</div>"
    cards = [x for x in (c.get("cards") or []) if isinstance(x, dict)][:3] or [{"title": "Title", "line": "One line."}] * 3
    stats = [x for x in (c.get("stats") or []) if isinstance(x, dict)][:4]
    trs = "".join(f'<tr><td>{esc(x.get("label") or "")}</td><td class="num">{esc(x.get("value") or "")}</td></tr>' for x in stats) or '<tr><td>—</td><td class="num">0</td></tr>'
    tbl = (f'<div class="kit-row wide"><span class="kit-k">{esc(kit["table"])}</span><table class="k-table"><tr><th>{esc(lab)}</th><th class="num">#</th></tr>{trs}</table></div>')
    crd = (f'<div class="kit-row wide"><span class="kit-k">{esc(kit["card"])}</span><div class="k-cards">'
           + "".join(f'<div class="k-card v-{s["card"]}"><h3>{esc(x.get("title") or "")}</h3><p>{esc(x.get("line") or "")}</p></div>' for x in cards) + "</div></div>")
    kit_html = f'<div class="c-scroll"><div class="kit labels-{s["labels"]}" style="min-width:900px">{kh}{b1}{b2}{inp}{tag}{lnk}{tbl}{crd}</div></div><p class="c-note">{esc(ctx.t("kit_note"))}</p>'
    usage = "".join(f"<li>{esc(x)}</li>" for x in ctx.t("usage"))
    shown = [a for a in ("bounties", "status") if a in ctx.apps()] or ctx.apps()[:1]
    sample = ""
    for a in shown:
        narrow = ' style="max-width:430px"' if a == "mobile" else ""
        sample += f'<div class="cap1"{narrow}>{render_app(ctx, d, a, scope=False)}</div>'
    snippet = esc('<link rel="stylesheet" href="tokens.css">\n\n.hero h1 { font: var(--weight-display) var(--text-xl)/var(--leading-tight) var(--font-display); color: var(--ink); }\n.card   { border-top: var(--rule) solid var(--ink); padding-top: var(--space-2); }\n.cover  { background: var(--ground); color: var(--ink); }   /* 加 data-surface="inverted" 即深浅对调 */')
    body = (topbar(ctx, ctx.t("gate3"))
            + f'<h1 class="c-h1">{esc(ctx.data.get("project") or "")} · {esc(d.get("key", ""))} {esc(d.get("name") or "")}</h1>'
            + f'<p class="c-lead">{esc(d.get("idea") or "")}</p><p class="c-ask">{esc(ctx.t("gate3_ask"))}</p>'
            + f'<section class="c-sec"><h2>01 · {esc(ctx.t("sec_tokens"))} · {esc(ctx.t("tk_color"))}</h2>{ctable}<div style="margin-top:18px;max-width:1100px">{contrast_table(ctx, d)}</div></section>'
            + f'<section class="c-sec"><h2>02 · {esc(ctx.t("sec_tokens"))} · {esc(ctx.t("tk_type"))}</h2><div class="tk-live">{trow}</div>{fnote}</section>'
            + f'<section class="c-sec"><h2>03 · {esc(ctx.t("sec_tokens"))} · {esc(ctx.t("tk_space"))} / {esc(ctx.t("tk_lines"))}</h2><div class="c-g2"><div class="tk-live">{srow}</div><div class="c-scroll"><table class="c-t" style="min-width:0">{lrow}</table></div></div></section>'
            + f'<section class="c-sec"><h2>04 · {esc(ctx.t("sec_rules"))}</h2>{rules_block(ctx, d)}</section>'
            + f'<section class="c-sec"><h2>05 · {esc(ctx.t("sec_visual"))} · {esc(ctx.t("sec_grammar"))}</h2>{grammar_cells(ctx, d, scope=False)}{device_demo(ctx, d, scope=False)}</section>'
            + f'<section class="c-sec"><h2>06 · {esc(ctx.t("sec_visual"))} · {esc(ctx.t("sec_images"))}</h2>{images_block(ctx, d, scope=False)}</section>'
            + f'<section class="c-sec"><h2>07 · {esc(ctx.t("sec_kit"))}</h2>{kit_html}</section>'
            + f'<section class="c-sec"><h2>08 · {esc(ctx.t("sec_sample"))}</h2><div class="apps">{sample}</div></section>'
            + f'<section class="c-sec"><h2>09 · {esc(ctx.t("sec_usage"))}</h2><div class="c-g2"><div class="c-card"><ul>{usage}</ul></div><pre class="c-pre">{snippet}</pre></div></section>')
    head = font_links([d]) + '<link rel="stylesheet" href="tokens.css">\n'
    return shell(ctx, f'{ctx.data.get("project", "")} · {ctx.t("gate3")}', body, extra_css=KIT_CSS, head=head)


# ───────────────────────── 入口 ─────────────────────────

def load(path):
    with open(path, encoding="utf-8") as fh:
        data = strip_notes(json.load(fh))
    if not isinstance(data, dict):
        raise SystemExit("方向数据的最外层应当是一个 JSON 对象（字段清单：board.py fields）。")
    return data


def directions(data):
    dirs = [d for d in (data.get("directions") or []) if isinstance(d, dict)]
    keys = [slug(d.get("key", "")) for d in dirs]
    if any(not d.get("key") for d in dirs):
        raise SystemExit("每个方向都要有 key（例如 A、B、C）。")
    dup = {k for k in keys if keys.count(k) > 1}
    if dup:
        raise SystemExit("方向的 key 重复了：" + "、".join(sorted(dup)))
    for d in dirs:
        for k in ("colors", "names", "fonts", "shape", "image_recipe", "rules", "tokens"):
            if d.get(k) is not None and not isinstance(d[k], dict):
                raise SystemExit(f"方向 {d.get('key')}：{k} 应当是一个对象（花括号）。写法见 board.py fields。")
        for k in ("extra_colors", "grammar", "images"):
            if d.get(k) is not None and not isinstance(d[k], list):
                raise SystemExit(f"方向 {d.get('key')}：{k} 应当是一个列表（方括号）。写法见 board.py fields。")
        try:
            colors_of(d)
            dir_tokens(d)
        except ValueError as e:
            raise SystemExit(f"方向 {d.get('key')}：{e}")
    return dirs


def check_data(ctx, dirs=()):
    """写错的键和不在可选值里的取值只提醒、不报错：它们会被悄悄忽略，板上看不出来。"""
    def unknown(where, obj, known):
        if isinstance(obj, dict):
            bad = [str(k) for k in obj if k not in known]
            if bad:
                ctx.note(f"{where}有不认识的字段：{'、'.join(bad)}（已忽略）。字段清单：board.py fields")
    unknown("最外层", ctx.data, KNOWN["top"])
    unknown("insights 里", ctx.data.get("insights"), KNOWN["insights"])
    unknown("content 里", ctx.data.get("content"), KNOWN["content"])
    for d in dirs:
        k = d.get("key")
        unknown(f"方向 {k} ", d, KNOWN["direction"])
        unknown(f"方向 {k} 的 colors 里", {str(x).replace("-", "_"): 1 for x in (d.get("colors") or {})}, KNOWN["colors"])
        unknown(f"方向 {k} 的 fonts 里", d.get("fonts"), KNOWN["fonts"])
        unknown(f"方向 {k} 的 shape 里", d.get("shape"), KNOWN["shape"])
        sh = d.get("shape") or {}
        for name, allowed in ENUMS.items():
            val = d.get("device") if name == "device" else sh.get(name.split(".")[1])
            if val is not None and val not in allowed:
                ctx.note(f"方向 {k}：{name} 写的是「{val}」，不在可选值里（{' | '.join(allowed)}），按 {allowed[0]} 画了。")
        for name in ("radius", "rule"):
            v = sh.get(name)
            if v is not None and px_num(v) is None:
                ctx.note(f"方向 {k}：shape.{name} 写的是「{v}」，要写像素数（例如 6），现在按默认值画了。")


def fields_text():
    e = lambda k: " | ".join(ENUMS[k]) + f"（默认 {ENUMS[k][0]}）"
    return f"""方向数据的字段。以下划线开头的键是注释，脚本会忽略。
写错的键和不在可选值里的取值不报错，按默认值画，并在脚本末尾的「注意」里列出来。

最外层
  project、tagline、date      页眉用，可以不填
  chrome_lang                 评审外壳的语言：zh（默认）| en
  applications                要比哪几件产品界面，不写就是全部：{" | ".join(APP_KEYS)}
  insights                    洞察页用（board.py insights）
  content                     所有方向共用的产品文案与列表数据
  directions                  三到五个方向

insights
  positioning                 一句话，或 {{line, note}}
  values[]、metaphor[]        各几条
  cues[]                      {{word, line}}，三个
  sliders                     五条轴各一个 0 到 1 的数；写 [起, 止] 是允许变化的一段
  slider_notes                每条轴一句说明
  axes                        要换轴时写 [[左, 右], …]，sliders 的键随之变成「左_右」的小写
  circles[]                   {{claim, words[4]}}，由大到小三个

content
  wordmark                    品牌名的文字
  logo                        logo 文件的路径（相对数据文件），原样放进样机，不改色；
                              或 {{on_light: 路径, on_dark: 路径, scale: 1}}。
                              只写路径时当作浅底用的版本；某一面没有可用的版本，就改用 wordmark 的文字
  nav[]、device_badge          顶部三栏标签文字与配对设备状态标签
  sensor_spec、hw_status{{title, sub}}   登录页光学参数条与眼镜硬件连接浮卡
  eyebrow、headline、sub、cta、cta2、cards[]{{title, line}}   登录与三步引导页
  section{{label, title, line}}   任务大厅区块标题与说明
  bounties[]{{title, meta, fill, cam_tag, steps[], payout, unit, action}}   任务列表（cam_tag 与 steps[] 展示于首条推荐任务）
  status_section{{label, title, line}}、stats[]{{value, label, detail}}   状态页标题与三项核心指标卡
  submissions[]{{kind, slot, title, meta, gate, badge, payout}}   采集验片流水（kind: live | ready | retry；slot 对应 images 下标）

directions[]
  key、name、idea、for         标识、名字、一句话、为谁
  baseline                    true 表示基线方向（把现状补成体系）
  lead                        哪个圆领头：1 | 2 | 3，或直接写主张
  sliders                     写法同 insights.sliders
  hits                        {{评判词: 一句说明}}
  colors                      {"、".join(ROLES)}，各一个十六进制色值
  names                       {{角色: 颜色的名字}}
  extra_colors[]              {{name, hex, role}}；全板不超过九个颜色
  fonts.display、text、mono    font-family 的值，字体名用单引号
  fonts.webfonts[]            Google Fonts 的 family 参数，例如 Inter:wght@400;600
  fonts.why                   选它的理由
  fonts.substitute            true 表示这是替代字体，板上会标出来
  shape.radius、shape.rule     圆角、规则线的粗细，数字，单位 px（默认 0 和 2）
  shape.button                {e("shape.button")}
  shape.labels                {e("shape.labels")}
  shape.card                  {e("shape.card")}
  shape.display_weight        标题字重（默认 500）
  shape.display_tracking      标题字距（默认 -0.02em）
  shape.display_case          {e("shape.display_case")}
  device                      取景装置：{e("device")}
  grammar[]                   {{label, name, note, svg}}；label：primitive | module | layer
                              svg 里的颜色写变量：var(--ink)、var(--ink-soft)、var(--accent)、var(--ground)、var(--ground-alt)、var(--hairline)
  images[]                    {{src, caption}}；第 0 张为 16:9 全幅主视觉与顶栏氛围底图，第 1~5 张为 3:2 任务实拍缩略图
  image_family                图的家族，一句话
  image_recipe                {{subject, material, background, color_lock, format, negative, tool, cost}}
  rules                       {{use[], avoid[]}}
  tokens                      {{变量名: 值}}，定稿时覆盖或追加 tokens.css 里的变量
"""


def write(path, text):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(text)
    print("写出", path)


def main():
    ap = argparse.ArgumentParser(description="从方向数据出洞察页、风格板、定稿页。",
                                 epilog="数据的全部字段和可选值：board.py fields。")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("fields", help="列出数据的全部字段和可选值")
    for name, hlp in (("insights", "门一：洞察、滑杆、三个圆"), ("boards", "门二：总览加每个方向一页"), ("lock", "门三：tokens.css 加定稿页")):
        p = sub.add_parser(name, help=hlp)
        p.add_argument("data", help="方向数据 JSON")
        p.add_argument("-o", "--out", required=True, help="输出目录")
        if name == "lock":
            p.add_argument("--key", required=True, help="选定的方向的 key")
            p.add_argument("--force", action="store_true", help="tokens.css 已存在时也从方向数据重新生成")
    a = ap.parse_args()
    if a.cmd == "fields":
        print(fields_text(), end="")
        return
    data = load(a.data)
    ctx = Ctx(data, a.data, a.out)

    if a.cmd == "insights":
        check_data(ctx)
        write(os.path.join(a.out, "insights.html"), page_insights(ctx))

    elif a.cmd == "boards":
        dirs = directions(data)
        if not dirs:
            raise SystemExit("数据里没有 directions。")
        if not 3 <= len(dirs) <= 5:
            ctx.note(f"方向有 {len(dirs)} 个；通常出三到五个，彼此至少在两条轴上拉开。")
        if not any(d.get("baseline") for d in dirs):
            ctx.note("没有标 baseline 的方向。留一个「把现状补成体系」的基线，用户才有东西可比。")
        check_data(ctx, dirs)
        ctx.apps()
        write(os.path.join(a.out, "index.html"), page_overview(ctx, dirs))
        for i, d in enumerate(dirs):
            write(os.path.join(a.out, f"dir-{slug(d['key'])}.html"),
                  page_direction(ctx, d, dirs[i - 1] if i > 0 else None, dirs[i + 1] if i + 1 < len(dirs) else None))

    elif a.cmd == "lock":
        dirs = directions(data)
        d = next((x for x in dirs if str(x.get("key")) == a.key or slug(x.get("key")) == slug(a.key)), None)
        if d is None:
            raise SystemExit(f"找不到 key 为 {a.key} 的方向。现有：" + "、".join(str(x.get("key")) for x in dirs))
        check_data(ctx, [d])
        ctx.apps()
        tpath = os.path.join(a.out, "tokens.css")
        if os.path.exists(tpath) and not a.force:
            print(ctx.t("kept"))
        else:
            write(tpath, tokens_css(data, d))
        with open(tpath, encoding="utf-8") as fh:
            tokens = parse_tokens(fh.read())
        write(os.path.join(a.out, "spec.html"), page_spec(ctx, d, tokens))

    if ctx.missing:
        ctx.note("没填的内容（板上画了虚线占位）：" + "、".join(ctx.missing))
    if ctx.warn:
        print("\n注意：")
        for w in ctx.warn:
            print("  -", w)


if __name__ == "__main__":
    try:
        main()
    except BrokenPipeError:
        sys.exit(0)
