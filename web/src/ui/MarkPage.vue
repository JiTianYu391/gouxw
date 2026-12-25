<script setup lang="ts">
import { computed, nextTick, onMounted, ref, shallowRef, watch } from 'vue'
import { useExam, useUrls } from '../answers'
import { type Mark, markId, type PartialMode, type Role, ROLE_TEXT, roleFor, type Rules, type Task, type TaskResult } from '../scan/marks'
import type { Sheet } from '../scan/sheets'
import { currentCard, reviewer } from '../session'
import { addLog, listLogs, type Log, saveCard, saveMark, type Scan } from '../store'
import Crop from './Crop.vue'
import LogList from './LogList.vue'
import ScorePad from './ScorePad.vue'

const PARTIAL: Record<PartialMode, string> = { zero: '不得分', half: '得一半', fixed: '得固定分', share: '按选对的个数得分' }

const { cards, card, printed, sheets, tasks, ready, message, guard, reload, load } = useExam()
const urlOf = useUrls()
const taskNo = ref<number | null>(null)
const view = ref<'mark' | 'log'>('mark')
const logs = shallowRef<Log[]>([])
const form = ref<HTMLFormElement>()

const task = computed(() => tasks.value.find((k) => k.task === taskNo.value))
const hasBars = computed(() => card.value?.template!.subjective.some((q) => q.bar) ?? false)
const hasMultiple = computed(() => card.value?.template!.objective.some((q) => q.type === 'multiple') ?? false)

interface Item { sheet: Sheet; result: TaskResult; ready: boolean }
/** 这一题的全部答卷；缺考的不用评，缺页的等补齐，人工改过分的不再评 */
function itemsOf(k: Task): Item[] {
  return sheets.value.flatMap((sheet) => {
    if (sheet.grade.absent) return []
    if (k.items.every((q) => sheet.grade.subjective.find((g) => g.no === q.no)?.manual)) return []
    const result = sheet.grade.tasks.find((g) => g.task === k.task)!.result
    return [{ sheet, result, ready: k.items[0].regions.every((r) => sheet.pages[r.page - 1][0]) }]
  })
}
const progress = computed(() =>
  tasks.value.map((k) => {
    const items = itemsOf(k)
    const count = (f: (i: Item) => boolean) => items.filter(f).length
    return { ...k, all: items.length, done: count((i) => i.result.state === 'done'), judge: count((i) => i.result.state === 'judge'), mine: count((i) => i.ready && roleFor(i.result, reviewer.value) !== null) }
  }),
)
const items = computed(() => (task.value ? itemsOf(task.value) : []))
const queue = computed(() => items.value.filter((i) => i.ready && roleFor(i.result, reviewer.value) !== null))
/** 我在这一题评过的，最近的在前 */
const mine = computed(() =>
  items.value
    .flatMap((i) => Object.values(i.result.marks).filter((m): m is Mark => m?.by === reviewer.value).map((m) => ({ ...i, mark: m })))
    .sort((a, b) => b.mark.at - a.mark.at),
)

/** 这一题没有我能评的了：说明原因，并给出下一道有得评的题 */
const finished = computed(() => {
  const count = (f: (i: Item) => boolean) => items.value.filter(f).length
  const [second, judge, missing] = [count((i) => i.result.state === 'second'), count((i) => i.result.state === 'judge'), count((i) => !i.ready)]
  return [
    items.value.length ? '这一题你能评的都评完了。' : '没有需要评的答卷。',
    second && `还有 ${second} 份等另一位老师二评。`,
    judge && `还有 ${judge} 份等第三位老师仲裁。`,
    missing && `有 ${missing} 份缺页，补齐后才能评。`,
  ].filter(Boolean).join('')
})
const next = computed(() => progress.value.find((k) => k.mine && k.task !== taskNo.value))

/** 正在改自己评过的哪一份，null 表示在评新的 */
const editing = ref<{ copy: number; role: Role } | null>(null)
/** 正在评的一份。新识别的答卷插进来时不换，评完才看下一份 */
const holding = ref<number | null>(null)
const current = computed(() => (editing.value ? items.value.find((i) => i.sheet.copy === editing.value!.copy) : (queue.value.find((i) => i.sheet.copy === holding.value) ?? queue.value[0])))
const role = computed<Role | null>(() => editing.value?.role ?? (current.value ? roleFor(current.value.result, reviewer.value) : null))
const before = computed(() => (editing.value && current.value ? current.value.result.marks[editing.value.role] : undefined))
const draft = ref<Record<number, number | null>>({})
const reason = ref('')
const changed = computed(() => !!before.value && task.value!.items.some((q) => draft.value[q.no] !== before.value!.scores[q.no]))
const sum = computed(() => task.value?.items.reduce((s, q) => s + (draft.value[q.no] ?? 0), 0) ?? 0)

watch(
  [taskNo, () => current.value?.sheet.copy, editing, reviewer],
  async () => {
    if (!editing.value) holding.value = current.value?.sheet.copy ?? null
    draft.value = Object.fromEntries(task.value?.items.map((q) => [q.no, before.value?.scores[q.no] ?? null]) ?? [])
    reason.value = ''
    await nextTick()
    form.value?.querySelector('input')?.focus({ preventScroll: true })
  },
)
watch([taskNo, reviewer, currentCard], () => (editing.value = holding.value = null))
watch(currentCard, () =>
  guard(async () => {
    await reload()
    first()
    await reloadLogs()
  }),
)

onMounted(() => guard(async () => {
  await load()
  first()
  await reloadLogs()
}))
const first = () => (taskNo.value = (progress.value.find((k) => k.mine) ?? progress.value[0])?.task ?? null)
async function reloadLogs() {
  logs.value = currentCard.value ? await listLogs(currentCard.value) : []
}

/** 正在评的这几题的原题；单独新建的卡没有 */
const originals = computed(() => task.value?.items.flatMap((q) => printed.value.get(q.no) ?? []) ?? [])
const nos = computed(() => task.value?.items.map((q) => q.no) ?? [])
const show = (scores: Record<number, number>) => (nos.value.length === 1 ? `${scores[nos.value[0]]} 分` : nos.value.map((no) => `${no}题 ${scores[no]} 分`).join('，'))

async function submit() {
  const [k, i, c, r] = [task.value, current.value, card.value, role.value]
  if (!k || !i || !c || !r) return
  const scores: Record<number, number> = {}
  for (const q of k.items) {
    const v = draft.value[q.no]
    if (v === null || !(v >= 0 && v <= q.score) || v * 2 !== Math.round(v * 2)) return void (message.value = `第 ${q.no} 题的分数须在 0 到 ${q.score} 之间，最小 0.5 分一档`)
    scores[q.no] = v
  }
  if (before.value && !changed.value) return void (editing.value = null)
  await guard(async () => {
    const { copy } = i.sheet
    const mark: Mark = { id: markId(c.id, copy, k.task, r), cardId: c.id, copy, task: k.task, role: r, by: reviewer.value, at: Date.now(), scores }
    await saveMark(mark, { cardId: c.id, copy, by: reviewer.value, item: `${k.label} ${ROLE_TEXT[r]}`, from: before.value ? show(before.value.scores) : '未评', to: show(scores), reason: before.value ? reason.value.trim() : ROLE_TEXT[r] })
    editing.value = null
    await reload()
  })
  await reloadLogs()
}
function fill(full: boolean) {
  for (const q of task.value!.items) draft.value[q.no] = full ? q.score : 0
}

const ruleText = (r: Rules) => [
  hasMultiple.value && `多选漏选${PARTIAL[r.partial]}${r.partial === 'fixed' ? ` ${r.partialScore} 分` : ''}`,
  r.double ? `双评，分差超过 ${r.gap} 分仲裁` : '单评',
  hasBars.value && (r.online ? '打分条的题在屏幕上阅' : '打分条看红笔'),
].filter(Boolean).join('；')
async function setRules(change: Partial<Rules>) {
  const c = card.value
  if (!c) return
  const next = { ...c.rules, ...change }
  if (!(next.gap >= 0) || !(next.partialScore >= 0)) return
  await guard(async () => {
    const from = ruleText(c.rules)
    c.rules = next
    await saveCard(c)
    if (sheets.value.length && from !== ruleText(next)) await addLog({ cardId: c.id, copy: 0, by: reviewer.value, item: '阅卷规则', from, to: ruleText(next), reason: '修改设置' })
    if (!task.value) first()
  })
  await reloadLogs()
}
const parts = computed(() => task.value?.items[0].regions.map((r) => ({ area: r, scan: current.value?.sheet.pages[r.page - 1][0] as Scan | undefined })) ?? [])
const checked = (e: Event) => (e.target as HTMLInputElement).checked
const gap = computed({ get: () => card.value!.rules.gap, set: (v) => void setRules({ gap: Number(v) }) })
const partialScore = computed({ get: () => card.value!.rules.partialScore, set: (v) => void setRules({ partialScore: Number(v) }) })
</script>

<template>
  <main v-if="ready" class="scan">
    <aside class="side">
      <p v-if="!cards.length" class="hint">还没有印过的答题卡。先到“答题卡”页下载一次 PDF。</p>
      <template v-else-if="card">
        <label>答题卡
          <select v-model="currentCard" name="card"><option v-for="c in cards" :key="c.id" :value="c.id">{{ c.spec.title }}（{{ c.id }}）</option></select>
        </label>
        <div v-if="progress.length" class="tasks">
          <h2>题目</h2>
          <button v-for="k in progress" :key="k.task" type="button" class="item" :class="{ on: view === 'mark' && k.task === taskNo }" @click="(taskNo = k.task), (view = 'mark')">
            <strong>{{ k.label }}</strong><span>{{ k.full }} 分</span>
            <progress :value="k.done" :max="k.all || 1" />
            <span>已定分 {{ k.done }} / {{ k.all }}<template v-if="k.judge">，待仲裁 {{ k.judge }}</template></span>
          </button>
        </div>
        <fieldset class="rules">
          <legend>规则</legend>
          <label v-if="hasMultiple">多选漏选
            <select :value="card.rules.partial" name="partial" @change="setRules({ partial: ($event.target as HTMLSelectElement).value as PartialMode })"><option v-for="(name, key) in PARTIAL" :key="key" :value="key">{{ name }}</option></select>
          </label>
          <label v-if="hasMultiple && card.rules.partial === 'fixed'">漏选得分<input v-model.lazy="partialScore" name="partialScore" type="number" min="0" step="0.5" /></label>
          <label v-if="hasBars" class="check"><input type="checkbox" name="online" :checked="card.rules.online" @change="setRules({ online: checked($event) })" />有打分条的题也在屏幕上阅</label>
          <label v-if="tasks.length" class="check"><input type="checkbox" name="double" :checked="card.rules.double" @change="setRules({ double: checked($event) })" />双评</label>
          <label v-if="tasks.length && card.rules.double">分差超过几分进仲裁<input v-model.lazy="gap" name="gap" type="number" min="0" step="0.5" /></label>
          <p v-if="tasks.length && card.rules.double" class="hint">分差不超过时取平均分。两位老师要用各自的账号，可以轮流登录这台电脑。</p>
        </fieldset>
        <button type="button" :aria-pressed="view === 'log'" @click="view = view === 'log' ? 'mark' : 'log'">改分日志（{{ logs.length }}）</button>
      </template>
    </aside>

    <section class="results">
      <p v-if="message" class="error" role="alert">{{ message }}</p>
      <template v-if="view === 'log'">
        <div class="bar"><h2>改分日志</h2><span>每次评分、改分、改答案和改规则都有记录，不能删改</span></div>
        <LogList v-if="logs.length" :logs="logs" whole />
        <p v-else class="empty">还没有记录。</p>
      </template>
      <p v-else-if="card && !tasks.length" class="empty">这张卡的题都由打分条给分，识别后直接出分。想改在屏幕上阅，勾选左边的“有打分条的题也在屏幕上阅”。</p>
      <p v-else-if="card && !sheets.length" class="empty">还没有答卷。先到“扫描识别”页上传。</p>
      <div v-else-if="task" class="marking">
        <div class="paper">
          <div class="bar">
            <h2>{{ task.label }}</h2>
            <span v-if="current">{{ editing ? `改自己评过的一份` : `${ROLE_TEXT[role!]}，还有 ${queue.length} 份` }}</span>
          </div>
          <template v-if="current">
            <template v-for="(p, i) in parts" :key="`${current.sheet.copy}-${i}`"><Crop v-if="p.scan" :url="urlOf(p.scan)" :area="p.area" :label="`${task.label}作答，第 ${p.area.page} 页`" /></template>
          </template>
          <div v-else class="empty">
            <p>{{ finished }}</p>
            <button v-if="next" type="button" class="primary" @click="taskNo = next.task">接着评{{ next.label }}</button>
          </div>
          <details v-if="originals.length" class="original" open>
            <summary>题目和参考答案</summary>
            <div v-for="x in originals" :key="x.no">
              <p class="pre"><b>{{ x.no }}.</b> {{ x.question.stem }}</p>
              <img v-if="x.question.figure" :src="x.question.figure.src" alt="题目配图" />
              <p class="pre"><b>参考答案：</b>{{ x.question.answer || '没有填' }}</p>
              <p v-if="x.question.analysis" class="pre"><b>解析：</b>{{ x.question.analysis }}</p>
            </div>
          </details>
        </div>

        <div class="panel">
          <form v-if="current" ref="form" @submit.prevent="submit">
            <p v-if="role === 3" class="lock">两人评分相差较大：一评 {{ show(current.result.marks[1]!.scores) }}，二评 {{ show(current.result.marks[2]!.scores) }}。以仲裁分为准。</p>
            <ScorePad v-for="q in task.items" :key="q.no" v-model="draft[q.no]" :label="`第 ${q.no} 题`" :full="q.score" />
            <p v-if="task.items.length > 1" class="quick"><button type="button" @click="fill(true)">全对</button><button type="button" @click="fill(false)">全错</button><span>合计 {{ sum }} / {{ task.full }}</span></p>
            <label v-if="changed">改分原因<input v-model="reason" name="reason" type="text" required /></label>
            <div class="actions">
              <button v-if="editing" type="button" @click="editing = null">取消</button>
              <button type="submit" class="primary">{{ editing ? '保存' : '提交，看下一份' }}</button>
            </div>
            <p class="hint">输入分数后按回车提交。</p>
          </form>
          <div v-if="mine.length" class="done">
            <h3>我评过的 {{ mine.length }} 份</h3>
            <button v-for="(m, n) in mine.slice(0, 12)" :key="m.mark.id" type="button" class="item" :class="{ on: editing?.copy === m.sheet.copy && editing.role === m.mark.role }" @click="editing = { copy: m.sheet.copy, role: m.mark.role }">
              {{ n === 0 ? '上一份' : `往前第 ${n + 1} 份` }}<span>{{ task.items.reduce((s, q) => s + m.mark.scores[q.no], 0) }} 分</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  </main>
</template>
