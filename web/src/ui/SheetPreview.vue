<script setup lang="ts">
import { BOLD_STROKE, FONT_FAMILY } from '../sheet/fonts'
import type { Prim, SheetLayout } from '../sheet/types'

defineProps<{ layout: SheetLayout }>()

const FAMILY = {
  song: `'${FONT_FAMILY.base}','${FONT_FAMILY.ext}'`,
  serif: `'${FONT_FAMILY.serif}'`,
}
const stroke = (p: Extract<Prim, { t: 'text' }>) => (p.bold ? p.size * BOLD_STROKE : 0)
</script>

<template>
  <svg v-for="(prims, n) in layout.pages" :key="n" class="sheet" :viewBox="`0 0 ${layout.template.paper.w} ${layout.template.paper.h}`" role="img" :aria-label="`答题卡预览 第${n + 1}页`">
    <rect width="100%" height="100%" fill="#fff" />
    <template v-for="(p, i) in prims" :key="i">
      <rect v-if="p.t === 'fill'" :x="p.rect.x" :y="p.rect.y" :width="p.rect.w" :height="p.rect.h" />
      <rect v-else-if="p.t === 'box'" :x="p.rect.x" :y="p.rect.y" :width="p.rect.w" :height="p.rect.h" fill="none" stroke="#000" :stroke-width="p.sw" />
      <line v-else-if="p.t === 'line'" :x1="p.x1" :y1="p.y1" :x2="p.x2" :y2="p.y2" stroke="#000" :stroke-width="p.sw" />
      <text v-else :x="p.x" :y="p.y" :font-size="p.size" :font-family="FAMILY[p.font]" :text-anchor="p.anchor" stroke="#000" :stroke-width="stroke(p)">{{ p.text }}</text>
    </template>
  </svg>
</template>
