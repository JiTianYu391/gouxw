<script setup lang="ts">
import { computed, ref } from 'vue'
import { answerText, type Question, TYPE_TEXT, type QuestionType } from '../exam/question'

/** 从题库里挑题；pool 是同题型、还没用在这张卷子里的 */
const props = defineProps<{ type: QuestionType; pool: Question[] }>()
const emit = defineEmits<{ close: []; pick: [ids: string[]] }>()
const category = ref('')
const search = ref('')
const picked = ref<string[]>([])
const categories = computed(() => [...new Set(props.pool.map((q) => q.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-CN')))
const shown = computed(() => {
  const s = search.value.trim().toLowerCase()
  return props.pool.filter((q) => (!category.value || q.category === category.value) && (!s || q.stem.toLowerCase().includes(s)))
})
const LIMIT = 200
</script>

<template>
  <div class="mask" @keydown.esc="emit('close')">
    <form class="dialog wide" role="dialog" aria-modal="true" aria-labelledby="pick-title" @submit.prevent="emit('pick', picked)">
      <h2 id="pick-title">从题库选{{ TYPE_TEXT[type] }}题</h2>
      <div class="row">
        <label v-if="categories.length">分类<select v-model="category" name="pickCategory"><option value="">全部</option><option v-for="c in categories" :key="c">{{ c }}</option></select></label>
        <label>查找<input v-model="search" name="pickSearch" type="text" placeholder="题干" autofocus /></label>
      </div>
      <ul v-if="shown.length" class="choose">
        <li v-for="q in shown.slice(0, LIMIT)" :key="q.id">
          <label><input v-model="picked" type="checkbox" :value="q.id" /><span class="stem">{{ q.stem }}<small>{{ [q.category, `答案 ${answerText(q) || '没填'}`].filter(Boolean).join('，') }}</small></span></label>
        </li>
      </ul>
      <p v-else class="hint">{{ pool.length ? '没有符合条件的题目。' : `题库里没有还没用上的${TYPE_TEXT[type]}题。` }}</p>
      <p v-if="shown.length > LIMIT" class="hint">只列出前 {{ LIMIT }} 题，请缩小范围。</p>
      <div class="actions"><button type="button" @click="emit('close')">取消</button><button type="submit" class="primary" :disabled="!picked.length">加入 {{ picked.length }} 题</button></div>
    </form>
  </div>
</template>
