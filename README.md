# GoutouStdio 实习考试系统

组卷 → 生成答题卡 → 打印作答 → 扫描识别 → 阅卷 → 成绩分析。仅供内部使用。

目前是纯静态网页，部署在 GitHub Pages，数据只存在使用者的浏览器里。

| 阶段 | 内容 | 状态 |
|---|---|---|
| ① | 调研、A3 两栏答题卡、PDF 和 JSON 坐标模板 | 待确认 |
| ② | 扫描识别 | 未开始 |
| ③ | 阅卷和结果图 | 未开始 |
| ④ | 题库与考试管理 | 未开始 |
| ⑤ | 成绩分析 | 未开始 |

## 启动

需要 Node.js 22。

```bash
cd web
npm ci
npm run dev      # 打开终端里显示的地址
npm test         # 单元测试
npm run build    # 生成 web/dist，可放到任何静态服务器
```

## 检查答题卡

需要 poppler-utils、Playwright，以及 Python 包 opencv-python-headless 和 numpy。样张不在仓库里，要自己提供。

```bash
tools/check_sheet.sh 样张.jpg
```

脚本会构建并打开真实页面，下载 PDF，按 300 DPI 转图，再与样张逐项比较。结果在 `screenshots/01-answer-sheet/`。含样张画面的对比图放在其中的 `private/`，不会提交。

## 目录

- `web/src/sheet/metrics.ts`：版式尺寸，全部可改
- `web/src/sheet/layout.ts`：排版，同时产出绘图指令和坐标模板
- `docs/01-调研与测量.md`：来源、测量方法、与需求不一致的地方
