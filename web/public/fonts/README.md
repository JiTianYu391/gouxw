# 字体来源和改动

| 文件 | 来源 | 许可 | 改动 |
|---|---|---|---|
| gx-song-base.ttf、gx-song-ext.ttf | AR PL UMing CN | Arphic Public License，见 LICENSE-ARPHICPL.txt | 2026-12-25 按字符拆成两个子集，去掉点阵和 hinting，字形按 4 字节对齐，改名 |
| gx-serif.ttf | Liberation Serif Regular | 见 LICENSE-Liberation.txt | 2026-12-25 只保留 ASCII，去掉 hinting，改名 |

用 `tools/build_fonts.py` 可以从原字体重新生成。
