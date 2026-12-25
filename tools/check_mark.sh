#!/usr/bin/env bash
# 阶段③全流程：统考版核对和比对 → 两种版式各印一批并模拟作答 → 真实页面识别、阅卷、出结果图，与真值对照
# 用法: tools/check_mark.sh <月考样张.jpg> <统考样张.jpg> <工作目录> [份数] [月考种子] [统考种子] [截图目录]
set -euo pipefail
export LC_ALL=C.UTF-8
cd "$(dirname "$0")/.."
monthly=$1 unified=$2 work=$3
copies=${4:-30} seed1=${5:-11} seed2=${6:-22} out=${7:-screenshots/03-marking}
mkdir -p "$out/private" "$work"
npm --prefix web run build --silent >/dev/null 2>&1
url=http://localhost:4175/
(cd web && exec node node_modules/vite/bin/vite.js preview --port 4175 --strictPort) >/dev/null 2>&1 &
server=$!
trap 'kill $server 2>/dev/null || true' EXIT
for _ in $(seq 50); do curl -sf -o /dev/null $url && break; sleep .1; done

echo "== 统考版答题卡"
node tools/shoot_unified.cjs $url "$out" "$work"
pdftoppm -r 300 -png "$out/统考版-空白答题卡.pdf" "$work/u" & a=$!
pdftoppm -r 300 -png "$work/对照用-统考.pdf" "$work/like" & b=$!
wait $a $b
cp "$work/u-1.png" "$out/40-统考版-正面-300DPI.png"
cp "$work/u-2.png" "$out/41-统考版-反面-300DPI.png"
python3 tools/check_template.py "$out/统考版-坐标模板.json" 1 "$work/u-1.png" "$work/u-2.png" -o "$out"
python3 tools/compare_unified.py "$unified" "$work/like-1.png" "$work/like-2.png" "$out" "$out/private"

echo "== 印卡和模拟作答"
[ -f "$work/m/sim/truth.json" ] || tools/print_and_simulate.sh $url "$work/m" "$copies" "$seed1" monthly
[ -f "$work/u/sim/truth.json" ] || tools/print_and_simulate.sh $url "$work/u" "$copies" "$seed2" unified

echo "== 识别、阅卷、结果图"
node tools/shoot_mark.cjs $url "$work/m" "$work/u" "$out"
python3 tools/compare_result.py "$monthly" "$out/02-月考版-结果图-下载的原图.jpg" "$out" "$out/private"
