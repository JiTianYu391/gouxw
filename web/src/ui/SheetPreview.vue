<script setup lang="ts">
import { BOLD_STROKE, FONT_FAMILY } from '../sheet/fonts'
import { A4 } from '../sheet/metrics'
import type { Prim } from '../sheet/types'

/** 按绘图指令显示页面，与导出的 PDF 用同一份数据 */
defineProps<{ pages: Prim[][]; name: string }>()

const { w, h } = A4.paper

const FAMILY = {
  song: `'${FONT_FAMILY.base}','${FONT_FAMILY.ext}'`,
  serif: `'${FONT_FAMILY.serif}'`,
}
const stroke = (p: Extract<Prim, { t: 'text' }>) => (p.bold ? p.size * BOLD_STROKE : 0)
</script>

<template>
  <svg v-for="(prims, n) in pages" :key="n" class="sheet" :viewBox="`0 0 ${w} ${h}`" role="img" :aria-label="`${name}预览 第${n + 1}页`">
    <rect width="100%" height="100%" fill="#fff" />
    <template v-for="(p, i) in prims" :key="i">
      <rect v-if="p.t === 'fill'" :x="p.rect.x" :y="p.rect.y" :width="p.rect.w" :height="p.rect.h" />
      <rect v-else-if="p.t === 'box'" :x="p.rect.x" :y="p.rect.y" :width="p.rect.w" :height="p.rect.h" fill="none" stroke="#000" :stroke-width="p.sw" />
      <line v-else-if="p.t === 'line'" :x1="p.x1" :y1="p.y1" :x2="p.x2" :y2="p.y2" stroke="#000" :stroke-width="p.sw" />
      <image v-else-if="p.t === 'image'" :href="p.src" :x="p.rect.x" :y="p.rect.y" :width="p.rect.w" :height="p.rect.h" />
      <text v-else :x="p.x" :y="p.y" :font-size="p.size" :font-family="FAMILY[p.font]" :text-anchor="p.anchor" stroke="#000" :stroke-width="stroke(p)">{{ p.text }}</text>
    </template>
  </svg>
</template>
