"""从开源字体生成网页用的子集字库。

用法: python3 tools/build_fonts.py <uming.ttc> <LiberationSerif-Regular.ttf> <输出目录>

gx-song-base.ttf  GB2312 全部字符 + ASCII + 字体里的其他符号（上标、分数、重音字母等），页面默认加载
gx-song-ext.ttf   其余汉字（生僻人名等），用到时才加载
gx-serif.ttf      ASCII，题号和打分条数字
"""
import copy
import sys
from fontTools import subset
from fontTools.ttLib import TTCollection, TTFont


def gb2312():
    s = set(range(0x20, 0x7F))
    for hi in range(0xA1, 0xF8):
        for lo in range(0xA1, 0xFF):
            try:
                s.add(ord(bytes([hi, lo]).decode("gb2312")))
            except UnicodeDecodeError:
                pass
    return s


def lower_punctuation(font):
    """这套字体的顿号和句号画在字格中央，按大陆印刷习惯移到左下角"""
    cmap, glyf = font.getBestCmap(), font["glyf"]
    for ch, x, y in (("、", 120, -50), ("。", 120, -20)):
        name = cmap.get(ord(ch))
        if name:
            g = glyf[name]
            g.coordinates.translate((x - g.xMin, y - g.yMin))
            g.recalcBounds(glyf)
            font["hmtx"][name] = (font["hmtx"][name][0], g.xMin)


def add_aliases(font):
    """Python 的 GB2312 表把破折号和间隔号对应到另外两个码位，键盘打出来的是下面前两个；勾和叉借用根号和乘号的字形"""
    for typed, listed in ((0x2014, 0x2015), (0x00B7, 0x30FB), (0x2713, 0x221A), (0x2714, 0x221A), (0x2717, 0x00D7), (0x2718, 0x00D7)):
        for table in font["cmap"].tables:
            if table.isUnicode() and listed in table.cmap:
                table.cmap.setdefault(typed, table.cmap[listed])


def add_subscripts(font):
    """字体有上标数字，没有下标数字：把上标的字形往下移"""
    cmap, glyf = dict(font.getBestCmap()), font["glyf"]
    if 0x2070 not in cmap:
        return
    for i, sup in enumerate((0x2070, 0xB9, 0xB2, 0xB3, *range(0x2074, 0x207A))):
        name, code = f"subscript{i}", 0x2080 + i
        g = copy.deepcopy(glyf[cmap[sup]])
        g.expand(glyf)
        g.coordinates.translate((0, -450))
        g.recalcBounds(glyf)
        glyf[name] = g
        font["hmtx"][name] = font["hmtx"][cmap[sup]]
        for table in font["cmap"].tables:
            if table.isUnicode():
                table.cmap[code] = name


def write(font, chars, family, path):
    opt = subset.Options()
    opt.layout_features = []
    opt.hinting = False
    opt.name_IDs = [0, 13, 14]
    opt.drop_tables += ["GSUB", "GPOS", "GDEF", "EBDT", "EBLC", "EBSC", "vhea", "vmtx", "VORG"]
    s = subset.Subsetter(opt)
    s.populate(unicodes=chars)
    s.subset(font)
    lower_punctuation(font)
    add_aliases(font)
    add_subscripts(font)
    ps = family.replace(" ", "")
    for nid, val in ((1, family), (2, "Regular"), (4, family), (6, ps)):
        font["name"].setName(val, nid, 3, 1, 0x409)
    # 字形按 4 字节对齐：pdf-lib 再次取子集时用短格式偏移表，奇数长度会让后续字形错位、缺字
    font["glyf"].padding = 4
    font.save(path)
    print(path, len(font.getBestCmap()))


uming, serif, out = sys.argv[1:4]
face = next(i for i, f in enumerate(TTCollection(uming).fonts) if f["name"].getDebugName(4) == "AR PL UMing CN")
base = gb2312()
full = set(TTFont(uming, fontNumber=face).getBestCmap())
write(TTFont(uming, fontNumber=face), (base & full) | {c for c in full if 0x20 < c < 0x2E80}, "GX Song", f"{out}/gx-song-base.ttf")
write(TTFont(uming, fontNumber=face), {c for c in full - base if c >= 0x2E80}, "GX Song Ext", f"{out}/gx-song-ext.ttf")
write(TTFont(serif), set(range(0x20, 0x7F)), "GX Serif", f"{out}/gx-serif.ttf")
