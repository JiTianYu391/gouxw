<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { DEFAULT_COMMUNITY } from './org'
import { loadReviewer, progress, rename as renameReviewer, reviewer } from './session'
import { getCommunity, setCommunity } from './store'
import CardPage from './ui/CardPage.vue'
import MarkPage from './ui/MarkPage.vue'
import ResultPage from './ui/ResultPage.vue'
import ScanPage from './ui/ScanPage.vue'

const TABS = { cards: '答题卡', scan: '扫描识别', mark: '阅卷', result: '结果' } as const
const PAGES = { cards: CardPage, scan: ScanPage, mark: MarkPage, result: ResultPage }
type Tab = keyof typeof TABS
const fromHash = (): Tab => (location.hash.slice(1) in TABS ? (location.hash.slice(1) as Tab) : 'cards')

const tab = ref<Tab>(fromHash())
const community = ref(DEFAULT_COMMUNITY)
const systemName = computed(() => `${community.value} 实习考试系统`)

watch([systemName, tab], () => (document.title = `${TABS[tab.value]} - ${systemName.value}`), { immediate: true })
onMounted(async () => {
  window.addEventListener('hashchange', () => (tab.value = fromHash()))
  void loadReviewer()
  community.value = await getCommunity().catch(() => DEFAULT_COMMUNITY)
})

// 输入框用自己的草稿，正在打字时页面刷新也不会把字冲掉
const reviewerDraft = ref('')
const communityDraft = ref('')
watch(reviewer, (v) => (reviewerDraft.value = v), { immediate: true })
watch(community, (v) => (communityDraft.value = v), { immediate: true })
async function saveReviewer() {
  await renameReviewer(reviewerDraft.value)
  reviewerDraft.value = reviewer.value
}
async function saveCommunity() {
  communityDraft.value = community.value = communityDraft.value.trim() || DEFAULT_COMMUNITY
  await setCommunity(community.value)
}
</script>

<template>
  <header class="top">
    <h1>{{ systemName }}</h1>
    <nav class="tabs" aria-label="功能">
      <a v-for="(name, key) in TABS" :key="key" :href="`#${key}`" :aria-current="tab === key ? 'page' : undefined">{{ name }}</a>
    </nav>
    <a v-if="progress && tab !== 'scan'" href="#scan" class="working" role="status">正在识别 {{ progress.done }} / {{ progress.total }}</a>
    <label>阅卷人<input v-model="reviewerDraft" name="reviewer" type="text" placeholder="姓名" @change="saveReviewer" /></label>
    <label>社区名称<input v-model="communityDraft" name="community" type="text" @change="saveCommunity" /></label>
  </header>
  <KeepAlive include="ScanPage"><component :is="PAGES[tab]" /></KeepAlive>
</template>
