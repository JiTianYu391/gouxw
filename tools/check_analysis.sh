#!/usr/bin/env bash
# 阶段⑤：在 check_exam.sh 留下的数据上打开“分析”页，导出 Excel，再用真值另算一遍比对
# 用法: tools/check_analysis.sh <check_exam.sh 的工作目录> [截图目录]
set -euo pipefail
export LC_ALL=C.UTF-8
cd "$(dirname "$0")/.."
work=$1 out=${2:-screenshots/05-analysis}
[ -f "$work/备份.gxbak" ] || { echo "先运行 tools/check_exam.sh $work"; exit 1; }
npm --prefix web run build --silent >/dev/null 2>&1
(cd web && exec node node_modules/vite/bin/vite.js preview --port 4186 --strictPort) >/dev/null 2>&1 &
server=$!
trap 'kill $server 2>/dev/null || true' EXIT
for _ in $(seq 50); do curl -sf -o /dev/null http://localhost:4186/ && break; sleep .1; done
node tools/shoot_analysis.cjs http://localhost:4186/ "$work" "$out"
python3 tools/check_analysis.py "$work"
