<script setup lang="ts">
import { useUrls } from '../answers'
import { INK_OPACITY } from '../result/ink'
import { overlay } from '../result/overlay'
import type { Sheet } from '../scan/sheets'
import { A4 } from '../sheet/metrics'
import type { SheetTemplate } from '../sheet/types'

defineProps<{ template: SheetTemplate; sheet: Sheet }>()
const urlOf = useUrls()
</script>

<template>
  <div class="result" :class="{ one: sheet.pages.length === 1 }">
    <template v-for="(page, i) in sheet.pages" :key="i">
      <svg v-if="page[0]" class="sheet" :viewBox="`0 0 ${A4.paper.w} ${A4.paper.h}`" role="img" :aria-label="`第 ${i + 1} 页结果图`">
        <image v-if="urlOf(page[0])" :href="urlOf(page[0])" :width="A4.paper.w" :height="A4.paper.h" preserveAspectRatio="none" />
        <g class="ink" :stroke-opacity="INK_OPACITY"><path v-for="(s, k) in overlay(template, sheet.grade, sheet.total, i + 1)" :key="k" :d="s.d" :stroke="s.color" :stroke-width="s.width" /></g>
      </svg>
      <p v-else class="missing">还没有收到第 {{ i + 1 }} 页</p>
    </template>
  </div>
</template>
