<script setup lang="ts" generic="T">
import type { Imported } from '../exam/question'

/** 导入前先给人看一遍：能导入几条，哪几行有问题 */
const props = defineProps<{ title: string; unit: string; result: Imported<T>; notes: string[]; busy: boolean }>()
const emit = defineEmits<{ close: []; confirm: [] }>()
const nothing = () => !props.result.items.length && !props.notes.length
</script>

<template>
  <div class="mask" @keydown.esc="emit('close')">
    <form class="dialog wide" role="dialog" aria-modal="true" aria-labelledby="import-title" @submit.prevent="emit('confirm')">
      <h2 id="import-title">{{ title }}</h2>
      <p>可以导入 <strong>{{ result.items.length }}</strong> {{ unit }}{{ result.skipped ? `，${result.skipped} ${unit}已经有了，跳过` : '' }}。</p>
      <p v-for="n in notes" :key="n">{{ n }}</p>
      <template v-if="result.problems.length">
        <p class="warn">{{ result.problems.length }} 行有问题，不会导入：</p>
        <ul class="problems"><li v-for="p in result.problems" :key="p.row">第 {{ p.row }} 行：{{ p.reason }}</li></ul>
      </template>
      <slot />
      <div class="actions">
        <button type="button" @click="emit('close')">取消</button>
        <button type="submit" class="primary" :disabled="busy || nothing()" autofocus>{{ busy ? '正在导入…' : '导入' }}</button>
      </div>
    </form>
  </div>
</template>
