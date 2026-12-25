"""把答题卡 PDF 的 300 DPI 渲染图与样张扫描图放到同一像素坐标系，用同一套函数测量并比较。

用法: python3 tools/compare_sample.py <样张.jpg> <渲染图.png> <公开输出目录> <含样张的输出目录>
"""
import sys

import cv2
import numpy as np

sample_path, render_path, out, private = sys.argv[1:5]
S = 1263 / 420  # 样张 px/mm，横向整幅为 420 mm
Y0 = 9.5        # 样张中纸张上沿所在的像素行；下沿约 903，间距 893.5 px = 297 mm
DPM = 300 / 25.4

sample = cv2.imread(sample_path)
render = cv2.imread(render_path)
H, W = sample.shape[:2]
k = S / DPM
blur = cv2.GaussianBlur(render, (0, 0), 0.35 / k)
warped = cv2.warpAffine(blur, np.float64([[k, 0, (k - 1) / 2], [0, k, Y0 + (k - 1) / 2]]), (W, H), flags=cv2.INTER_LINEAR, borderValue=(255, 255, 255))


def ink(im):
    return 255 - im.max(axis=2).astype(float)


A, B = ink(sample), ink(warped)


def centroid(a):
    a = np.clip(a - a.min() - 5, 0, None)
    return (a * np.arange(len(a))).sum() / a.sum()


def hline(g, x0, x1, y, r=3):
    return (y - r + centroid(np.median(g[y - r:y + r + 1, x0:x1], axis=1)) + .5 - Y0) / S


def vline(g, y0, y1, x, r=3):
    return (x - r + centroid(np.median(g[y0:y1, x - r:x + r + 1], axis=0)) + .5) / S


def bbox(g, x0, y0, x1, y1, t):
    m = g[y0:y1, x0:x1] > t
    ys, xs = np.flatnonzero(m.any(1)), np.flatnonzero(m.any(0))
    return (x0 + xs[0]) / S, (y0 + ys[0] - Y0) / S, (x0 + xs[-1] + 1) / S, (y0 + ys[-1] + 1 - Y0) / S


rows = []


def add(name, f):
    a, b = f(A), f(B)
    rows.append((name, a, b, b - a))


def add_box(name, win, t=70, parts=("中心x", "中心y", "宽", "高")):
    p, q = bbox(A, *win, t), bbox(B, *win, t)
    get = {"左": lambda r: r[0], "上": lambda r: r[1], "中心x": lambda r: (r[0] + r[2]) / 2, "中心y": lambda r: (r[1] + r[3]) / 2, "宽": lambda r: r[2] - r[0], "高": lambda r: r[3] - r[1]}
    for s in parts:
        rows.append((f"{name} {s}", get[s](p), get[s](q), get[s](q) - get[s](p)))


for n, w in {"定位块 左上": (12, 36, 44, 58), "定位块 右上": (1218, 36, 1251, 58), "定位块 左下": (12, 842, 33, 876), "定位块 右下": (1228, 842, 1251, 876)}.items():
    add_box(n, w, 128)
for n, a in {"左栏框 左线x": (300, 455, 44), "左栏框 右线x": (320, 455, 589), "右栏框 左线x": (170, 230, 678), "右栏框 右线x": (80, 230, 1219), "准考证号框 左线x": (175, 240, 368), "准考证号框 右线x": (75, 240, 562)}.items():
    add(n, lambda g, a=a: vline(g, *a))
for n, a in {"准考证号框 上线y": (375, 550, 69), "准考证号 标题行下线y": (375, 560, 84), "准考证号 手写行下线y": (375, 560, 99), "准考证号框 下线y": (375, 550, 246), "单选题框 上线y": (60, 480, 279), "单选题框 下线y": (80, 580, 461),
             "31题框 上线y": (60, 430, 491), "31题打分条 下线y": (300, 430, 505), "32题框 上线y": (70, 560, 687), "32题打分条 下线y": (80, 500, 701), "32题框 下线y": (60, 220, 840), "续答框 上线y": (700, 1200, 69),
             "33题框 上线y": (700, 860, 234), "33题打分条 下线y": (700, 870, 249), "34题框 上线y": (700, 930, 478), "34题打分条 下线y": (700, 730, 493), "34题框 下线y": (700, 1200, 744)}.items():
    add(n, lambda g, a=a: hline(g, *a))
add_box("二维码", (70, 116, 150, 195), 120)
add_box("成绩查询行", (170, 22, 440, 42), 60, ("中心x", "中心y", "高"))
add_box("考试标题（取“一”之前的字）", (220, 66, 280, 90), 70, ("中心y", "高"))
add_box("姓名（取“姓”字）", (148, 120, 166, 141), 70, ("左", "中心y"))
add_box("班级", (148, 148, 178, 168), 70, ("左", "中心y", "宽"))
add_box("考号", (148, 175, 179, 195), 70, ("左", "中心y"))
add_box("“准考证号”", (440, 71, 492, 83), 60)
add_box("“单选题”", (46, 260, 92, 277), 70)
add_box("“解答题”", (46, 471, 92, 488), 70)
for r in (0, 1, 2, 3, 5, 9):
    y = 109 + r * 14.44
    add_box(f"考号第8列 [{r}]", (541, int(y - 7), 561, int(y + 7)), 45, ("中心x", "中心y", "宽"))
for n, (x, y) in {"第1题A": (81.5, 294), "第2题A": (81.5, 309), "第4题A": (81.5, 339), "第5题A": (81.5, 354), "第6题D": (245.5, 294), "第12题D": (351.5, 309), "第16题A": (399, 294), "第20题D": (457, 354), "第26题A": (81.5, 384), "第30题A": (81.5, 445), "第30题D": (139, 445)}.items():
    add_box(n + " 选项框", (round(x - 9), round(y - 7), round(x + 9), round(y + 7)), 70)
for n, w in {"题号1": (55, 288, 73, 301), "题号26": (50, 378, 73, 391), "题号11": (262, 288, 282, 301), "题号21": (474, 288, 494, 301)}.items():
    add_box(n, w, 60, ("中心x", "中心y"))
for n, w in {"31题 左侧小块": (25, 489, 42, 508), "31题 右侧小块": (593, 489, 611, 508), "32题 左侧小块": (25, 685, 42, 703), "33题 左侧小块": (659, 234, 676, 251), "33题 右侧小块": (1222, 234, 1240, 251), "34题 左侧小块": (659, 478, 676, 496)}.items():
    add_box(n, w, 110)
for q, y, xs in (("31", 498, ((354, 8), (379, 7), (404, 6), (429, 5))), ("32", 694, ((305, 10), (354, 8), (479, 3))), ("33", 242, ((913, 11), (938, 10), (1183, 0))), ("34", 486, ((962, 9), (1109, 3)))):
    for x, v in xs:
        add_box(f"{q}题打分条“{v}”", (x - 9, y - 5, x + 10, y + 7), 90, ("中心x", "中心y"))
add("31题打分条 第2条竖线x", lambda g: vline(g, 494, 503, 69))
add("31题打分条 第12条竖线x", lambda g: vline(g, 494, 503, 317))
add("33题打分条 第10条竖线x", lambda g: vline(g, 237, 246, 900))
add_box("“31.（8分）”", (47, 520, 106, 538), 60, ("左", "中心y", "宽"))
add_box("“33.（12分）”", (682, 265, 746, 282), 60, ("左", "中心y", "宽"))
add_box("“第1页 共2页”", (272, 870, 350, 890), 60)
add_box("“第2页 共2页”", (905, 870, 985, 890), 60)

bad = [r for r in rows if not abs(r[3]) <= 1]
with open(f"{out}/对照表.md", "w") as f:
    f.write("| 项目 | 样张测量值 mm | 实际值 mm | 偏差 mm | 是否通过 |\n|---|---:|---:|---:|---|\n")
    for n, a, b, d in rows:
        f.write(f"| {n} | {a:.2f} | {b:.2f} | {d:+.2f} | {'通过' if abs(d) <= 1 else '不通过'} |\n")
dev = np.abs([r[3] for r in rows])
print(f"{len(rows)} 项，最大偏差 {dev.max():.2f} mm，平均 {dev.mean():.2f} mm，不通过 {len(bad)} 项")
for r in sorted(rows, key=lambda r: -abs(r[3]))[:14]:
    print("  %s: 样张 %.2f 实际 %.2f 偏差 %+.2f" % r)


def crop(name, x0, y0, x1, y1):
    a, b, c, d = (round(v * DPM) for v in (x0, y0, x1, y1))
    cv2.imwrite(f"{out}/{name}.png", render[b:d, a:c])


crop("11-准考证号区", 118, 15, 192, 83)
crop("12-客观题区", 10, 82, 201, 154)
crop("13-打分条-31题", 7, 153, 204, 178)
crop("14-打分条-33题", 218, 71, 414, 92)
crop("15-左栏头部", 0, 0, 205, 84)

big = 2
s2 = cv2.resize(sample, None, fx=big, fy=big, interpolation=cv2.INTER_CUBIC)
K = big * S / DPM
r2 = cv2.warpAffine(cv2.GaussianBlur(render, (0, 0), .4 / K), np.float64([[K, 0, 0], [0, K, Y0 * big]]), (W * big, H * big), borderValue=(255, 255, 255))
bar = np.full((H * big, 16, 3), 160, np.uint8)
cv2.imwrite(f"{private}/21-并排-左样张右生成.png", np.hstack([s2, bar, r2]))
sg, rg = (cv2.cvtColor(i, cv2.COLOR_BGR2GRAY) for i in (s2, r2))
over = np.dstack([sg, np.minimum(sg, rg), rg])  # 样张偏红、生成偏蓝、重合为黑
cv2.imwrite(f"{private}/22-叠加-红样张蓝生成.png", over)
cv2.imwrite(f"{private}/23-半透明叠加.png", cv2.addWeighted(s2, .5, r2, .5, 0))
sys.exit(1 if bad else 0)
