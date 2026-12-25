<script setup lang="ts">
import { copyText } from '../sheet/code'
import type { Log } from '../store'

defineProps<{ logs: Log[]; whole?: boolean }>()
const time = (t: number) => new Date(t).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
</script>

<template>
  <div class="table">
    <table class="logs">
      <thead><tr><th>时间</th><th v-if="whole">编号</th><th>项目</th><th>原来</th><th>改为</th><th>操作人</th><th>说明</th></tr></thead>
      <tbody>
        <tr v-for="l in logs" :key="l.id">
          <td :title="new Date(l.at).toLocaleString('zh-CN')">{{ time(l.at) }}</td>
          <td v-if="whole">{{ l.copy ? copyText(l.copy) : '全部' }}</td>
          <td>{{ l.item }}</td><td class="wrap">{{ l.from }}</td><td class="wrap">{{ l.to }}</td><td>{{ l.by }}</td><td class="wrap">{{ l.reason }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
