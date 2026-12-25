<script setup lang="ts">
import { ref } from 'vue'
import { MIN_PASSWORD } from '../crypto'
import { changePassword } from '../session'

defineProps<{ forced: boolean }>()
const emit = defineEmits<{ close: [] }>()
const current = ref('')
const password = ref('')
const again = ref('')
const message = ref('')
const busy = ref(false)

async function submit() {
  message.value = ''
  busy.value = true
  try {
    if (password.value !== again.value) throw new Error('两次输入的新密码不一样')
    await changePassword(current.value, password.value)
    emit('close')
  } catch (e) {
    message.value = (e as Error).message
  }
  busy.value = false
}
</script>

<template>
  <form class="box" @submit.prevent="submit">
    <h2>{{ forced ? '请先改密码' : '改密码' }}</h2>
    <p v-if="forced">现在用的是初始密码，别人也可能知道。改好后才能继续。</p>
    <label>现在的密码<input v-model="current" name="current" type="password" autocomplete="current-password" required autofocus /></label>
    <label>新密码（至少 {{ MIN_PASSWORD }} 位）<input v-model="password" name="password" type="password" autocomplete="new-password" required /></label>
    <label>再输一次<input v-model="again" name="again" type="password" autocomplete="new-password" required /></label>
    <p v-if="message" class="error" role="alert">{{ message }}</p>
    <div class="actions">
      <button v-if="!forced" type="button" @click="emit('close')">取消</button>
      <button type="submit" class="primary" :disabled="busy">{{ busy ? '请稍等…' : '保存新密码' }}</button>
    </div>
  </form>
</template>
