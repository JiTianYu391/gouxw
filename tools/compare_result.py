"""把结果图上的批改痕迹与月考样张比对。两边的红字按颜色分离，再量外接框。

样张右栏比背面多出的 211.05 mm 已扣除；y 都相对各自所在题框的上沿或下沿，因为两边的框高略有不同。
用法: python3 tools/compare_result.py <样张.jpg> <下载的结果图.jpg> <公开输出目录> <含样张的输出目录>
"""
import sys

import cv2
import numpy as np

sample_path, result_path, out, private = sys.argv[1:5]
S, Y0 = 1263 / 420, 9.5
sample, result = cv2.imread(sample_path), cv2.imread(result_path)
K = 8
RIGHT = 211.05


def ink(im):
    """红色程度"""
    b, g, r = (im[..., i].astype(int) for i in range(3))
    return r - np.maximum(g, b)


A, B = ink(sample), ink(result)


def bbox(mask, x0, y0, x1, y1, scale, dx, dy):
    a, b, c, d = (max(0, round(v)) for v in ((x0 + dx) * scale, y0 * scale + dy, (x1 + dx) * scale, y1 * scale + dy))
    m = mask[b:d, a:c]
    ys, xs = np.flatnonzero(m.any(1)), np.flatnonzero(m.any(0))
    return [(a + xs[0]) / scale - dx, (b + ys[0] - dy) / scale, (a + xs[-1] + 1) / scale - dx, (b + ys[-1] + 1 - dy) / scale]


# 名称、窗口、所在页、样张和结果图里对应框线的 y
items = [
    ("总分 89", (0, 13, 37.5, 41), 0, (0, 0)),
    ("单选题小计 54分", (163, 87.5, 206, 108.5), 0, (89.7, 89.7)),
    ("32 题得分 9分", (168, 224, 206, 243), 0, (225.4, 225.3)),
    ("33 题得分 12分", (163, 73.5, 206, 92), 1, (74.9, 74.75)),
    ("34 题得分 10分", (163, 154.5, 206, 173), 1, (156, 155.95)),
    ("33 题满分勾", (170, 139, 193, 155), 1, (156, 155.95)),
    ("34 题满分勾", (170, 226, 193, 243), 1, (244.2, 244.15)),
    ("31 题半对勾", (170, 214, 195, 224.5), 0, (225.4, 225.3)),
]
print("| 项目 | 样张 中心x、中心y、宽、高 mm | 结果图 mm | 偏差 mm |\n|---|---|---|---|", file=(f := open(f"{out}/对照表-结果图.md", "w")))
for name, w, page, (ya, yb) in items:
    thin = "勾" in name
    p = bbox(A > (40 if thin else 110), *w, S, page * RIGHT, Y0)
    q = bbox(B > (60 if thin else 110), *w, K, page * 210, 0)
    v = [[(r[0] + r[2]) / 2, (r[1] + r[3]) / 2 - y, r[2] - r[0], r[3] - r[1]] for r, y in ((p, ya), (q, yb))]
    fmt = lambda r: "、".join(f"{n:.1f}" for n in r)
    print(f"| {name} | {fmt(v[0])} | {fmt(v[1])} | {'、'.join(f'{b - a:+.1f}' for a, b in zip(*v))} |", file=f)
f.close()
print(open(f.name).read())

W, H = 2 * 210 * 6, 297 * 6
a = cv2.warpAffine(sample, np.float64([[6 / S, 0, 0], [0, 6 / S, -Y0 * 6 / S]]), (W, H), flags=cv2.INTER_CUBIC, borderValue=(255, 255, 255))
b = cv2.resize(result, (W, H), interpolation=cv2.INTER_AREA)
cv2.imwrite(f"{private}/35-结果图对照-上样张下生成.jpg", np.vstack([a, np.full((20, W, 3), 120, np.uint8), b]), [cv2.IMWRITE_JPEG_QUALITY, 86])
