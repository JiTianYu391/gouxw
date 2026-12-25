<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { Sheet } from '../scan/sheets'
import type { SheetTemplate } from '../sheet/types'
import ScorePad from './ScorePad.vue'

/** 改一份答卷的一项结果，必须写原因 */
const props = defineProps<{ template: SheetTemplate; sheet: Sheet; item: string }>()
const emit = defineEmits<{ close: []; save: [key: string, value: string, reason: string] }>()

const key = ref(props.item)
const score = ref<number | null>(null)
const chosen = ref<string[]>([])
const reason = ref('')
const box = ref<HTMLElement>()
onMounted(() => box.value?.querySelector('select')?.focus())

const no = computed(() => Number(key.value.slice(1)))
const choice = computed(() => props.template.objective.find((q) => q.no === no.value))
const written = computed(() => props.template.subjective.find((q) => q.no === no.value))
const now = computed(() => {
  const { objective, subjective } = props.sheet.grade
  const q = objective.find((x) => x.no === no.value)
  if (q) return `${q.value === null ? '未定' : q.value || '未作答'}${q.score === null ? '' : `，得 ${q.score} 分`}`
  const s = subjective.find((x) => x.no === no.value)?.score
  return s === null || s === undefined ? '未定' : `${s} 分`
})
function toggle(v: string) {
  if (choice.value!.type === 'single') chosen.value = chosen.value[0] === v ? [] : [v]
  else chosen.value = chosen.value.includes(v) ? chosen.value.filter((x) => x !== v) : [...chosen.value, v].sort()
}
function save() {
  if (written.value && score.value === null) return
  emit('save', key.value, choice.value ? chosen.value.join('') : String(score.value), reason.value.trim())
}
</script>

<template>
  <div class="mask" @click.self="emit('close')" @keydown.esc="emit('close')">
    <form ref="box" class="dialog" role="dialog" aria-modal="true" aria-labelledby="change-title" @submit.prevent="save">
      <h2 id="change-title">改分</h2>
      <label>题目
        <select v-model="key" name="item" @change="(chosen = []), (score = null)">
          <option v-for="q in template.subjective" :key="q.no" :value="`q${q.no}`">第 {{ q.no }} 题</option>
          <option v-for="q in template.objective" :key="q.no" :value="`q${q.no}`">第 {{ q.no }} 题（选择题）</option>
        </select>
      </label>
      <p>现在是 {{ now }}</p>
      <template v-if="choice">
        <div class="choices" role="group" aria-label="考生实际选的选项">
          <button v-for="o in choice.options" :key="o.value" type="button" :aria-pressed="chosen.includes(o.value)" @click="toggle(o.value)">{{ o.value }}</button>
        </div>
        <p class="hint">选考生实际填涂的选项，分数按答案重新算。一个都不选就是未作答，计 0 分。</p>
      </template>
      <ScorePad v-else-if="written" :key="key" v-model="score" label="改为" :full="written.score" />
      <label>原因<input v-model="reason" name="reason" type="text" required /></label>
      <div class="actions">
        <button type="button" @click="emit('close')">取消</button>
        <button type="submit" class="primary">保存</button>
      </div>
    </form>
  </div>
</template>
