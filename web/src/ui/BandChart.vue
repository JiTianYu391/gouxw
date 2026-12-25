<script setup lang="ts">
import { computed, ref } from 'vue'
import { type Band, bandText, percent } from '../analysis/stats'
import { scoreText } from '../result/overlay'

/** 分数段人数。柱宽按分数段的宽度，刻度写在两柱之间 */
const props = defineProps<{ bands: Band[]; full: number; pass: number }>()
const most = computed(() => Math.max(1, ...props.bands.map((b) => b.count)))
const all = computed(() => props.bands.reduce((a, b) => a + b.count, 0))
const at = (v: number) => `${(v / props.full) * 100}%`
const share = (b: Band) => percent(all.value ? b.count / all.value : 0)
const on = ref<number | null>(null)
</script>

<template>
  <figure class="bands">
    <div class="plot">
      <div class="columns">
        <div v-for="(b, i) in bands" :key="b.from" class="column" :style="{ flexGrow: b.to - b.from }" tabindex="0" role="img" :aria-label="`${bandText(b, full)}：${b.count} 人，占 ${share(b)}`"
          @pointerenter="on = i" @pointerleave="on = null" @focus="on = i" @blur="on = null">
          <b v-if="b.count">{{ b.count }}</b>
          <i :class="{ on: on === i }" :style="{ height: `${(b.count / most) * 100}%` }"></i>
        </div>
      </div>
      <div class="passline" :class="{ left: pass > full * 0.7 }" :style="{ left: at(pass) }"><span>及格线 {{ scoreText(pass) }}</span></div>
      <p v-if="on !== null" class="tip" :style="{ left: `clamp(70px, ${at((bands[on].from + bands[on].to) / 2)}, calc(100% - 70px))` }"><strong>{{ bands[on].count }} 人，{{ share(bands[on]) }}</strong>{{ bandText(bands[on], full) }}</p>
    </div>
    <div class="edges" aria-hidden="true"><span v-for="b in bands" :key="b.from" :style="{ left: at(b.from) }">{{ b.from }}</span><span style="left: 100%">{{ full }}</span></div>
  </figure>
</template>
