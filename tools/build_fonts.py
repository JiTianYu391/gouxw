"""从开源字体生成网页用的子集字库。

用法: python3 tools/build_fonts.py <uming.ttc> <LiberationSerif-Regular.ttf> <输出目录>

gx-song-base.ttf  GB2312 全部字符 + ASCII，页面默认加载
gx-song-ext.ttf   其余汉字（生僻人名等），用到时才加载
gx-serif.ttf      ASCII，题号和打分条数字
"""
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


def write(font, chars, family, path):
    opt = subset.Options()
    opt.layout_features = []
    opt.hinting = False
    opt.name_IDs = [0, 13, 14]
    opt.drop_tables += ["GSUB", "GPOS", "GDEF", "EBDT", "EBLC", "EBSC", "vhea", "vmtx", "VORG"]
    s = subset.Subsetter(opt)
    s.populate(unicodes=chars)
    s.subset(font)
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
write(TTFont(uming, fontNumber=face), base & full, "GX Song", f"{out}/gx-song-base.ttf")
write(TTFont(uming, fontNumber=face), {c for c in full - base if c >= 0x2E80}, "GX Song Ext", f"{out}/gx-song-ext.ttf")
write(TTFont(serif), set(range(0x20, 0x7F)), "GX Serif", f"{out}/gx-serif.ttf")
