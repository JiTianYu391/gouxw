#!/usr/bin/env bash
# 构建 → 打开真实页面 → 下载 PDF → 300 DPI 转图 → 核对坐标模板，正面与样张比对
# 用法: tools/check_sheet.sh <样张.jpg> <工作目录> [输出目录]
# 工作目录里会留下 20 份空白卡的渲染图 blank/，供 tools/simulate.py 使用
set -euo pipefail
export LC_ALL=C.UTF-8  # 否则浏览器会把中文文件名换成 download
cd "$(dirname "$0")/.."
sample=$1
work=$2
out=${3:-screenshots/01-answer-sheet}
mkdir -p "$out/private" "$work/blank"
npm --prefix web run build --silent >/dev/null 2>&1
(cd web && exec node node_modules/vite/bin/vite.js preview --port 4173 --strictPort) >/dev/null 2>&1 &
server=$!
trap 'kill $server 2>/dev/null || true' EXIT
for _ in $(seq 50); do curl -sf -o /dev/null http://localhost:4173/ && break; sleep .1; done
node tools/shoot_sheet.cjs http://localhost:4173/ "$out" "$work"
pdftoppm -r 300 -png "$out/空白答题卡.pdf" "$work/blank1" &
pdftoppm -r 300 -png -singlefile "$work/对照用-8位考号.pdf" "$work/eight" &
for i in 0 1 2 3; do pdftoppm -r 300 -png -f $((i * 10 + 1)) -l $((i * 10 + 10)) "$work/20份.pdf" "$work/blank/p" & pids[$i]=$!; done
wait %2 %3 "${pids[@]}"
cp "$work/blank1-1.png" "$out/10-正面-300DPI.png"
cp "$work/blank1-2.png" "$out/11-反面-300DPI.png"
python3 tools/check_template.py "$out/坐标模板.json" 1 "$out/10-正面-300DPI.png" "$out/11-反面-300DPI.png" -o "$out"
python3 tools/check_template.py "$out/坐标模板.json" 21 "$work/blank/p-39.png" "$work/blank/p-40.png"
python3 tools/compare_sample.py "$sample" "$work/eight.png" "$out" "$out/private"
