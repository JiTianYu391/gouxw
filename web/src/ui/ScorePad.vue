<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{ label: string; full: number; autofocus?: boolean }>()
const score = defineModel<number | null>({ required: true })
const numbers = computed(() => Array.from({ length: props.full + 1 }, (_, i) => i))
const half = computed(() => score.value !== null && score.value % 1 !== 0)

function type(e: Event) {
  const v = (e.target as HTMLInputElement).value
  score.value = v === '' ? null : Number(v)
}
function pick(v: number) {
  score.value = v
}
function toggleHalf() {
  const base = Math.floor(score.value ?? 0)
  score.value = half.value ? base : Math.min(base + 0.5, props.full - 0.5)
}
</script>

<template>
  <div class="pad">
    <label>{{ label }}<small>满分 {{ full }}</small>
      <input :value="score ?? ''" type="number" min="0" :max="full" step="0.5" required :autofocus="autofocus" @input="type" />
    </label>
    <div class="choices" role="group" :aria-label="`${label}得分`">
      <button v-for="v in numbers" :key="v" type="button" :aria-pressed="score !== null && Math.floor(score) === v && (v < full || !half)" @click="pick(v)">{{ v }}</button>
      <button type="button" :aria-pressed="half" @click="toggleHalf">+0.5</button>
    </div>
  </div>
</template>
