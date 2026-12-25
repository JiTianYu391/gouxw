<script setup lang="ts">
import { ref, shallowRef } from 'vue'
import { openBackup } from '../backup'
import { logout } from '../session'

/** 选备份文件，验明密码后整库换掉 */
const file = shallowRef<File>()
const name = ref('')
const secret = ref('')
const message = ref('')
const busy = ref('')

async function restore() {
  if (!file.value || busy.value) return
  message.value = ''
  busy.value = '正在核对备份文件…'
  try {
    const b = await openBackup(file.value, name.value, secret.value)
    const ask = `备份时间：${new Date(b.at).toLocaleString('zh-CN')}，共 ${b.count} 条记录。\n\n恢复后，这台电脑上现有的数据会全部被替换，不能撤销。继续吗？`
    if (confirm(ask)) {
      busy.value = '正在恢复，请不要关闭页面…'
      await b.apply()
      logout()
      location.reload()
      return
    }
  } catch (e) {
    message.value = (e as Error).message
  }
  busy.value = ''
}
</script>

<template>
  <form class="stack" @submit.prevent="restore">
    <label class="button">{{ file ? file.name : '选择备份文件' }}<input type="file" name="backup" accept=".gxbak" @change="file = ($event.target as HTMLInputElement).files?.[0]" /></label>
    <label>备份时的管理员姓名<input v-model="name" name="backupUser" type="text" required /></label>
    <label>当时的密码，或恢复码<input v-model="secret" name="backupSecret" type="password" autocomplete="off" required /></label>
    <p v-if="message" class="error" role="alert">{{ message }}</p>
    <button type="submit" class="primary" :disabled="!file || !!busy">{{ busy || '恢复' }}</button>
  </form>
</template>
