<script setup lang="ts">
import { A4 } from '../sheet/metrics'
import type { Rect } from '../sheet/types'

/** 从矫正后的页面上截取一块，area 为页面坐标，单位 mm */
defineProps<{ url: string | undefined; area: Rect; label: string }>()
</script>

<template>
  <svg class="crop" :viewBox="`${area.x} ${area.y} ${area.w} ${area.h}`" role="img" :aria-label="label">
    <image v-if="url" :href="url" :width="A4.paper.w" :height="A4.paper.h" preserveAspectRatio="none" />
  </svg>
</template>
