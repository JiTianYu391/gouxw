#!/usr/bin/env bash
# 阶段②全流程：真实页面印卡 → 300 DPI 转图 → 模拟作答、扫描、拍照 → 真实页面上传识别 → 与真值对照
# 用法: tools/check_scan.sh <工作目录> [份数] [随机种子] [截图目录]
set -euo pipefail
export LC_ALL=C.UTF-8
cd "$(dirname "$0")/.."
work=$1
copies=${2:-30}
seed=${3:-7}
out=${4:-screenshots/02-scan}
mkdir -p "$out" "$work/blank"
npm --prefix web run build --silent >/dev/null 2>&1
(cd web && exec node node_modules/vite/bin/vite.js preview --port 4174 --strictPort) >/dev/null 2>&1 &
server=$!
trap 'kill $server 2>/dev/null || true' EXIT
for _ in $(seq 50); do curl -sf -o /dev/null http://localhost:4174/ && break; sleep .1; done
node tools/print_batch.cjs http://localhost:4174/ "$work" "$copies"
pids=()
for i in 0 1 2 3; do
  n=$((copies * 2 / 4 + 1))
  pdftoppm -r 300 -png -f $((i * n + 1)) -l $((i * n + n)) "$work/答题卡.pdf" "$work/blank/p" & pids+=($!)
done
for p in "${pids[@]}"; do wait "$p"; done
echo "空白卡 $(ls "$work/blank" | wc -l) 页"
python3 tools/simulate.py "$work/blank" "$work/坐标模板.json" "$work/sim" 1 "$seed"
python3 -c "
import sys
from PIL import Image
a, b = (Image.open(f'{sys.argv[1]}/sim/scan/0001-{n}.jpg') for n in (1, 2))
a.save(f'{sys.argv[1]}/重复上传.pdf', save_all=True, append_images=[b], resolution=200)" "$work"
node tools/shoot_scan.cjs http://localhost:4174/ "$work" "$out"
