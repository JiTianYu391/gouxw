"""用虚构考生模拟同一批答题卡的扫描件和手机照片。

用法: python3 tools/simulate.py <空白卡目录> <坐标模板.json> <输出目录> [第一份的编号] [随机种子] [考试.json]

考试.json 给出标准答案 key 和到场的考生 people（examNo、name、department），不给时用脚本自带的答案和考生。

空白卡目录里是系统导出的多份 PDF 按 300 DPI 转出的 p-01.png、p-02.png…，每份两页，由 tools/check_sheet.sh 生成。
输出: scan/*.jpg、photo/*.jpg（同一份答卷的每一面各一张）、bad/*.jpg（应当提示重拍的照片）、truth.json（标准答案和每份的真值）
"""
import glob
import json
import os
import sys
from multiprocessing import Pool

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

blank_dir, template_path, out = sys.argv[1:4]
first = int(sys.argv[4]) if len(sys.argv) > 4 else 1
seed = int(sys.argv[5]) * 10000 if len(sys.argv) > 5 else 0
EXAM = json.load(open(sys.argv[6])) if len(sys.argv) > 6 else None
blanks = sorted(glob.glob(f"{blank_dir}/p-*.png"))
count = len(blanks) // 2
T = json.load(open(template_path))
D = 300 / 25.4
FONT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../web/public/fonts/gx-song-base.ttf")
BARS = any(q["bar"] for q in T["subjective"])
SURNAME, GIVEN = "赵钱孙李周吴郑王冯陈", "甲乙丙丁戊己庚辛壬癸"
DEPTS = ["管理部", "内核开发部", "自行车动作部", "软件部", "游戏部"]
GAP = next((r.get("lineGap", 15.1) for r in T["spec"]["subjective"] if r.get("kind") == "essay"), 15.1)  # 作文横线间距
TEXT = "先确认需求再动手改代码提交前运行全部测试记录每一步的结果遇到问题及时沟通并写清楚复现方法"
BAD = {"crop": "缺角", "fold": "折角", "defocus": "失焦", "motion": "手抖", "glare": "反光"}
# 每份异常卡只放一种异常，真值为 review 的项目必须进人工复核
ODD = ["blank", "double", "smudge", "two-lines", "no-line", "border", "digit", "outside"] if BARS else ["blank", "double", "smudge", "faint", "digit", "absent", "absent-answered"]
if EXAM:  # stranger 为考号不在名单里
    ODD = ["blank", "double", "faint", "digit", "stranger", "absent"]


def make_key():
    if EXAM:
        return EXAM["key"]
    if BARS:
        return list("DBADCBABDAABBACBDDBBDAABCDCBCB")
    rng = np.random.default_rng(1)
    names = [[o["value"] for o in q["options"]] for q in T["objective"]]
    return ["".join(sorted(rng.choice(n, int(rng.integers(2, len(n))), replace=False))) if q["type"] == "multiple" else str(rng.choice(n)) for q, n in zip(T["objective"], names)]


KEY = make_key()


def pencil(img, r, rng, dark, coverage=1.0):
    """来回涂抹的铅笔痕，边缘不齐、深浅不匀"""
    pad = 12
    x0, y0, x1, y1 = (int(v * D) for v in (r["x"], r["y"], r["x"] + r["w"], r["y"] + r["h"]))
    h, w = y1 - y0 + 2 * pad, x1 - x0 + 2 * pad
    m = np.zeros((h, w), np.uint8)
    rows = max(3, int((y1 - y0) / 4 * coverage))
    for i in range(rows):
        y = pad + (y1 - y0) * (i + .5) / rows
        a = (int(pad + rng.uniform(-5, 4)), int(y + rng.uniform(-3, 3)))
        b = (int(w - pad + rng.uniform(-4, 5)), int(y + rng.uniform(-3, 3)))
        cv2.line(m, a, b, 255, int(rng.integers(5, 8)), cv2.LINE_AA)
    a = cv2.GaussianBlur(m, (3, 3), 0)[..., None] / 255 * (rng.normal(.93, .06, (h, w, 1))).clip(.6, 1)
    roi = img[y0 - pad:y0 - pad + h, x0 - pad:x0 - pad + w]
    roi[:] = roi * (1 - a) + dark * a


def red_line(img, bar, x, rng):
    top, bottom = bar["y"] - rng.uniform(1.5, 6), bar["y"] + bar["h"] + rng.uniform(1.5, 6)
    slant = rng.uniform(-1.1, 1.1)
    mid = bar["y"] + bar["h"] / 2
    color = (int(rng.integers(35, 75)), int(rng.integers(25, 60)), int(rng.integers(185, 225)))
    pts = []
    for y in np.linspace(top, bottom, 12):
        pts.append(((x + slant * (y - mid) / 6 + rng.uniform(-.06, .06)) * D, y * D))
    cv2.polylines(img, [np.array(pts, np.int32)], False, color, int(round(rng.uniform(.38, .6) * D)), cv2.LINE_AA)


def write(img, items):
    im = Image.fromarray(cv2.cvtColor(img, cv2.COLOR_BGR2RGB))
    d = ImageDraw.Draw(im)
    for x, y, text, size, rng in items:
        f = ImageFont.truetype(FONT, int(size * D))
        for ch in text:
            d.text((x * D, (y + rng.uniform(-.3, .3)) * D), ch, font=f, fill=(35, 35, 45), stroke_width=1)
            x += size * (.55 if ord(ch) < 128 else 1.02) + rng.uniform(-.1, .15)
    return cv2.cvtColor(np.array(im), cv2.COLOR_RGB2BGR)


def compose(i):
    """第 i 份的正反两面和真值"""
    rng = np.random.default_rng(seed + 1000 + i)
    pages = [cv2.imread(p) for p in blanks[2 * i:2 * i + 2]]
    front = pages[0]
    odd = ODD[i - (count - len(ODD))] if i and i >= count - len(ODD) else None
    no = f"{int(rng.integers(1, 10000)):04d}" if i else "0826"
    person = EXAM["people"][i] if EXAM else None
    if person:
        no = "9876" if odd == "stranger" else person["examNo"]
    truth = {"copy": first + i, "odd": odd, "exam": no}

    def choose(q, a):
        """八成五答对；答错时单选换一个，多选少选一个或换一个"""
        if rng.random() < .85:
            return a
        others = [o["value"] for o in q["options"] if o["value"] not in a]
        if q["type"] == "single":
            return str(rng.choice(others))
        less = "".join(c for c in a if c != rng.choice(list(a)))
        return less if less and (rng.random() < .5 or not others) else "".join(sorted(less + str(rng.choice(others))))

    chosen = [choose(q, a) for q, a in zip(T["objective"], KEY)]
    scores = [int(rng.integers(0, q["score"] + 1)) for q in T["subjective"]]
    if EXAM:
        pass
    elif i == 0 and BARS:  # 验收用例
        chosen = [("C" if a == "A" else "A") if k + 1 in (12, 24, 30) else a for k, a in enumerate(KEY)]
        scores = [4, 9, 12, 10]
    elif i == 0:  # 统考版：第 3、33 题错，第 16 题漏选，填空、简答和写作部分得分、满分、零分都有
        chosen = list(KEY)
        for k in (2, 32):
            chosen[k] = next(o["value"] for o in T["objective"][k]["options"] if o["value"] != KEY[k])
        chosen[15] = KEY[15][:-1]
        scores = [2, 0, 2, 1, 2, 10, 0, 12]
    truth["objective"], truth["subjective"] = list(chosen), list(scores)
    singles = [k for k, q in enumerate(T["objective"]) if q["type"] == "single" and len(q["options"]) > 2]
    manies = [k for k, q in enumerate(T["objective"]) if q["type"] == "multiple" and len(chosen[k]) < len(q["options"])]
    target = int(rng.choice(manies if odd == "faint" else singles))
    if odd == "absent":
        chosen, scores = [""] * len(chosen), []
        truth["objective"], truth["subjective"] = [], []
    if odd in ("absent", "absent-answered"):
        truth["absent"] = True if odd == "absent" else "review"

    def shade():
        return float(rng.uniform(45, 105))

    for k, q in enumerate(T["objective"]):
        if odd == "blank" and k == target:
            truth["objective"][k] = "review"
            continue
        for o in q["options"]:
            if o["value"] in chosen[k]:
                pencil(front, o, rng, shade())
        if odd in ("double", "smudge", "faint") and k == target:
            other = next(o for o in q["options"] if o["value"] not in chosen[k])
            pencil(front, other, rng, shade() if odd == "double" else 175)
            truth["objective"][k] = "review"
    if odd in ("absent", "absent-answered"):
        pencil(front, T["absent"], rng, shade())
    for k, d in enumerate(T["examNo"]["digits"]):
        if odd == "digit" and k == 2:
            truth["exam"] = "review"
            continue
        pencil(front, d["options"][int(no[k])], rng, shade())
    for k, q in enumerate(T["subjective"]):
        bar = q["bar"]
        if not bar:
            continue
        img = pages[q["page"] - 1]
        cell = next(c for c in bar["cells"] if c["value"] == scores[k])
        x = cell["x"] + cell["w"] / 2 + rng.uniform(-2, 2)
        if k == target % 4 and odd in ("two-lines", "no-line", "border", "outside"):
            truth["subjective"][k] = "review"
            if odd == "no-line":
                continue
            if odd == "border":
                x = cell["x"] + rng.uniform(-.15, .15)
            if odd == "outside":
                x = bar["cells"][3]["x"] + bar["cells"][3]["w"] / 2
            if odd == "two-lines":
                other = next(c for c in bar["cells"] if c["value"] is not None and abs(c["value"] - scores[k]) == 2)
                red_line(img, bar, other["x"] + other["w"] / 2, rng)
        red_line(img, bar, x, rng)
    name, dept = (person["name"], person["department"]) if person else (SURNAME[i % 10] + GIVEN[i % 9] + GIVEN[(i * 3) % 10], DEPTS[i % 5])
    spots = [(63, 38), (63, 47), (63, 56.5)] if BARS else [(28.5, 38.6), (73.5, 38.6), (28.5, 45.3)]
    texts = [[(x, y, v, 4.2, rng) for (x, y), v in zip(spots, (name, dept, no))], []]
    texts[0] += [(d["write"]["x"] + 2.6, d["write"]["y"] + .3, no[k], 4.2, rng) for k, d in enumerate(T["examNo"]["digits"])]

    def words(lo, hi):
        s = int(rng.integers(0, 20))
        return TEXT[s:s + int(rng.integers(lo, hi))]

    for q in T["subjective"] if odd != "absent" else []:
        if q["cell"]:  # 填空写在横线上
            c = q["cell"]
            texts[q["page"] - 1].append((c["x"] + 9, c["y"] + c["h"] - 8, words(3, 8), 4.3, rng))
            continue
        for reg in q["regions"]:
            pitch = GAP if q["kind"] == "essay" else 7.5
            y = reg["y"] + (GAP - .8 if q["kind"] == "essay" else 12)
            for _ in range(int(rng.integers(2, 5))):
                if y < reg["y"] + reg["h"] - 6:
                    texts[reg["page"] - 1].append((reg["x"] + 6, y, words(12, 24), 4.3, rng))
                y += pitch
    return [write(p, t) for p, t in zip(pages, texts)], truth


def save(path, img, q):
    cv2.imwrite(path, img, [cv2.IMWRITE_JPEG_QUALITY, q])


def as_scan(img, rng):
    k = 200 / 300
    img = cv2.resize(img, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
    h, w = img.shape[:2]
    m = cv2.getRotationMatrix2D((w / 2, h / 2), rng.uniform(-3, 3), 1)
    f = cv2.warpAffine(img, m, (w, h), borderValue=(255, 255, 255)).astype(np.float32)
    f = f * rng.uniform(.75, 1.05) + rng.uniform(-8, 25) + rng.normal(0, rng.uniform(2, 9), f.shape)
    return f.clip(0, 255).astype(np.uint8), 85


def desk(w, h, rng):
    """深浅不一的木纹桌面"""
    base = np.array([rng.uniform(40, 110), rng.uniform(60, 130), rng.uniform(80, 160)], np.float32)
    grain = cv2.resize(rng.normal(0, 1, (h // 6, 12)).astype(np.float32), (w, h), interpolation=cv2.INTER_CUBIC)
    return base + grain[..., None] * 14


def as_photo(img, rng, bad=None):
    W, H = 3000, 4000
    ph, pw = img.shape[:2]
    # 纸张轻微弯曲和镜头畸变
    yy, xx = np.mgrid[0:ph, 0:pw].astype(np.float32)
    u, v = (xx - pw / 2) / ph, (yy - ph / 2) / ph
    r2, k1 = u * u + v * v, rng.uniform(-.012, .012)
    curl = rng.uniform(-1, 1) * D
    img = cv2.remap(img, xx + (xx - pw / 2) * k1 * r2, yy + (yy - ph / 2) * k1 * r2 + curl * np.sin(np.pi * xx / pw), cv2.INTER_LINEAR, borderValue=(255, 255, 255))
    # 相机倾斜
    fill = rng.uniform(.84, .93)
    qh = H * fill
    qw = qh * pw / ph
    tilt = lambda: rng.uniform(-.045, .045)
    quad = np.float32([[-qw / 2, -qh / 2], [qw / 2, -qh / 2], [qw / 2, qh / 2], [-qw / 2, qh / 2]])
    tx, ty, a = tilt(), tilt(), np.deg2rad(rng.uniform(-4, 4))
    depth = 1 + quad[:, 0] / qw * 2 * tx + quad[:, 1] / qh * 2 * ty
    quad = quad / depth[:, None] @ np.float32([[np.cos(a), np.sin(a)], [-np.sin(a), np.cos(a)]])
    quad *= min(1, .97 * W / np.ptp(quad[:, 0]), .97 * H / np.ptp(quad[:, 1]))
    quad += np.float32([W / 2, H / 2]) - (quad.max(0) + quad.min(0)) / 2
    if bad == "crop":
        quad += np.float32([W * .05, H * .12])
    m = cv2.getPerspectiveTransform(np.float32([[0, 0], [pw, 0], [pw, ph], [0, ph]]), quad.astype(np.float32))
    page = cv2.warpPerspective(img, m, (W, H), flags=cv2.INTER_AREA).astype(np.float32)
    mask = cv2.warpPerspective(np.full((ph, pw), 255, np.uint8), m, (W, H))[..., None] / 255.
    if bad == "fold":
        c = quad[2]
        tri = np.array([c, c + (quad[1] - c) * .12, c + (quad[3] - c) * .14], np.int32)
        cv2.fillPoly(page, [tri], (215, 215, 212))
    f = page * mask + desk(W, H, rng) * (1 - mask)
    # 灯光：方向性渐变、柔和阴影、边缘较清楚的手影
    y, x = np.mgrid[0:H, 0:W].astype(np.float32)
    ang = rng.uniform(0, 2 * np.pi)
    light = 1 + rng.uniform(.08, .22) * (np.cos(ang) * (x / W - .5) + np.sin(ang) * (y / H - .5)) * 2
    shadow = np.zeros((H // 8, W // 8), np.float32)
    cx, cy = rng.uniform(.1, .9) * W / 8, rng.uniform(.3, 1) * H / 8
    cv2.ellipse(shadow, (int(cx), int(cy)), (int(rng.uniform(60, 130)), int(rng.uniform(90, 200))), float(rng.uniform(0, 180)), 0, 360, 1, -1)
    shadow = cv2.resize(cv2.GaussianBlur(shadow, (0, 0), float(rng.uniform(2, 14))), (W, H))
    light *= 1 - rng.uniform(.2, .45) * shadow
    f *= light[..., None] * rng.uniform(.72, .88)
    f *= np.float32([rng.uniform(.86, 1.02), 1, rng.uniform(.98, 1.08)])
    if bad == "glare":
        q = quad.mean(0) + np.float32([rng.uniform(-.28, -.1) * qw, rng.uniform(-.2, .05) * qh])
        g = np.zeros((H, W), np.float32)
        k = rng.uniform(.5, 1.1)
        cv2.ellipse(g, (int(q[0]), int(q[1])), (int(330 * k), int(230 * k)), 20, 0, 360, 1, -1)
        f += cv2.GaussianBlur(g, (0, 0), 60 * k)[..., None] * 330
    if bad == "defocus":
        f = cv2.GaussianBlur(f, (0, 0), 7)
    elif bad == "motion":
        ker = np.zeros((31, 31), np.float32)
        cv2.line(ker, (0, 11), (30, 19), 1, 1)
        f = cv2.filter2D(f, -1, ker / ker.sum())
    else:
        f = cv2.GaussianBlur(f, (0, 0), float(rng.uniform(.6, 1.5)))
    f += rng.normal(0, rng.uniform(2, 6), f.shape)
    return f.clip(0, 255).astype(np.uint8), 88


def job(i):
    cv2.setNumThreads(1)
    pages, truth = compose(i)
    for k, img in enumerate(pages):
        name = f"{truth['copy']:04d}-{k + 1}.jpg"
        save(f"{out}/scan/{name}", *as_scan(img, np.random.default_rng(seed + 2000 + 2 * i + k)))
        save(f"{out}/photo/{name}", *as_photo(img, np.random.default_rng(seed + 3000 + 2 * i + k)))
    return truth


def bad_job(a):
    cv2.setNumThreads(1)
    n, kind = a
    pages, _ = compose(n % count)
    save(f"{out}/bad/{BAD[kind]}-{n % 4 + 1}.jpg", *as_photo(pages[n % 2], np.random.default_rng(seed + 4000 + n), kind))


if __name__ == "__main__":
    for d in ("scan", "photo", "bad"):
        os.makedirs(f"{out}/{d}", exist_ok=True)
    bads = [(n, k) for n, k in enumerate([k for k in BAD for _ in range(4)])]
    with Pool(4) as p:
        rest = p.map_async(bad_job, bads, chunksize=1)
        truths = p.map(job, range(count), chunksize=1)
        rest.get()
    json.dump({"cardId": T["cardId"], "key": "".join(KEY) if BARS else " ".join(f"{q['no']} {a}" for q, a in zip(T["objective"], KEY)), "answers": KEY, "sheets": truths}, open(f"{out}/truth.json", "w"), ensure_ascii=False, indent=1)
    print(len(truths), "份答卷，每面扫描件和照片各一张；不合格照片", len(bads), "张")
