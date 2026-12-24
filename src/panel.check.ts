import { defineCheck } from 'orca/testing'
import type { Metric, View } from './protocol'

const score = { means: '', unit: 'ms', better: 'low' as const, target: 300, base: { value: 820 }, worse: false }
const metric = { kind: 'number' as const, how: '20번 불러 가운데 값', ask: false, runs: [], asked: null, failed: null, stale: false, redo: false, baseMissing: null, measuredAt: '2026-01-02T03:04:05.000Z', due: null }
const metrics: Metric[] = [
  { ...metric, id: 'm1', name: '취소 응답 시간', due: '코드가 바뀜', stale: true, scores: [{ ...score, key: 'v', name: '취소 응답 시간', now: { value: 310 }, gap: 10 }] },
  { ...metric, id: 'm2', name: '목록 응답 시간', scores: [{ ...score, key: 'v', name: '목록 응답 시간', now: { value: 210 }, gap: -90 }] }
]
const view = {
  root: '/w', branch: 'feat/cancel', base: 'main', title: '보낸 주문은 취소하지 못하게', summary: '', files: [], notes: [], missing: [], parts: [], drafts: [], fixes: [], comments: {}, server: null,
  counts: { notes: 4, missing: 2, local: 0, pending: 0, open: 0 },
  about: { summary: '', doing: '보낸 주문의 취소를 막아요', dont: '환불 화면 고치기', issue: null }, decisions: [], links: [], metrics, ideas: [], asked: {}, open: null,
  questions: [{ id: 'q1', text: '이미 취소된 주문은 오류로 볼까요?', answer: '', by: 'agent', at: '2026-01-02T03:04:05.000Z' }]
} as unknown as View

export default defineCheck({
  noWorkspace: { results: { 'workspace.list': { workspaces: [], truncated: false }, 'workspace.readContext': null } },
  work: { requests: { 'change.get': { kind: 'ok', view, connected: true, login: { url: null, error: null }, agents: [], console: 'https://example.com', error: null } } },
  login: { requests: { 'change.get': { kind: 'ok', view: { ...view, server: { path: '/x' } }, connected: false, login: { url: 'https://example.com', error: null }, agents: [], console: 'https://example.com', error: null } } }
})
