<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { loadFont } from './sheet/fonts'
import { layoutSheet, totalScore } from './sheet/layout'
import type { SheetLayout } from './sheet/types'
import { type Card, createCard, DEFAULT_COMMUNITY, getCommunity, listCards, removeCard, saveCard, setCommunity } from './store'
import SheetForm from './ui/SheetForm.vue'
import SheetPreview from './ui/SheetPreview.vue'

const cards = ref<Card[]>([])
const currentId = ref('')
const community = ref(DEFAULT_COMMUNITY)
const ready = ref(false)
const busy = ref(false)
const actualSize = ref(false)
const message = ref('')
const pending = ref<'pdf' | 'json' | null>(null)

const card = computed(() => cards.value.find((c) => c.id === currentId.value))
const locked = computed(() => !!card.value?.lockedAt)
const systemName = computed(() => `${community.value}实习考试系统`)
const result = computed<{ layout?: SheetLayout; error?: string }>(() => {
  if (!card.value) return {}
  try {
    return { layout: layoutSheet(card.value.id, card.value.spec) }
  } catch (e) {
    return { error: (e as Error).message }
  }
})

watch(systemName, (n) => (document.title = `答题卡制作 - ${n}`), { immediate: true })

onMounted(async () => {
  try {
    community.value = await getCommunity()
    cards.value = await listCards()
    if (!cards.value.length) await add()
    else currentId.value = cards.value[0].id
  } catch (e) {
    message.value = `无法读取本机数据：${(e as Error).message}`
  }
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

async function add(from?: Card) {
  const c = createCard(community.value, from)
  await saveCard(c)
  cards.value.unshift(c)
  currentId.value = c.id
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

async function renameCommunity(e: Event) {
  const name = (e.target as HTMLInputElement).value.trim() || DEFAULT_COMMUNITY
  const old = community.value
  if (name === old) return
  await guard(async () => {
    community.value = name
    await setCommunity(name)
    for (const c of cards.value) {
      if (c.lockedAt || !c.spec.queryLine.includes(old)) continue
      c.spec.queryLine = c.spec.queryLine.replaceAll(old, name)
      await saveCard(c)
    }
  })
}

function download(kind: 'pdf' | 'json') {
  if (locked.value) return void exportCard(kind)
  pending.value = kind
}

async function exportCard(kind: 'pdf' | 'json') {
  pending.value = null
  const c = card.value
  const layout = result.value.layout
  if (!c || !layout) return
  busy.value = true
  await guard(async () => {
    const data = kind === 'pdf' ? await (await import('./sheet/pdf')).renderPdf(layout, loadFont) : JSON.stringify(layout.template, null, 2)
    if (!c.lockedAt) {
      clearTimeout(timer)
      c.lockedAt = Date.now()
      await saveCard(c)
    }
    const url = URL.createObjectURL(new Blob([data as BlobPart], { type: kind === 'pdf' ? 'application/pdf' : 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `${layout.template.title.replace(/[\\/:*?"<>|]/g, '_')}_${c.id}.${kind}`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  })
  busy.value = false
}

async function remove(c: Card) {
  const note = c.lockedAt ? '这张卡已经下载过，删除后将无法识别已打印的答题卡，除非另存了 JSON 坐标模板。' : ''
  if (!confirm(`删除“${c.spec.title}”（${c.id}）？${note}`)) return
  await guard(async () => {
    await removeCard(c.id)
    cards.value = cards.value.filter((x) => x.id !== c.id)
    if (currentId.value === c.id) currentId.value = cards.value[0]?.id ?? ''
  })
}

const time = (t: number) => new Date(t).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
</script>

<template>
  <header class="top">
    <h1>{{ systemName }}</h1>
    <label>社区名称<input :value="community" name="community" type="text" @change="renameCommunity" /></label>
  </header>

  <main v-if="ready">
    <nav aria-label="答题卡列表">
      <button type="button" class="primary" @click="guard(() => add())">新建答题卡</button>
      <ul>
        <li v-for="c in cards" :key="c.id" :class="{ on: c.id === currentId }">
          <button type="button" class="item" :aria-current="c.id === currentId" @click="currentId = c.id">
            <strong>{{ c.spec.title || '未命名' }}</strong>
            <span>{{ c.id }}，{{ c.lockedAt ? '已锁定' : '草稿' }}</span>
          </button>
          <button type="button" class="link" :aria-label="`删除 ${c.id}`" @click="remove(c)">删除</button>
        </li>
      </ul>
      <p class="hint">数据只保存在这台设备的浏览器里，清除浏览器数据会一并删除。</p>
    </nav>

    <template v-if="card">
      <div class="editor">
        <p v-if="locked" class="lock">
          {{ time(card.lockedAt!) }} 已下载，结构已锁定。要修改请复制为新卡。
          <button type="button" @click="guard(() => add(card))">复制为新卡</button>
        </p>
        <SheetForm v-model="card.spec" :locked="locked" />
      </div>

      <section class="preview">
        <div class="bar">
          <span>A3 横版两栏，满分 {{ totalScore(card.spec) }} 分</span>
          <button type="button" :aria-pressed="actualSize" @click="actualSize = !actualSize">{{ actualSize ? '适应宽度' : '实际大小' }}</button>
          <button type="button" :disabled="!result.layout || busy" @click="download('json')">下载坐标模板</button>
          <button type="button" class="primary" :disabled="!result.layout || busy" @click="download('pdf')">{{ busy ? '正在生成…' : '下载 PDF' }}</button>
        </div>
        <p v-if="message" class="error" role="alert">{{ message }}</p>
        <p v-if="result.error" class="error" role="alert">{{ result.error }}</p>
        <div v-if="result.layout" class="canvas" :class="{ actual: actualSize }"><SheetPreview :layout="result.layout" /></div>
      </section>
    </template>
    <p v-else class="empty">还没有答题卡，点“新建答题卡”开始。</p>
  </main>

  <div v-if="pending" class="mask" @click.self="pending = null" @keydown.esc="pending = null">
    <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="lock-title">
      <h2 id="lock-title">下载后将锁定结构</h2>
      <p>题数、分值和版式不能再改，保证印出的卡与识别模板一致。以后要改，可以复制为新卡。</p>
      <p>打印时选 A3 纸、实际大小（100%），不要选“适应页面”。</p>
      <div class="actions">
        <button type="button" @click="pending = null">取消</button>
        <button type="button" class="primary" @click="exportCard(pending)">锁定并下载</button>
      </div>
    </div>
  </div>
</template>
