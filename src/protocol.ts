// 패널 · 전용 화면 ↔ 워커 약속.
import type { JsonValue } from 'orca/worker'

export type Comment = { id: string; body: string; by: string; at: string; resolved: boolean }
export type Draft = { id: string; noteKey: string; body: string; at: string }
export type LineNote = { at: number; text: string }
export type Written = { what: string; why: string; example: string; area: string; lineNotes: LineNote[]; by: string; at: string }
export type Note = {
  key: string; id?: string; path: string; side: 'new' | 'old'; start: number; end: number; text: string
  what: string; why?: string; example?: string; area?: string; lineNotes?: LineNote[]; by?: string; at?: string; editedAt?: string
  missing?: boolean; stale?: boolean; lost?: boolean; other?: boolean; pending?: boolean; previous?: Written; comments: Comment[]; drafts: Draft[]
}
export type Point = { key: string; title?: string; text: string; severity?: 'must' | 'should' | 'nice'; check?: string; evidence?: string[]; checked?: boolean; by?: string | null; at?: string | null; mine?: boolean }
export type Part = { part: string; label: string; summary: string; points: Point[]; pending: boolean }
export type FileRow = { path: string; previousPath?: string; additions: number; deletions: number; hunks: number; added?: boolean; deleted?: boolean; binary?: boolean; generated?: boolean; sig: string; seen?: 'yes' | 'changed' }
export type View = {
  root: string; branch: string; base: string; repo: string | null; title: string; summary: string
  status: 'draft' | 'shared' | 'pr'; number: number; state: string | null; server: { path: string; projectName?: string } | null; syncedAt: number | null
  files: FileRow[]; notes: Note[]; parts: Part[]; drafts: Draft[]; fixes: Fix[]; counts: { notes: number; missing: number; local: number; pending: number; open: number }
  about: { summary: string; doing: string; dont: string; issue: { ref: string; url: string; title: string; found?: boolean } | null }
  decisions: { id: string; text: string; why: string; by: 'me' | 'agent'; at: string }[]
  questions: { id: string; text: string; answer: string; by: 'me' | 'agent'; at: string }[]
  links: { id: string; url: string; title: string; note: string }[]
  metrics: Metric[]; ideas: (MetricInput & { id: string; why: string })[]; asked: { issue?: Asked; metrics?: Asked; noIdeas?: string }; open: { tab: Tab; at: number } | null
}
export type Tab = 'overview' | 'parts' | 'code' | 'metric'
export type Asked = { at: string; to: string }
export type ScoreInput = { key?: string; name: string; means?: string; unit: string; better: 'low' | 'high'; target: number | string | null }
export type MetricInput = { kind: 'number' | 'ai'; name: string; how: string; ask: boolean; set?: string; find?: string; scores: ScoreInput[] }
export type Value = { value: number; of?: number }
export type Score = { key: string; name: string; means: string; unit: string; better: 'low' | 'high'; target: number | null; base: Value | null; now: Value | null; gap: number | null; worse: boolean }
export type Run = { id: string; side: 'now' | 'base'; values: Record<string, Value>; env: string; set?: string; total?: number | null; graded?: number | null; version: string; model: string; note: string; prompt: string; result: string; at: string; cut: boolean; wrong?: { score: string; case: string; expected: string; got: string; why: string; link?: string }[] }
export type Metric = {
  id: string; kind: 'number' | 'ai'; name: string; how: string; set?: string; find?: string; ask: boolean; scores: Score[]; runs: Run[]
  asked: (Asked & { sides: ('now' | 'base')[] }) | null; failed: { text: string; at: string } | null; stale: boolean; redo: boolean; baseMissing: 'none' | 'redo' | null; measuredAt: string | null
  /** 지금 잴 까닭 */
  due: string | null
}
export type Fix = { id: string; path: string; side: 'new' | 'old'; start: number; end: number; text: string; state: 'unsent' | 'sent' | 'answered' | 'resolved'; stale?: boolean; lost?: boolean; to?: string; thread: { by: 'me' | 'agent'; body: string; at: string; sentAt?: string; fixed?: boolean }[] }
/** 이 작업 공간에 떠 있는 에이전트. 앞에 있을수록 보내기에 알맞다 */
export type Agent = { id: string; agent: string; title: string; state: 'working' | 'blocked' | 'waiting' | 'done'; since: number; asks: boolean; author: boolean }
export type Hunk = { lines: { t: ' ' | '+' | '-'; o?: number; n?: number; s: string }[] }
export type State = { kind: 'none'; reason: string } | { kind: 'ok'; view: View; connected: boolean; /** url: 브라우저에서 허용을 기다리는 주소 */ login: { url: string | null; error: string | null }; agents: Agent[]; console: string; error: string | null }
export type Project = { teamId: string; projectId: string; projectName: string; teamName?: string; path: string }
/** 지금 보는 작업 공간이면 비우고, 전용 화면은 문서에 적힌 폴더를 준다 */
export type At = { root?: string }
export type Act = At &
  (
    | { do: 'edit'; key: string; what: string; why: string }
    | { do: 'line'; key: string; at: number; text: string }
    | { do: 'revert'; key: string }
    | { do: 'draft'; id?: string; noteKey?: string; body: string }
    | { do: 'comment'; noteKey: string; body: string }
    | { do: 'resolve'; id: string; resolved: boolean }
    | { do: 'check'; part: string; key: string; checked: boolean }
    | { do: 'point'; part: string; text: string }
    | { do: 'fix'; id?: string; path?: string; side?: 'new' | 'old'; start?: number; end?: number; body: string }
    | { do: 'fixDone'; id: string; resolved: boolean }
    /** to 를 비우면 새 에이전트를 연다 */
    | { do: 'fixSend'; ids: string[]; to?: string; message?: string }
    | { do: 'seen'; path: string; sig: string | null }
    | { do: 'terminal'; id: string }
    | { do: 'about'; summary?: string; doing?: string; dont?: string; issue?: { ref: string; title?: string; url?: string } | null }
    | { do: 'item'; list: 'decisions' | 'questions' | 'links'; id?: string; text?: string; why?: string; answer?: string; url?: string; title?: string; note?: string }
    | { do: 'drop'; list: 'decisions' | 'questions' | 'links' | 'metrics' | 'ideas'; id: string; undo?: boolean }
    /** measure 면 저장하고 바로 재 달라고 보낸다 */
    | ({ do: 'metric'; id?: string; idea?: string; measure?: boolean; to?: string } & MetricInput)
    | { do: 'measure'; ids: string[]; to?: string }
    /** 이슈를 읽고 개요를 채우거나, 지표를 추천해 달라고 한다 */
    | { do: 'delegate'; what: 'issue' | 'metrics'; to?: string }
    | { do: 'tab'; tab: Tab; at: number }
    | { do: 'share'; project: Project }
    | { do: 'publish' }
    | { do: 'send' }
    | { do: 'sync' }
  )

declare module 'orca' {
  interface PluginRequests {
    'change.get': { input: At; output: State }
    'change.file': { input: At & { path: string }; output: { hunks: Hunk[] } }
    'change.act': { input: Act; output: State }
    'change.projects': { input: At; output: { first: boolean; projects: Project[] } }
    'change.open': { input: { tab?: Tab }; output: { opened: boolean } }
    'account.login': { output: { url: string } }
    'account.cancel': { output: { done: true } }
    'account.connect': { input: { token: string }; output: { name: string } }
  }
  interface PluginPanelEvents {
    'change.changed': { root: string }
  }
}
export type Json = JsonValue
