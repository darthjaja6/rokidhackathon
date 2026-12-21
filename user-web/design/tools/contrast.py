#!/usr/bin/env python3
"""contrast.py：量对比度（WCAG 2.x），只用 Python 标准库。

  python3 contrast.py design/spec/tokens.css          读 tokens 里按角色命名的颜色，每个定义了底和字的块各出一张表
  python3 contrast.py design/directions.json          方向数据里的每个方向
  python3 contrast.py design/directions.json --key A  只看一个方向
  python3 contrast.py '#11212d:#f2f5f4' '#a3246a:#f2f5f4'   直接给「前景:背景」

角色名：--ground 底、--ground-alt 次底、--ink 字、--ink-soft 次字、--hairline 细线、--accent 强调。
硬要求（不达标时退出码为 1）：字/底、字/次底、次字/底 都至少 4.5。
其余只提示：次字/次底建议 4.5；强调色当文字用要 4.5，不到就只用在图形和大字上（至少 3）。
细线是装饰，不作要求。直接给颜色对的时候，低于 4.5 也算不达标。
"""
import json
import re
import sys

NAMED = {"white": "#ffffff", "black": "#000000", "transparent": None}


def parse_color(v):
    """返回 (r, g, b, a)，认 #hex、rgb()/rgba()、hsl()/hsla()、white、black。认不出返回 None。"""
    v = str(v).strip().lower()
    v = NAMED.get(v, v)
    if v is None:
        return None
    m = re.fullmatch(r"#([0-9a-f]{3,8})", v)
    if m:
        h = m.group(1)
        if len(h) in (3, 4):
            h = "".join(c * 2 for c in h)
        if len(h) not in (6, 8):
            return None
        r, g, b = (int(h[i:i + 2], 16) for i in (0, 2, 4))
        a = int(h[6:8], 16) / 255 if len(h) == 8 else 1.0
        return (r, g, b, a)
    m = re.fullmatch(r"rgba?\(([^)]+)\)", v)
    if m:
        parts = [p for p in re.split(r"[\s,/]+", m.group(1).strip()) if p]
        if len(parts) < 3:
            return None
        def ch(p):
            return float(p[:-1]) * 2.55 if p.endswith("%") else float(p)
        try:
            r, g, b = (ch(p) for p in parts[:3])
            a = (float(parts[3][:-1]) / 100 if parts[3].endswith("%") else float(parts[3])) if len(parts) > 3 else 1.0
        except ValueError:
            return None
        return (r, g, b, a)
    m = re.fullmatch(r"hsla?\(([^)]+)\)", v)
    if m:
        parts = [p for p in re.split(r"[\s,/]+", m.group(1).strip()) if p]
        if len(parts) < 3:
            return None
        try:
            h = float(re.sub(r"(deg|turn|rad)$", "", parts[0])) % 360
            s = float(parts[1].rstrip("%")) / 100
            l = float(parts[2].rstrip("%")) / 100
            a = (float(parts[3][:-1]) / 100 if parts[3].endswith("%") else float(parts[3])) if len(parts) > 3 else 1.0
        except ValueError:
            return None
        c = (1 - abs(2 * l - 1)) * s
        x = c * (1 - abs((h / 60) % 2 - 1))
        m0 = l - c / 2
        r, g, b = [(c, x, 0), (x, c, 0), (0, c, x), (0, x, c), (x, 0, c), (c, 0, x)][int(h // 60) % 6]
        return ((r + m0) * 255, (g + m0) * 255, (b + m0) * 255, a)
    return None


def over(fg, bg):
    """半透明的前景叠到背景上。"""
    a = fg[3]
    return tuple(fg[i] * a + bg[i] * (1 - a) for i in range(3)) + (1.0,)


def luminance(c):
    def ch(v):
        v = max(0.0, min(255.0, v)) / 255
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    return 0.2126 * ch(c[0]) + 0.7152 * ch(c[1]) + 0.0722 * ch(c[2])


def ratio(fg, bg):
    if bg[3] < 1:
        bg = over(bg, (255, 255, 255, 1.0))
    if fg[3] < 1:
        fg = over(fg, bg)
    a, b = luminance(fg), luminance(bg)
    return (max(a, b) + 0.05) / (min(a, b) + 0.05)


def grade(r):
    return "AAA" if r >= 7 else "AA" if r >= 4.5 else "只够大字与图形" if r >= 3 else "不达标"


def width(s):
    return sum(2 if ord(ch) >= 0x2E80 else 1 for ch in s)


def pad(s, n):
    return s + " " * max(0, n - width(s))


def table(title, rows):
    """rows: [(名字, 前景文字, 背景文字, 比值或 None, 要求, 是否硬要求)]。返回是否有硬要求不达标。"""
    print(title)
    failed = False
    w0 = max([width(r[0]) for r in rows] + [4])
    for name, fg, bg, r, need, hard in rows:
        if r is None:
            if hard:
                failed = True
            print(f"  {'✗' if hard else '·'} {pad(name, w0)}  {fg} / {bg}  认不出色值")
            continue
        bad = hard and r < 4.5
        failed = failed or bad
        mark = "✗" if bad else ("·" if r < 4.5 else "✓")
        print(f"  {mark} {pad(name, w0)}  {r:5.2f}  {pad(grade(r), 14)}  {pad(need, 18)}  {fg} / {bg}")
    return failed


def role_rows(c, accent_btn=False):
    """c: {角色: 色值文字}。按角色出要查的组合。"""
    def r(fg, bg):
        a, b = parse_color(c.get(fg, "")), parse_color(c.get(bg, ""))
        return None if a is None or b is None else ratio(a, b)
    rows = []
    if "ink" in c and "ground" in c:
        rows.append(("字 / 底", c["ink"], c["ground"], r("ink", "ground"), "至少 4.5", True))
    if "ink" in c and "ground_alt" in c:
        rows.append(("字 / 次底", c["ink"], c["ground_alt"], r("ink", "ground_alt"), "至少 4.5", True))
    if "ink_soft" in c and "ground" in c:
        rows.append(("次字 / 底", c["ink_soft"], c["ground"], r("ink_soft", "ground"), "至少 4.5", True))
    if "ink_soft" in c and "ground_alt" in c:
        rows.append(("次字 / 次底", c["ink_soft"], c["ground_alt"], r("ink_soft", "ground_alt"), "建议 4.5", False))
    if "accent" in c and "ground" in c:
        rows.append(("强调 / 底", c["accent"], c["ground"], r("accent", "ground"), "当文字用要 4.5", False))
    if "accent" in c and "ground_alt" in c:
        rows.append(("强调 / 次底", c["accent"], c["ground_alt"], r("accent", "ground_alt"), "当文字用要 4.5", False))
    if "on_accent" in c and "accent" in c:
        rows.append(("强调色上的字", c["on_accent"], c["accent"], r("on_accent", "accent"), "至少 4.5" if accent_btn else "用到才要 4.5", accent_btn))
    elif accent_btn and "accent" in c and "ground" in c and "ink" in c:
        rg, ri = r("ground", "accent"), r("ink", "accent")
        use_g = rg is not None and (ri is None or rg >= ri)
        fg_val, best = (c["ground"], rg) if use_g else (c["ink"], ri)
        rows.append(("强调色上的字", fg_val, c["accent"], best, "至少 4.5", True))
    return rows


def css_blocks(text):
    """从 CSS 里取每个定义了自定义属性的块：[(选择器, {变量: 值})]，并把块内的 var() 引用解开。"""
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    out = []
    for sel, body in re.findall(r"([^{}]+)\{([^{}]*)\}", text):
        props = {n: v.strip() for n, v in re.findall(r"(--[A-Za-z0-9_-]+)\s*:\s*([^;]+);?", body)}
        if props:
            out.append((" ".join(sel.split()), props))
    return out


def resolve(v, scope, depth=0):
    m = re.fullmatch(r"var\(\s*(--[A-Za-z0-9_-]+)\s*(?:,\s*(.+))?\)", v.strip())
    if not m or depth > 8:
        return v
    if m.group(1) in scope:
        return resolve(scope[m.group(1)], scope, depth + 1)
    return resolve(m.group(2), scope, depth + 1) if m.group(2) else v


def from_css(path):
    with open(path, encoding="utf-8") as fh:
        blocks = css_blocks(fh.read())
    if not blocks:
        print(f"{path}：没有找到自定义属性。")
        return True
    root = {}
    for sel, props in blocks:
        if re.search(r":root|html", sel):
            root.update(props)
    failed = False
    shown = 0
    for sel, props in blocks:
        is_root = bool(re.search(r":root|html", sel))
        if not is_root and not ({"--ground", "--ink"} & set(props)):
            continue
        scope = dict(root)
        scope.update(props)
        c = {}
        for role in ("ground", "ground_alt", "ink", "ink_soft", "hairline", "accent", "on_accent"):
            var = "--" + role.replace("_", "-")
            if var in scope:
                c[role] = resolve(scope[var], scope)
        if "ground" not in c or "ink" not in c:
            continue
        failed = table(f"{path} · {sel}", role_rows(c)) or failed
        shown += 1
        print()
    if not shown:
        print(f"{path}：没有找到 --ground 和 --ink。角色名见脚本开头的说明。")
        return True
    return failed


def from_json(path, key=None):
    with open(path, encoding="utf-8") as fh:
        data = json.load(fh)
    dirs = [d for d in (data.get("directions") or []) if isinstance(d, dict)]
    if key:
        dirs = [d for d in dirs if str(d.get("key")) == key]
    if not dirs:
        print(f"{path}：没有找到方向" + (f" {key}" if key else "") + "。")
        return True
    failed = False
    for d in dirs:
        c = {k.replace("-", "_"): v for k, v in (d.get("colors") or {}).items() if not k.startswith("_")}
        accent_btn = (d.get("shape") or {}).get("button") == "accent"
        failed = table(f"{path} · 方向 {d.get('key', '?')} {d.get('name', '')}", role_rows(c, accent_btn=accent_btn)) or failed
        print()
    return failed


def from_pairs(pairs):
    rows = []
    for p in pairs:
        fg, _, bg = p.partition(":")
        a, b = parse_color(fg), parse_color(bg)
        rows.append((p, fg, bg, None if a is None or b is None else ratio(a, b), "至少 4.5", True))
    bad = table("前景:背景", rows)
    return bad or any(r[3] is None for r in rows)


def main(argv):
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__)
        return 0
    key = None
    if "--key" in argv:
        i = argv.index("--key")
        if i + 1 >= len(argv):
            print("--key 后面要跟方向的 key。")
            return 2
        key = argv[i + 1]
        argv = argv[:i] + argv[i + 2:]
    failed = False
    pairs = [a for a in argv if ":" in a and not a.lower().endswith((".css", ".json")) and not re.match(r"^[A-Za-z]:[\\/]", a)]
    files = [a for a in argv if a not in pairs]
    for f in files:
        try:
            failed = (from_json(f, key) if f.lower().endswith(".json") else from_css(f)) or failed
        except FileNotFoundError:
            print(f"找不到文件：{f}")
            return 2
        except json.JSONDecodeError as e:
            print(f"{f} 不是合法的 JSON：{e}")
            return 2
    if pairs:
        failed = from_pairs(pairs) or failed
    print("结论：" + ("有硬要求不达标，回到色板改。" if failed else "硬要求都达标。") + " ✓ 达标　· 只提示　✗ 不达标")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
