<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, shallowRef, toRaw, watch } from 'vue'
import { saveFile } from '../answers'
import { answersOf, draw, type Exam, newExam, newSection, ordered, paperOf, paperScore, problemsOf, SECTION_TITLE, type Section, specOf } from '../exam/compose'
import { layoutPaper } from '../exam/paper'
import { isObjective, type Question, TYPE_TEXT, TYPES } from '../exam/question'
import { can, currentCard } from '../session'
import { loadFont } from '../sheet/fonts'
import { layoutSheet } from '../sheet/layout'
import type { Prim } from '../sheet/types'
import { type Card, countScans, createCard, finalizeExam, getDepartments, listCards, listExams, listPeople, listQuestions, type Person, removeExam, reopenExam, saveExam } from '../store'
import PickDialog from './PickDialog.vue'
import SheetPreview from './SheetPreview.vue'

const exams = ref<Exam[]>([])
const cards = shallowRef<Card[]>([])
const questions = shallowRef<Question[]>([])
const people = shallowRef<Person[]>([])
const departments = ref<string[]>([])
const currentId = ref('')
const ready = ref(false)
const message = ref('')
const busy = ref(false)
const view = ref<'paper' | 'key' | 'card'>('paper')
const picking = ref<Section | null>(null)

const exam = computed(() => exams.value.find((e) => e.id === currentId.value))
const card = computed(() => cards.value.find((c) => c.id === exam.value?.cardId))
const locked = computed(() => !!exam.value?.cardId)
const bank = computed(() => new Map((exam.value?.paper ?? questions.value).map((q) => [q.id, q])))
const paper = computed(() => (exam.value ? paperOf(exam.value, (id) => bank.value.get(id)) : []))
const score = computed(() => paperScore(paper.value))
const problems = computed(() => (exam.value ? problemsOf(exam.value, paper.value) : []))
const sheet = computed<{ pages?: Prim[][]; error?: string }>(() => {
  if (!exam.value || problems.value.length) return {}
  try {
    // 定稿后答题卡可以单独调高度，所以按卡自己的设置显示
    return { pages: layoutSheet(card.value?.id ?? '22222222', card.value?.spec ?? specOf(exam.value, paper.value)).pages }
  } catch (e) {
    return { error: (e as Error).message }
  }
})
const pages = computed<Prim[][]>(() => (!exam.value || !paper.value.length ? [] : view.value === 'card' ? (sheet.value.pages ?? []) : layoutPaper(exam.value, paper.value, view.value === 'key')))

const used = computed(() => new Set(exam.value?.sections.flatMap((s) => s.items.map((x) => x.id)) ?? []))
const pool = (s: Section) => questions.value.filter((q) => q.type === s.type && !used.value.has(q.id))
const categoriesOf = (s: Section) => [...new Set(pool(s).map((q) => q.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-CN'))
/** 每个大题随机抽题的条件 */
const lots = new WeakMap<Section, { n: number; category: string }>()
const lot = (section: Section) => {
  const s = toRaw(section)
  if (!lots.has(s)) lots.set(s, reactive({ n: 5, category: '' }))
  return lots.get(s)!
}
/** 题号从试卷取，与答题卡一致 */
const numbers = computed(() => new Map(paper.value.flatMap((s) => s.items.map((x) => [x.question.id, x.no] as const))))

const byDepartment = computed(() => {
  const chosen = new Set(exam.value?.candidates ?? [])
  const groups = new Map<string, Person[]>()
  for (const p of people.value) groups.set(p.department, [...(groups.get(p.department) ?? []), p])
  const order = (d: string) => (departments.value.indexOf(d) + 1 || Infinity)
  return [...groups].sort(([a], [b]) => order(a) - order(b)).map(([name, list]) => ({ name, list, n: list.filter((p) => chosen.has(p.examNo)).length }))
})
/** 名单里已经删掉的人 */
const gone = computed(() => exam.value?.candidates.filter((no) => !people.value.some((p) => p.examNo === no)) ?? [])

async function guard(run: () => Promise<void>) {
  message.value = ''
  busy.value = true
  try {
    await run()
  } catch (e) {
    message.value = (e as Error).message
  }
  busy.value = false
}
onMounted(() => guard(async () => {
  ;[exams.value, cards.value, questions.value, people.value, departments.value] = await Promise.all([listExams(), listCards(), listQuestions(), listPeople(), getDepartments()])
  currentId.value = exams.value[0]?.id ?? ''
}).then(() => (ready.value = true)))

// 改了就存。离开页面前把还没存的立即存掉
let timer = 0
let dirty: Exam | null = null
const flush = () => {
  clearTimeout(timer)
  const e = dirty
  dirty = null
  if (e) void guard(() => saveExam(e))
}
watch(() => JSON.stringify(exam.value), (now, old) => {
  if (!exam.value || !now || !old || JSON.parse(old).id !== exam.value.id) return
  exam.value.updatedAt = Date.now()
  dirty = exam.value
  clearTimeout(timer)
  timer = window.setTimeout(flush, 300)
}, { flush: 'sync' })
watch(currentId, flush, { flush: 'sync' })
onUnmounted(flush)

async function add(from?: Exam) {
  await guard(async () => {
    const e = newExam(from)
    await saveExam(e)
    exams.value.unshift(e)
    currentId.value = e.id
  })
}
async function remove(e: Exam) {
  const n = e.cardId ? await countScans(e.cardId) : 0
  if (!confirm(`删除考试“${e.title}”？${e.cardId ? `答题卡${n ? `、已识别的 ${n} 页答卷` : ''}、评分和发布的成绩会一起删除，不能恢复。` : ''}`)) return
  flush()
  await guard(async () => {
    await removeExam(e)
    exams.value = exams.value.filter((x) => x.id !== e.id)
    if (currentId.value === e.id) currentId.value = exams.value[0]?.id ?? ''
  })
}

const scoreOf = (s: Section) => s.items[0]?.score
/** 选择题和填空题每题分值相同，一起改 */
const setScore = (s: Section, v: number) => s.items.forEach((x) => (x.score = v))
const uniform = (s: Section) => isObjective(s.type) || s.type === 'blank'
function append(s: Section, ids: string[]) {
  const same = uniform(s) ? scoreOf(s) : undefined
  // 同一大题里分值要一致：第一次加题时用第一道题的默认分值
  const first = same ?? questions.value.find((q) => q.id === ids[0])?.score
  for (const id of ids) s.items.push({ id, score: uniform(s) ? first! : questions.value.find((q) => q.id === id)!.score })
}
function drawInto(s: Section) {
  const { n, category } = lot(s)
  const from = pool(s).filter((q) => !category || q.category === category)
  const got = draw(from, n)
  append(s, got.map((q) => q.id))
  message.value = got.length < n ? `题库里符合条件的${TYPE_TEXT[s.type]}题只剩 ${got.length} 道，已全部加入。` : ''
}
function move<T>(list: T[], i: number, by: number) {
  const [x] = list.splice(i, 1)
  list.splice(i + by, 0, x)
}
/** 选择题和其他题各排各的，不能互相越过 */
const canMove = (s: Section, by: number) => {
  const list = ordered(exam.value!.sections)
  const other = list[list.indexOf(s) + by]
  return !!other && isObjective(other.type) === isObjective(s.type)
}
function moveSection(s: Section, by: number) {
  const list = ordered(exam.value!.sections)
  move(list, list.indexOf(s), by)
  exam.value!.sections = list
}
function toggleAll(list: Person[], on: boolean) {
  const set = new Set(exam.value!.candidates)
  for (const p of list) on ? set.add(p.examNo) : set.delete(p.examNo)
  exam.value!.candidates = [...set].sort()
}

/** 定稿后就不能改题了，所以先试排一遍试卷、参考答案和答题卡，字库缺字时说明是哪道题 */
async function tryPrint(e: Exam) {
  const { MissingGlyphError, renderPages } = await import('../sheet/pdf')
  try {
    await renderPages([...layoutPaper(e, paper.value), ...layoutPaper(e, paper.value, true), ...sheet.value.pages!], { title: e.title }, loadFont)
  } catch (err) {
    if (!(err instanceof MissingGlyphError)) throw err
    const where = (ch: string) => paper.value.flatMap((s) => s.items).filter(({ question: q }) => [q.stem, ...q.options, q.answer, q.analysis].some((t) => t.includes(ch))).map((x) => x.no)
    throw new Error(`有些字印不出来，请换一种写法：${err.chars.map((ch) => `“${ch}”（${where(ch).length ? `第 ${where(ch).join('、')} 题` : '考试或大题名称'}）`).join('，')}`)
  }
}

async function finalize() {
  const e = exam.value!
  if (!confirm(`定稿“${e.title}”？\n\n共 ${numbers.value.size} 题，满分 ${score.value} 分，考生 ${e.candidates.length} 人。定稿后题目和分值不能再改；答题卡下载之前可以撤回。`)) return
  flush()
  await guard(async () => {
    await tryPrint(e)
    const snapshot = paper.value.flatMap((s) => s.items.map((x) => x.question))
    const c = createCard({ spec: specOf(e, paper.value), answers: answersOf(paper.value), examId: e.id })
    await finalizeExam({ ...e, paper: snapshot }, c)
    cards.value = [c, ...cards.value]
    Object.assign(e, { paper: snapshot, cardId: c.id })
  })
}
async function reopen() {
  flush()
  await guard(async () => {
    await reopenExam(exam.value!)
    Object.assign(exam.value!, { cardId: null, paper: null })
  })
}
function toCard() {
  currentCard.value = exam.value!.cardId!
  location.hash = 'cards'
}
const download = (key: boolean) => guard(async () => {
  const { renderPages } = await import('../sheet/pdf')
  const title = `${exam.value!.title}_${key ? '参考答案' : '试卷'}`
  saveFile(`${title}.pdf`, new Blob([(await renderPages(layoutPaper(exam.value!, paper.value, key), { title }, loadFont)) as BlobPart], { type: 'application/pdf' }))
})
const state = (e: Exam) => [e.date, e.publishedAt ? '已发布成绩' : e.cardId ? '已定稿' : '草稿'].filter(Boolean).join('，')
</script>

<template>
  <main v-if="ready" class="cards">
    <nav class="side" aria-label="考试列表">
      <button type="button" class="primary" @click="add()">新建考试</button>
      <ul>
        <li v-for="e in exams" :key="e.id" :class="{ on: e.id === currentId }">
          <button type="button" class="item" :aria-current="e.id === currentId" @click="currentId = e.id"><strong>{{ e.title || '未命名' }}</strong><span>{{ state(e) }}</span></button>
          <button v-if="can('admin') || !e.cardId" type="button" class="link" :aria-label="`删除 ${e.title}`" @click="remove(e)">删除</button>
        </li>
      </ul>
    </nav>

    <template v-if="exam">
      <div class="editor">
        <p v-if="locked" class="lock">
          已定稿，题目和分值不能再改。<template v-if="card?.lockedAt">答题卡已经下载，要改请复制为新考试。</template>
          <button v-if="card && !card.lockedAt" type="button" :disabled="busy" @click="reopen">撤回定稿</button>
          <button type="button" :disabled="busy" @click="add(exam)">复制为新考试</button>
        </p>
        <div class="form">
          <fieldset class="plain" :disabled="locked">
            <section>
              <h2>基本信息</h2>
              <label>考试名称<input v-model="exam.title" name="examTitle" type="text" /></label>
              <div class="row two">
                <label>日期<input v-model="exam.date" name="examDate" type="date" /></label>
                <label>时长（分钟）<input :value="exam.minutes ?? ''" name="examMinutes" type="number" min="1" @input="exam.minutes = Number(($event.target as HTMLInputElement).value) || null" /></label>
              </div>
              <label>答题卡版式<select v-model="exam.style" name="examStyle"><option value="unified">统考版，屏幕阅卷</option><option value="monthly">月考版，红笔打分条</option></select></label>
            </section>
            <section>
              <h2>试卷（{{ numbers.size }} 题，{{ score }} 分）</h2>
              <p v-if="!questions.length && !locked" class="hint">题库还是空的，先到“题库”页录入或导入题目。</p>
              <div v-for="s in ordered(exam.sections)" :key="`${s.type}-${exam.sections.indexOf(s)}`" class="block">
                <p><strong>{{ TYPE_TEXT[s.type] }}，{{ s.items.length }} 题</strong>
                  <span v-if="!locked">
                    <button type="button" class="link" :disabled="!canMove(s, -1)" :aria-label="`上移${s.title}`" @click="moveSection(s, -1)">上移</button>
                    <button type="button" class="link" :disabled="!canMove(s, 1)" :aria-label="`下移${s.title}`" @click="moveSection(s, 1)">下移</button>
                    <button type="button" class="link" @click="exam.sections = exam.sections.filter((x) => x !== s)">删除</button>
                  </span>
                </p>
                <div class="row two">
                  <label>大题名称<input v-model="s.title" type="text" :placeholder="SECTION_TITLE[s.type]" /></label>
                  <label v-if="uniform(s) && s.items.length">{{ s.type === 'blank' ? '每空分值' : '每题分值' }}<input :value="scoreOf(s)" type="number" :min="s.type === 'blank' ? 1 : 0.5" :step="s.type === 'blank' ? 1 : 0.5" :aria-label="`${s.title}每题分值`" @input="setScore(s, Number(($event.target as HTMLInputElement).value))" /></label>
                </div>
                <ol v-if="s.items.length" class="chosen">
                  <li v-for="(x, i) in s.items" :key="x.id">
                    <b>{{ numbers.get(x.id) ?? '—' }}</b><span>{{ bank.get(x.id)?.stem ?? '已从题库删除' }}</span>
                    <input v-if="!uniform(s)" v-model.number="x.score" type="number" min="1" :aria-label="`第 ${numbers.get(x.id)} 题分值`" />
                    <template v-if="!locked">
                      <button type="button" class="link" :disabled="i === 0" :aria-label="`第 ${numbers.get(x.id)} 题上移`" @click="move(s.items, i, -1)">↑</button>
                      <button type="button" class="link" :disabled="i === s.items.length - 1" :aria-label="`第 ${numbers.get(x.id)} 题下移`" @click="move(s.items, i, 1)">↓</button>
                      <button type="button" class="link" :aria-label="`移出第 ${numbers.get(x.id)} 题`" title="移出试卷" @click="s.items.splice(i, 1)">×</button>
                    </template>
                  </li>
                </ol>
                <div v-if="!locked" class="lots">
                  <button type="button" @click="picking = s">从题库选</button>
                  <span>或随机抽</span><input v-model.number="lot(s).n" type="number" min="1" max="100" :aria-label="`${s.title}抽几题`" />
                  <select v-if="categoriesOf(s).length" v-model="lot(s).category" :aria-label="`${s.title}抽题分类`"><option value="">全部分类</option><option v-for="c in categoriesOf(s)" :key="c">{{ c }}</option></select>
                  <button type="button" :disabled="!pool(s).length" @click="drawInto(s)">抽题</button>
                </div>
              </div>
              <p v-if="!locked" class="hint">加大题</p>
              <p v-if="!locked" class="adds"><button v-for="t in TYPES" :key="t" type="button" @click="exam.sections.push(newSection(t))">{{ TYPE_TEXT[t] }}</button></p>
            </section>
          </fieldset>
          <section>
            <h2>考生（{{ exam.candidates.length }} 人）</h2>
            <p class="hint">识别答卷时会核对考号在不在名单里，并列出没有答卷的人。定稿后也可以增减。</p>
            <p v-if="!people.length" class="hint">名单还是空的，先到“考生”页添加或导入。</p>
            <details v-for="d in byDepartment" :key="d.name" class="department">
              <summary>
                <label class="check"><input type="checkbox" :checked="d.n === d.list.length" :indeterminate="d.n > 0 && d.n < d.list.length" @change="toggleAll(d.list, ($event.target as HTMLInputElement).checked)" />{{ d.name }}</label><span>{{ d.n }} / {{ d.list.length }}</span>
              </summary>
              <label v-for="p in d.list" :key="p.examNo" class="check"><input type="checkbox" :checked="exam.candidates.includes(p.examNo)" @change="toggleAll([p], ($event.target as HTMLInputElement).checked)" />{{ p.examNo }} {{ p.name }}</label>
            </details>
            <p v-if="gone.length" class="warn">{{ gone.join('、') }} 已从考生名单删除。<button type="button" class="link" @click="exam.candidates = exam.candidates.filter((no) => !gone.includes(no))">移出这场考试</button></p>
          </section>
          <section v-if="!locked">
            <h2>定稿</h2>
            <p class="hint">定稿后生成答题卡和标准答案，再去打印。</p>
            <p v-if="problems.length" class="warn">{{ problems.join('；') }}</p>
            <button type="button" class="primary" :disabled="busy || !!problems.length || !sheet.pages" @click="finalize">定稿并生成答题卡</button>
          </section>
        </div>
      </div>

      <section class="preview">
        <div class="bar">
          <div class="choices" role="group" aria-label="预览">
            <button type="button" :aria-pressed="view === 'paper'" @click="view = 'paper'">试卷</button><button type="button" :aria-pressed="view === 'key'" @click="view = 'key'">参考答案</button><button type="button" :aria-pressed="view === 'card'" @click="view = 'card'">答题卡</button>
          </div>
          <span>{{ pages.length ? `A4 ${pages.length} 页` : '' }}</span>
          <button v-if="view !== 'card'" type="button" class="primary" :disabled="busy || !!problems.length" @click="download(view === 'key')">下载{{ view === 'key' ? '参考答案' : '试卷' }} PDF</button>
          <button v-else-if="locked" type="button" class="primary" @click="toCard">去打印答题卡</button>
        </div>
        <p v-if="message" class="error" role="alert">{{ message }}</p>
        <p v-if="sheet.error" class="error" role="alert">答题卡排不下：{{ sheet.error }}</p>
        <div v-if="pages.length" class="canvas"><SheetPreview :pages="pages" :name="{ paper: '试卷', key: '参考答案', card: '答题卡' }[view]" /></div>
        <p v-else class="empty">{{ view === 'card' && paper.length ? '试卷还有问题没有解决，暂时排不出答题卡。' : '选好题目后，这里显示试卷。' }}</p>
      </section>
    </template>
    <div v-else>
      <p v-if="message" class="error" role="alert">{{ message }}</p>
      <p class="empty">还没有考试，点左边的“新建考试”开始。</p>
    </div>
    <PickDialog v-if="picking" :type="picking.type" :pool="pool(picking)" @close="picking = null" @pick="(append(picking!, $event), (picking = null))" />
  </main>
</template>
