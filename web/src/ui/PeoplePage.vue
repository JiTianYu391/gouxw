<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { saveFile } from '../answers'
import { readRows, writeRows } from '../excel'
import { EXAM_NO_DIGITS, formatExamNo, isExamNo, LAST_EXAM_NO, numberer, type PeopleImport, peopleFromRows, peopleToRows } from '../exam/person'
import { newPerson, resetPerson } from '../session'
import { addPeople, getDepartments, listPeople, type Person, removePerson, savePerson } from '../store'
import type { Cell } from '../exam/question'
import ImportDialog from './ImportDialog.vue'

const people = shallowRef<Person[]>([])
const departments = ref<string[]>([])
const ready = ref(false)
const busy = ref(false)
const message = ref('')
const notice = ref('')
const department = ref('')
const search = ref('')
const from = ref(1)
/** 正在填的一个人；old 为修改前的考号，新增时为 null */
const form = ref<{ old: string | null; examNo: string; name: string; department: string } | null>(null)
const sheet = shallowRef<Cell[][] | null>(null)

const shown = computed(() => people.value.filter((p) => (!department.value || p.department === department.value) && (!search.value.trim() || p.name.includes(search.value.trim()) || p.examNo.includes(search.value.trim()))))
const fromOk = computed(() => Number.isInteger(from.value) && from.value >= 1 && from.value <= LAST_EXAM_NO)
const parsed = computed<{ result?: PeopleImport; error?: string }>(() => {
  if (!sheet.value) return {}
  try {
    return { result: peopleFromRows(sheet.value, people.value, departments.value, fromOk.value ? from.value : 1) }
  } catch (e) {
    return { error: (e as Error).message }
  }
})
const notes = computed(() => {
  const r = parsed.value.result
  return r ? [...(r.numbered ? [`其中 ${r.numbered} 人没有准考证号，会自动编号。`] : []), ...(r.updated.length ? [`${r.updated.length} 人已在名单里，部门改为表格里的：${r.updated.map((p) => p.name).join('、')}`] : [])] : []
})

async function guard(run: () => Promise<void>) {
  message.value = notice.value = ''
  busy.value = true
  try {
    await run()
  } catch (e) {
    message.value = (e as Error).message
  }
  busy.value = false
}
const reload = async () => void (people.value = await listPeople())
onMounted(() => guard(async () => {
  departments.value = await getDepartments()
  await reload()
}).then(() => (ready.value = true)))

async function pick(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  await guard(async () => void (sheet.value = await readRows(file)))
  if (parsed.value.error) {
    message.value = parsed.value.error
    sheet.value = null
  }
}
async function confirmImport() {
  const r = parsed.value.result!
  await guard(async () => {
    const list: Person[] = []
    for (const p of r.items) list.push(await newPerson(p))
    await addPeople(list, r.updated)
    sheet.value = null
    await reload()
    notice.value = `已导入 ${list.length} 人${r.updated.length ? `，更新 ${r.updated.length} 人的部门` : ''}。`
  })
}
function add() {
  let examNo = ''
  try {
    examNo = numberer(people.value.map((p) => p.examNo), fromOk.value ? from.value : 1)()
  } catch {
    // 号码用完了，留空让人自己填
  }
  form.value = { old: null, examNo, name: '', department: department.value || departments.value[0] || '' }
}
async function save() {
  const f = form.value!
  await guard(async () => {
    const name = f.name.trim()
    if (!name) throw new Error('请填写姓名')
    if (f.old) await savePerson({ ...people.value.find((p) => p.examNo === f.old)!, name, department: f.department })
    else {
      if (!isExamNo(f.examNo)) throw new Error(`准考证号须为 ${EXAM_NO_DIGITS} 位数字`)
      if (people.value.some((p) => p.examNo === f.examNo)) throw new Error(`准考证号 ${f.examNo} 已经有人用了`)
      await addPeople([await newPerson({ examNo: f.examNo, name, department: f.department })])
    }
    form.value = null
    await reload()
  })
}
async function reset(p: Person) {
  if (!confirm(`把 ${p.name} 的密码重置为准考证号 ${p.examNo}？下次登录时要重新设密码。`)) return
  await guard(async () => {
    await resetPerson(p)
    await reload()
    notice.value = `${p.name} 的密码已重置。`
  })
}
async function remove(p: Person) {
  if (!confirm(`从名单里删除 ${p.examNo} ${p.name}？已经发布给这位考生的成绩会一起删除，考过的答卷还在。`)) return
  await guard(async () => {
    await removePerson(p.examNo)
    await reload()
  })
}
const download = (name: string, rows: Cell[][]) => guard(async () => saveFile(`${name}.xlsx`, await writeRows(rows, [14, 18, 14])))
const template = () => peopleToRows([{ name: '张三', department: departments.value[0] ?? '', examNo: '' }, { name: '李四', department: departments.value[1] ?? departments.value[0] ?? '', examNo: '0413' }])
</script>

<template>
  <main v-if="ready" class="scan">
    <aside class="side">
      <button type="button" class="primary" @click="add">添加考生</button>
      <label class="button">从 Excel 导入<input type="file" name="people" accept=".xlsx,.xls" @change="pick" /></label>
      <button type="button" @click="download('考生名单导入模板', template())">下载导入模板</button>
      <button v-if="people.length" type="button" @click="download('考生名单', peopleToRows(shown))">导出{{ shown.length === people.length ? '全部' : '筛选出的' }}名单</button>
      <label>自动编号从几号起<input v-model.number="from" name="from" type="number" min="1" :max="LAST_EXAM_NO" /></label>
      <p class="hint">{{ fromOk ? `从 ${formatExamNo(from)} 起依次编号，已用的跳过。` : `须为 1 到 ${LAST_EXAM_NO}` }}</p>
      <label>部门<select v-model="department" name="department"><option value="">全部</option><option v-for="d in departments" :key="d">{{ d }}</option></select></label>
      <label>查找<input v-model="search" name="search" type="text" placeholder="姓名或准考证号" /></label>
    </aside>
    <section class="results">
      <p v-if="message && !form" class="error" role="alert">{{ message }}</p>
      <p v-if="notice" class="good" role="status">{{ notice }}</p>
      <div class="bar"><h2>考生名单</h2><span>{{ shown.length === people.length ? `共 ${people.length} 人` : `${people.length} 人中的 ${shown.length} 人` }}</span></div>
      <div v-if="shown.length" class="table">
        <table>
          <thead><tr><th>准考证号</th><th>姓名</th><th>部门</th><th>密码</th><th></th></tr></thead>
          <tbody>
            <tr v-for="p in shown" :key="p.examNo">
              <td>{{ p.examNo }}</td><td>{{ p.name }}</td><td>{{ p.department }}</td><td>{{ p.mustChange ? '初始密码' : '已改过' }}</td>
              <td><button type="button" @click="form = { old: p.examNo, examNo: p.examNo, name: p.name, department: p.department }">修改</button><button type="button" class="link" :disabled="p.mustChange" @click="reset(p)">重置密码</button><button type="button" class="link" @click="remove(p)">删除</button></td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else class="empty">{{ people.length ? '没有符合条件的考生。' : '还没有考生。可以逐个添加，或下载模板填好后从 Excel 导入。' }}</p>
    </section>

    <div v-if="form" class="mask" @keydown.esc="form = null">
      <form class="dialog" role="dialog" aria-modal="true" aria-labelledby="person-title" @submit.prevent="save">
        <h2 id="person-title">{{ form.old ? '修改考生' : '添加考生' }}</h2>
        <label>姓名<input v-model="form.name" name="personName" type="text" required autofocus /></label>
        <label>部门<select v-model="form.department" name="personDepartment" required><option v-for="d in departments" :key="d">{{ d }}</option></select></label>
        <label>准考证号<input v-model.trim="form.examNo" name="personNo" type="text" inputmode="numeric" :disabled="!!form.old" required /></label>
        <p v-if="form.old" class="hint">准考证号是登录用户名，不能改。编错了请删除后重新添加。</p>
        <p v-if="message" class="error" role="alert">{{ message }}</p>
        <div class="actions"><button type="button" @click="form = null">取消</button><button type="submit" class="primary" :disabled="busy">保存</button></div>
      </form>
    </div>
    <ImportDialog v-if="parsed.result" title="导入考生" unit="人" :result="parsed.result" :notes="notes" :busy="busy" @close="sheet = null" @confirm="confirmImport">
      <label v-if="parsed.result.numbered">自动编号从几号起<input v-model.number="from" name="importFrom" type="number" min="1" :max="LAST_EXAM_NO" /></label>
      <p v-if="message" class="error" role="alert">{{ message }}</p>
    </ImportDialog>
  </main>
</template>
