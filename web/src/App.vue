<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { DEFAULT_COMMUNITY } from './org'
import { getCommunity, setCommunity } from './store'
import CardPage from './ui/CardPage.vue'
import ScanPage from './ui/ScanPage.vue'

const TABS = { cards: '答题卡', scan: '扫描识别' } as const
type Tab = keyof typeof TABS
const fromHash = (): Tab => (location.hash === '#scan' ? 'scan' : 'cards')

const tab = ref<Tab>(fromHash())
const community = ref(DEFAULT_COMMUNITY)
const systemName = computed(() => `${community.value} 实习考试系统`)

watch([systemName, tab], () => (document.title = `${TABS[tab.value]} - ${systemName.value}`), { immediate: true })
onMounted(async () => {
  window.addEventListener('hashchange', () => (tab.value = fromHash()))
  community.value = await getCommunity().catch(() => DEFAULT_COMMUNITY)
})

async function rename(e: Event) {
  community.value = (e.target as HTMLInputElement).value.trim() || DEFAULT_COMMUNITY
  await setCommunity(community.value)
}
</script>

<template>
  <header class="top">
    <h1>{{ systemName }}</h1>
    <nav class="tabs" aria-label="功能">
      <a v-for="(name, key) in TABS" :key="key" :href="`#${key}`" :aria-current="tab === key ? 'page' : undefined">{{ name }}</a>
    </nav>
    <label>社区名称<input :value="community" name="community" type="text" @change="rename" /></label>
  </header>
  <CardPage v-if="tab === 'cards'" />
  <ScanPage v-else />
</template>
