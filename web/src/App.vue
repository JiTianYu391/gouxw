<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { DEFAULT_COMMUNITY } from './org'
import { can, logout, me, progress, resume } from './session'
import { getCommunity, ROLE_NAME, type StaffRole } from './store'
import AnalysisPage from './ui/AnalysisPage.vue'
import BankPage from './ui/BankPage.vue'
import CardPage from './ui/CardPage.vue'
import EnterPage from './ui/EnterPage.vue'
import ExamPage from './ui/ExamPage.vue'
import MarkPage from './ui/MarkPage.vue'
import MinePage from './ui/MinePage.vue'
import PasswordForm from './ui/PasswordForm.vue'
import PeoplePage from './ui/PeoplePage.vue'
import ResultPage from './ui/ResultPage.vue'
import ScanPage from './ui/ScanPage.vue'
import SettingsPage from './ui/SettingsPage.vue'

/** 每一页要什么角色；管理员都能用 */
const PAGES = {
  exams: { name: '考试', role: 'author', page: ExamPage },
  bank: { name: '题库', role: 'author', page: BankPage },
  people: { name: '考生', role: 'author', page: PeoplePage },
  cards: { name: '答题卡', role: 'author', page: CardPage },
  scan: { name: '扫描识别', role: 'marker', page: ScanPage },
  mark: { name: '阅卷', role: 'marker', page: MarkPage },
  result: { name: '结果', role: 'marker', page: ResultPage },
  analysis: { name: '分析', role: 'marker', page: AnalysisPage },
  settings: { name: '设置', role: 'admin', page: SettingsPage },
} as const satisfies Record<string, { name: string; role: StaffRole; page: unknown }>
type Tab = keyof typeof PAGES

const hash = ref(location.hash.slice(1))
const ready = ref(false)
const changing = ref(false)
const community = ref(DEFAULT_COMMUNITY)
const systemName = computed(() => `${community.value} 实习考试系统`)
const tabs = computed(() => (Object.keys(PAGES) as Tab[]).filter((t) => can(PAGES[t].role)))
/** 没有权限的地址直接回到第一个能用的页面 */
const tab = computed<Tab | undefined>(() => tabs.value.find((t) => t === hash.value) ?? tabs.value[0])
const roles = computed(() => (me.value?.kind === 'staff' ? me.value.roles.map((r) => ROLE_NAME[r]).join('、') : '考生'))

watch([systemName, tab, me], () => (document.title = [me.value ? (tab.value ? PAGES[tab.value].name : '我的成绩') : '登录', systemName.value].join(' - ')), { immediate: true })
onMounted(async () => {
  window.addEventListener('hashchange', () => (hash.value = location.hash.slice(1)))
  community.value = await getCommunity().catch(() => DEFAULT_COMMUNITY)
  await resume().catch(logout)
  ready.value = true
})
function leave() {
  if (progress.value && !confirm('还在识别答题卡，现在退出会中断。确定退出吗？')) return
  logout()
  // 清掉内存里的题目、成绩和图片
  location.reload()
}
</script>

<template>
  <header class="top">
    <h1>{{ systemName }}</h1>
    <nav class="tabs" aria-label="功能">
      <template v-if="!me?.mustChange"><a v-for="t in tabs" :key="t" :href="`#${t}`" :aria-current="tab === t ? 'page' : undefined">{{ PAGES[t].name }}</a></template>
    </nav>
    <a v-if="progress && tab !== 'scan'" href="#scan" class="working" role="status">正在识别 {{ progress.done }} / {{ progress.total }}</a>
    <div v-if="me" class="user">
      <span>{{ me.name }}（{{ roles }}）</span>
      <button v-if="!me.mustChange" type="button" class="link" @click="changing = true">改密码</button>
      <button type="button" class="link" @click="leave">退出</button>
    </div>
  </header>
  <template v-if="ready">
    <EnterPage v-if="!me" />
    <main v-else-if="me.mustChange" class="enter"><PasswordForm forced /></main>
    <MinePage v-else-if="me.kind === 'candidate'" />
    <KeepAlive v-else include="ScanPage"><component :is="PAGES[tab!].page" @community="community = $event" /></KeepAlive>
  </template>
  <div v-if="changing" class="mask" @keydown.esc="changing = false"><PasswordForm :forced="false" @close="changing = false" /></div>
</template>
