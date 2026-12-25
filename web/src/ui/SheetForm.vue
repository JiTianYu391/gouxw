<script setup lang="ts">
import { computed } from 'vue'
import { answerRow, blankRow, DEFAULT_SPEC, essayRow, JUDGE_NOTE, objectiveRow } from '../sheet/defaults'
import { hasBar, MAX_BAR_SCORE, MAX_ONLINE_SCORE, MIN_HEIGHT, objectiveCount } from '../sheet/layout'
import { STYLES, WRITING } from '../sheet/metrics'
import type { ObjectiveRow, SheetSpec, StyleId, SubjectiveRow } from '../sheet/types'

const spec = defineModel<SheetSpec>({ required: true })
/** fixed 表示题目来自试卷，只能改版式、文字和高度 */
defineProps<{ locked: boolean; fixed: boolean }>()

const unified = computed(() => spec.value.style === 'unified')
const maxDigits = computed(() => STYLES[spec.value.style].maxDigits)

/** 换版式时题目不变，只换卡头和各个开关 */
function setStyle(style: StyleId) {
  const { bars, showNotice, showExample, showAbsent, parts } = DEFAULT_SPEC[style]()
  Object.assign(spec.value, { style, bars, showNotice, showExample, showAbsent, parts })
}
function setKind(q: SubjectiveRow, kind: SubjectiveRow['kind']) {
  Object.assign(q, { answer: answerRow, essay: essayRow }[kind as 'answer' | 'essay']?.(q.title, q.score, q.height) ?? blankRow(q.title, 5, 2, 3))
}

/** 每一行的题号范围 */
const ranges = (rows: { count: number }[], start: number) => rows.map((r) => {
  const from = start + 1
  start += Number(r.count) || 0
  return start > from ? `${from}–${start}` : String(from)
})
const objectiveNos = computed(() => ranges(spec.value.objective, 0))
const subjectiveNos = computed(() => ranges(spec.value.subjective, objectiveCount(spec.value)))
const addObjective = (kind: ObjectiveRow['kind']) => spec.value.objective.push(kind === 'single' ? objectiveRow('单选题', 'single', 5, 4, 2) : objectiveRow('多选题', 'multiple', 5, 4, 3))
</script>

<template>
  <fieldset class="form" :disabled="locked">
    <section>
      <h2>卡头</h2>
      <label>版式
        <select :value="spec.style" name="style" @change="setStyle(($event.target as HTMLSelectElement).value as StyleId)">
          <option value="monthly">月考版（方框选项）</option>
          <option value="unified">统考版（方括号选项，分大题）</option>
        </select>
      </label>
      <label>考试标题<input v-model="spec.title" name="title" type="text" /></label>
      <label>准考证号位数<input v-model.number="spec.examNoDigits" name="examNoDigits" type="number" min="4" :max="maxDigits" /></label>
      <label class="check"><input v-model="spec.showQueryLine" type="checkbox" />顶部印成绩查询方式</label>
      <label v-if="spec.showQueryLine">查询方式文字<input v-model="spec.queryLine" name="queryLine" type="text" /></label>
      <label class="check"><input v-model="spec.showNotice" name="showNotice" type="checkbox" />印注意事项</label>
      <label class="check"><input v-model="spec.showExample" name="showExample" type="checkbox" />印填涂示例</label>
      <label v-if="unified" class="check"><input v-model="spec.showAbsent" name="showAbsent" type="checkbox" />印缺考标记</label>
      <template v-if="unified">
        <template v-for="(name, side) in { front: '正面', back: '反面' }" :key="side">
          <label class="check"><input v-model="spec.parts[side].show" :name="`${side}Part`" type="checkbox" />{{ name }}印卷标</label>
          <label v-if="spec.parts[side].show">{{ name }}卷标文字<input v-model="spec.parts[side].text" :name="`${side}PartText`" type="text" /></label>
        </template>
      </template>
    </section>

    <section>
      <h2>选择题</h2>
      <p v-if="!fixed" class="hint">判断题用单选，选项数填 2，标题后的小字可以写明 A、B 各代表什么。</p>
      <div v-for="(q, i) in spec.objective" :key="i" class="block">
        <p><strong>{{ objectiveNos[i] }} 题</strong><button v-if="!fixed" type="button" class="link" @click="spec.objective.splice(i, 1)">删除</button></p>
        <label>大题标题<input v-model="q.title" type="text" placeholder="留空则接在上一组后面" :aria-label="`${objectiveNos[i]} 题的大题标题`" /></label>
        <label v-if="q.title.trim()">标题后的小字<input :value="q.note ?? ''" type="text" :placeholder="q.options === 2 ? JUDGE_NOTE : '可以不填'" :aria-label="`${objectiveNos[i]} 题标题后的小字`" @input="q.note = ($event.target as HTMLInputElement).value" /></label>
        <div class="row">
          <label>题型<select v-model="q.kind" :disabled="fixed"><option value="single">单选</option><option value="multiple">多选</option></select></label>
          <label>题数<input v-model.number="q.count" type="number" min="1" max="100" :disabled="fixed" /></label>
          <label>每题分值<input v-model.number="q.score" type="number" min="0.5" step="0.5" :disabled="fixed" /></label>
          <label>选项数<input v-model.number="q.options" type="number" min="2" max="8" :disabled="fixed" /></label>
          <label>每列几题<input v-model.number="q.rows" type="number" min="1" max="10" /></label>
        </div>
      </div>
      <p v-if="!fixed" class="adds"><button type="button" @click="addObjective('single')">添加单选</button><button type="button" @click="addObjective('multiple')">添加多选</button></p>
    </section>

    <section>
      <h2>解答、填空和作文</h2>
      <label class="check"><input v-model="spec.bars" name="bars" type="checkbox" />印红笔打分条，扫描后直接读分</label>
      <p class="hint">不印打分条的题和填空题，扫描后在“阅卷”页打分。</p>
      <div v-for="(q, i) in spec.subjective" :key="i" class="block">
        <p><strong>{{ subjectiveNos[i] }} 题</strong><button v-if="!fixed" type="button" class="link" @click="spec.subjective.splice(i, 1)">删除</button></p>
        <label>大题标题<input v-model="q.title" type="text" placeholder="留空则紧接上一框" :aria-label="`${subjectiveNos[i]} 题的大题标题`" /></label>
        <div class="row">
          <label>题型<select :value="q.kind" :disabled="fixed" @change="setKind(q, ($event.target as HTMLSelectElement).value as SubjectiveRow['kind'])"><option value="answer">解答</option><option value="blank">填空</option><option value="essay">作文</option></select></label>
          <label>{{ q.kind === 'blank' ? '每空分值' : '满分' }}<input v-model.number="q.score" type="number" min="1" :max="hasBar(spec, q) ? MAX_BAR_SCORE : MAX_ONLINE_SCORE" :disabled="fixed" /></label>
          <template v-if="q.kind === 'blank'">
            <label>空数<input v-model.number="q.count" type="number" min="1" max="40" :disabled="fixed" /></label>
            <label>每行几空<input v-model.number="q.perRow" type="number" min="1" max="5" /></label>
          </template>
          <label v-else>高度 mm<input v-model.number="q.height" type="number" :min="MIN_HEIGHT" max="500" step="0.1" /></label>
          <label v-if="q.kind === 'essay'">横线间距 mm<input :value="q.lineGap ?? WRITING.essay.lineGap" type="number" min="6" max="30" step="0.1" @input="q.lineGap = Number(($event.target as HTMLInputElement).value)" /></label>
        </div>
      </div>
      <p v-if="!fixed" class="adds">
        <button type="button" @click="spec.subjective.push(answerRow('', 10, 60))">添加解答</button>
        <button type="button" @click="spec.subjective.push(blankRow('填空题', 5, 2, 3))">添加填空</button>
        <button type="button" @click="spec.subjective.push(essayRow('作文', 20, 120))">添加作文</button>
      </p>
    </section>
  </fieldset>
</template>
