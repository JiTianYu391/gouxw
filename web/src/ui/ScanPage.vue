<script setup lang="ts">
import { computed, nextTick, onActivated, onDeactivated, ref, shallowRef, watch } from 'vue'
import { useExam } from '../answers'
import { recognizeInWorker } from '../scan/engine'
import { formatAnswers, parseAnswers } from '../scan/grade'
import { loadPages } from '../scan/load'
import type { Options } from '../scan/recognize'
import { statusOf } from '../scan/sheets'
import { FAILURE_TEXT } from '../scan/types'
import { currentCard, progress, received, reviewer } from '../session'
import { copyText } from '../sheet/code'
import { addFailed, addLog, addScan, type Failed, listFailed, openImage, removeFailed, removeScan, saveCard, type Scan } from '../store'
import SheetDetail from './SheetDetail.vue'

const { cards, card, sheets, absentees, whoIs, people, questions, ready, message, guard, reload, load, decide } = useExam()
const failed = shallowRef<Failed[]>([])
const openCopy = ref<number | null>(null)
const summary = ref('')
/** 刚拍的这一张的结果 */
const shot = ref<{ ok: boolean; text: string } | null>(null)
const dragging = ref(false)
/** 手动指定失败页是哪一份 */
const assign = ref<{ id: string; copy: number; page: number } | null>(null)

const open = computed(() => sheets.value.find((s) => s.copy === openCopy.value))
const todo = computed(() => sheets.value.filter((s) => s.todo.length))
const next = computed(() => todo.value.find((s) => s.copy !== openCopy.value))
const answered = computed(() => card.value?.answers.filter(Boolean).length ?? 0)
const unmarked = computed(() => sheets.value.some((s) => s.unmarked || s.judging))
/** 表格里解答题一题一列，填空题一组一列 */
const columns = computed(() => {
  const t = card.value?.template
  if (!t) return []
  return t.subjective.filter((q) => q.no === q.task).map((q) => {
    const nos = t.subjective.filter((x) => x.task === q.task).map((x) => x.no)
    return { task: q.task, name: nos.length > 1 ? `${nos[0]}–${nos[nos.length - 1]} 题` : `${q.no} 题`, nos }
  })
})
const columnScore = (s: (typeof sheets.value)[number], nos: number[]) => {
  const list = s.grade.subjective.filter((q) => nos.includes(q.no)).map((q) => q.score)
  return list.some((v) => v === null) ? '—' : list.reduce<number>((a, v) => a + v!, 0)
}

const answerText = ref('')
const answerError = ref('')
const answerHint = computed(() => (questions.value.some((q) => q.type === 'multiple') ? '例如 1-5 DBADC 16 ACD 17 AB，多选每题隔开写' : '例如 1-5 DBADC 6-10 BABDA'))
const showAnswers = () => (answerText.value = card.value ? formatAnswers(card.value.answers, questions.value) : '')

// 切到别的页时本页保留着，识别不中断；切回来重新取数据
let visible = true
onDeactivated(() => (visible = false))
onActivated(() => {
  visible = true
  return guard(async () => {
    failed.value = await listFailed()
    await load()
    if (!answerError.value) showAnswers()
  })
})
watch(currentCard, async () => {
  openCopy.value = null
  answerError.value = ''
  showAnswers()
  await reload()
})

// 打开详情时回到顶部；返回列表时回到原来那一行
watch(openCopy, async (now, before) => {
  await nextTick()
  if (now !== null) window.scrollTo(0, 0)
  else if (before !== null) document.getElementById(`sheet-${before}`)?.scrollIntoView({ block: 'center' })
})

async function saveAnswers() {
  const c = card.value
  if (!c) return
  const { answers, error } = parseAnswers(answerText.value, questions.value)
  answerError.value = error ?? ''
  if (error) return
  const old = questions.value.map((_, i) => c.answers[i] ?? '')
  const diff = questions.value.map((q, i) => ({ no: q.no, from: old[i], to: answers[i] })).filter((d) => d.from !== d.to)
  if (!diff.length) return void showAnswers()
  await guard(async () => {
    c.answers = answers.some(Boolean) ? answers : []
    await saveCard(c)
    // 第一次录入不算改分；之后再改会影响全部答卷，要留记录
    if (old.some(Boolean)) {
      const list = (f: 'from' | 'to') => (diff.length > 10 ? `${diff.length} 题` : diff.map((d) => `${d.no}.${d[f] || '空'}`).join(' '))
      await addLog({ cardId: c.id, copy: 0, by: reviewer.value, item: '标准答案', from: list('from'), to: list('to'), reason: '修改答案' })
    }
    showAnswers()
  })
}

/** 识别一张图并存下结果；失败的也存下，刷新后仍在 */
async function recognizeOne(bitmap: ImageBitmap, fileName: string, options: Options): Promise<Scan | Failed> {
  const base = { id: crypto.randomUUID(), fileName, createdAt: Date.now() }
  const { result, image } = await recognizeInWorker(bitmap, cards.value.map((c) => c.template!), options)
  if (result.ok) {
    return addScan({ ...base, ...result.code, view: image, reading: result.reading, resolved: {} })
  }
  // 当场拍的失败了会马上提示重拍，不用存；批量上传的要留着，免得漏掉
  const f: Failed = { ...base, failure: result.failure, detail: result.detail ?? null, code: result.code, source: image }
  if (!options.photo) await addFailed(f)
  return f
}

const isScan = (r: Scan | Failed): r is Scan => 'reading' in r
const explain = (f: Failed) => (f.detail ? `${f.detail}。` : '') + FAILURE_TEXT[f.failure]

async function upload(files: File[], photo = false) {
  if (!files.length || progress.value) return
  message.value = summary.value = ''
  shot.value = null
  const p = (progress.value = { done: 0, total: files.length, ok: 0, bad: 0 })
  const seen = new Map<string, number>()
  let last: Scan | Failed | null = null
  for (const file of files) {
    let yielded = 0
    try {
      for await (const { page, count, bitmap } of loadPages(file)) {
        if (page === 1) p.total += count - 1
        last = await recognizeOne(bitmap, count > 1 ? `${file.name} 第 ${page} 页` : file.name, { photo })
        yielded++
        p.done++
        if (isScan(last)) {
          p.ok++
          seen.set(last.cardId, (seen.get(last.cardId) ?? 0) + 1)
        } else p.bad++
        progress.value = { ...p }
      }
    } catch (e) {
      // 打不开，或中途出错：记下来，不影响其他文件
      const name = yielded ? `${file.name} 第 ${yielded + 1} 页起` : file.name
      last = { id: crypto.randomUUID(), fileName: name, createdAt: Date.now(), failure: 'unreadable', detail: null, code: null, source: null }
      console.warn(name, e)
      if (!photo) await addFailed(last)
      p.done++
      p.bad++
      progress.value = { ...p }
    }
  }
  progress.value = null
  failed.value = await listFailed()
  // 上传的全是另一张卡的答卷时，切过去；人已经在别的页忙着，就不打扰
  const best = [...seen].sort((a, b) => b[1] - a[1])[0]?.[0]
  if (best && visible && !seen.has(currentCard.value)) currentCard.value = best
  else await reload()
  received.value++
  if (photo && last) {
    shot.value = isScan(last)
      ? { ok: true, text: `编号 ${copyText(last.copy)} 第 ${last.page} 页已识别${last.reading.examNo?.value ? `，考号 ${last.reading.examNo.value}` : ''}` }
      : { ok: false, text: explain(last) }
  } else {
    summary.value = `共 ${p.ok + p.bad} 页，识别成功 ${p.ok} 页${p.bad ? `，失败 ${p.bad} 页` : ''}。`
  }
}

function pick(e: Event, photo = false) {
  const input = e.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  input.value = ''
  void upload(files, photo)
}
function drop(e: DragEvent) {
  dragging.value = false
  void upload([...(e.dataTransfer?.files ?? [])])
}

async function retry(f: Failed, options: Options = {}) {
  if (!f.source || progress.value) return
  progress.value = { done: 0, total: 1, ok: 0, bad: 0 }
  await guard(async () => {
    const r = await recognizeOne(await createImageBitmap(await openImage(f.source!)), f.fileName, options)
    await removeFailed(f.id)
    assign.value = null
    if (isScan(r)) {
      if (r.cardId !== currentCard.value) currentCard.value = r.cardId
      else await reload()
      summary.value = `${f.fileName} 已识别为编号 ${copyText(r.copy)} 第 ${r.page} 页。`
    } else summary.value = `${f.fileName} 仍然失败：${explain(r)}`
  })
  progress.value = null
  failed.value = await listFailed()
}
async function discard(f: Failed) {
  await removeFailed(f.id)
  failed.value = await listFailed()
}

async function resolve(key: string, value: string | null, reason: string) {
  await guard(() => decide(open.value!, key, value, reason))
}
async function removePage(scan: Scan) {
  await guard(async () => {
    await removeScan(scan.id)
    await reload()
    if (!open.value) openCopy.value = null
  })
}
</script>

<template>
  <main v-if="ready" class="scan">
    <aside class="side">
      <p v-if="!cards.length" class="hint">还没有可识别的答题卡。先到“答题卡”页下载一次 PDF，或导入坐标模板。</p>
      <template v-else>
        <label>答题卡
          <select v-model="currentCard" name="card"><option v-for="c in cards" :key="c.id" :value="c.id">{{ c.spec.title }}（{{ c.id }}）</option></select>
        </label>
        <label v-if="questions.length">选择题答案（已录 {{ answered }} / {{ questions.length }}）
          <textarea v-model="answerText" name="answers" rows="5" :placeholder="answerHint" @change="saveAnswers" />
        </label>
        <p v-if="answerError" class="error" role="alert">{{ answerError }}</p>

        <div class="drop" :class="{ on: dragging }" @dragover.prevent="dragging = true" @dragleave="dragging = false" @drop.prevent="drop">
          <label class="button primary" :class="{ off: progress }">选择文件<input type="file" name="files" multiple accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" :disabled="!!progress" @change="pick($event)" /></label>
          <label class="button" :class="{ off: progress }">拍照<input type="file" name="camera" accept="image/jpeg,image/png" capture="environment" :disabled="!!progress" @change="pick($event, true)" /></label>
          <p class="hint">PDF、JPG、PNG 可以一次选多个，也可以拖到这里。扫描请用彩色、200 DPI 以上，灰度扫描分不出红笔。</p>
          <p class="hint">拍照时每次只拍一面，四个角的黑块都要拍到，避开反光。</p>
        </div>
      </template>
      <p v-if="progress" role="status"><progress :value="progress.done" :max="progress.total" />正在识别 {{ progress.done }} / {{ progress.total }}</p>
      <p v-else-if="summary" role="status">{{ summary }}</p>
    </aside>

    <section class="results">
      <p v-if="message" class="error" role="alert">{{ message }}</p>
      <div v-if="shot" class="shot" :class="shot.ok ? 'good' : 'error'" role="alert">
        <p><strong>{{ shot.ok ? '拍好了' : '请重拍' }}</strong>{{ shot.text }}</p>
        <label class="button primary">{{ shot.ok ? '拍下一张' : '重拍' }}<input type="file" accept="image/jpeg,image/png" capture="environment" @change="pick($event, true)" /></label>
      </div>

      <section v-if="failed.length && !open" class="failed">
        <h2>没有识别成功（{{ failed.length }} 页）</h2>
        <ul>
          <li v-for="f in failed" :key="f.id">
            <p><strong>{{ f.fileName }}</strong>{{ explain(f) }}</p>
            <form v-if="assign?.id === f.id" class="inline" @submit.prevent="retry(f, { code: { cardId: currentCard, copy: assign.copy, page: assign.page } })">
              <label>编号<input v-model.number="assign.copy" type="number" min="1" :max="card?.imported ? 9999 : card?.issued" required /></label>
              <label>页码<select v-model.number="assign.page"><option v-for="p in card?.template?.pages" :key="p.no" :value="p.no">第 {{ p.no }} 页</option></select></label>
              <button type="submit" class="primary" :disabled="!!progress">识别</button>
            </form>
            <template v-else>
              <button v-if="f.failure === 'no-qr' && card" type="button" @click="assign = { id: f.id, copy: 1, page: 1 }">手动指定</button>
              <button v-if="f.failure === 'unknown-card'" type="button" :disabled="!!progress" @click="retry(f)">重新识别</button>
            </template>
            <button type="button" class="link" @click="discard(f)">移除</button>
          </li>
        </ul>
      </section>

      <SheetDetail v-if="open && card" :key="open.copy" :card="card" :sheet="open" :has-next="!!next" :who="whoIs(open.grade.examNo)" @close="openCopy = null" @next="openCopy = next!.copy" @resolve="resolve" @remove="removePage" />

      <template v-else-if="sheets.length">
        <div class="bar">
          <h2>答卷（{{ sheets.length }} 份）</h2>
          <span>{{ todo.length ? `${todo.length} 份待处理` : '全部识别完成' }}{{ answered < questions.length ? '；选择题答案没录全，还不能算分' : '' }}{{ unmarked ? '；还有题目待阅' : '' }}</span>
          <a v-if="unmarked && !todo.length" class="button primary" href="#mark">去阅卷</a>
          <button v-if="todo.length" type="button" class="primary" @click="openCopy = todo[0].copy">处理下一份</button>
        </div>
        <div class="table">
          <table>
            <thead><tr><th>编号</th><th>考号</th><th v-if="people.size">姓名</th><th v-if="questions.length" class="n">选择题</th><th v-for="q in columns" :key="q.task" class="n">{{ q.name }}</th><th class="n">总分</th><th>状态</th><th></th></tr></thead>
            <tbody>
              <tr v-for="s in sheets" :id="`sheet-${s.copy}`" :key="s.copy" :class="{ todo: s.todo.length }">
                <td>{{ copyText(s.copy) }}</td>
                <td>{{ s.grade.examNo ?? '—' }}</td>
                <td v-if="people.size">{{ whoIs(s.grade.examNo) || '—' }}</td>
                <td v-if="questions.length" class="n">{{ s.grade.objectiveScore ?? '—' }}</td>
                <td v-for="q in columns" :key="q.task" class="n">{{ columnScore(s, q.nos) }}</td>
                <td class="n"><strong>{{ s.total ?? '—' }}</strong></td>
                <td>{{ statusOf(s) }}</td>
                <td><button type="button" :aria-label="`查看编号 ${copyText(s.copy)}`" @click="openCopy = s.copy">{{ s.todo.length ? '处理' : '查看' }}</button></td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="absentees.length" class="hint absentees">名单里还有 {{ absentees.length }} 人没有答卷：{{ absentees.map((no) => `${no} ${whoIs(no)}`).join('、') }}{{ sheets.some((s) => s.stranger || s.grade.examNo === null) ? '。有答卷的考号还没定，处理完再看这一行' : '' }}</p>
      </template>
      <p v-else-if="cards.length && !failed.length" class="empty">还没有答卷。上传扫描件或照片后，结果会列在这里。</p>
    </section>
  </main>
</template>
