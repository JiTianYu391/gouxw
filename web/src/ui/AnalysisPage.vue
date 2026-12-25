<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { analysisBook } from '../analysis/book'
import { bandsOf, bandText, choiceText, DEFAULT_PASS, type Entry, entriesOf, isJudge, isPass, lostByPerson, passScore, percent, type QuestionStat, questionStats, round2, STATE_TEXT, summarize } from '../analysis/stats'
import { saveFile, useExam } from '../answers'
import { writeBook } from '../excel'
import { scoreText } from '../result/overlay'
import { currentCard } from '../session'
import { getDepartments, saveCard } from '../store'
import BandChart from './BandChart.vue'

const { cards, card, exam, people, printed, absentees, sheets, ready, message, guard, reload, load } = useExam()
const VIEWS = { summary: '概况', ranking: '成绩排名', questions: '每题得分率', lost: '错题报告' }
const view = ref<keyof typeof VIEWS>('summary')
const department = ref('')
const order = ref<'no' | 'rate'>('no')
const group = ref<'question' | 'person'>('question')
const busy = ref(false)
const known = ref<string[]>([])

onMounted(() => guard(async () => ((known.value = await getDepartments()), await load())))
watch(currentCard, () => ((department.value = ''), guard(reload)))

const full = computed(() => card.value!.template!.totalScore)
const pass = computed(() => card.value!.passLine ?? DEFAULT_PASS)
const passAt = computed(() => passScore(full.value, pass.value))
const everyone = computed(() => entriesOf(sheets.value, (no) => people.value.get(no), absentees.value))
/** 按设置里的部门顺序排 */
const departments = computed(() => {
  const has = new Set(everyone.value.map((e) => e.department).filter(Boolean))
  return [...known.value.filter((d) => has.has(d)), ...[...has].filter((d) => !known.value.includes(d))]
})
const entries = computed(() => (department.value ? everyone.value.filter((e) => e.department === department.value) : everyone.value))
const done = computed(() => entries.value.filter((e) => e.state === 'done'))
const count = (state: Entry['state']) => entries.value.filter((e) => e.state === state).length
const totals = computed(() => done.value.map((e) => e.total!))
const summary = computed(() => summarize(totals.value, full.value, pass.value))
const bands = computed(() => bandsOf(totals.value, full.value))
const byDepartment = computed(() => departments.value.map((name) => ({ name, s: summarize(everyone.value.filter((e) => e.department === name && e.state === 'done').map((e) => e.total!), full.value, pass.value) })))
const stats = computed(() => (card.value ? questionStats(card.value.template!, entries.value, printed.value) : []))
const lowFirst = (a: QuestionStat, b: QuestionStat) => a.rate - b.rate || a.no - b.no
const listed = computed(() => (order.value === 'rate' ? [...stats.value].sort(lowFirst) : stats.value))
const missed = computed(() => stats.value.filter((q) => q.lost.length).sort(lowFirst))
const byPerson = computed(() => lostByPerson(stats.value))

const nameOf = (e: Entry) => e.name || e.examNo || '考号未定'
const mean = (v: number) => scoreText(round2(v))
/** 同一道题里，作答相同或得分相同的人放在一起 */
const groups = (q: QuestionStat) => {
  const out = new Map<string, string[]>()
  for (const l of q.lost) {
    const label = l.value === null ? `${scoreText(l.score)} 分` : l.value === '' ? '没有作答' : `选 ${choiceText(q, l.value)}${l.score ? `，得 ${scoreText(l.score)} 分` : ''}`
    out.set(label, [...(out.get(label) ?? []), nameOf(l.entry)])
  }
  return [...out]
}
const picked = (q: QuestionStat, value: string) => q.picks.find((p) => p.value === value)?.count ?? 0

async function setPass(e: Event) {
  const input = e.target as HTMLInputElement
  const v = Number(input.value)
  if (!input.value || !(v > 0 && v <= 100)) return void (input.value = String(pass.value))
  await guard(async () => {
    card.value!.passLine = v
    await saveCard(card.value!)
  })
}
async function download() {
  busy.value = true
  await guard(async () => {
    const title = card.value!.spec.title
    const scope = department.value || '全部'
    saveFile(`${[title, department.value, '成绩分析'].filter(Boolean).join('_')}.xlsx`, await writeBook(analysisBook({ title, scope, full: full.value, pass: pass.value, entries: entries.value, stats: stats.value, departments: departments.value.filter((d) => !department.value || d === department.value) })))
  })
  busy.value = false
}
</script>

<template>
  <main v-if="ready" class="scan">
    <aside class="side">
      <p v-if="!cards.length" class="hint">还没有印过的答题卡。先到“答题卡”页下载一次 PDF。</p>
      <template v-else>
        <label>答题卡
          <select v-model="currentCard" name="card"><option v-for="c in cards" :key="c.id" :value="c.id">{{ c.spec.title }}（{{ c.id }}）</option></select>
        </label>
        <label v-if="departments.length">部门
          <select v-model="department" name="department"><option value="">全部</option><option v-for="d in departments" :key="d">{{ d }}</option></select>
        </label>
        <label>及格线（占满分的百分比）<input :value="pass" name="pass" type="number" min="1" max="100" step="1" @change="setPass" /></label>
        <p class="hint">满分 {{ full }}，{{ scoreText(passAt) }} 分及格。</p>
        <button type="button" class="primary" :disabled="busy || !done.length" @click="download">导出 Excel</button>
        <p class="hint">按上面选的部门导出，含排名、每题得分率和错题。</p>
      </template>
    </aside>

    <section class="results">
      <p v-if="message" class="error" role="alert">{{ message }}</p>
      <template v-if="card && entries.length">
        <div class="bar views">
          <button v-for="(name, key) in VIEWS" :key="key" type="button" :aria-pressed="view === key" @click="view = key">{{ name }}</button>
        </div>
        <p v-if="count('open')" class="lock">还有 {{ count('open') }} 份没有完成复核或阅卷，没有计入，下面的数字还会变。</p>
        <p v-if="!done.length" class="empty">还没有出总分的答卷。</p>

        <template v-else-if="view === 'summary'">
          <dl class="tiles">
            <div><dt>平均分</dt><dd>{{ mean(summary!.mean) }}</dd><dd class="hint">满分 {{ full }}</dd></div>
            <div><dt>及格率</dt><dd>{{ percent(summary!.passRate) }}</dd><dd class="hint">{{ summary!.passed }} / {{ summary!.count }} 人</dd></div>
            <div><dt>最高分</dt><dd>{{ scoreText(summary!.max) }}</dd></div>
            <div><dt>最低分</dt><dd>{{ scoreText(summary!.min) }}</dd></div>
            <div><dt>中位数</dt><dd>{{ scoreText(summary!.median) }}</dd></div>
          </dl>
          <p class="hint scope">计入 {{ done.length }} 人。<template v-if="count('absent')">缺考 {{ count('absent') }} 人，不计入。</template><template v-if="count('missing')">{{ count('missing') }} 人没有答卷，不计入。</template></p>
          <div class="below">
            <section class="card"><h2>各分数段人数</h2><BandChart :bands="bands" :full="full" :pass="passAt" /></section>
            <section>
              <h2>分数段</h2>
              <div class="table"><table>
                <thead><tr><th>分数段</th><th class="n">人数</th><th class="n">占比</th></tr></thead>
                <tbody><tr v-for="b in [...bands].reverse()" :key="b.from"><td>{{ bandText(b, full) }}</td><td class="n">{{ b.count }}</td><td class="n">{{ percent(b.count / done.length) }}</td></tr></tbody>
              </table></div>
            </section>
          </div>
          <section v-if="!department && departments.length > 1" class="gap">
            <h2>各部门</h2>
            <div class="table"><table>
              <thead><tr><th>部门</th><th class="n">计入人数</th><th class="n">平均分</th><th class="n">最高分</th><th class="n">最低分</th><th class="n">及格率</th></tr></thead>
              <tbody><tr v-for="{ name, s } in byDepartment" :key="name"><td>{{ name }}</td><td class="n">{{ s?.count ?? 0 }}</td><td class="n">{{ s ? mean(s.mean) : '—' }}</td><td class="n">{{ s ? scoreText(s.max) : '—' }}</td><td class="n">{{ s ? scoreText(s.min) : '—' }}</td><td class="n">{{ s ? percent(s.passRate) : '—' }}</td></tr></tbody>
            </table></div>
          </section>
        </template>

        <template v-else-if="view === 'ranking'">
          <div class="table"><table>
            <thead><tr><th class="n">名次</th><th>准考证号</th><th>姓名</th><th class="n">总分</th><th>部门</th><th v-if="departments.length" class="n">部门名次</th><th>及格</th><th class="n">选择题</th><th class="n">非选择题</th></tr></thead>
            <tbody>
              <tr v-for="e in entries" :key="e.key">
                <td class="n">{{ e.rank ?? '—' }}</td><td>{{ e.examNo ?? '未定' }}</td><td>{{ e.name || '—' }}</td>
                <td class="n"><strong v-if="e.state === 'done'">{{ scoreText(e.total!) }}</strong><span v-else class="muted">{{ STATE_TEXT[e.state] }}</span></td>
                <td>{{ e.department || '—' }}</td><td v-if="departments.length" class="n">{{ e.deptRank ?? '—' }}</td>
                <template v-if="e.state === 'done'"><td>{{ isPass(e.total!, full, pass) ? '及格' : '不及格' }}</td><td class="n">{{ scoreText(e.sheet!.grade.objectiveScore!) }}</td><td class="n">{{ scoreText(e.sheet!.grade.subjectiveScore!) }}</td></template>
                <template v-else><td>—</td><td class="n">—</td><td class="n">—</td></template>
              </tr>
            </tbody>
          </table></div>
          <p class="hint scope">同分的名次相同，后面的名次空出来。名次按全体排，选了部门也不变。</p>
        </template>

        <template v-else-if="view === 'questions'">
          <div class="bar"><button type="button" :aria-pressed="order === 'no'" @click="order = 'no'">按题号</button><button type="button" :aria-pressed="order === 'rate'" @click="order = 'rate'">得分率从低到高</button></div>
          <div class="table"><table class="rates">
            <thead><tr><th class="n">题号</th><th>得分率</th><th v-if="exam">题目</th><th class="n">平均得分</th><th class="n">满分</th><th class="n">没得满分</th><th>各选项人数</th></tr></thead>
            <tbody>
              <tr v-for="q in listed" :key="q.no">
                <td class="n">{{ q.no }}</td>
                <td><div class="rate"><i><b :style="{ width: `${q.rate * 100}%` }"></b></i>{{ percent(q.rate) }}</div></td>
                <td v-if="exam" class="stem"><span class="clamp">{{ q.item?.question.stem }}</span><small>{{ q.section }}</small></td>
                <td class="n">{{ mean(q.mean) }}</td><td class="n">{{ q.full }}</td><td class="n">{{ q.lost.length }} 人</td>
                <td class="picks"><span v-for="p in q.picks" :key="p.value" :class="{ right: q.answer!.includes(p.value) }">{{ p.value }}<template v-if="q.answer!.includes(p.value)">✓</template> {{ p.count }}</span><span v-if="q.blank">没有作答 {{ q.blank }}</span></td>
              </tr>
            </tbody>
          </table></div>
          <p class="hint scope">得分率 = 平均得分 ÷ 满分。✓ 为正确选项；多选题一人可以计入几个选项。</p>
        </template>

        <template v-else>
          <div class="bar"><button type="button" :aria-pressed="group === 'question'" @click="group = 'question'">按题</button><button type="button" :aria-pressed="group === 'person'" @click="group = 'person'">按人</button></div>
          <template v-if="group === 'question'">
            <p v-if="!missed.length" class="empty">所有题都得了满分。</p>
            <article v-for="q in missed" :key="q.no" class="wrong">
              <h3>第 {{ q.no }} 题<small>{{ q.section ? `${q.section}，` : '' }}得分率 {{ percent(q.rate) }}，{{ q.lost.length }} 人没得满分</small></h3>
              <template v-if="q.item">
                <p class="pre">{{ q.item.question.stem }}</p>
                <img v-if="q.item.question.figure" :src="q.item.question.figure.src" alt="配图" />
              </template>
              <ul v-if="q.answer !== null && !isJudge(q) && q.item" class="options">
                <li v-for="(o, i) in q.item.question.options" :key="i" :class="{ right: q.answer.includes(q.picks[i].value) }"><span>{{ q.picks[i].value }}. {{ o }}<template v-if="q.answer.includes(q.picks[i].value)"> ✓</template></span><span>{{ picked(q, q.picks[i].value) }} 人</span></li>
              </ul>
              <p v-else-if="q.answer !== null">正确答案：{{ choiceText(q, q.answer) }}</p>
              <p v-else-if="q.item?.question.answer" class="pre">参考答案：{{ q.item.question.answer }}</p>
              <p v-if="q.item?.question.analysis" class="pre hint">解析：{{ q.item.question.analysis }}</p>
              <dl><div v-for="[label, names] in groups(q)" :key="label"><dt>{{ label }}</dt><dd>{{ names.join('、') }}</dd></div></dl>
            </article>
          </template>
          <template v-else>
            <details v-for="e in done" :key="e.key" class="wrong">
              <summary><strong>{{ nameOf(e) }}</strong><span>{{ [e.examNo, e.department].filter(Boolean).join('，') }}</span><span class="end">总分 {{ scoreText(e.total!) }}，{{ byPerson.get(e.key)?.length ?? 0 }} 题没得满分</span></summary>
              <div v-if="byPerson.get(e.key)" class="table"><table>
                <thead><tr><th class="n">题号</th><th v-if="exam">题目</th><th>作答</th><th>正确答案</th><th class="n">得分</th></tr></thead>
                <tbody>
                  <tr v-for="{ stat: q, lost: l } in byPerson.get(e.key)" :key="q.no">
                    <td class="n">{{ q.no }}</td><td v-if="exam" class="stem">{{ q.item?.question.stem }}</td><td>{{ l.value === null ? '见答题卡' : choiceText(q, l.value) }}</td>
                    <td class="wrap answer">{{ q.answer !== null ? choiceText(q, q.answer) : (q.item?.question.answer ?? '—') }}</td><td class="n">{{ scoreText(l.score) }} / {{ l.full }}</td>
                  </tr>
                </tbody>
              </table></div>
            </details>
          </template>
        </template>
      </template>
      <p v-else-if="cards.length" class="empty">还没有答卷。先到“扫描识别”页上传。</p>
    </section>
  </main>
</template>
