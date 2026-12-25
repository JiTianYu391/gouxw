<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { copyText, MAX_COPY } from '../sheet/code'
import { loadFont } from '../sheet/fonts'
import { layoutSheet, totalScore } from '../sheet/layout'
import type { SheetLayout, StyleId } from '../sheet/types'
import { saveFile } from '../answers'
import { currentCard } from '../session'
import { type Card, cardFromTemplate, countScans, createCard, issueCopies, listCards, listExams, removeCard, saveCard } from '../store'
import type { Exam } from '../exam/compose'
import SheetForm from './SheetForm.vue'
import SheetPreview from './SheetPreview.vue'

const MAX_BATCH = 500

const cards = ref<Card[]>([])
const currentId = ref('')
const ready = ref(false)
const busy = ref(false)
const actualSize = ref(false)
const message = ref('')
const pending = ref<'pdf' | 'json' | null>(null)
const copies = ref(10)

const exams = ref<Exam[]>([])
const card = computed(() => cards.value.find((c) => c.id === currentId.value))
const exam = computed(() => exams.value.find((e) => e.id === card.value?.examId))
const locked = computed(() => !!card.value?.lockedAt)
const result = computed<{ layout?: SheetLayout; error?: string }>(() => {
  if (!card.value) return {}
  try {
    return { layout: layoutSheet(card.value.id, card.value.spec) }
  } catch (e) {
    return { error: (e as Error).message }
  }
})
const twoSided = computed(() => result.value.layout?.pages.length === 2)
const copiesOk = computed(() => Number.isInteger(copies.value) && copies.value >= 1 && copies.value <= Math.min(MAX_BATCH, MAX_COPY - (card.value?.issued ?? 0)))
const range = computed(() => {
  const from = (card.value?.issued ?? 0) + 1
  return copies.value === 1 ? copyText(from) : `${copyText(from)} 到 ${copyText(from + copies.value - 1)}`
})

onMounted(async () => {
  await guard(async () => {
    ;[cards.value, exams.value] = await Promise.all([listCards(), listExams()])
    // 从“考试”页过来时直接打开那张卡
    currentId.value = (cards.value.find((c) => c.id === currentCard.value) ?? cards.value[0])?.id ?? ''
  })
  ready.value = true
})

async function guard(run: () => Promise<void>) {
  message.value = ''
  try {
    await run()
  } catch (e) {
    message.value = (e as Error).message
  }
}

async function add(from: Card | StyleId) {
  await show(createCard(from))
}

async function show(c: Card) {
  await saveCard(c)
  cards.value.unshift(c)
  currentId.value = c.id
}

async function importTemplate(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  await guard(async () => {
    const c = cardFromTemplate(await file.text())
    if (cards.value.some((x) => x.id === c.id)) throw new Error(`这台设备上已经有 ${c.id}，不用导入`)
    await show(c)
  })
}

let timer = 0
watch(
  () => JSON.stringify(card.value?.spec),
  (_, old) => {
    const c = card.value
    if (!c || c.lockedAt || old === undefined) return
    clearTimeout(timer)
    timer = window.setTimeout(() => guard(() => saveCard(Object.assign(c, { updatedAt: Date.now() }))), 300)
  },
)

const save = (name: string, type: string, data: BlobPart) => saveFile(name, new Blob([data], { type }))

async function lock(c: Card, layout: SheetLayout) {
  if (c.lockedAt) return
  clearTimeout(timer)
  c.lockedAt = Date.now()
  c.template = layout.template
  await saveCard(c)
}

function download(kind: 'pdf' | 'json') {
  if (kind === 'json' && locked.value) return void exportCard('json')
  // 由考试生成的卡，第一次按考生人数印
  const people = exam.value?.candidates.length
  if (people && !card.value!.issued) copies.value = Math.min(people, MAX_BATCH)
  pending.value = kind
}

async function exportCard(kind: 'pdf' | 'json') {
  const c = card.value
  const layout = result.value.layout
  if (!c || !layout || (kind === 'pdf' && !copiesOk.value)) return
  pending.value = null
  busy.value = true
  await guard(async () => {
    const { title } = layout.template
    if (kind === 'json') {
      await lock(c, layout)
      save(`${title}_${c.id}.json`, 'application/json', JSON.stringify(c.template, null, 2))
      return
    }
    const { renderPdf } = await import('../sheet/pdf')
    // 先试排一份，字库缺字时不锁定、不占编号
    await renderPdf([layout], loadFont)
    await lock(c, layout)
    const first = await issueCopies(c.id, copies.value)
    c.issued = first + copies.value - 1
    const pdf = await renderPdf(Array.from({ length: copies.value }, (_, i) => layoutSheet(c.id, c.spec, first + i)), loadFont)
    save(`${title}_${c.id}_${copyText(first)}-${copyText(c.issued)}.pdf`, 'application/pdf', pdf as BlobPart)
  })
  busy.value = false
}

async function remove(c: Card) {
  const n = await countScans(c.id)
  const notes = [n && `已识别的 ${n} 页答卷和评分会一起删除。`, c.lockedAt && '印出的答题卡将无法识别，除非另存了坐标模板。']
  if (!confirm(`删除“${c.spec.title}”（${c.id}）？${notes.filter(Boolean).join('')}`)) return
  await guard(async () => {
    await removeCard(c.id)
    cards.value = cards.value.filter((x) => x.id !== c.id)
    if (currentId.value === c.id) currentId.value = cards.value[0]?.id ?? ''
  })
}

const time = (t: number) => new Date(t).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
const state = (c: Card) => (c.imported ? '导入，仅识别' : c.issued ? `已印 ${c.issued} 份` : c.lockedAt ? '已锁定' : '草稿')
</script>

<template>
  <main v-if="ready" class="cards">
    <nav class="side" aria-label="答题卡列表">
      <button type="button" class="primary" @click="guard(() => add('monthly'))">新建月考版</button>
      <button type="button" class="primary" @click="guard(() => add('unified'))">新建统考版</button>
      <ul>
        <li v-for="c in cards" :key="c.id" :class="{ on: c.id === currentId }">
          <button type="button" class="item" :aria-current="c.id === currentId" @click="currentId = c.id">
            <strong>{{ c.spec.title || '未命名' }}</strong>
            <span>{{ c.id }}，{{ state(c) }}</span>
          </button>
          <button v-if="!c.examId" type="button" class="link" :aria-label="`删除 ${c.id}`" @click="remove(c)">删除</button>
        </li>
      </ul>
      <label class="button">导入坐标模板<input type="file" accept=".json,application/json" @change="importTemplate" /></label>
      <p class="hint">要在另一台设备上识别，先在这里下载坐标模板，再到那台设备导入。</p>
    </nav>

    <template v-if="card">
      <div class="editor">
        <p v-if="card.imported" class="lock">从坐标模板导入，只用于识别。要再印，请到原来的设备上下载，避免编号重复。</p>
        <p v-else-if="locked" class="lock">
          {{ time(card.lockedAt!) }} 已下载，结构已锁定。要修改请复制为新卡。
          <button type="button" @click="guard(() => add(card!))">复制为新卡</button>
        </p>
        <p v-if="exam && !locked" class="lock">由考试“{{ exam.title }}”生成。这里可以改版式、文字和作答框高度；题数和分值跟着试卷走，要改请到“考试”页撤回定稿。</p>
        <SheetForm v-model="card.spec" :locked="locked" :fixed="!!card.examId" />
      </div>

      <section class="preview">
        <div class="bar">
          <span>A4 {{ twoSided ? '正反面' : '单面' }}，满分 {{ totalScore(card.spec) }} 分</span>
          <button type="button" :aria-pressed="actualSize" @click="actualSize = !actualSize">{{ actualSize ? '适应宽度' : '实际大小' }}</button>
          <button type="button" :disabled="!result.layout || busy" @click="download('json')">下载坐标模板</button>
          <button type="button" class="primary" :disabled="!result.layout || busy || card.imported" @click="download('pdf')">{{ busy ? '正在生成…' : '下载 PDF' }}</button>
        </div>
        <p v-if="message" class="error" role="alert">{{ message }}</p>
        <p v-if="result.error" class="error" role="alert">{{ result.error }}</p>
        <div v-if="result.layout" class="canvas" :class="{ actual: actualSize }"><SheetPreview :pages="result.layout.pages" name="答题卡" /></div>
      </section>
    </template>
    <div v-else>
      <p v-if="message" class="error" role="alert">{{ message }}</p>
      <p class="empty">还没有答题卡。在“考试”页定稿后会自动生成；也可以点左边的按钮单独新建。</p>
    </div>
  </main>

  <div v-if="pending && card" class="mask" @click.self="pending = null" @keydown.esc="pending = null">
    <form class="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title" @submit.prevent="exportCard(pending)">
      <h2 id="dialog-title">{{ pending === 'pdf' ? '下载 PDF' : '下载坐标模板' }}</h2>
      <template v-if="pending === 'pdf'">
        <label>份数<input v-model.number="copies" name="copies" type="number" min="1" :max="MAX_BATCH" autofocus /></label>
        <p v-if="exam?.candidates.length">这场考试有 {{ exam.candidates.length }} 名考生，可以多印几份备用。</p>
        <p v-if="copiesOk">这次的编号是 {{ range }}。每份编号不同，正反面靠它配对，所以请按人数下载，不要拿一份去复印。</p>
        <p v-else class="error">份数须为 1 到 {{ Math.min(MAX_BATCH, MAX_COPY - card.issued) }} 的整数。</p>
        <p>打印时选 A4 纸、实际大小（100%）{{ twoSided ? '、双面打印、沿长边翻转' : '、单面打印' }}。</p>
      </template>
      <p v-if="!locked">下载后结构锁定，题数、分值和版式不能再改。以后要改，可以复制为新卡。</p>
      <div class="actions">
        <button type="button" @click="pending = null">取消</button>
        <button type="submit" class="primary" :disabled="pending === 'pdf' && !copiesOk">{{ locked ? '下载' : '锁定并下载' }}</button>
      </div>
    </form>
  </div>
</template>
