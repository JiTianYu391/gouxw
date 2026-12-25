import { ref, watch } from 'vue'
import { getReviewer, setReviewer } from './store'

/** 当前操作人，记进评分和日志。阶段④有了登录后改用登录账号 */
export const reviewer = ref('')
export const loadReviewer = async () => (reviewer.value = await getReviewer())
export async function rename(name: string) {
  reviewer.value = name.trim()
  await setReviewer(reviewer.value)
}
export const signature = () => reviewer.value || '未填姓名'

/** 正在识别的进度。切到别的页也继续识别，所以放在这里，各页都能看到 */
export const progress = ref<{ done: number; total: number; ok: number; bad: number } | null>(null)
/** 每识别完一批加 1，正开着的页面据此重新取数据 */
export const received = ref(0)

/** 各页共用当前选中的答题卡，切换标签不用重选 */
export const currentCard = ref(sessionStorage.getItem('card') ?? '')
watch(currentCard, (id) => sessionStorage.setItem('card', id))
