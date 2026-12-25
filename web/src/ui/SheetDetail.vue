<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import type { Pending, Resolved } from '../scan/grade'
import type { Sheet } from '../scan/sheets'
import { copyText } from '../sheet/code'
import { A4 } from '../sheet/metrics'
import type { Rect } from '../sheet/types'
import type { Card, Scan } from '../store'
import Crop from './Crop.vue'

const props = defineProps<{ card: Card; sheet: Sheet; hasNext: boolean }>()
const emit = defineEmits<{ close: []; next: []; resolve: [scan: Scan, resolved: Resolved]; remove: [scan: Scan] }>()

const template = computed(() => props.card.template!)
const front = computed(() => props.sheet.pages[0][0] as Scan | undefined)
const examDraft = ref('')
const examPattern = computed(() => `[0-9]{${template.value.examNo.digits.length}}`)
watch(() => [props.sheet.copy, props.sheet.grade.examNo], () => (examDraft.value = props.sheet.grade.examNo ?? ''), { immediate: true })

const urls = new Map<string, string>()
const urlOf = (s: Scan) => urls.get(s.id) ?? (urls.set(s.id, URL.createObjectURL(s.view)), urls.get(s.id)!)
onUnmounted(() => urls.forEach((u) => URL.revokeObjectURL(u)))

function around(rects: Rect[], dx: number, dy: number, left = dx): Rect {
  const x = Math.min(...rects.map((r) => r.x)) - left
  const y = Math.min(...rects.map((r) => r.y)) - dy
  return { x, y, w: Math.max(...rects.map((r) => r.x + r.w)) + dx - x, h: Math.max(...rects.map((r) => r.y + r.h)) + dy - y }
}

/** 待复核项的截图范围和可选结论 */
function review(p: Pending): { area: Rect; choices: { value: string; text: string }[] } {
  const no = Number(p.key.slice(1))
  const q = template.value.objective.find((o) => o.no === no)
  if (q) return { area: around(q.options, 4, 2.2, 10), choices: [...q.options.map((o) => ({ value: o.value, text: o.value })), { value: '', text: '未作答，计 0 分' }] }
  const s = template.value.subjective.find((o) => o.no === no)!
  return { area: around([s.bar], 5, 7), choices: Array.from({ length: s.score + 1 }, (_, i) => ({ value: String(i), text: String(i) })) }
}
const examArea = computed(() => around(template.value.examNo.digits.flatMap((d) => [d.write, ...d.options]), 3, 0.4))
const pending = computed(() => props.sheet.grade.pending.filter((p) => p.key !== 'exam').map((p) => ({ ...p, ...review(p), scan: props.sheet.pages[p.page - 1][0] })))

/** 人工改过的项目，可以撤销 */
const manual = computed(() =>
  props.sheet.pages.flatMap(([s]) =>
    Object.entries(s?.resolved ?? {}).map(([key, r]) => ({ scan: s, key, text: key === 'exam' ? `考号改为 ${r.value}` : `第 ${key.slice(1)} 题：${r.value === '' ? '未作答' : /^\d/.test(r.value) ? `${r.value} 分` : r.value}` })),
  ),
)

function decide(scan: Scan, key: string, value: string) {
  emit('resolve', scan, { ...scan.resolved, [key]: { value, at: Date.now() } })
}
function undo(scan: Scan, key: string) {
  const { [key]: _, ...rest } = scan.resolved
  emit('resolve', scan, rest)
}
function saveExam() {
  if (front.value && examDraft.value !== props.sheet.grade.examNo) decide(front.value, 'exam', examDraft.value)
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
    t.examNo.digits.forEach((d, i) => {
      const v = scan.reading.examNo?.digits[i]
      if (v != null) out.push({ rect: d.options[v], todo: false })
    })
    t.objective.forEach((q, i) => {
      if (open.has(`q${q.no}`)) out.push({ rect: around(q.options, 1, 0.8), todo: true })
      const o = q.options.find((x) => x.value === grade.objective[i].value)
      if (o) out.push({ rect: o, todo: false })
    })
  }
  t.subjective.forEach((q, i) => {
    if (q.bar.page !== page) return
    if (open.has(`q${q.no}`)) out.push({ rect: q.bar, todo: true })
    const c = q.bar.cells.find((x) => x.value !== null && x.value === grade.subjective[i].score)
    if (c) out.push({ rect: c, todo: false })
  })
  return out
}

const answers = computed(() =>
  template.value.subjective.map((q, i) => ({
    no: q.no,
    full: q.score,
    score: props.sheet.grade.subjective[i].score,
    parts: q.regions.map((r) => ({ page: r.page, area: r, scan: props.sheet.pages[r.page - 1][0] as Scan | undefined })),
  })),
)
</script>

<template>
  <section class="detail">
    <div class="bar">
      <button type="button" @click="emit('close')">返回列表</button>
      <h2>编号 {{ copyText(sheet.copy) }}</h2>
      <span>{{ sheet.todo.length ? sheet.todo.join('，') : sheet.total === null ? '答案没录全，还不能算总分' : `总分 ${sheet.total}` }}</span>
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

        <article v-if="front" :class="{ todo: sheet.conflict || sheet.grade.examNo === null }">
          <h3>
            考号
            <small v-if="sheet.conflict">和另一份重复</small>
            <small v-else-if="sheet.grade.examNo === null">{{ sheet.grade.pending.find((p) => p.key === 'exam')?.reason }}</small>
          </h3>
          <Crop v-if="sheet.conflict || sheet.grade.examNo === null" class="exam" :url="urlOf(front)" :area="examArea" label="准考证号填涂区" />
          <form class="inline" @submit.prevent="saveExam">
            <input v-model.trim="examDraft" name="examNo" type="text" inputmode="numeric" required :pattern="examPattern" :title="`${template.examNo.digits.length} 位数字`" aria-label="考号" />
            <button type="submit" :disabled="examDraft === (sheet.grade.examNo ?? '')">改为这个考号</button>
          </form>
        </article>

        <article v-for="p in pending" :key="p.key" class="todo">
          <h3>{{ p.label }} <small>{{ p.reason }}</small></h3>
          <Crop :url="urlOf(p.scan)" :area="p.area" :label="`${p.label}截图`" />
          <div class="choices" role="group" :aria-label="`${p.label}的结论`">
            <button v-for="c in p.choices" :key="c.value" type="button" @click="decide(p.scan, p.key, c.value)">{{ c.text }}</button>
          </div>
        </article>

        <article v-if="manual.length">
          <h3>人工改过</h3>
          <p v-for="m in manual" :key="m.key">{{ m.text }} <button type="button" class="link" @click="undo(m.scan, m.key)">撤销</button></p>
        </article>

        <article v-for="a in answers" :key="a.no">
          <h3>第 {{ a.no }} 题 <small>{{ a.score === null ? '未定' : `${a.score} 分` }}，满分 {{ a.full }}</small></h3>
          <template v-for="(part, i) in a.parts" :key="i">
            <Crop v-if="part.scan" :url="urlOf(part.scan)" :area="part.area" :label="`第 ${a.no} 题作答，第 ${part.page} 页`" />
            <p v-else class="hint">缺第 {{ part.page }} 页</p>
          </template>
        </article>
      </div>

      <div class="pages">
        <p class="legend"><i class="read" />识别到的位置 <i class="open" />待复核</p>
        <template v-for="(page, i) in sheet.pages" :key="i">
          <figure v-if="page[0]">
            <svg class="sheet" :viewBox="`0 0 ${A4.paper.w} ${A4.paper.h}`" role="img" :aria-label="`第 ${i + 1} 页识别结果`">
              <image :href="urlOf(page[0])" :width="A4.paper.w" :height="A4.paper.h" preserveAspectRatio="none" />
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
