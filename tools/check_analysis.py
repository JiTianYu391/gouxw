"""用模拟作答的真值另算一遍成绩分析，与页面上的表格和导出的 Excel 逐项比对。不借用网页的程序。

用法: python3 tools/check_analysis.py <check_exam.sh 的工作目录>
"""
import json
import re
import sys
from collections import Counter

from openpyxl import load_workbook

work = sys.argv[1]
load = lambda f: json.load(open(f"{work}/{f}", encoding="utf8"))
people, truth, template, page, looked = load("考试.json")["people"], load("sim/truth.json"), load("坐标模板.json"), load("页面.json"), load("查分.json")
bad, count = [], Counter()


def same(kind, got, want):
    count[kind] += 1
    if got != want and not (isinstance(got, (int, float)) and isinstance(want, (int, float)) and abs(got - want) < 1e-6):
        bad.append(f"{kind}：得到 {got!r}，应为 {want!r}")


num = lambda v: str(int(v)) if v == int(v) else str(v)
pct = lambda v: num(int(v * 1000 + 0.5) / 10) + "%"
r2 = lambda v: int(v * 100 + 0.5) / 100
key, obj, sub = truth["answers"], template["objective"], template["subjective"]
full = [q["score"] for q in obj] + [q["score"] for q in sub]
nos = [q["no"] for q in obj] + [q["no"] for q in sub]
judges = {q["no"] for q in obj if len(q["options"]) == 2}
word = lambda no, v: "没有作答" if v == "" else f"{v}（{'正确' if v == 'A' else '错误'}）" if no in judges else v

rows = []
for s in truth["sheets"]:
    if s["odd"] == "absent":
        continue
    # 转人工的题在流程里都定为“未作答”
    chosen = ["" if v in ("review", None) else v for v in s["objective"]]
    got = []
    for q, k, v in zip(obj, key, chosen):
        part = q["type"] == "multiple" and v and set(v) < set(k)
        got.append(q["score"] if v == k else int(q["score"]) / 2 if part else 0)
    got += s["subjective"]
    rows.append({**people[s["copy"] - 1], "chosen": chosen, "got": got})
# 流程最后由管理员给这个人的第一道非选择题加或减了 1 分
one = next(r for r in rows if r["examNo"] == looked["examNo"])
one["got"][len(obj)] += looked["total"] - sum(one["got"])
for r in rows:
    r["total"] = sum(r["got"])
rows.sort(key=lambda r: (-r["total"], r["examNo"]))
for r in rows:
    r["rank"] = 1 + sum(x["total"] > r["total"] for x in rows)
    r["dept"] = 1 + sum(x["total"] > r["total"] and x["department"] == r["department"] for x in rows)


def summary(rs, line=60):
    v = sorted(r["total"] for r in rs)
    n = len(v)
    return dict(n=n, mean=sum(v) / n, median=(v[(n - 1) // 2] + v[n // 2]) / 2, max=v[-1], min=v[0], passed=sum(x >= line for x in v))


def bands(rs):
    out = [0] * 10
    for r in rs:
        out[min(9, int(r["total"] // 10))] += 1
    return out


def check_overview(kind, got, rs, line=60):
    s = summary(rs, line)
    t = {x[0]: x[1:] for x in got["tiles"]}
    same(kind, t["平均分"][0], num(r2(s["mean"])))
    same(kind, t["及格率"], [pct(s["passed"] / s["n"]), f"{s['passed']} / {s['n']} 人"])
    for name, k in (("最高分", "max"), ("最低分", "min"), ("中位数", "median")):
        same(kind, t[name][0], num(s[k]))
    b = bands(rs)
    for i, r in enumerate(reversed(got["bands"])):
        same(kind, r[1:], [str(b[i]), pct(b[i] / s["n"])])
    # 柱高与人数成正比
    top = max(b)
    tall = max(c[1] for c in got["columns"])
    for i, (label, h) in enumerate(got["columns"]):
        same("柱高", abs(h - tall * b[i] / top) <= 1, True)
        same("柱高", f"：{b[i]} 人" in label, True)


software = [r for r in rows if r["department"] == "软件部"]
check_overview("概况", page["all"], rows)
check_overview("概况（软件部）", page["software"], software)
check_overview("概况（及格线 70）", page["pass70"], rows, 70)
names = list(dict.fromkeys(p["department"] for p in people))
same("各部门", sorted(r[0] for r in page["all"]["departments"]), sorted(names))
for d, *cells in page["all"]["departments"]:
    s = summary([r for r in rows if r["department"] == d])
    same("各部门", cells, [str(s["n"]), num(r2(s["mean"])), num(s["max"]), num(s["min"]), pct(s["passed"] / s["n"])])

k = len(obj)
line = lambda r: [str(r["rank"]), r["examNo"], r["name"], num(r["total"]), r["department"], str(r["dept"]), "及格" if r["total"] >= 60 else "不及格", num(sum(r["got"][:k])), num(sum(r["got"][k:]))]
gone = [people[s["copy"] - 1] for s in truth["sheets"] if s["odd"] == "absent"]
missing = people[len(truth["sheets"]):]
tail = [["—", p["examNo"], p["name"], t, p["department"], "—", "—", "—", "—"] for ps, t in ((gone, "缺考"), (missing, "没有答卷")) for p in ps]
for got, want in zip(page["ranking"], [line(r) for r in rows] + tail, strict=True):
    same("排名表", got, want)
for got, want in zip(page["softwareRanking"], [line(r) for r in software] + [t for t in tail if t[4] == "软件部"], strict=True):
    same("排名表（软件部）", got, want)

rate = {}
for i, no in enumerate(nos):
    v = [r["got"][i] for r in rows]
    m = sum(v) / len(v)
    rate[no] = m / full[i]
    got = page["questions"][i]
    same("每题", [got[0], got[1], *got[3:6]], [str(no), pct(m / full[i]), num(r2(m)), str(full[i]), f"{sum(x < full[i] for x in v)} 人"])
    if i < k:
        want = {o["value"]: sum(o["value"] in r["chosen"][i] for r in rows) for o in obj[i]["options"]}
        same("选项人数", {a: int(b) for a, b in re.findall(r"([A-H])✓?\s*(\d+)", got[6])}, want)
        same("选项人数", set(re.findall(r"([A-H])✓", got[6])), set(key[i]))
same("每题排序", page["sorted"], [str(n) for n in sorted(nos, key=lambda n: (rate[n], n))])

want = {}
for i, no in enumerate(nos):
    for r in rows:
        if r["got"][i] < full[i]:
            v = r["chosen"][i] if i < k else None
            tag = f"{num(r['got'][i])} 分" if v is None else "没有作答" if v == "" else f"选 {word(no, v)}" + (f"，得 {num(r['got'][i])} 分" if r["got"][i] else "")
            want.setdefault(f"第 {no} 题", {}).setdefault(tag, set()).add(r["name"])
same("错题（按题）", {h: {a: set(b.split("、")) for a, b in g} for h, g in page["lost"]}, want)

for file, rs in (("成绩分析.xlsx", rows), ("成绩分析-软件部.xlsx", software)):
    kind = f"Excel {file}"
    book = load_workbook(f"{work}/{file}")
    same(kind, book.sheetnames, ["概况", "成绩排名", "每题得分率", "错题-按题", "错题-按人"])
    sheet = {n: [list(r) for r in book[n].iter_rows(values_only=True)] for n in book.sheetnames}
    s = summary(rs)
    o = {r[0]: r[1] for r in sheet["概况"] if r[0]}
    for name, v in (("计入统计的人数", s["n"]), ("平均分", r2(s["mean"])), ("中位数", s["median"]), ("最高分", s["max"]), ("最低分", s["min"]), ("及格人数", s["passed"]), ("及格率", s["passed"] / s["n"]), ("及格线", 60), ("满分", 100)):
        same(kind, o[name], v)
    for i, r in enumerate(sheet["成绩排名"][1 : len(rs) + 1]):
        w = rs[i]
        same(kind, r, [w["rank"], w["dept"], w["examNo"], w["name"], w["department"], w["total"], "及格" if w["total"] >= 60 else "不及格", sum(w["got"][:k]), sum(w["got"][k:]), *w["got"]])
    for i, r in enumerate(sheet["每题得分率"][1:]):
        m = sum(x["got"][i] for x in rs) / len(rs)
        same(kind, [r[0], *r[4:9]], [nos[i], full[i], r2(m), m / full[i], sum(x["got"][i] == full[i] for x in rs), sum(x["got"][i] < full[i] for x in rs)])
        same(kind, bool(r[2]), True)
    lost = {(x["examNo"], nos[i], x["got"][i]) for x in rs for i in range(len(nos)) if x["got"][i] < full[i]}
    same(kind, {(r[3], r[0], r[8]) for r in sheet["错题-按题"][1:]}, lost)
    same(kind, {(r[0], r[4], r[8]) for r in sheet["错题-按人"][1:]}, lost)
    answers = {(r[0], r[4]): r[6:8] for r in sheet["错题-按人"][1:]}
    for x in rs:
        for i in range(k):
            if x["got"][i] < full[i]:
                same(kind, answers[x["examNo"], nos[i]], [word(nos[i], x["chosen"][i]), word(nos[i], key[i])])
    same(kind, book["概况"]["B4"].data_type, "n")

print("复算比对：" + "，".join(f"{a} {b} 处" for a, b in count.items()))
print(f"不符 {len(bad)} 处")
for b in bad[:20]:
    print(" ", b[:400])
sys.exit(bool(bad))
