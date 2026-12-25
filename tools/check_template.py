"""核对 JSON 坐标模板与 PDF 渲染图：模板里的每个位置都要能在图上找到对应的印刷内容。

用法: python3 tools/check_template.py <坐标模板.json> <300DPI 渲染图.png> [放大图输出目录]
"""
import json
import sys

import cv2

t = json.load(open(sys.argv[1]))
g = cv2.imread(sys.argv[2], cv2.IMREAD_GRAYSCALE)
D = 300 / 25.4
fails = []


def dark(r, inset=0.0):
    x0, y0, x1, y1 = (round(v * D) for v in (r["x"] + inset, r["y"] + inset, r["x"] + r["w"] - inset, r["y"] + r["h"] - inset))
    return float((g[y0:y1, x0:x1] < 128).mean())


def check(ok, what):
    if not ok:
        fails.append(what)


for m in t["locators"]:
    check(dark(m, .15) > .99, f"定位块 {m['id']}")
q = t["qr"]
pad = 3
x0, y0, x1, y1 = (round(v * D) for v in (q["x"] - pad, q["y"] - pad, q["x"] + q["w"] + pad, q["y"] + q["h"] + pad))
text, *_ = cv2.QRCodeDetector().detectAndDecode(g[y0:y1, x0:x1])
check(text == q["payload"], f"二维码读出 {text!r}，应为 {q['payload']!r}")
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
        edge = dark({"x": o["x"] - .1, "y": o["y"] - .1, "w": o["w"] + .2, "h": .2})
        check(edge > .8 and dark(o, .3) < .2, f"第 {item['no']} 题 {o['value']}")
cells = 0
for item in t["subjective"]:
    for m in item["bar"]["markers"]:
        check(dark(m, .15) > .99, f"第 {item['no']} 题侧边小块")
    for c in item["bar"]["cells"]:
        cells += 1
        check((dark(c, .4) > 0) == (c["value"] is not None), f"第 {item['no']} 题打分格 {c['value']}")

if len(sys.argv) > 3:
    for name, box in {"11-准考证号区": (118, 15, 192, 83), "12-客观题区": (10, 82, 201, 154), "13-打分条-31题": (7, 153, 204, 178), "14-打分条-33题": (218, 71, 414, 92), "15-左栏头部": (0, 0, 205, 84)}.items():
        a, b, c, d = (round(v * D) for v in box)
        cv2.imwrite(f"{sys.argv[3]}/{name}.png", g[b:d, a:c])
print(f"二维码 {text}；考号填涂位 {bubbles}，选项框 {options}，打分格 {cells}；不符 {len(fails)} 项")
for f in fails:
    print("  ", f)
sys.exit(1 if fails else 0)
