<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { saveFile } from '../answers'
import { myReports } from '../publish'
import { scoreText } from '../result/overlay'
import { me } from '../session'

/** 考生自己的成绩和答题卡 */
const list = shallowRef<Awaited<ReturnType<typeof myReports>>>([])
const index = ref(0)
const ready = ref(false)
const message = ref('')
const image = shallowRef<Blob | null>(null)
const url = ref('')
const current = computed(() => list.value[index.value])

onMounted(async () => {
  try {
    list.value = await myReports(me.value!.id)
  } catch (e) {
    message.value = (e as Error).message
  }
  ready.value = true
})
watch(current, async (c) => {
  URL.revokeObjectURL(url.value)
  url.value = ''
  image.value = (await c?.image()) ?? null
  if (image.value && c === current.value) url.value = URL.createObjectURL(image.value)
})
onUnmounted(() => URL.revokeObjectURL(url.value))
</script>

<template>
  <main v-if="ready" class="scan">
    <aside class="side">
      <h2>{{ me!.name }}</h2>
      <p class="hint">准考证号 {{ me!.id }}</p>
      <ul v-if="list.length" class="picker">
        <li v-for="(r, i) in list" :key="r.id">
          <button type="button" class="item" :class="{ on: i === index }" :aria-current="i === index" @click="index = i">
            <strong>{{ r.report.title }}</strong><b>{{ r.report.total === null ? '' : scoreText(r.report.total) }}</b>
            <span>{{ r.report.absent ? '缺考' : r.report.date || new Date(r.at).toLocaleDateString('zh-CN') }}</span>
          </button>
        </li>
      </ul>
    </aside>
    <section class="results">
      <p v-if="message" class="error" role="alert">{{ message }}</p>
      <template v-if="current">
        <div class="bar">
          <h2>{{ current.report.title }}</h2>
          <span>{{ current.report.absent ? '缺考' : `总分 ${scoreText(current.report.total!)} / ${current.report.full}` }}</span>
          <button v-if="image" type="button" @click="saveFile(`${current.report.title}_${me!.id}_答题卡.jpg`, image!)">下载答题卡</button>
        </div>
        <img v-if="url" class="mine" :src="url" alt="我的答题卡" />
        <div v-if="current.report.rows.length" class="table">
          <table>
            <thead><tr><th>题目</th><th class="n">得分</th><th class="n">满分</th><th>说明</th></tr></thead>
            <tbody>
              <tr v-for="r in current.report.rows" :key="r.name"><td>{{ r.name }}</td><td class="n"><strong>{{ r.score === null ? '—' : scoreText(r.score) }}</strong></td><td class="n">{{ r.full }}</td><td class="wrap">{{ r.note }}</td></tr>
            </tbody>
          </table>
        </div>
      </template>
      <p v-else class="empty">还没有发布给你的成绩。</p>
    </section>
  </main>
</template>
