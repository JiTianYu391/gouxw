<script setup lang="ts">
import { ref } from 'vue'
import { checkQuestion, DEFAULT_SCORE, emptyQuestion, hasOptions, letter, MAX_OPTIONS, type Question, type QuestionDraft, type QuestionType, TYPE_TEXT, TYPES } from '../exam/question'
import { readFigure } from '../figure'

const props = defineProps<{ question: Question | null; categories: string[] }>()
const emit = defineEmits<{ close: []; save: [draft: QuestionDraft] }>()

const start = (): QuestionDraft => {
  if (!props.question) return emptyQuestion()
  const { id: _, createdAt: __, updatedAt: ___, ...d } = JSON.parse(JSON.stringify(props.question)) as Question
  return d
}
const q = ref(start())
const problems = ref<string[]>([])

function setType(type: QuestionType) {
  const kept = q.value.score === DEFAULT_SCORE[q.value.type] ? DEFAULT_SCORE[type] : q.value.score
  if (hasOptions(type) !== hasOptions(q.value.type)) q.value.options = hasOptions(type) ? ['', '', '', ''] : []
  if (type !== q.value.type) q.value.answer = ''
  Object.assign(q.value, { type, score: kept })
}
function toggle(v: string) {
  if (q.value.type !== 'multiple') q.value.answer = v
  else q.value.answer = q.value.answer.includes(v) ? q.value.answer.replace(v, '') : [...q.value.answer, v].sort().join('')
}
async function attach(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  problems.value = []
  try {
    q.value.figure = await readFigure(file)
  } catch (err) {
    problems.value = [(err as Error).message]
  }
}
function submit() {
  const r = checkQuestion(q.value)
  problems.value = r.problems
  if (!r.problems.length) emit('save', r.question)
}
</script>

<template>
  <div class="mask" @keydown.esc="emit('close')">
    <form class="dialog wide" role="dialog" aria-modal="true" aria-labelledby="question-title" @submit.prevent="submit">
      <h2 id="question-title">{{ question ? '修改题目' : '新建题目' }}</h2>
      <div class="row">
        <label>题型<select :value="q.type" name="questionType" @change="setType(($event.target as HTMLSelectElement).value as QuestionType)"><option v-for="t in TYPES" :key="t" :value="t">{{ TYPE_TEXT[t] }}</option></select></label>
        <label>分类<input v-model="q.category" name="questionCategory" type="text" list="categories" /></label>
        <label>默认分值<input v-model.number="q.score" name="questionScore" type="number" min="0.5" max="60" step="0.5" /></label>
      </div>
      <datalist id="categories"><option v-for="c in categories" :key="c" :value="c" /></datalist>
      <label>题干<textarea v-model="q.stem" name="stem" rows="4" autofocus /></label>
      <p v-if="q.type === 'blank'" class="hint">一道填空题只留一个空，占答题卡上的一条横线。有几个空就拆成几道题。</p>
      <div class="figure">
        <img v-if="q.figure" :src="q.figure.src" alt="配图" />
        <label class="button">{{ q.figure ? '换图' : '加配图' }}<input type="file" name="figure" accept="image/png,image/jpeg" @change="attach" /></label>
        <button v-if="q.figure" type="button" class="link" @click="q.figure = null">去掉配图</button>
      </div>
      <template v-if="hasOptions(q.type)">
        <div class="options">
          <div v-for="(_, i) in q.options" :key="i">
            <button type="button" :aria-pressed="q.answer.includes(letter(i))" :title="`${letter(i)} 是正确答案`" @click="toggle(letter(i))">{{ letter(i) }}</button>
            <input v-model="q.options[i]" type="text" :aria-label="`选项 ${letter(i)}`" />
          </div>
        </div>
        <p class="hint">点字母设为正确答案{{ q.type === 'multiple' ? '，可以选多个' : '' }}。<button v-if="q.options.length < MAX_OPTIONS" type="button" class="link" @click="q.options.push('')">加一个选项</button></p>
      </template>
      <div v-else-if="q.type === 'judge'" class="choices" role="group" aria-label="答案"><button type="button" :aria-pressed="q.answer === 'A'" @click="toggle('A')">对</button><button type="button" :aria-pressed="q.answer === 'B'" @click="toggle('B')">错</button></div>
      <label v-else>参考答案和评分要点<textarea v-model="q.answer" name="answer" rows="3" /></label>
      <label>解析（可以不填）<textarea v-model="q.analysis" name="analysis" rows="2" /></label>
      <p v-if="problems.length" class="error" role="alert">{{ problems.join('；') }}</p>
      <div class="actions"><button type="button" @click="emit('close')">取消</button><button type="submit" class="primary">保存</button></div>
    </form>
  </div>
</template>
