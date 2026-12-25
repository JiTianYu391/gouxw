"""把统考版的 300 DPI 渲染图与统考样张放到同一像素坐标系，用同一套函数测量并比较。

样张是 A3 两栏：左半对应正面，右半对应背面。渲染图用的是与样张相同的题目结构，由 tools/shoot_unified.cjs 在页面上搭出。
用法: python3 tools/compare_unified.py <样张.jpg> <正面.png> <背面.png> <公开输出目录> <含样张的输出目录>
"""
import sys

import cv2
import numpy as np

sample_path, front, back, out, private = sys.argv[1:6]
S, Y0, DPM = 1262 / 420, 5.0, 300 / 25.4  # 样张 px/mm；纸张上沿所在的像素行
RIGHT = 211.05  # 右半页的左边线比左半页多出的距离，mm
sample = cv2.imread(sample_path)
H, W = sample.shape[:2]
k = S / DPM


def warp(path, dx):
    im = cv2.GaussianBlur(cv2.imread(path), (0, 0), .35 / k)
    return cv2.warpAffine(im, np.float64([[k, 0, dx * S + (k - 1) / 2], [0, k, Y0 + (k - 1) / 2]]), (W, H), flags=cv2.INTER_LINEAR, borderValue=(255, 255, 255))


half = round(RIGHT * S) - 1
render = warp(front, 0)
render[:, half:] = warp(back, RIGHT)[:, half:]
A, B = (255 - im.max(axis=2).astype(float) for im in (sample, render))


def centroid(a):
    a = np.clip(a - a.min() - 5, 0, None)
    return (a * np.arange(len(a))).sum() / a.sum()


def hline(g, x0, x1, y, r=4):
    return (y - r + centroid(np.median(g[y - r:y + r + 1, x0:x1], axis=1)) + .5 - Y0) / S


def vline(g, y0, y1, x, r=4):
    return (x - r + centroid(np.median(g[y0:y1, x - r:x + r + 1], axis=0)) + .5) / S


rows = []


def add(name, f, dx=0.):
    a, b = f(A) - dx, f(B) - dx
    rows.append((name, a, b, b - a))


def box(name, win, t=70, parts=("中心x", "中心y", "宽", "高"), dx=0.):
    r = []
    for g in (A, B):
        x0, y0, x1, y1 = win
        m = g[y0:y1, x0:x1] > t
        ys, xs = np.flatnonzero(m.any(1)), np.flatnonzero(m.any(0))
        r.append(((x0 + xs[0]) / S - dx, (y0 + ys[0] - Y0) / S, (x0 + xs[-1] + 1) / S - dx, (y0 + ys[-1] + 1 - Y0) / S))
    get = {"左": lambda q: q[0], "中心x": lambda q: (q[0] + q[2]) / 2, "中心y": lambda q: (q[1] + q[3]) / 2, "宽": lambda q: q[2] - q[0], "高": lambda q: q[3] - q[1]}
    for s in parts:
        a, b = (get[s](q) for q in r)
        rows.append((f"{name} {s}", a, b, b - a))


# 正面
for n, a in {"准考证号框 上线y": (380, 440, 135), "准考证号 标题行下线y": (380, 430, 150), "准考证号 手写行下线y": (380, 430, 165), "准考证号框 下线y": (380, 555, 311), "注意事项框 上线y": (60, 76, 172), "注意事项框 下线y": (60, 330, 258),
             "填涂示例框 上线y": (170, 320, 269), "填涂示例框 下线y": (60, 330, 290)}.items():
    add(n, lambda g, a=a: hline(g, *a))
for n, a in {"准考证号框 左线x": (230, 300, 368), "准考证号框 右线x": (150, 300, 563), "准考证号 第1、2列间竖线x": (170, 300, 392), "注意事项框 左线x": (180, 250, 50), "注意事项框 右线x": (180, 250, 337), "第一大题框 左线x": (375, 425, 45), "第一大题框 右线x": (410, 427, 590)}.items():
    add(n, lambda g, a=a: vline(g, *a))
for n, (y0, y1) in {"一、": (367, 428), "二、": (461, 507), "三、": (539, 585), "四、": (620, 710), "五、": (746, 837)}.items():
    add(f"{n}题框 上线y", lambda g: hline(g, 90, 350, y0))
    add(f"{n}题框 下线y", lambda g: hline(g, 90, 350, y1))
    box(f"{n}标题", (46, y0 - 24, 122, y0 - 6), 40, ("左", "中心y", "高"))
box("第Ⅰ卷", (296, 326, 344, 345), 70)
for i, y in enumerate((161, 310, 459, 607, 756)):
    box(f"左侧竖条 第{i + 1}个", (8, y - 11, 32, y + 11), 110, ("中心x", "中心y", "宽", "高") if i == 0 else ("中心y",))
box("缺考标记框", (290, 272, 313, 287), 70)
box("正确填涂黑块", (147, 272, 170, 287), 110)
box("“注意事项”", (165, 175, 222, 189), 80, ("中心x", "中心y", "宽"))
box("考号第8列 [0]", (542, 168, 560, 182), 45, ("中心x", "中心y"))
box("考号第8列 [9]", (542, 297, 560, 310), 45, ("中心x", "中心y"))
for n, (x, y) in {"第1题A": (77, 382), "第3题B": (96, 411), "第4题C": (203, 382), "第11题A": (339, 397), "第15题A": (426, 411), "第17题A": (77, 491), "第16题D": (135, 476), "第18题A": (183, 476), "第20题D": (346, 476), "第27题B": (96, 568), "第30题A": (288, 553), "第36题D": (135, 634), "第41题A": (182, 634), "第45题C": (221, 695), "第52题A": (358, 649), "第51题B": (377, 634), "第56题A": (77, 761), "第60题E": (155, 821), "第56题G": (194, 761)}.items():
    box(n + " 选项", (x - 9, y - 7, x + 10, y + 7), 45, ("中心x", "中心y"))
# 背面，x 换算到背面自己的坐标
for n, a in {"六、题框 上线y": (700, 1100, 103), "六、题框 下线y": (700, 1100, 236), "七、题框 上线y": (700, 1100, 260), "七、题框 下线y": (700, 890, 393), "八、题框 上线y": (700, 890, 417), "八、题框 下线y": (700, 1100, 838),
             "61题 横线y": (700, 770, 150), "64题 横线y": (700, 770, 204), "66题 横线y": (705, 770, 307), "71题 横线y": (705, 770, 362)}.items():
    add(n, lambda g, a=a: hline(g, *a))
for i, y in enumerate((483, 521, 567, 612, 657, 703, 748)):
    if i:  # 第一条样张印有英文，写字线从第二行起
        add(f"作文 第{i + 1}条横线y", lambda g: hline(g, 720, 1190, y))
add("六、题框 左线x", lambda g: vline(g, 110, 230, 679), RIGHT)
add("六、题框 右线x", lambda g: vline(g, 205, 230, 1219), RIGHT)
box("第Ⅱ卷", (925, 66, 975, 84), 70, dx=RIGHT)
for n, y in (("六、", 103), ("七、", 260), ("八、", 417)):
    box(f"{n}标题", (682, y - 22, 756, y - 3), 40, ("左", "中心y"), RIGHT)
box("题号76.", (688, 426, 708, 441), 70, ("左", "中心y"), RIGHT)

# 有意与样张不同的地方，单独说明，不计入通过与否
INTENDED = {
    "左侧竖条 第1个 中心x": "与定位块一起往里收，避开家用打印机印不到的边缘",
    "六、题框 右线x": "样张右栏比左栏窄 1.3 mm，正反面统一用左栏的宽度",
    "八、题框 下线y": "框高由出卷人设定；正反面的框都到 276.4 mm 为止，与下方定位块隔开",
}
own = [r for r in rows if r[0] in INTENDED]
rows = [r for r in rows if r[0] not in INTENDED]
bad = [r for r in rows if not abs(r[3]) <= 1]
with open(f"{out}/对照表-统考版.md", "w") as f:
    f.write("| 项目 | 样张测量值 mm | 实际值 mm | 偏差 mm | 是否通过 |\n|---|---:|---:|---:|---|\n")
    for n, a, b, d in rows:
        f.write(f"| {n} | {a:.2f} | {b:.2f} | {d:+.2f} | {'通过' if abs(d) <= 1 else '不通过'} |\n")
    for n, a, b, d in own:
        f.write(f"| {n} | {a:.2f} | {b:.2f} | {d:+.2f} | 有意不同：{INTENDED[n]} |\n")
dev = np.abs([r[3] for r in rows])
print(f"{len(rows)} 项，最大偏差 {dev.max():.2f} mm，平均 {dev.mean():.2f} mm，不通过 {len(bad)} 项")
for r in sorted(rows, key=lambda r: -abs(r[3]))[:16]:
    print("  %s: 样张 %.2f 实际 %.2f 偏差 %+.2f" % r)

s2 = cv2.resize(sample, None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC)
r2 = cv2.resize(render, None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC)
cv2.imwrite(f"{private}/32-统考-并排-上样张下生成.png", np.vstack([s2, np.full((16, W * 2, 3), 160, np.uint8), r2]))
sg, rg = (cv2.cvtColor(i, cv2.COLOR_BGR2GRAY) for i in (s2, r2))
cv2.imwrite(f"{private}/33-统考-叠加-红样张蓝生成.png", np.dstack([sg, np.minimum(sg, rg), rg]))
cv2.imwrite(f"{private}/34-统考-半透明叠加.png", cv2.addWeighted(s2, .5, r2, .5, 0))
sys.exit(1 if bad else 0)
