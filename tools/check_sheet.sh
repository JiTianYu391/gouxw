#!/usr/bin/env bash
# 构建 → 打开真实页面 → 下载 PDF → 300 DPI 转图 → 与样张比对
# 用法: tools/check_sheet.sh <样张.jpg> [输出目录]
set -euo pipefail
cd "$(dirname "$0")/.."
sample=$1
out=${2:-screenshots/01-answer-sheet}
mkdir -p "$out/private"
npm --prefix web run build --silent >/dev/null 2>&1
(cd web && exec npx vite preview --port 4173 --strictPort) >/dev/null 2>&1 &
server=$!
trap 'kill $server 2>/dev/null || true' EXIT
for _ in $(seq 50); do curl -sf -o /dev/null http://localhost:4173/ && break; sleep .1; done
node tools/shoot_sheet.cjs http://localhost:4173/ "$out"
pdftoppm -r 300 -png -singlefile "$out/空白答题卡.pdf" "$out/10-整页-300DPI"
python3 tools/check_template.py "$out/坐标模板.json" "$out/10-整页-300DPI.png" "$out"
pdftoppm -r 300 -png -singlefile "$out/private/对照用-8位考号.pdf" "$out/private/对照用-8位考号"
python3 tools/compare_sample.py "$sample" "$out/private/对照用-8位考号.png" "$out" "$out/private"
