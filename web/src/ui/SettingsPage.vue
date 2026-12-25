<script setup lang="ts">
import { onMounted, ref, shallowRef } from 'vue'
import { saveFile } from '../answers'
import { makeBackup } from '../backup'
import { MIN_PASSWORD } from '../crypto'
import { DEFAULT_COMMUNITY } from '../org'
import { createStaff, me, progress, renewRecovery, resetStaff } from '../session'
import { getBackupTime, getCommunity, getDepartments, listPeople, listStaff, removeStaff, ROLE_NAME, saveStaff, setCommunity, setDepartments, type Staff, type StaffRole } from '../store'
import RestoreForm from './RestoreForm.vue'

const emit = defineEmits<{ community: [name: string] }>()
const ROLES = Object.keys(ROLE_NAME) as StaffRole[]
const ROLE_HINT: Record<StaffRole, string> = { admin: '全部功能', author: '考试、题库、考生、答题卡', marker: '扫描识别、阅卷、结果' }

const staff = shallowRef<Staff[]>([])
const community = ref('')
const departments = ref('')
const backupAt = ref<number>()
const code = ref('')
const message = ref('')
const notice = ref('')
const busy = ref('')
const adding = ref({ name: '', password: '', roles: ['marker'] as StaffRole[] })
const resetting = ref<{ staff: Staff; password: string } | null>(null)

async function guard(run: () => Promise<string | void>) {
  message.value = notice.value = ''
  try {
    notice.value = (await run()) ?? ''
  } catch (e) {
    message.value = (e as Error).message
  }
  busy.value = ''
}
const reload = async () => void (staff.value = await listStaff())
onMounted(() => guard(async () => {
  await reload()
  community.value = await getCommunity()
  departments.value = (await getDepartments()).join('\n')
  backupAt.value = await getBackupTime()
}))

const add = () => guard(async () => {
  busy.value = 'staff'
  const { name, roles, password } = adding.value
  await createStaff(name, roles, password)
  adding.value = { name: '', password: '', roles: ['marker'] }
  await reload()
  return `已添加 ${name.trim()}。第一次登录时要改密码。`
})
const admins = () => staff.value.filter((s) => s.roles.includes('admin')).length
const setRole = (s: Staff, role: StaffRole, box: HTMLInputElement) => guard(async () => {
  const on = box.checked
  const roles = ROLES.filter((r) => (r === role ? on : s.roles.includes(r)))
  try {
    if (role === 'admin' && !on && admins() < 2) throw new Error('至少要有一个管理员')
    if (!roles.length) throw new Error('至少留一个角色')
    await saveStaff({ ...s, roles })
    if (s.name === me.value!.id && me.value!.kind === 'staff') me.value = { ...me.value!, roles }
  } catch (e) {
    // 没改成，勾选框回到原来的样子
    box.checked = !on
    throw e
  }
  await reload()
})
const remove = (s: Staff) => guard(async () => {
  if (s.roles.includes('admin') && admins() < 2) throw new Error('至少要有一个管理员')
  if (!confirm(`删除账号 ${s.name}？评过的分数和日志还在。`)) return
  await removeStaff(s.name)
  await reload()
})
const reset = () => guard(async () => {
  busy.value = 'staff'
  const { staff: s, password } = resetting.value!
  await resetStaff(s, password)
  resetting.value = null
  await reload()
  return `${s.name} 的密码已重设。第一次登录时要改密码。`
})
const saveUnit = () => guard(async () => {
  const list = [...new Set(departments.value.split('\n').map((d) => d.trim()).filter(Boolean))]
  if (!list.length) throw new Error('至少要有一个部门')
  const lost = [...new Set((await listPeople()).map((p) => p.department))].filter((d) => !list.includes(d))
  if (lost.length) throw new Error(`${lost.join('、')}里还有考生，请先改他们的部门`)
  community.value = community.value.trim() || DEFAULT_COMMUNITY
  await setCommunity(community.value)
  await setDepartments(list)
  departments.value = list.join('\n')
  emit('community', community.value)
  return '已保存。'
})
const backup = () => guard(async () => {
  busy.value = '正在备份…'
  const { blob, at } = await makeBackup((n, all) => (busy.value = `正在备份 ${n} / ${all}`))
  const p = (n: number) => String(n).padStart(2, '0')
  const d = new Date(at)
  saveFile(`实习考试系统备份_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}.gxbak`, blob)
  backupAt.value = at
  return '备份文件已下载，请存到另一个磁盘或 U 盘。'
})
const renew = () => guard(async () => {
  if (!confirm('换一个新的恢复码？旧的会作废，但以前做的备份仍要用当时的恢复码。')) return
  code.value = await renewRecovery()
})
</script>

<template>
  <main class="settings">
    <p v-if="message" class="error" role="alert">{{ message }}</p>
    <p v-if="notice" class="good" role="status">{{ notice }}</p>
    <section>
      <h2>工作人员账号</h2>
      <div class="table">
        <table>
          <thead><tr><th>用户名</th><th v-for="r in ROLES" :key="r" :title="ROLE_HINT[r]">{{ ROLE_NAME[r] }}</th><th>密码</th><th></th></tr></thead>
          <tbody>
            <tr v-for="s in staff" :key="s.name">
              <td>{{ s.name }}</td>
              <td v-for="r in ROLES" :key="r"><input type="checkbox" :checked="s.roles.includes(r)" :aria-label="`${s.name}：${ROLE_NAME[r]}`" @change="setRole(s, r, $event.target as HTMLInputElement)" /></td>
              <td>{{ s.mustChange ? '初始密码' : '已改过' }}</td>
              <td><template v-if="s.name !== me!.id"><button type="button" @click="resetting = { staff: s, password: '' }">重设密码</button><button type="button" class="link" @click="remove(s)">删除</button></template><span v-else class="hint">就是你</span></td>
            </tr>
          </tbody>
        </table>
      </div>
      <form class="inline" @submit.prevent="add">
        <label>姓名<input v-model="adding.name" name="staffName" type="text" required /></label>
        <label>初始密码<input v-model="adding.password" name="staffPassword" type="text" autocomplete="off" :placeholder="`至少 ${MIN_PASSWORD} 位`" required /></label>
        <label v-for="r in ROLES" :key="r" class="check"><input v-model="adding.roles" type="checkbox" :name="`role-${r}`" :value="r" />{{ ROLE_NAME[r] }}</label>
        <button type="submit" class="primary" :disabled="!!busy">添加账号</button>
      </form>
      <p class="hint"><template v-for="r in ROLES" :key="r">{{ ROLE_NAME[r] }}：{{ ROLE_HINT[r] }}。</template></p>
    </section>

    <section>
      <h2>单位</h2>
      <form class="stack" @submit.prevent="saveUnit">
        <label>社区名称<input v-model="community" name="community" type="text" /></label>
        <label>部门，一行一个<textarea v-model="departments" name="departments" rows="6" /></label>
        <button type="submit">保存</button>
      </form>
    </section>

    <section>
      <h2>备份</h2>
      <p>{{ backupAt ? `上次备份：${new Date(backupAt).toLocaleString('zh-CN')}` : '还没有备份过。' }}数据只在这台电脑的浏览器里，清除浏览器数据或换电脑就没有了，请常备份。</p>
      <p><button type="button" class="primary" :disabled="!!busy || !!progress" @click="backup">{{ busy.startsWith('正在备份') ? busy : '下载备份' }}</button></p>
      <p class="hint">备份包含全部题目、名单、答卷和成绩，已经加密。恢复时要用现在的管理员密码或恢复码。</p>
      <details><summary>从备份恢复</summary><RestoreForm /></details>
    </section>

    <section>
      <h2>恢复码</h2>
      <p v-if="code" class="code">{{ code }}</p>
      <p>{{ code ? '请抄下来，离开这一页就不再显示。' : '忘记密码时用。建管理员账号时给过一个，丢了可以换新的。' }}</p>
      <p><button type="button" @click="renew">换新的恢复码</button></p>
    </section>

    <div v-if="resetting" class="mask" @keydown.esc="resetting = null">
      <form class="dialog" role="dialog" aria-modal="true" aria-labelledby="reset-title" @submit.prevent="reset">
        <h2 id="reset-title">重设 {{ resetting.staff.name }} 的密码</h2>
        <label>新的初始密码<input v-model="resetting.password" name="resetPassword" type="text" autocomplete="off" required autofocus /></label>
        <p v-if="message" class="error" role="alert">{{ message }}</p>
        <div class="actions"><button type="button" @click="resetting = null">取消</button><button type="submit" class="primary" :disabled="!!busy">保存</button></div>
      </form>
    </div>
  </main>
</template>
