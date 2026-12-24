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
}
export type Fix = { id: string; path: string; side: 'new' | 'old'; start: number; end: number; text: string; state: 'unsent' | 'sent' | 'answered' | 'resolved'; stale?: boolean; lost?: boolean; to?: string; thread: { by: 'me' | 'agent'; body: string; at: string; sentAt?: string; fixed?: boolean }[] }
/** 이 작업 공간에 떠 있는 에이전트. 앞에 있을수록 보내기에 알맞다 */
export type Agent = { id: string; agent: string; title: string; state: 'working' | 'blocked' | 'waiting' | 'done'; since: number; asks: boolean; author: boolean }
export type Hunk = { lines: { t: ' ' | '+' | '-'; o?: number; n?: number; s: string }[] }
export type State = { kind: 'none'; reason: string } | { kind: 'ok'; view: View; connected: boolean; agents: Agent[]; console: string; error: string | null }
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
    'change.open': { output: { opened: boolean } }
    'account.connect': { input: { token: string }; output: { name: string } }
  }
  interface PluginPanelEvents {
    'change.changed': { root: string }
  }
}
export type Json = JsonValue
