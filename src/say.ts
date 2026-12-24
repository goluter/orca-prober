// 지표를 사람 말로. 사이드바와 전용 화면이 같은 말을 쓴다.
import type { Metric, Score, Value } from './protocol'

export type Tone = 'red' | 'amber' | 'green' | 'muted' | 'live'
const n = (v: number) => v.toLocaleString('ko-KR', { maximumFractionDigits: 2 })
export const amount = (s: { unit: string }, v: Value | null) => (!v ? '없음' : v.of ? `${n(v.value)} / ${n(v.of)}${s.unit === '%' ? ` (${n((v.value / v.of) * 100)}%)` : ''}` : `${n(v.value)}${s.unit}`)
export const goal = (s: Score) => (s.target === null ? '없음' : `${n(s.target)}${s.unit} ${s.better === 'low' ? '이하' : '이상'}`)
export const clock = (at: string) => new Date(at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })

export const scoreSay = (s: Score): [string, Tone] =>
  !s.now ? ['', 'muted']
    : s.gap !== null && s.gap <= 0 ? ['목표에 닿음', 'green']
      : s.worse ? ['처음보다 나빠졌어요', 'red']
        : s.gap === null ? ['목표 없음', 'muted'] : [`목표보다 ${n(s.gap)}${s.unit} ${s.better === 'low' ? '높아요' : '낮아요'}`, 'muted']
/** 값보다 먼저 알아야 할 것. 없으면 null */
export const metricSay = (m: Metric): [string, Tone] | null =>
  m.asked ? ['재는 중', 'live']
    : m.failed ? ['재지 못했어요', 'red']
      : !m.measuredAt ? ['아직 안 쟀어요', 'muted']
        : m.redo ? ['재는 방법이 바뀌었어요', 'amber']
          : m.stale ? [`코드가 바뀌었어요 · ${clock(m.measuredAt)} 값`, 'amber'] : null
