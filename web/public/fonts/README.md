# 字体来源和改动

| 文件 | 来源 | 许可 | 改动 |
|---|---|---|---|
| gx-song-base.ttf、gx-song-ext.ttf | AR PL UMing CN | Arphic Public License，见 LICENSE-ARPHICPL.txt | 2026-12-25 按字符拆成两个子集，去掉点阵和 hinting，字形按 4 字节对齐，顿号和句号从字格中央移到左下角，破折号和间隔号补上中文文本里常用的码位，收入全部非汉字符号，下标数字由上标下移得到，勾和叉借用根号和乘号，改名 |
| gx-serif.ttf | Liberation Serif Regular | 见 LICENSE-Liberation.txt | 2026-12-25 只保留 ASCII，去掉 hinting，改名 |

用 `tools/build_fonts.py` 可以从原字体重新生成。
