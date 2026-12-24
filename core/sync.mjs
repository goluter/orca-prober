// Prober 와 맞추기. 먼저 읽어서 합치고 → 보낸다. 네트워크를 기다리는 동안 기록을 잠그지 않는다.
import { update, load, sha } from './record.mjs'
import { place } from './match.mjs'
import { NO_REASON, bad, content, keep, same } from './ops.mjs'

export function client({ api, token, fetch: f = fetch }) {
  const url = new URL(api)
  // 토큰이 평문으로 나가지 않게. 내 컴퓨터에서 띄운 서버만 http 를 받는다
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) throw bad('Prober 주소는 https 여야 해요.')
  // token 은 글이거나, 거절된 토큰을 받아 새것을 주는 함수다
  return async function call(method, path, body, used) {
    const bearer = typeof token === 'function' ? await token(used) : token
    if (!bearer) throw bad('먼저 Prober 에 연결해 주세요.')
    let res
    try {
      res = await f(url.origin + path, { method, redirect: 'error', signal: AbortSignal.timeout(20_000), headers: { authorization: `Bearer ${bearer}`, ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) })
    } catch {
      throw Object.assign(new Error('Prober 에 닿지 못했어요. 인터넷 연결을 확인해 주세요.'), { offline: true })
    }
    // 거절된 요청은 처리되지 않았으니 새 토큰으로 한 번 더 보내도 두 번 써지지 않는다
    if (res.status === 401 && typeof token === 'function' && !used && (await token(bearer)) !== bearer) return call(method, path, body, bearer)
    const text = await res.text()
    let json = null
    try {
      json = text ? JSON.parse(text) : null
    } catch {}
    if (res.ok) return json
    const said = Array.isArray(json?.message) ? json.message[0] : json?.message
    throw Object.assign(new Error(res.status === 401 ? '연결이 끊겼어요. 다시 연결해 주세요.' : res.status === 403 ? '이 프로젝트에 쓸 권한이 없어요.' : (said ?? `Prober 가 답하지 못했어요 (${res.status}).`)), { status: res.status })
  }
}

const base = (s) => `/teams/${s.teamId}/projects/${s.projectId}/prs`
const sec = (t) => Math.floor(+new Date(t) / 1000)
const enc = encodeURIComponent

/** 서버에서 읽은 것을 기록에 합친다. 나중에 고친 쪽이 이기고, 진 글은 previous 에 남는다. */
export function merge(r, page, people, me) {
  const name = (id) => (id === me.id ? 'me' : (people[id] ?? '팀원'))
  const others = []
  const seen = new Set()
  for (const s of page.codeNotes) {
    const key = s.sourceKey.startsWith('cs:') ? s.sourceKey.slice(3) : null
    const n = key && r.notes.find((x) => x.key === key)
    const theirs = { ...content(s), by: s.editedBy ? name(s.editedBy) : 'agent', at: s.editedAt ?? s.updatedAt }
    if (n && (n.id === s.id || s.authorId === me.id)) {
      seen.add(key)
      n.id = s.id
      if (s.editedAt && !same(s, n)) {
        const lineNotesKept = s.hunkText === n.text ? theirs.lineNotes : theirs.lineNotes.filter((l) => l.at <= n.text.split('\n').length)
        if (!n.editedAt || sec(s.editedAt) > sec(n.editedAt)) {
          // 서버가 나중. 아직 안 보낸 내 글이 있었으면 되돌릴 수 있게 남긴다
          if (n.sent !== sha(JSON.stringify(content(n)))) n.previous = keep(n)
          Object.assign(n, theirs, { lineNotes: lineNotesKept, editedAt: s.editedAt })
          n.sent = sha(JSON.stringify(content(n)))
        } else if (n.sent !== sha(JSON.stringify(content(n))) && s.editedBy !== me.id) n.previous = { ...theirs }
      }
    } else if (s.authorId === me.id && key) {
      // 콘솔에서 누가 「이유 없음」 에 이유를 적었다 → 이제 설명이다
      if (s.editedAt && s.what !== NO_REASON) r.notes.push({ key, id: s.id, path: s.path, side: s.side, start: s.startLine, end: s.endLine, text: s.hunkText, ...theirs, editedAt: s.editedAt }), seen.add(key), (r.notes.at(-1).sent = sha(JSON.stringify(content(r.notes.at(-1)))))
      else if (page.comments.some((c) => c.targetId === s.id)) others.push(other(s, theirs, true))
    } else others.push(other(s, theirs, false))
  }
  // 올렸던 설명이 서버에 없다 = 누가 지웠다. 다시 만들지 않는다
  for (const n of r.notes) if (n.id && !seen.has(n.key)) n.hidden = true
  r.remote = {
    at: Date.now(),
    others,
    unexplained: Object.fromEntries(page.codeNotes.filter((s) => s.authorId === me.id && s.sourceKey.startsWith('cs:x')).map((s) => [s.sourceKey.slice(3), s.id])),
    comments: page.comments.filter((c) => ['code_note', 'part'].includes(c.targetType)).map((c) => ({ id: c.id, targetId: c.targetId, body: c.body, by: name(c.authorId), at: c.createdAt, resolved: !!c.resolvedAt }))
  }
}
const other = (s, theirs, mine) => ({ id: s.id, key: `s:${s.id}`, path: s.path, side: s.side, start: s.startLine, end: s.endLine, text: s.hunkText, ...theirs, author: s.authorId, mine })

/** 보낼 것. `all` 이 아니면 에이전트가 새로 쓴 글은 빼고(이미 올린 글은 올렸던 그대로) 보낸다. */
export async function payload(change, r, all) {
  const { placed, missing } = await place(change, r.notes)
  const notes = []
  const held = []
  for (const n of placed) {
    if (n.lost) continue
    const pending = !n.editedAt && n.sent !== sha(JSON.stringify(content(raw(r, n.key))))
    if (pending && !all) {
      held.push(n)
      if (!n.published) continue
    }
    const c = pending && !all ? n.published : content(n)
    notes.push({
      key: n.key, path: n.path, side: n.side, startLine: n.start, endLine: n.end, hunkText: n.text, what: c.what, why: c.why || null, example: c.example || null, area: c.area || null,
      lineNotes: c.lineNotes.filter((l) => l.at <= n.end - n.start + 1), ...(n.editedAt && { editedAt: n.editedAt })
    })
  }
  // 새 설명이 기다리는 조각은 「이유 없음」 으로 보내지 않는다(place 가 이미 설명된 것으로 본다)
  // git 에 추가하지 않은 파일은 백업이나 메모일 수 있다. 누가 설명을 쓴 것만 보낸다
  const noted = new Set(notes.map((n) => n.path))
  const local = new Set(change.files.filter((f) => f.untracked && !noted.has(f.path)).map((f) => f.path))
  for (const m of missing) if (!local.has(m.path)) notes.push({ key: m.key, path: m.path, side: m.side, startLine: m.start, endLine: m.end, hunkText: m.text, what: NO_REASON })
  const files = change.files.filter((f) => !local.has(f.path)).slice(0, 3000).map((f) => ({ path: f.path, additions: f.additions, deletions: f.deletions, ...(f.previousPath && { previousPath: f.previousPath }) }))
  return {
    held,
    dropped: Math.max(0, notes.length - 300),
    body: { repo: change.repo, branch: change.branch, baseBranch: change.base, headSha: change.headSha, title: r.title || change.branch, ...(r.summary && { summary: r.summary }), files, notes: notes.slice(0, 300).map((n, i) => ({ ...n, areaOrder: i })) }
  }
}
const raw = (r, key) => r.notes.find((n) => n.key === key)
export const isPending = (n) => !n.editedAt && n.sent !== sha(JSON.stringify(content(n)))
/** 에이전트가 정리한 파트 가운데 아직 안 올린 것 */
export const partSig = (p) => sha(JSON.stringify([p.summary, p.points.map(({ checked, ...x }) => x)]))

export async function findProjects(call, repo) {
  if (!repo) throw bad('GitHub 에 연결된 저장소가 아니에요.')
  const { matches } = await call('GET', `/resolve/repo?repo=${enc(repo)}`)
  if (matches.length) return { first: false, projects: matches }
  // 서버는 이 저장소로 올라온 기록에서 프로젝트를 찾는다. 처음이면 그 기록이 없으니 사람이 고른다
  const teams = await call('GET', '/teams')
  const lists = await Promise.all(teams.map((t) => call('GET', `/teams/${t.teamId}/projects`)))
  const projects = teams.flatMap((t, i) => lists[i].map((p) => ({ teamId: t.teamId, projectId: p.projectId, projectName: p.name, teamName: t.name, path: `/o/${t.handle ?? t.teamId}/projects/${p.slug ?? p.projectId}` })))
  return { first: true, projects }
}

/** 읽기 → 합치기 → 보내기. 서버에 없는 변경(처음)은 `target` 을 줘야 만든다.
 * @param {any} change @param {any} call
 * @param {{ target?: any, all?: boolean, sendDrafts?: string | null }} [options] sendDrafts: 'all' 또는 초안 하나의 id */
export async function sync(change, call, { target, all = false, sendDrafts = null } = {}) {
  const { root, branch } = change
  const rec = await load(root, branch)
  const server = rec.server ?? target
  if (!server) return rec
  if (!change.repo) throw bad('GitHub 에 연결된 저장소가 아니에요.')
  const me = await call('GET', '/users/me')
  const people = Object.fromEntries((await call('GET', `/teams/${server.teamId}/members`)).map((m) => [m.userId, m.nickname || m.email]))
  const p = base(server)
  if (rec.server) {
    const page = await call('GET', `${p}/${server.id}/page`)
    await update(root, branch, (r) => merge(r, page, people, me))
  }
  const r = await load(root, branch)
  const { body } = await payload(change, r, all)
  const sig = sha(JSON.stringify(body))
  if (sig !== r.server?.sig) {
    const sentText = Object.fromEntries(r.notes.map((n) => [n.key, content(n)]))
    const res = await call('PUT', `${p}/change-set`, body)
    const sent = new Set(body.notes.map((n) => n.key))
    await update(root, branch, (x) => {
      x.server = { teamId: server.teamId, projectId: server.projectId, projectName: server.projectName, path: server.path, id: res.id, number: res.number, state: res.state, sig }
      for (const { key, id } of res.notes) {
        const n = raw(x, key)
        if (!n) continue
        n.id = id
        // 보내는 동안 또 고쳤으면 그 글은 아직 안 보낸 것
        if (sent.has(key) && (n.editedAt || all)) (n.sent = sha(JSON.stringify(sentText[key]))), (n.published = sentText[key])
      }
    })
  }
  const id = (await load(root, branch)).server.id
  // 파트: 에이전트가 쓴 글이라 「올리기」 때만
  if (all)
    for (const [part, v] of Object.entries(r.parts)) {
      const sigOf = partSig(v)
      if (v.sent === sigOf) continue
      await call('PUT', `${p}/${id}/parts/${part}`, { summary: v.summary || null, points: v.points.map(({ checked, mine, ...x }) => x) })
      for (const x of v.points) if (x.checked && !v.sent) await call('PUT', `${p}/${id}/parts/${part}/points/${enc(x.key)}/check`, { checked: true })
      await update(root, branch, (x) => void (x.parts[part] && (x.parts[part].sent = sigOf)))
    }
  if (sendDrafts) {
    const at = await load(root, branch)
    for (const d of at.drafts.filter((x) => sendDrafts === 'all' || x.id === sendDrafts)) {
      const targetId = d.noteKey.startsWith('s:') ? d.noteKey.slice(2) : (raw(at, d.noteKey)?.id ?? (await noteIds(call, p, id))[d.noteKey])
      if (!targetId) throw bad('아직 올리지 않은 설명에 단 댓글이 있어요. 설명을 먼저 올려 주세요.')
      await call('POST', `${p}/${id}/comments`, { targetType: 'code_note', targetId, body: d.body })
      await update(root, branch, (x) => void (x.drafts = x.drafts.filter((y) => y.id !== d.id)))
    }
  }
  const [page, parts, pr] = [await call('GET', `${p}/${id}/page`), await call('GET', `${p}/${id}/parts`), await call('GET', `${p}/${id}`)]
  return update(root, branch, (x) => {
    merge(x, page, people, me)
    x.server.number = pr.number
    x.server.state = pr.state
    x.remote.parts = parts.parts.map((q) => ({ part: q.part, label: q.label, summary: q.summary, points: q.points.map((o) => ({ key: o.key, title: o.title, text: o.text, severity: o.severity, evidence: o.evidence, checked: !!o.checkedAt, by: o.checkedBy && (o.checkedBy === me.id ? 'me' : (people[o.checkedBy] ?? '팀원')), at: o.checkedAt })) }))
  })
}
const noteIds = async (call, p, id) => Object.fromEntries((await call('GET', `${p}/${id}/page`)).codeNotes.filter((n) => n.sourceKey.startsWith('cs:')).map((n) => [n.sourceKey.slice(3), n.id]))

/** 공유한 변경에서 바로 서버에 하는 일 */
export async function remote(change, call, action) {
  const { server } = await load(change.root, change.branch)
  if (!server) throw bad('먼저 팀에 공유해 주세요.')
  const p = `${base(server)}/${server.id}`
  if (action.kind === 'resolve') await call('PATCH', `${p}/comments/${enc(action.id)}`, { resolved: action.resolved })
  else if (action.kind === 'check') await call('PUT', `${p}/parts/${enc(action.part)}/points/${enc(action.key)}/check`, { checked: action.checked })
  else if (action.kind === 'point') await call('POST', `${p}/parts/${enc(action.part)}/points`, { text: action.text })
  else if (action.kind === 'other') await call('PATCH', `${p}/code-notes/${enc(action.id)}`, action.fields)
}
