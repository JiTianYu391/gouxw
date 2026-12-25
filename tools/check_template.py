"""核对 JSON 坐标模板与 PDF 渲染图：模板里的每个位置都要能在图上找到对应的印刷内容。

用法: python3 tools/check_template.py <坐标模板.json> <份号> <正面 300DPI.png> [反面 300DPI.png] [-o 放大图输出目录]
"""
import json
import sys

import cv2

args = sys.argv[1:]
out = args.pop(args.index("-o") + 1) if "-o" in args else None
args = [a for a in args if a != "-o"]
t = json.load(open(args[0]))
copy = int(args[1])
images = [cv2.imread(p, cv2.IMREAD_GRAYSCALE) for p in args[2:]]
g = images[0]
D = 300 / 25.4
fails = []


def dark(r, inset=0.0):
    x0, y0, x1, y1 = (round(v * D) for v in (r["x"] + inset, r["y"] + inset, r["x"] + r["w"] - inset, r["y"] + r["h"] - inset))
    return float((g[y0:y1, x0:x1] < 128).mean())


def upright(x, y, h):
    """x 附近最黑的一列有多少是线；细线会跨在两列像素上，所以门槛放宽到 170"""
    c = round(x * D)
    return max(float((g[round(y * D):round((y + h) * D), i] < 170).mean()) for i in range(c - 2, c + 3))


def check(ok, what):
    if not ok:
        fails.append(what)


check(len(images) == len(t["pages"]), f"页数 {len(images)}，模板为 {len(t['pages'])}")
texts = []
for page, g in zip(t["pages"], images):
    for m in page["locators"]:
        check(dark(m, .15) > .99, f"第 {page['no']} 页定位块 {m['id']}")
    for i, m in enumerate(page["markers"]):
        check(dark(m, .15) > .99, f"第 {page['no']} 页左侧第 {i + 1} 个竖条")
    q = page["qr"]
    pad = q["w"] * .13
    x0, y0, x1, y1 = (round(v * D) for v in (q["x"] - pad, q["y"] - pad, q["x"] + q["w"] + pad, q["y"] + q["h"] + pad))
    text, *_ = cv2.QRCodeDetector().detectAndDecode(g[y0:y1, x0:x1])
    want = f"GX2-{t['cardId']}-{copy:04d}-{page['no']}"
    check(text == want, f"二维码读出 {text!r}，应为 {want!r}")
    texts.append(text)
g = images[0]
bubbles = 0
for d in t["examNo"]["digits"]:
    check(dark(d["write"], .3) == 0, f"考号第 {d['index'] + 1} 位手写格不是空白")
    for o in d["options"]:
        bubbles += 1
        check(.02 < dark(o) < .3, f"考号第 {d['index'] + 1} 位 [{o['value']}] 墨量 {dark(o):.2f}")
options = 0
for item in t["objective"]:
    for o in item["options"]:
        options += 1
        if t["bubble"] == "box":
            edge = dark({"x": o["x"] - .1, "y": o["y"] - .1, "w": o["w"] + .2, "h": .2})
        else:  # 方括号只有左右两竖
            edge = min(upright(x, o["y"], o["h"]) for x in (o["x"], o["x"] + o["w"]))
        check(edge > .8 and dark(o, .3) < .2, f"第 {item['no']} 题 {o['value']}")
if t["absent"]:
    a = t["absent"]
    check(dark({"x": a["x"] - .1, "y": a["y"] - .1, "w": a["w"] + .2, "h": .2}) > .8 and dark(a, .3) == 0, "缺考标记框")
cells = blanks = 0
for item in t["subjective"]:
    g = images[item["page"] - 1]
    if item["cell"]:  # 横线在格子下沿往上 3 mm
        blanks += 1
        c = item["cell"]
        base = c["y"] + c["h"] - 3
        check(dark({"x": c["x"] + 10, "y": base - .1, "w": c["w"] - 13, "h": .2}) > .8, f"第 {item['no']} 题横线")
        check(dark({"x": c["x"] + 10, "y": base - 8, "w": c["w"] - 13, "h": 7.5}) == 0, f"第 {item['no']} 题作答处不是空白")
    if not item["bar"]:
        continue
    for m in item["bar"]["markers"]:
        check(dark(m, .15) > .99, f"第 {item['no']} 题侧边小块")
    for c in item["bar"]["cells"]:
        cells += 1
        check((dark(c, .4) > 0) == (c["value"] is not None), f"第 {item['no']} 题打分格 {c['value']}")

if out and t["bubble"] == "bracket":
    crops = (("42-统考版-准考证号区", 0, (118, 40, 192, 105)), ("43-统考版-选择题区", 0, (10, 104, 201, 236)), ("44-统考版-注意事项和缺考标记", 0, (12, 36, 118, 98)), ("45-统考版-填空和简答", 1, (10, 18, 201, 134)))
elif out:
    crops = (("12-准考证号区", 0, (118, 15, 192, 83)), ("13-客观题区", 0, (10, 82, 201, 154)), ("14-打分条-31题", 0, (7, 153, 204, 178)), ("15-正面页眉", 0, (0, 0, 210, 84)), ("16-反面页脚", 1, (100, 262, 210, 297)), ("17-打分条-33题", 1, (7, 70, 204, 92)))
if out:
    for name, n, box in crops:
        a, b, c, d = (round(v * D) for v in box)
        cv2.imwrite(f"{out}/{name}.png", images[n][b:d, a:c])
print(f"二维码 {'、'.join(texts)}；考号填涂位 {bubbles}，选项框 {options}，打分格 {cells}，填空 {blanks}；不符 {len(fails)} 项")
for f in fails:
    print("  ", f)
sys.exit(1 if fails else 0)
