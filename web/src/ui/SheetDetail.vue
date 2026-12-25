<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { describe, nameOfKey, useUrls } from '../answers'
import type { Pending } from '../scan/grade'
import { type Sheet, statusOf } from '../scan/sheets'
import { copyText } from '../sheet/code'
import { A4 } from '../sheet/metrics'
import type { Rect } from '../sheet/types'
import type { Card, Scan } from '../store'
import Crop from './Crop.vue'

const props = defineProps<{ card: Card; sheet: Sheet; hasNext: boolean; who: string }>()
const emit = defineEmits<{ close: []; next: []; resolve: [key: string, value: string | null, reason: string]; remove: [scan: Scan] }>()

const template = computed(() => props.card.template!)
const front = computed(() => props.sheet.pages[0][0] as Scan | undefined)
const examDraft = ref('')
const examPattern = computed(() => `[0-9]{${template.value.examNo.digits.length}}`)
watch(() => [props.sheet.copy, props.sheet.grade.examNo], () => (examDraft.value = props.sheet.grade.examNo ?? ''), { immediate: true })

const urlOf = useUrls()
/** 多选题要选几个再确定，先记在这里 */
const picked = ref<Record<string, string[]>>({})
const toggle = (key: string, v: string) => (picked.value[key] = (picked.value[key] ?? []).includes(v) ? picked.value[key].filter((x) => x !== v) : [...(picked.value[key] ?? []), v].sort())

function around(rects: Rect[], dx: number, dy: number, left = dx): Rect {
  const x = Math.min(...rects.map((r) => r.x)) - left
  const y = Math.min(...rects.map((r) => r.y)) - dy
  return { x, y, w: Math.max(...rects.map((r) => r.x + r.w)) + dx - x, h: Math.max(...rects.map((r) => r.y + r.h)) + dy - y }
}

/** 待复核项的截图范围和可选结论；many 表示可以选多个 */
function review(p: Pending): { area: Rect; many?: boolean; choices: { value: string; text: string }[] } {
  if (p.key === 'absent') return { area: around([template.value.absent!], 6, 3, 38), choices: [{ value: '1', text: '缺考' }, { value: '0', text: '没有缺考' }] }
  const no = Number(p.key.slice(1))
  const q = template.value.objective.find((o) => o.no === no)
  if (q) return { area: around(q.options, 4, 2.2, 10), many: q.type === 'multiple', choices: [...q.options.map((o) => ({ value: o.value, text: o.value })), { value: '', text: '未作答，计 0 分' }] }
  const s = template.value.subjective.find((o) => o.no === no)!
  return { area: around([s.bar!], 5, 7), choices: Array.from({ length: s.score + 1 }, (_, i) => ({ value: String(i), text: String(i) })) }
}
const examTodo = computed(() => props.sheet.conflict || props.sheet.stranger || props.sheet.grade.examNo === null)
const examArea = computed(() => around(template.value.examNo.digits.flatMap((d) => [d.write, ...d.options]), 3, 0.4))
const pending = computed(() => props.sheet.grade.pending.filter((p) => p.key !== 'exam').map((p) => ({ ...p, ...review(p), scan: props.sheet.pages[p.page - 1][0] })))

/** 人工改过的项目，可以撤销 */
const manual = computed(() =>
  props.sheet.pages.flatMap(([s]) => Object.entries(s?.resolved ?? {}).map(([key, r]) => ({ key, text: `${nameOfKey(key)}：${describe(key, r.value)}` }))),
)

function saveExam() {
  if (front.value && examDraft.value !== props.sheet.grade.examNo) emit('resolve', 'exam', examDraft.value, '改考号')
}
function keepOnly(page: Scan[], keep: Scan) {
  if (confirm('只保留这张，删除这一页的其他图？')) page.filter((s) => s !== keep).forEach((s) => emit('remove', s))
}

/** 叠加在页面上的识别位置 */
function marks(page: number): { rect: Rect; todo: boolean }[] {
  const [scan] = props.sheet.pages[page - 1]
  const t = template.value
  const { grade } = props.sheet
  const open = new Set(grade.pending.map((p) => p.key))
  const out: { rect: Rect; todo: boolean }[] = []
  if (page === 1) {
    if (open.has('exam')) out.push({ rect: examArea.value, todo: true })
    if (t.absent && (grade.absent || open.has('absent'))) out.push({ rect: t.absent, todo: open.has('absent') })
    t.examNo.digits.forEach((d, i) => {
      const v = scan.reading.examNo?.digits[i]
      if (v != null) out.push({ rect: d.options[v], todo: false })
    })
    t.objective.forEach((q, i) => {
      if (open.has(`q${q.no}`)) out.push({ rect: around(q.options, 1, 0.8), todo: true })
      for (const c of grade.objective[i].value ?? '') out.push({ rect: q.options.find((x) => x.value === c)!, todo: false })
    })
  }
  t.subjective.forEach((q, i) => {
    if (q.page !== page || !q.bar) return
    if (open.has(`q${q.no}`)) out.push({ rect: q.bar, todo: true })
    const c = q.bar.cells.find((x) => x.value !== null && x.value === grade.subjective[i].score)
    if (c) out.push({ rect: c, todo: false })
  })
  return out
}

const answers = computed(() =>
  template.value.subjective.filter((q) => q.no === q.task).map((q) => {
    const group = template.value.subjective.filter((x) => x.task === q.task)
    const scores = props.sheet.grade.subjective.filter((x) => group.some((g) => g.no === x.no)).map((x) => x.score)
    return {
      no: q.no,
      name: group.length > 1 ? `第 ${q.no}–${group[group.length - 1].no} 题` : `第 ${q.no} 题`,
      full: group.reduce((s, x) => s + x.score, 0),
      score: scores.some((v) => v === null) ? null : scores.reduce<number>((s, v) => s + v!, 0),
      parts: q.regions.map((r) => ({ page: r.page, area: r, scan: props.sheet.pages[r.page - 1][0] as Scan | undefined })),
    }
  }),
)
</script>

<template>
  <section class="detail">
    <div class="bar">
      <button type="button" @click="emit('close')">返回列表</button>
      <h2>编号 {{ copyText(sheet.copy) }}</h2>
      <span>{{ sheet.total === null ? statusOf(sheet) : `总分 ${sheet.total}` }}</span>
      <button v-if="hasNext" type="button" class="primary" @click="emit('next')">下一份待处理</button>
    </div>

    <div class="split">
      <div class="reviews">
        <template v-for="(page, i) in sheet.pages" :key="i">
          <article v-if="page.length > 1" class="todo">
            <h3>第 {{ i + 1 }} 页有 {{ page.length }} 张，请留下正确的一张</h3>
            <div v-for="s in page" :key="s.id" class="dup">
              <Crop :url="urlOf(s)" :area="{ x: 0, y: 0, w: 210, h: 85 }" :label="s.fileName" />
              <p>{{ s.fileName }} <button type="button" @click="keepOnly(page, s)">只保留这张</button></p>
            </div>
          </article>
        </template>

        <article v-if="front" :class="{ todo: examTodo }">
          <h3>
            考号
            <small v-if="sheet.conflict">和另一份重复</small>
            <small v-else-if="sheet.stranger">不在这场考试的名单里。填错了就改正；确实来考了，到“考试”页把这个人加进名单</small>
            <small v-else-if="sheet.grade.examNo === null">{{ sheet.grade.pending.find((p) => p.key === 'exam')?.reason }}</small>
            <small v-else>{{ who }}</small>
          </h3>
          <Crop v-if="examTodo" class="exam" :url="urlOf(front)" :area="examArea" label="准考证号填涂区" />
          <form class="inline" @submit.prevent="saveExam">
            <input v-model.trim="examDraft" name="examNo" type="text" inputmode="numeric" required :pattern="examPattern" :title="`${template.examNo.digits.length} 位数字`" aria-label="考号" />
            <button type="submit" :disabled="examDraft === (sheet.grade.examNo ?? '')">改为这个考号</button>
          </form>
        </article>

        <article v-for="p in pending" :key="p.key" class="todo">
          <h3>{{ p.label }} <small>{{ p.reason }}</small></h3>
          <Crop :url="urlOf(p.scan)" :area="p.area" :label="`${p.label}截图`" />
          <div class="choices" role="group" :aria-label="`${p.label}的结论`">
            <template v-if="p.many">
              <button v-for="c in p.choices.slice(0, -1)" :key="c.value" type="button" :aria-pressed="picked[p.key]?.includes(c.value) ?? false" @click="toggle(p.key, c.value)">{{ c.text }}</button>
              <button type="button" class="primary" :disabled="!picked[p.key]?.length" @click="emit('resolve', p.key, picked[p.key].join(''), `复核：${p.reason}`)">确定</button>
              <button type="button" @click="emit('resolve', p.key, '', `复核：${p.reason}`)">未作答，计 0 分</button>
            </template>
            <template v-else><button v-for="c in p.choices" :key="c.value" type="button" @click="emit('resolve', p.key, c.value, `复核：${p.reason}`)">{{ c.text }}</button></template>
          </div>
        </article>

        <article v-if="manual.length">
          <h3>人工改过</h3>
          <p v-for="m in manual" :key="m.key">{{ m.text }} <button type="button" class="link" @click="emit('resolve', m.key, null, '撤销')">撤销</button></p>
        </article>

        <article v-for="a in answers" :key="a.no">
          <h3>{{ a.name }} <small>{{ a.score === null ? '未定' : `${a.score} 分` }}，满分 {{ a.full }}</small></h3>
          <template v-for="(part, i) in a.parts" :key="i">
            <Crop v-if="part.scan" :url="urlOf(part.scan)" :area="part.area" :label="`${a.name}作答，第 ${part.page} 页`" />
            <p v-else class="hint">缺第 {{ part.page }} 页</p>
          </template>
        </article>
      </div>

      <div class="pages">
        <p class="legend"><i class="read" />识别到的位置 <i class="open" />待复核</p>
        <template v-for="(page, i) in sheet.pages" :key="i">
          <figure v-if="page[0]">
            <svg class="sheet" :viewBox="`0 0 ${A4.paper.w} ${A4.paper.h}`" role="img" :aria-label="`第 ${i + 1} 页识别结果`">
              <image v-if="urlOf(page[0])" :href="urlOf(page[0])" :width="A4.paper.w" :height="A4.paper.h" preserveAspectRatio="none" />
              <rect v-for="(m, k) in marks(i + 1)" :key="k" :class="m.todo ? 'open' : 'read'" :x="m.rect.x - 0.4" :y="m.rect.y - 0.4" :width="m.rect.w + 0.8" :height="m.rect.h + 0.8" />
            </svg>
            <figcaption>
              {{ page[0].fileName }}，{{ page[0].reading.kind === 'photo' ? '照片' : '扫描件' }}，{{ page[0].reading.quality.dpi }} DPI，原图倾斜 {{ page[0].reading.quality.skew }}°
              <button type="button" class="link" @click="emit('remove', page[0])">删除这页</button>
            </figcaption>
          </figure>
          <p v-else class="missing">还没有收到第 {{ i + 1 }} 页</p>
        </template>
      </div>
    </div>
  </section>
</template>
