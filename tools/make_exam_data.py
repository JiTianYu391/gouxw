"""用 openpyxl 做两份导入用的 Excel（虚构的题目和考生），里面故意放几行有问题的，供阶段④全流程使用。

用法: python3 tools/make_exam_data.py <输出目录>
输出: 题库.xlsx、考生名单.xlsx、配图.png、真值.json（应当导入几条、哪几行该报错）
"""
import json
import sys

from openpyxl import Workbook
from PIL import Image, ImageDraw

out = sys.argv[1]
SINGLE = [
    ("网络", "HTTP 状态码 404 表示什么？", ["请求成功", "没有找到资源", "服务器内部错误", "需要登录"], "B"),
    ("网络", "浏览器访问网址时，把域名换成 IP 地址的服务叫什么？", ["DNS", "FTP", "SMTP", "NTP"], "A"),
    ("网络", "下列端口中，HTTPS 默认使用的是哪个？", ["21", "80", "443", "3306"], "C"),
    ("网络", "TCP 建立连接需要几次握手？", ["一次", "两次", "三次", "四次"], "C"),
    ("版本管理", "想查看工作区有哪些改动还没有提交，应当用哪个命令？", ["git push", "git status", "git clone", "git tag"], "B"),
    ("版本管理", "两个人改了同一行代码，合并时会发生什么？", ["后提交的自动覆盖", "先提交的自动覆盖", "出现冲突，要人工处理", "两行都删掉"], "C"),
    ("版本管理", "新功能通常应当在哪里开发？", ["直接在 main 分支上", "单独的分支上", "线上服务器上", "聊天窗口里"], "B"),
    ("版本管理", "提交说明最应当写清楚什么？", ["改了什么、为什么改", "当天的天气", "用了多少时间", "文件的大小"], "A"),
    ("编程基础", "下面这段程序输出什么？\nlet n = 0\nfor (let i = 1; i <= 4; i++) {\n    if (i % 2) n += i\n}\nconsole.log(n)", ["3", "4", "6", "10"], "B"),
    ("编程基础", "从有序数组中查找一个数，二分查找的时间复杂度是多少？", ["O(1)", "O(log n)", "O(n)", "O(n²)"], "B"),
    ("编程基础", "“先进先出”的数据结构是哪一种？", ["栈", "队列", "二叉树", "哈希表"], "B"),
    ("编程基础", "十进制数 13 写成二进制是多少？", ["1011", "1101", "1110", "1001"], "B"),
    ("安全", "收到“管理员”私信索要密码时，正确的做法是什么？", ["马上发过去", "只发一半", "不给，并向社区报告", "改成简单密码再给"], "C"),
    ("安全", "密码在服务器上应当怎样保存？", ["明文保存", "加盐后用慢哈希保存", "用 Base64 编码保存", "写在代码注释里"], "B"),
    ("协作", "发现线上故障，第一步最应当做什么？", ["确认影响范围并通知相关的人", "重写整个系统", "等别人发现", "删除日志"], "A"),
]
MULTIPLE = [
    ("版本管理", "下列哪些命令会改动本地的提交历史？", ["git rebase", "git status", "git commit --amend", "git log"], "AC"),
    ("安全", "下列哪些内容不应当提交到公开仓库？", ["数据库密码", "说明文档", "接口密钥", "用户的手机号"], "ACD"),
    ("协作", "一份好的问题报告应当包含哪些内容？", ["复现步骤", "实际结果和预期结果", "运行环境", "对别人的抱怨"], "ABC"),
    ("网络", "下列哪些属于 HTTP 请求方法？", ["GET", "POST", "PUSH", "DELETE"], "A、B、D"),
    ("编程基础", "下列哪些做法有助于写出容易维护的代码？", ["起清楚的名字", "把重复的逻辑提出来", "一个函数写一千行", "补上测试"], "ABD"),
]
JUDGE = [
    ("安全", "密码可以明文写进公开仓库。", "错"),
    ("版本管理", "提交代码之前应当先在本地运行测试。", "对"),
    ("网络", "HTTP 状态码 200 表示请求成功。", "√"),
    ("协作", "评审别人的代码时，只需要看格式，不用看逻辑。", "×"),
    ("编程基础", "注释写得越多，代码的质量就一定越高。", "错误"),
    ("安全", "开启两步验证能降低账号被盗的风险。", "正确"),
]
BLANK = [
    ("网络", "HTTP 状态码中，表示服务器内部错误的是____。", "500"),
    ("版本管理", "把远程仓库的更新取回并合并到当前分支，用 git ____ 命令。", "pull"),
    ("编程基础", "一个字节有____个二进制位。", 8),
    ("编程基础", "数组 [5, 2, 9] 按从小到大排序后，第一个元素是____。", 2),
]
ANSWER = [
    ("调试", "一个网页在你的电脑上正常，在同事的电脑上却一片空白。请写出你的排查步骤。", "看控制台报错和网络请求 3 分；对比浏览器版本和环境 3 分；缩小范围、写出最小复现 2 分；修好后补测试 2 分。", 10),
    ("协作", "开发到一半，发现原来估计的时间不够。你会怎样处理？", "尽早说明 3 分；给出新的估计和依据 3 分；提出删减或分期的方案 4 分。", 10),
]
ESSAY = ("写作", "请以“我参与的一次协作”为题写一篇短文，讲清楚分工、遇到的问题和你的收获，不少于 300 字。", "内容完整 8 分，条理清楚 6 分，语言通顺 6 分。", 20)

wb = Workbook()
ws = wb.active
ws.title = "题库"
# 表头的先后和模板不同，前面还有一行标题，程序应当照样认得
ws.append(["GoutouStdio 实习题库（测试用）"])
ws.append(["题型", "题干", "答案", "选项A", "选项B", "选项C", "选项D", "分类", "分值", "解析"])
for c, s, o, a in SINGLE:
    ws.append(["单选", s, a, *o, c, 2, None])
for c, s, o, a in MULTIPLE:
    ws.append(["多选题", s, a, *o, c, 3, None])
for c, s, a in JUDGE:
    ws.append(["判断", s, a, None, None, None, None, c, 1, None])
for c, s, a in BLANK:
    ws.append(["填空题", s, a, None, None, None, None, c, 2, None])
for c, s, a, n in ANSWER:
    ws.append(["简答", s, a, None, None, None, None, c, n, None])
ws.append(["作文", ESSAY[1], ESSAY[2], None, None, None, None, ESSAY[0], ESSAY[3], None])
good = len(SINGLE) + len(MULTIPLE) + len(JUDGE) + len(BLANK) + len(ANSWER) + 1
first_bad = ws.max_row + 1
ws.append(["单选", "这一行的答案超出了选项", "E", "甲", "乙", "丙", "丁", "网络", 2, None])
ws.append(["论述", "这一行的题型不认识", "略", None, None, None, None, "协作", 10, None])
ws.append(["判断", None, "对", None, None, None, None, "安全", 1, None])
ws.append(["单选", SINGLE[0][1], "B", *SINGLE[0][2], "网络", 2, None])  # 重复
wb.save(f"{out}/题库.xlsx")

DEPTS = ["管理部", "内核开发部", "自行车动作部", "软件部", "游戏部"]
SURNAME, GIVEN = "赵钱孙李周吴郑王冯陈褚卫", "甲乙丙丁戊己庚辛壬癸"
people = [(SURNAME[i % 12] + GIVEN[i % 10] + GIVEN[(i * 3 + 1) % 10], DEPTS[i % 5]) for i in range(24)]
assert len(set(people)) == 24
wb = Workbook()
ws = wb.active
ws.append(["姓名", "部门", "准考证号"])
fixed = {0: "0413", 1: 826, 5: "0007"}  # 826 存成数字，前导零已经被 Excel 丢掉
for i, (name, dept) in enumerate(people):
    ws.append([name, dept, fixed.get(i)])
bad_people = ws.max_row + 1
ws.append(["张某某", "财务部", None])  # 没有这个部门
ws.append(["李某某", "软件部", "0413"])  # 考号重复
wb.save(f"{out}/考生名单.xlsx")

im = Image.new("RGB", (900, 360), "white")
d = ImageDraw.Draw(im)
for x, label in ((40, "main"), (350, "dev"), (660, "fix")):
    d.rectangle((x, 130, x + 200, 230), outline="black", width=5)
    d.text((x + 55, 158), label, fill="black", font_size=44)
for x in (240, 550):
    d.line((x, 180, x + 104, 180), fill="black", width=5)
    d.polygon([(x + 110, 180), (x + 86, 168), (x + 86, 192)], fill="black")
im.save(f"{out}/配图.png")

json.dump({
    "questions": good, "badQuestions": [first_bad, first_bad + 1, first_bad + 2], "skippedQuestions": 1,
    "people": [{"name": n, "department": d} for n, d in people], "fixed": {"0413": people[0][0], "0826": people[1][0], "0007": people[5][0]}, "badPeople": [bad_people, bad_people + 1],
}, open(f"{out}/真值.json", "w"), ensure_ascii=False, indent=1)
print("题目", good, "道，考生", len(people), "人")
