<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { MIN_PASSWORD } from '../crypto'
import { login, recover, setup } from '../session'
import { getOldReviewer, isRestoring, listStaff } from '../store'
import RestoreForm from './RestoreForm.vue'

/** 登录；第一次打开时建管理员账号 */
const mode = ref<'setup' | 'code' | 'login' | 'recover' | 'restore' | null>(null)
const first = ref(false)
const name = ref('')
const password = ref('')
const again = ref('')
const code = ref('')
const message = ref('')
const busy = ref(false)
const kept = ref(false)
const secure = !!globalThis.crypto?.subtle
let finish = async () => {}

onMounted(async () => {
  if (!secure) return
  first.value = !(await listStaff()).length
  mode.value = first.value ? 'setup' : 'login'
  if (first.value) name.value = await getOldReviewer()
  if (await isRestoring()) {
    mode.value = 'restore'
    message.value = '上次恢复备份没有完成，请重新选择备份文件。'
  }
})
function go(to: typeof mode.value) {
  mode.value = to
  message.value = password.value = again.value = code.value = ''
}

async function submit() {
  if (busy.value) return
  busy.value = true
  message.value = ''
  try {
    if (mode.value !== 'login' && password.value !== again.value) throw new Error('两次输入的密码不一样')
    if (mode.value === 'login') await login(name.value, password.value)
    else if (mode.value === 'recover') await recover(name.value, code.value, password.value)
    else {
      const made = await setup(name.value, password.value)
      finish = made.done
      code.value = made.code
      mode.value = 'code'
      // 数据只在本机，请浏览器不要在空间紧张时自动清掉
      void navigator.storage?.persist?.()
    }
  } catch (e) {
    message.value = (e as Error).message
  }
  busy.value = false
}
</script>

<template>
  <main class="enter">
    <div v-if="!secure" class="box"><p class="error" role="alert">这个地址不安全，浏览器不让加密。请改用 https 地址打开，或在本机用 localhost 打开。</p></div>
    <form v-else-if="mode === 'code'" class="box" @submit.prevent="finish()">
      <h2>请抄下恢复码</h2>
      <p>忘记密码时，只有它能找回数据。它只显示这一次。</p>
      <p class="code">{{ code }}</p>
      <label class="check"><input v-model="kept" name="kept" type="checkbox" required />我已经抄下来，放在安全的地方</label>
      <button type="submit" class="primary" :disabled="!kept">开始使用</button>
    </form>
    <div v-else-if="mode === 'restore'" class="box">
      <h2>从备份恢复</h2>
      <p v-if="message" class="error" role="alert">{{ message }}</p>
      <RestoreForm />
      <button type="button" class="link" @click="go(first ? 'setup' : 'login')">返回</button>
    </div>
    <form v-else-if="mode" class="box" @submit.prevent="submit">
      <h2>{{ { setup: '第一次使用，先建管理员账号', login: '登录', recover: '用恢复码重设密码' }[mode] }}</h2>
      <label>{{ mode === 'setup' ? '你的姓名（登录和日志里都用它）' : '用户名' }}<input v-model="name" name="user" type="text" autocomplete="username" required autofocus /></label>
      <p v-if="mode === 'login'" class="hint">考生的用户名和初始密码均为准考证号。</p>
      <label v-if="mode === 'recover'">恢复码<input v-model="code" name="code" type="text" autocomplete="off" required /></label>
      <label>{{ mode === 'login' ? '密码' : `${mode === 'setup' ? '' : '新'}密码（至少 ${MIN_PASSWORD} 位）` }}<input v-model="password" name="password" type="password" :autocomplete="mode === 'login' ? 'current-password' : 'new-password'" required /></label>
      <label v-if="mode !== 'login'">再输一次<input v-model="again" name="again" type="password" autocomplete="new-password" required /></label>
      <p v-if="message" class="error" role="alert">{{ message }}</p>
      <button type="submit" class="primary" :disabled="busy">{{ busy ? '请稍等…' : { setup: '建账号', login: '登录', recover: '重设并登录' }[mode] }}</button>
      <p class="links">
        <button v-if="mode === 'login'" type="button" class="link" @click="go('recover')">忘记密码</button>
        <button v-if="mode === 'recover'" type="button" class="link" @click="go('login')">返回登录</button>
        <button v-if="mode === 'setup'" type="button" class="link" @click="go('restore')">我有备份文件，从备份恢复</button>
      </p>
      <p v-if="mode === 'recover'" class="hint">考生忘记密码，请工作人员在“考生”页重置。</p>
      <p v-if="mode === 'setup'" class="hint">所有数据只存在这台电脑的浏览器里，不会上传。</p>
    </form>
  </main>
</template>
