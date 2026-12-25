<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { saveFile, useExam } from '../answers'
import { resultImage, resultPdf } from '../result/export'
import { scoreText } from '../result/overlay'
import { scoreRows } from '../result/report'
import { statusOf } from '../scan/sheets'
import { publish, publishable, withdraw } from '../publish'
import { can, currentCard } from '../session'
import { copyText } from '../sheet/code'
import { listLogs, type Log } from '../store'
import ChangeDialog from './ChangeDialog.vue'
import LogList from './LogList.vue'
import ResultSheet from './ResultSheet.vue'

const { cards, card, exam, people, absentees, whoIs, sheets, ready, message, guard, reload, load, decide } = useExam()
const copy = ref<number | null>(null)
const logs = shallowRef<Log[]>([])
const busy = ref('')
const changing = ref<string | null>(null)

const template = computed(() => card.value!.template!)
const index = computed(() => Math.max(0, sheets.value.findIndex((s) => s.copy === copy.value)))
const sheet = computed(() => sheets.value[index.value])
const finished = computed(() => sheets.value.filter((s) => s.total !== null || (s.grade.absent && !s.todo.length)))
const own = computed(() => logs.value.filter((l) => l.copy === sheet.value?.copy))

async function refresh() {
  await reload()
  logs.value = currentCard.value ? await listLogs(currentCard.value) : []
}
// 记住正在看的是哪一份，新识别的答卷插进来时不会换人
watch(sheets, () => (copy.value = sheet.value?.copy ?? null))
onMounted(() => guard(async () => (await load(), await refresh())))
watch(currentCard, () => ((copy.value = null), guard(refresh)))

const rows = computed(() => (sheet.value ? scoreRows(template.value, sheet.value) : []))

const label = () => `${sheet.value.grade.examNo ?? copyText(sheet.value.copy)}`
async function download() {
  busy.value = '正在生成结果图…'
  await guard(async () => saveFile(`${template.value.title}_${label()}_结果图.jpg`, await resultImage(template.value, sheet.value)))
  busy.value = ''
}
async function downloadAll() {
  const list = finished.value
  await guard(async () => {
    busy.value = `正在生成 0 / ${list.length}`
    saveFile(`${template.value.title}_全部结果图.pdf`, await resultPdf(template.value, list, (n) => (busy.value = `正在生成 ${n} / ${list.length}`)))
  })
  busy.value = ''
}
/** 发布后又有改动，考生看到的还是旧成绩 */
const stale = computed(() => !!exam.value?.publishedAt && (logs.value.some((l) => l.at > exam.value!.publishedAt!) || sheets.value.some((s) => s.pages.some(([p]) => p?.createdAt > exam.value!.publishedAt!))))
const toPublish = computed(() => publishable(sheets.value, people.value))
async function announce() {
  const rest = sheets.value.length - toPublish.value.length
  if (!confirm(`把 ${toPublish.value.length} 人的成绩和答题卡发布给考生本人？${rest ? `还有 ${rest} 份没有完成，这次不发布。` : ''}`)) return
  await guard(async () => {
    exam.value = await publish(exam.value!, template.value, sheets.value, people.value, (n, all) => (busy.value = `正在发布 ${n} / ${all}`))
  })
  busy.value = ''
}
async function retract() {
  if (confirm('撤下这场考试的成绩？考生将看不到。')) await guard(async () => void (exam.value = await withdraw(exam.value!)))
}
async function change(key: string, value: string, reason: string) {
  changing.value = null
  await guard(async () => {
    await decide(sheet.value, key, value, reason)
    await refresh()
  })
}
async function undo(key: string) {
  await guard(async () => {
    await decide(sheet.value, key, null, '撤销人工改分')
    await refresh()
  })
}
</script>

<template>
  <main v-if="ready" class="scan">
    <aside class="side">
      <p v-if="!cards.length" class="hint">还没有印过的答题卡。先到“答题卡”页下载一次 PDF。</p>
      <template v-else>
        <label>答题卡
          <select v-model="currentCard" name="card"><option v-for="c in cards" :key="c.id" :value="c.id">{{ c.spec.title }}（{{ c.id }}）</option></select>
        </label>
        <p v-if="sheets.length" class="hint">{{ sheets.length }} 份答卷，{{ finished.length }} 份已出结果</p>
        <button v-if="finished.length" type="button" :disabled="!!busy" @click="downloadAll">下载全部结果图</button>
        <div v-if="exam && sheets.length" class="publish">
          <p>{{ exam.publishedAt ? `${new Date(exam.publishedAt).toLocaleString('zh-CN')} 已发布` : '还没有发布，考生看不到成绩' }}</p>
          <p v-if="stale" class="lock">发布之后又有改动，考生看到的还是旧成绩。</p>
          <template v-if="can('admin')">
            <button type="button" class="primary" :disabled="!!busy || !toPublish.length" @click="announce">{{ exam.publishedAt ? '重新发布' : '发布成绩' }}</button>
            <button v-if="exam.publishedAt" type="button" :disabled="!!busy" @click="retract">撤下成绩</button>
          </template>
          <p v-else class="hint">由管理员发布。</p>
          <p v-if="absentees.length" class="hint">还有 {{ absentees.length }} 人没有答卷</p>
        </div>
        <ul class="picker">
          <li v-for="s in sheets" :key="s.copy">
            <button type="button" class="item" :class="{ on: s.copy === sheet?.copy }" :aria-current="s.copy === sheet?.copy" @click="copy = s.copy">
              <strong>{{ s.grade.examNo ?? '考号未定' }}</strong><b>{{ s.total === null ? '' : scoreText(s.total) }}</b>
              <span><template v-if="whoIs(s.grade.examNo)">{{ whoIs(s.grade.examNo) }}<br /></template>编号 {{ copyText(s.copy) }}，{{ statusOf(s) }}</span>
            </button>
          </li>
        </ul>
      </template>
    </aside>

    <section class="results">
      <p v-if="message" class="error" role="alert">{{ message }}</p>
      <template v-if="sheet">
        <div class="bar">
          <h2>考号 {{ sheet.grade.examNo ?? '未定' }}</h2>
          <span>{{ whoIs(sheet.grade.examNo) }}</span>
          <span>{{ sheet.total === null ? statusOf(sheet) : `总分 ${scoreText(sheet.total)} / ${template.totalScore}` }}</span>
          <span v-if="busy" role="status">{{ busy }}</span>
          <button type="button" :disabled="index === 0" @click="copy = sheets[index - 1].copy">上一份</button>
          <button type="button" :disabled="index === sheets.length - 1" @click="copy = sheets[index + 1].copy">下一份</button>
          <button type="button" class="primary" :disabled="!!busy" @click="download">下载结果图</button>
        </div>
        <ResultSheet :template="template" :sheet="sheet" />

        <div class="below">
          <div v-if="!sheet.grade.absent">
            <div class="bar"><h2>得分明细</h2><button type="button" @click="changing = `q${template.subjective[0]?.no ?? 1}`">改分</button></div>
            <div class="table">
              <table>
                <thead><tr><th>题目</th><th class="n">得分</th><th class="n">满分</th><th>说明</th></tr></thead>
                <tbody>
                  <tr v-for="r in rows" :key="r.key || r.name">
                    <td>{{ r.name }}</td><td class="n"><strong>{{ r.score === null ? '—' : scoreText(r.score) }}</strong></td><td class="n">{{ r.full }}</td>
                    <td class="wrap">{{ r.note }} <button v-if="r.note === '人工改分'" type="button" class="link" @click="undo(r.key)">撤销</button></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
          <div>
            <div class="bar"><h2>这份答卷的改分日志</h2></div>
            <LogList v-if="own.length" :logs="own" />
            <p v-else class="hint">没有记录。</p>
          </div>
        </div>
      </template>
      <p v-else-if="cards.length" class="empty">还没有答卷。先到“扫描识别”页上传。</p>
    </section>
    <ChangeDialog v-if="changing && sheet" :template="template" :sheet="sheet" :item="changing" @close="changing = null" @save="change" />
  </main>
</template>
