<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { saveFile } from '../answers'
import { readRows, writeRows } from '../excel'
import { answerText, type Imported, type Question, type QuestionDraft, questionsFromRows, questionsToRows, SAMPLES, TYPE_TEXT, TYPES, type QuestionType } from '../exam/question'
import { listQuestions, removeQuestion, saveQuestions } from '../store'
import ImportDialog from './ImportDialog.vue'
import QuestionForm from './QuestionForm.vue'

const questions = shallowRef<Question[]>([])
const ready = ref(false)
const message = ref('')
const type = ref<QuestionType | ''>('')
const category = ref('')
const search = ref('')
const editing = ref<Question | 'new' | null>(null)
const incoming = shallowRef<Imported<QuestionDraft> | null>(null)
const busy = ref(false)

const categories = computed(() => [...new Set(questions.value.map((q) => q.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-CN')))
const shown = computed(() => {
  const s = search.value.trim().toLowerCase()
  return questions.value.filter((q) => (!type.value || q.type === type.value) && (!category.value || q.category === category.value) && (!s || [q.stem, ...q.options, q.answer].some((t) => t.toLowerCase().includes(s))))
})
const LIMIT = 200

async function guard(run: () => Promise<void>) {
  message.value = ''
  try {
    await run()
  } catch (e) {
    message.value = (e as Error).message
  }
}
const reload = async () => void (questions.value = await listQuestions())
onMounted(() => guard(reload).then(() => (ready.value = true)))

const complete = (d: QuestionDraft, at: number): Question => ({ ...d, id: crypto.randomUUID(), createdAt: at, updatedAt: at })
async function save(d: QuestionDraft) {
  const old = editing.value
  await guard(async () => {
    const now = Date.now()
    await saveQuestions([old && old !== 'new' ? { ...old, ...d, updatedAt: now } : complete(d, now)])
    editing.value = null
    await reload()
  })
}
async function remove(q: Question) {
  if (!confirm(`删除这道题？\n\n${q.stem.slice(0, 80)}\n\n已经定稿的试卷不受影响。`)) return
  await guard(async () => {
    await removeQuestion(q.id)
    await reload()
  })
}
async function pick(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) await guard(async () => void (incoming.value = questionsFromRows(await readRows(file), questions.value)))
}
async function confirmImport() {
  busy.value = true
  await guard(async () => {
    // 时间依次递减，列表里保持表格里的先后
    const now = Date.now()
    await saveQuestions(incoming.value!.items.map((d, i) => complete(d, now - i)))
    incoming.value = null
    await reload()
  })
  busy.value = false
}
const WIDTHS = [8, 12, 50, ...Array(8).fill(18), 24, 30, 8]
const download = (name: string, list: QuestionDraft[]) => guard(async () => saveFile(`${name}.xlsx`, await writeRows(questionsToRows(list), WIDTHS)))
</script>

<template>
  <main v-if="ready" class="scan">
    <aside class="side">
      <button type="button" class="primary" @click="editing = 'new'">新建题目</button>
      <label class="button">从 Excel 导入<input type="file" name="questions" accept=".xlsx,.xls" @change="pick" /></label>
      <button type="button" @click="download('题库导入模板', SAMPLES)">下载导入模板</button>
      <button v-if="questions.length" type="button" @click="download('题库', shown)">导出{{ shown.length === questions.length ? '全部' : '筛选出的' }}题目</button>
      <label>题型<select v-model="type" name="type"><option value="">全部</option><option v-for="t in TYPES" :key="t" :value="t">{{ TYPE_TEXT[t] }}</option></select></label>
      <label v-if="categories.length">分类<select v-model="category" name="category"><option value="">全部</option><option v-for="c in categories" :key="c">{{ c }}</option></select></label>
      <label>查找<input v-model="search" name="search" type="text" placeholder="题干、选项或答案" /></label>
      <p class="hint">导出的表格不含配图。</p>
    </aside>
    <section class="results">
      <p v-if="message" class="error" role="alert">{{ message }}</p>
      <div class="bar"><h2>题库</h2><span>{{ shown.length === questions.length ? `共 ${questions.length} 题` : `${questions.length} 题中的 ${shown.length} 题` }}</span></div>
      <div v-if="shown.length" class="table">
        <table>
          <thead><tr><th>题型</th><th>分类</th><th>题目</th><th>答案</th><th class="n">分值</th><th></th></tr></thead>
          <tbody>
            <tr v-for="q in shown.slice(0, LIMIT)" :key="q.id">
              <td>{{ TYPE_TEXT[q.type] }}</td><td>{{ q.category || '—' }}</td>
              <td class="wrap stem">{{ q.stem }}<small v-if="q.options.length">{{ q.options.map((o, i) => `${String.fromCharCode(65 + i)}. ${o}`).join('　') }}</small><small v-if="q.figure">有配图</small></td>
              <td class="wrap answer">{{ answerText(q) || '—' }}</td><td class="n">{{ q.score }}</td>
              <td><button type="button" @click="editing = q">修改</button><button type="button" class="link" @click="remove(q)">删除</button></td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="shown.length > LIMIT" class="hint">只列出前 {{ LIMIT }} 题，请用左边的条件缩小范围。</p>
      <p v-if="!shown.length" class="empty">{{ questions.length ? '没有符合条件的题目。' : '题库还是空的。可以新建题目，或下载模板填好后从 Excel 导入。' }}</p>
    </section>
    <QuestionForm v-if="editing" :question="editing === 'new' ? null : editing" :categories="categories" @close="editing = null" @save="save" />
    <ImportDialog v-if="incoming" title="导入题目" unit="题" :result="incoming" :notes="[]" :busy="busy" @close="incoming = null" @confirm="confirmImport" />
  </main>
</template>
