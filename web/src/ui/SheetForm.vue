<script setup lang="ts">
import { A3_TWO_COLUMN } from '../sheet/metrics'
import type { SheetSpec } from '../sheet/types'

const spec = defineModel<SheetSpec>({ required: true })
defineProps<{ locked: boolean }>()

const maxScore = A3_TWO_COLUMN.subjective.cells - 2
const minHeight = A3_TWO_COLUMN.subjective.minSplit
</script>

<template>
  <fieldset class="form" :disabled="locked">
    <section>
      <h2>卡头</h2>
      <label>考试标题<input v-model="spec.title" name="title" type="text" /></label>
      <label>准考证号位数<input v-model.number="spec.examNoDigits" name="examNoDigits" type="number" min="4" max="10" /></label>
      <label class="check"><input v-model="spec.showQueryLine" type="checkbox" />顶部印成绩查询方式</label>
      <label v-if="spec.showQueryLine">查询方式文字<input v-model="spec.queryLine" name="queryLine" type="text" /></label>
      <label class="check"><input v-model="spec.showNotice" name="showNotice" type="checkbox" />印注意事项</label>
      <label class="check"><input v-model="spec.showExample" name="showExample" type="checkbox" />印填涂示例</label>
    </section>

    <section>
      <h2>单选题</h2>
      <div class="row">
        <label>题数<input v-model.number="spec.objective.count" name="objectiveCount" type="number" min="0" max="100" /></label>
        <label>选项数<input v-model.number="spec.objective.options" name="objectiveOptions" type="number" min="2" max="8" /></label>
        <label>每题分值<input v-model.number="spec.objective.score" name="objectiveScore" type="number" min="0.5" step="0.5" /></label>
      </div>
    </section>

    <section>
      <h2>解答题</h2>
      <table v-if="spec.subjective.length">
        <thead><tr><th>题号</th><th>满分</th><th>高度 mm</th><th></th></tr></thead>
        <tbody>
          <tr v-for="(q, i) in spec.subjective" :key="i">
            <td>{{ spec.objective.count + i + 1 }}</td>
            <td><input v-model.number="q.score" type="number" min="1" :max="maxScore" :aria-label="`第 ${spec.objective.count + i + 1} 题满分`" /></td>
            <td><input v-model.number="q.height" type="number" :min="minHeight" max="500" step="0.1" :aria-label="`第 ${spec.objective.count + i + 1} 题高度`" /></td>
            <td><button type="button" class="link" @click="spec.subjective.splice(i, 1)">删除</button></td>
          </tr>
        </tbody>
      </table>
      <button type="button" @click="spec.subjective.push({ score: 10, height: 60 })">添加解答题</button>
    </section>
  </fieldset>
</template>
