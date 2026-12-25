import type { SheetTable, WideCell } from '../excel'
import { bandsOf, bandText, choiceText, type Entry, isPass, lostByPerson, passScore, type QuestionStat, round2, STATE_TEXT, summarize } from './stats'

export interface BookInput { title: string; scope: string; full: number; pass: number; entries: Entry[]; stats: QuestionStat[]; departments: string[] }

const stem = (s: QuestionStat) => s.item?.question.stem ?? ''
const right = (s: QuestionStat) => (s.answer !== null ? choiceText(s, s.answer) : (s.item?.question.answer ?? ''))
const nameOf = (e: Entry) => e.name || e.examNo || '考号未定'

/** 导出的工作簿：概况、成绩排名、每题得分率、两种错题报告 */
export function analysisBook({ title, scope, full, pass, entries, stats, departments }: BookInput): SheetTable[] {
  const done = entries.filter((e) => e.state === 'done')
  const totals = done.map((e) => e.total!)
  const s = summarize(totals, full, pass)
  const count = (state: Entry['state']) => entries.filter((e) => e.state === state).length
  const overview: WideCell[][] = [
    ['项目', '数值'],
    ['考试', title], ['范围', scope], ['满分', full], ['及格线', round2(passScore(full, pass))],
    ['计入统计的人数', done.length], ['缺考', count('absent')], ['没有答卷', count('missing')], ['没有完成阅卷', count('open')],
    ...(s ? ([['平均分', round2(s.mean)], ['中位数', s.median], ['最高分', s.max], ['最低分', s.min], ['及格人数', s.passed], ['及格率', { rate: s.passRate }]] as WideCell[][]) : []),
    [], ['分数段', '人数', '占比'],
    ...bandsOf(totals, full).map((b): WideCell[] => [bandText(b, full), b.count, { rate: done.length ? b.count / done.length : 0 }]),
    ...(departments.length
      ? ([[], ['部门', '计入人数', '平均分', '最高分', '最低分', '及格率'],
        ...departments.map((d): WideCell[] => {
          const x = summarize(done.filter((e) => e.department === d).map((e) => e.total!), full, pass)
          return x ? [d, x.count, round2(x.mean), x.max, x.min, { rate: x.passRate }] : [d, 0]
        })] as WideCell[][])
      : []),
  ]
  const ranking: WideCell[][] = [
    ['名次', '部门名次', '准考证号', '姓名', '部门', '总分', '是否及格', '选择题', '非选择题', ...stats.map((q) => `第${q.no}题`)],
    ...entries.map((e): WideCell[] => {
      const head: WideCell[] = [e.rank, e.deptRank, e.examNo ?? '未定', e.name, e.department]
      if (e.state !== 'done') return [...head, STATE_TEXT[e.state]]
      const g = e.sheet!.grade
      return [...head, e.total, isPass(e.total!, full, pass) ? '及格' : '不及格', g.objectiveScore, g.subjectiveScore, ...g.objective.map((q) => q.score), ...g.subjective.map((q) => q.score)]
    }),
  ]
  const questions: WideCell[][] = [
    ['题号', '大题', '题目', '正确答案', '满分', '平均得分', '得分率', '得满分人数', '没得满分人数', '各选项人数', '没有作答'],
    ...stats.map((q): WideCell[] => [q.no, q.section, stem(q), q.answer !== null ? choiceText(q, q.answer) : '', q.full, round2(q.mean), { rate: q.rate }, done.length - q.lost.length, q.lost.length, q.picks.map((p) => `${p.value} ${p.count}`).join('，'), q.answer !== null ? q.blank : null]),
  ]
  const byQuestion: WideCell[][] = [
    ['题号', '题目', '得分率', '准考证号', '姓名', '部门', '作答', '正确答案', '得分', '满分'],
    ...[...stats].sort((a, b) => a.rate - b.rate || a.no - b.no).flatMap((q) => q.lost.map((l): WideCell[] => [q.no, stem(q), { rate: q.rate }, l.entry.examNo, l.entry.name, l.entry.department, l.value === null ? '见答题卡' : choiceText(q, l.value), right(q), l.score, l.full])),
  ]
  const lost = lostByPerson(stats)
  const byPerson: WideCell[][] = [
    ['准考证号', '姓名', '部门', '总分', '题号', '题目', '作答', '正确答案', '得分', '满分', '失分', '解析'],
    ...done.flatMap((e) => (lost.get(e.key) ?? []).map(({ stat: q, lost: l }): WideCell[] => [e.examNo, nameOf(e), e.department, e.total, q.no, stem(q), l.value === null ? '见答题卡' : choiceText(q, l.value), right(q), l.score, l.full, l.full - l.score, q.item?.question.analysis ?? ''])),
  ]
  return [
    { name: '概况', rows: overview, widths: [24, 30, 12, 12, 12, 12] },
    { name: '成绩排名', rows: ranking, widths: [7, 10, 10, 12, 16, 10, 10, 9, 10, ...stats.map(() => 8)] },
    { name: '每题得分率', rows: questions, widths: [7, 18, 50, 14, 7, 10, 9, 12, 14, 28, 10] },
    { name: '错题-按题', rows: byQuestion, widths: [7, 50, 9, 10, 12, 16, 14, 30, 7, 7] },
    { name: '错题-按人', rows: byPerson, widths: [10, 12, 16, 8, 7, 50, 14, 30, 7, 7, 7, 40] },
  ]
}
