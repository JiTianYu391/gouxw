#!/usr/bin/env bash
# 真实页面印卡 → 300 DPI 转图 → 模拟作答、扫描、拍照
# 用法: tools/print_and_simulate.sh <页面地址> <工作目录> <份数> <随机种子> [monthly|unified]
set -euo pipefail
export LC_ALL=C.UTF-8  # 否则浏览器会把中文文件名换成 download
cd "$(dirname "$0")/.."
url=$1 work=$2 copies=$3 seed=$4 style=${5:-monthly}
mkdir -p "$work/blank"
node tools/print_batch.cjs "$url" "$work" "$copies" "$style"
pids=()
for i in 0 1 2 3; do
  n=$((copies * 2 / 4 + 1))
  pdftoppm -r 300 -png -f $((i * n + 1)) -l $((i * n + n)) "$work/答题卡.pdf" "$work/blank/p" 2>/dev/null & pids+=($!)
done
for p in "${pids[@]}"; do wait "$p" || true; done
[ "$(ls "$work/blank" | wc -l)" = $((copies * 2)) ] || { echo "转图页数不对"; exit 1; }
python3 tools/simulate.py "$work/blank" "$work/坐标模板.json" "$work/sim" 1 "$seed"
