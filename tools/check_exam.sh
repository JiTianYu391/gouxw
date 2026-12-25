#!/usr/bin/env bash
# 阶段④全流程：建账号 → Excel 导入 → 组卷定稿 → 印试卷和答题卡 → 模拟作答 → 识别、阅卷、发布 → 考生查分 → 备份和恢复
# 用法: tools/check_exam.sh <工作目录> [截图目录] [随机种子]
set -euo pipefail
export LC_ALL=C.UTF-8
cd "$(dirname "$0")/.."
work=$1 out=${2:-screenshots/04-exam} seed=${3:-41}
mkdir -p "$work/blank" "$out"
rm -rf "$work/profile" "$work/sim" "$work"/blank/*.png
npm --prefix web run build --silent >/dev/null 2>&1
url=http://localhost:4185/
(cd web && exec node node_modules/vite/bin/vite.js preview --port 4185 --strictPort) >/dev/null 2>&1 &
server=$!
trap 'kill $server 2>/dev/null || true' EXIT
for _ in $(seq 50); do curl -sf -o /dev/null $url && break; sleep .1; done

echo "== 建账号、导入、组卷、打印"
python3 tools/make_exam_data.py "$work"
node tools/shoot_exam.cjs prepare $url "$work" "$out"

echo "== 印出的试卷、参考答案和答题卡（300 DPI）"
# 24 名考生里到场 22 人，所以只用前 44 页
jobs=()
for r in "1 11" "12 22" "23 33" "34 44"; do
  read -r a b <<<"$r"
  pdftoppm -r 300 -f "$a" -l "$b" -png "$work/答题卡.pdf" "$work/blank/p" & jobs+=($!)
done
pdftoppm -r 300 -png "$out/试卷.pdf" "$out/17-试卷-300DPI" & jobs+=($!)
pdftoppm -r 300 -png "$out/参考答案.pdf" "$out/18-参考答案-300DPI" & jobs+=($!)
for j in "${jobs[@]}"; do wait "$j"; done
cp "$work/blank/p-01.png" "$out/19-答题卡-正面-300DPI.png"
cp "$work/blank/p-02.png" "$out/19-答题卡-反面-300DPI.png"
python3 tools/check_template.py "$work/坐标模板.json" 1 "$work/blank/p-01.png" "$work/blank/p-02.png" -o "$work"

echo "== 模拟作答"
python3 tools/simulate.py "$work/blank" "$work/坐标模板.json" "$work/sim" 1 "$seed" "$work/考试.json"

echo "== 识别、阅卷、发布、查分"
node tools/shoot_exam.cjs grade $url "$work" "$out"

echo "== 备份、恢复、恢复码、手机"
node tools/shoot_exam.cjs safety $url "$work" "$out"
