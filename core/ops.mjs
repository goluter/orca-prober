// 기록에 쓰는 동작. 에이전트(MCP)와 사람(화면)이 같은 함수를 지난다.
import { randomUUID } from 'node:crypto'
import { newKey, sha, update } from './record.mjs'
import { HUNK_MAX, place, textOf } from './match.mjs'

export const PARTS = { spec: '스펙', screen: '화면', api: 'API · 작업', domain: '도메인', data: '데이터', external: '외부 연동', deploy: '배포 · 운영', rules: '규칙 · 컨벤션' }
export const now = () => new Date().toISOString()
export const bad = (message, code = 'invalid_params') => Object.assign(new Error(message), { code })
const str = (v, max, label) => {
  if (v === undefined || v === null) return ''
  if (typeof v !== 'string') throw bad(`${label}: 글이어야 해요.`)
  if (v.trim().length > max) throw bad(`${label}: ${max}자까지 쓸 수 있어요. 지금 ${v.trim().length}자예요.`)
  return v.trim()
}
export const content = (n) => ({ what: n.what ?? '', why: n.why ?? '', example: n.example ?? '', area: n.area ?? '', lineNotes: [...(n.lineNotes ?? [])].map(({ at, text }) => ({ at, text })).sort((a, b) => a.at - b.at) })
export const same = (a, b) => JSON.stringify(content(a)) === JSON.stringify(content(b))
const written = (o) => ({ what: str(o.what, 2000, 'what'), why: str(o.why, 5000, 'why'), example: str(o.example, 5000, 'example') })
const partOf = (p) => {
  if (p && !PARTS[p]) throw bad(`part 는 ${Object.keys(PARTS).join(' · ')} 중 하나예요.`)
  return p ?? ''
}
/** 고치기 전 글을 남긴다. 되돌리기는 한 번 전까지 */
export const keep = (n, by) => ({ ...content(n), by: by ?? n.by, at: n.editedAt ?? n.at })

/** 에이전트가 남긴 이유. 사람이 고친 설명은 덮지 않는다. */
export async function noteWhy(change, list) {
  if (!Array.isArray(list) || !list.length || list.length > 100) throw bad('notes 는 1~100개예요.')
  const ready = []
  for (const x of list) {
    const file = change.files.find((f) => f.path === x.path)
    if (!file) throw bad(`${x.path}: 바뀐 파일이 아니에요. list_changes 의 path 를 그대로 쓰세요.`)
    const side = x.side === 'old' ? 'old' : 'new'
    const start = x.startLine, end = x.endLine ?? x.startLine
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start) throw bad(`${x.path}: startLine · endLine 을 확인하세요.`)
    const lines = side === 'new' ? ((await textOf(change.root, x.path)) ?? []).slice(start - 1, end) : file.hunks.flatMap((h) => h.lines).filter((l) => l.t === '-' && l.o >= start && l.o <= end).map((l) => l.s)
    if (!lines.some((s) => s.trim())) throw bad(`${x.path}:${start}-${end}: 그 자리에 코드가 없어요.`)
    const w = written(x)
    if (!w.what) throw bad(`${x.path}:${start}: what 이 비었어요.`)
    const text = lines.join('\n')
    if (text.length > HUNK_MAX) throw bad(`${x.path}:${start}-${end}: 범위가 너무 커요. 나눠서 남기세요.`)
    const lineNotes = (x.lineNotes ?? []).map((l) => {
      if (!Number.isInteger(l.line) || l.line < start || l.line >= start + lines.length) throw bad(`${x.path}: 줄 설명 ${l.line} 은 ${start}-${end} 밖이에요.`)
      return { at: l.line - start + 1, text: str(l.text, 2000, '줄 설명') }
    }).filter((l) => l.text)
    ready.push({ path: x.path, side, start, end: start + lines.length - 1, text, ...w, area: partOf(x.part), lineNotes })
  }
  return update(change.root, change.branch, async (r) => {
    const { placed } = await place(change, r.notes)
    const out = []
    for (const n of ready) {
      const over = placed.filter((p) => !p.lost && p.path === n.path && p.side === n.side && p.start <= n.end && p.end >= n.start)
      const human = over.find((p) => p.editedAt && p.start === n.start && p.end === n.end)
      if (human) {
        out.push({ key: human.key, path: n.path, line: n.start, kept: '사람이 고친 설명이 있어서 그대로 뒀어요.' })
        continue
      }
      // 같은 자리를 다시 설명하면 새로 만들지 않고 고친다(열쇠가 같아야 올렸을 때 댓글이 이어진다)
      const prev = over.find((p) => !p.editedAt && p.start === n.start) ?? over.find((p) => !p.editedAt && p.start >= n.start && p.end <= n.end)
      const key = prev?.key ?? newKey()
      const i = r.notes.findIndex((p) => p.key === key)
      const next = { ...(i >= 0 ? r.notes[i] : {}), key, ...n, by: 'agent', at: now() }
      if (i >= 0) r.notes[i] = next
      else r.notes.push(next)
      if (prev) Object.assign(prev, next)
      else placed.push(next)
      out.push({ key, path: n.path, line: n.start })
    }
    return out
  })
}

/** 파트별 리뷰 정리. 준 파트만 바꾼다. 확인 표시와 사람이 더한 포인트는 남는다. */
export async function putReview(change, input) {
  const title = str(input.title, 300, 'title'), summary = str(input.summary, 5000, 'summary')
  const parts = (input.parts ?? []).map((p) => {
    if (!p.part) throw bad('part 를 적어 주세요.')
    return {
      part: partOf(p.part),
      summary: str(p.summary, 5000, 'summary'),
      points: (p.points ?? []).slice(0, 50).map((x) => {
        const t = { title: str(x.title, 200, 'title'), text: str(x.text, 2000, 'text') }
        if (!t.text) throw bad(`${p.part}: 리뷰 포인트의 text 가 비었어요.`)
        if (x.severity && !['must', 'should', 'nice'].includes(x.severity)) throw bad('severity 는 must · should · nice 예요.')
        return { key: sha(t.title || t.text, 12), ...t, ...(x.severity && { severity: x.severity }), ...(x.check && { check: str(x.check, 1000, 'check') }), ...(x.evidence && { evidence: x.evidence.slice(0, 10).map((e) => str(e, 300, 'evidence')) }) }
      })
    }
  })
  return update(change.root, change.branch, (r) => {
    if (title) r.title = title
    if (summary) r.summary = summary
    for (const { part, ...p } of parts) {
      const old = r.parts[part]?.points ?? []
      const points = p.points.map((x) => ({ ...x, ...(old.find((o) => o.key === x.key)?.checked && { checked: true }) }))
      r.parts[part] = { summary: p.summary || r.parts[part]?.summary || '', points: [...points, ...old.filter((o) => o.mine && !points.some((x) => x.key === o.key))] }
    }
    return { ok: true }
  })
}

/** 사람이 고친다. 이유 없는 조각(missing)이면 그 자리에 새로 만든다. */
export const editNote = (change, key, fields) =>
  update(change.root, change.branch, async (r) => {
    const { placed, missing } = await place(change, r.notes)
    const at = placed.find((n) => n.key === key) ?? missing.find((n) => n.key === key)
    if (!at) throw bad('그사이 코드가 바뀌었어요. 다시 열어 주세요.', 'conflict')
    const next = { ...content(at), ...fields }
    const w = { ...written(next), area: partOf(next.area), lineNotes: next.lineNotes.map((l) => ({ at: l.at, text: str(l.text, 2000, '줄 설명') })).filter((l) => l.text) }
    if (!w.what && !w.why && !w.lineNotes.length) throw bad('무엇을 바꿨는지 적어 주세요.')
    // 줄 설명만 단 조각은 아직 이유가 없다
    if (!w.what) w.what = w.why ? w.why.split('\n')[0].slice(0, 200) : NO_REASON
    if (!at.missing && same(at, w)) return
    // 고친 순간의 코드에 다시 붙인다. 못 찾은 설명은 자리를 옮기지 않는다
    const spot = at.lost ? {} : { path: at.path, side: at.side, start: at.start, end: at.end, text: at.text }
    const i = r.notes.findIndex((n) => n.key === key)
    const note = { ...(i >= 0 ? r.notes[i] : { key }), ...spot, ...w, by: 'me', editedAt: now(), ...(i >= 0 && r.notes[i].what !== NO_REASON && { previous: keep(r.notes[i]) }) }
    if (i >= 0) r.notes[i] = note
    else r.notes.push(note)
  })
export const NO_REASON = '이유 없음'

export const setLine = (change, key, at, text) =>
  update(change.root, change.branch, async (r) => {
    const { placed, missing } = await place(change, r.notes)
    const n = [...placed, ...missing].find((x) => x.key === key)
    if (!n) throw bad('그사이 코드가 바뀌었어요. 다시 열어 주세요.', 'conflict')
    return [...(n.lineNotes ?? []).filter((l) => l.at !== at), ...(text.trim() ? [{ at, text }] : [])]
  }).then((lineNotes) => editNote(change, key, { lineNotes }))

export const revertNote = (change, key) =>
  update(change.root, change.branch, (r) => {
    const n = r.notes.find((x) => x.key === key)
    if (!n?.previous) throw bad('되돌릴 글이 없어요.')
    const { by, at, ...was } = n.previous
    Object.assign(n, was, { previous: keep(n), by: 'me', editedAt: now() })
  })

export const saveDraft = (change, d) =>
  update(change.root, change.branch, (r) => {
    const body = str(d.body, 10_000, '댓글')
    const i = r.drafts.findIndex((x) => x.id === d.id)
    if (!body) {
      if (i >= 0) r.drafts.splice(i, 1)
      return ''
    }
    if (i >= 0) r.drafts[i] = { ...r.drafts[i], body }
    else r.drafts.push({ id: randomUUID(), noteKey: str(d.noteKey, 80, 'noteKey'), body, at: now() })
    return r.drafts.at(i).id
  })

/** @type {(change: any, part: string, p: { key?: string, checked?: boolean, text?: string }) => Promise<any>} */
export const setPoint = (change, part, { key, checked, text }) =>
  update(change.root, change.branch, (r) => {
    partOf(part)
    const p = (r.parts[part] ??= { summary: '', points: [] })
    if (text !== undefined) {
      const t = str(text, 2000, '리뷰 포인트')
      if (!t) throw bad('리뷰 포인트를 적어 주세요.')
      if (!p.points.some((x) => x.key === sha(t, 12))) p.points.push({ key: sha(t, 12), text: t, mine: true })
    } else {
      const x = p.points.find((x) => x.key === key)
      if (x) x.checked = !!checked
    }
  })
