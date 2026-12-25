import { computed, onUnmounted, ref, shallowReactive, shallowRef, watch } from 'vue'
import { type Exam, type PaperItem, paperOf } from './exam/compose'
import { questionsOf, type Resolved } from './scan/grade'
import { listTasks, type Mark } from './scan/marks'
import { buildSheets, type Sheet } from './scan/sheets'
import { currentCard, received, reviewer } from './session'
import type { SheetTemplate } from './sheet/types'
import { type Card, getExam, listCards, listMarks, listPeople, listScans, openImage, type Person, saveResolved, type Scan } from './store'

/** 识别、阅卷、结果三页共用的数据：已印出的卡、当前卡的答卷和评分 */
export function useExam() {
  const cards = ref<Card[]>([])
  const scans = shallowRef<Scan[]>([])
  const marks = shallowRef<Mark[]>([])
  /** 这张卡对应的考试，单独新建的卡没有 */
  const exam = shallowRef<Exam>()
  const people = shallowRef(new Map<string, Person>())
  const ready = ref(false)
  const message = ref('')

  const card = computed(() => cards.value.find((c) => c.id === currentCard.value))
  const roster = computed(() => (exam.value?.candidates.length ? new Set(exam.value.candidates) : undefined))
  const sheets = computed<Sheet[]>(() => (card.value ? buildSheets(card.value, scans.value, marks.value, roster.value) : []))
  const tasks = computed(() => (card.value ? listTasks(card.value.template!, card.value.rules) : []))
  const questions = computed(() => (card.value ? questionsOf(card.value.template!) : []))

  /** 按题号查试卷上的原题 */
  const printed = computed(() => {
    const e = exam.value
    if (!e?.paper) return new Map<number, PaperItem & { section: string }>()
    const byId = new Map(e.paper.map((q) => [q.id, q]))
    return new Map(paperOf(e, (id) => byId.get(id)).flatMap((s) => s.items.map((x) => [x.no, { ...x, section: s.title }] as const)))
  })
  /** 名单里还没有答卷的人 */
  const absentees = computed(() => {
    if (!roster.value) return []
    const came = new Set(sheets.value.map((s) => s.grade.examNo))
    return [...roster.value].filter((no) => !came.has(no)).sort()
  })
  /** 考号对应的姓名和部门，名单里没有时为空 */
  const whoIs = (examNo: string | null) => {
    const p = examNo ? people.value.get(examNo) : undefined
    return p ? `${p.name}（${p.department}）` : ''
  }

  async function guard(run: () => Promise<void>) {
    message.value = ''
    try {
      await run()
    } catch (e) {
      message.value = (e as Error).message
    }
  }
  async function reload() {
    const id = currentCard.value
    const examId = cards.value.find((c) => c.id === id)?.examId
    const [a, b, e, p] = await Promise.all([id ? listScans(id) : [], id ? listMarks(id) : [], examId ? getExam(examId) : undefined, listPeople()])
    if (id !== currentCard.value) return
    exam.value = e
    people.value = new Map(p.map((x) => [x.examNo, x]))
    scans.value = a
    marks.value = b
  }
  async function load() {
    cards.value = (await listCards()).filter((c) => c.lockedAt && c.template)
    if (!card.value) currentCard.value = cards.value[0]?.id ?? ''
    await reload()
    ready.value = true
  }

  watch(received, () => guard(reload))

  /** 人工确定一项结果；value 为 null 表示撤销，恢复自动结果 */
  async function decide(sheet: Sheet, key: string, value: string | null, reason: string) {
    const t = card.value!.template!
    const page = pageOfKey(t, key)
    const scan = sheet.pages[page - 1][0]
    if (!scan) throw new Error(`还没有收到第 ${page} 页，不能改`)
    const { [key]: _, ...rest } = scan.resolved
    const next: Resolved = value === null ? rest : { ...rest, [key]: { value, at: Date.now() } }
    await saveResolved(scan.id, next, {
      cardId: scan.cardId, copy: sheet.copy, by: reviewer.value, item: nameOfKey(key), reason,
      from: currentValue(sheet, key), to: value === null ? '恢复自动结果' : describe(key, value),
    })
    await reload()
  }

  return { cards, card, exam, people, printed, absentees, whoIs, scans, marks, sheets, tasks, questions, ready, message, guard, reload, load, decide }
}

const pageOfKey = (t: SheetTemplate, key: string) => t.subjective.find((q) => `q${q.no}` === key)?.page ?? 1
export const nameOfKey = (key: string) => (key === 'exam' ? '考号' : key === 'absent' ? '缺考标记' : `第 ${key.slice(1)} 题`)
export function describe(key: string, value: string): string {
  if (key === 'absent') return value === '1' ? '缺考' : '没有缺考'
  if (key === 'exam') return value
  return value === '' ? '未作答' : /^\d/.test(value) ? `${value} 分` : value
}
function currentValue({ grade }: Sheet, key: string): string {
  if (key === 'exam') return grade.examNo ?? '未定'
  if (key === 'absent') return grade.pending.some((p) => p.key === key) ? '未定' : describe(key, grade.absent ? '1' : '0')
  const no = Number(key.slice(1))
  const v = grade.objective.find((q) => q.no === no)?.value ?? grade.subjective.find((q) => q.no === no)?.score
  return v === null || v === undefined ? '未定' : describe(key, String(v))
}

/** 图片的临时地址，用到哪张才解密哪张，解好之前为空；页面关掉时释放 */
export function useUrls() {
  const urls = shallowReactive(new Map<string, string>())
  const asked = new Set<string>()
  let gone = false
  onUnmounted(() => {
    gone = true
    urls.forEach((u) => URL.revokeObjectURL(u))
  })
  return (s: Scan) => {
    if (!asked.has(s.id)) {
      asked.add(s.id)
      void openImage(s.view).then((b) => gone || urls.set(s.id, URL.createObjectURL(b)))
    }
    return urls.get(s.id)
  }
}

export function saveFile(name: string, data: Blob) {
  const url = URL.createObjectURL(data)
  const a = document.createElement('a')
  a.href = url
  a.download = name.replace(/[\\/:*?"<>|]/g, '_')
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
