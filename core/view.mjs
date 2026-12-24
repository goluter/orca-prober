// 화면에 줄 모양. 사이드바는 코드 없이(light), 전용 화면은 파일 하나씩 코드를 따로 받는다.
import { changeOf } from './git.mjs'
import { load } from './record.mjs'
import { attach, place } from './match.mjs'
import { stateOf } from './fix.mjs'
import { isPending, partSig } from './sync.mjs'
import { PARTS } from './ops.mjs'
import { aboutView } from './about.mjs'
import { codeSig, dueOf, metricView } from './metric.mjs'

/** @returns {Promise<import('../src/protocol').View>} */
export async function viewOf(change) {
  const r = await load(change.root, change.branch)
  const { placed, missing } = await place(change, r.notes)
  const fixes = (await attach(change, r.fixes)).map(({ text, around, ...f }) => ({ ...f, text: text.slice(0, 400), state: stateOf(f) }))
  const comments = r.remote?.comments ?? []
  const talk = (id) => (id ? comments.filter((c) => c.targetId === id) : [])
  const drafts = (key) => r.drafts.filter((d) => d.noteKey === key)
  const notes = [
    ...placed.map((n) => ({ ...n, sent: undefined, published: undefined, pending: isPending(r.notes.find((x) => x.key === n.key)), comments: talk(n.id), drafts: drafts(n.key) })),
    ...missing.map((n) => ({ ...n, what: '', comments: talk(r.remote?.unexplained?.[n.key]), drafts: drafts(n.key) })),
    ...(r.remote?.others ?? []).filter((n) => !(n.mine && missing.some((m) => r.remote.unexplained[m.key] === n.id))).map((n) => ({ ...n, other: true, comments: talk(n.id), drafts: drafts(n.key) }))
  ].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.start - b.start))
  const shared = !!r.server
  // 공유한 뒤에는 서버의 확인 기록이 정본. 아직 안 올린 파트만 여기 것을 보인다
  const parts = Object.keys(PARTS).flatMap((part) => {
    const mine = r.parts[part], theirs = r.remote?.parts?.find((p) => p.part === part)
    const pending = !!mine && mine.sent !== partSig(mine)
    const p = theirs && (theirs.points.length || theirs.summary) && !pending ? theirs : mine
    return p?.points.length || p?.summary ? [{ part, label: PARTS[part], summary: p.summary ?? '', points: p.points, pending: shared && pending }] : []
  })
  const sig = codeSig(change)
  const metrics = r.metrics.filter((m) => !m.deletedAt).map((m) => metricView(m, sig)).map((m) => ({ ...m, due: dueOf(m) }))
  return {
    ...aboutView(r, change.branch), metrics, ideas: r.ideas.filter((x) => !x.deletedAt), open: r.open,
    root: change.root, branch: change.branch, base: change.base, repo: change.repo, title: r.title || change.branch, summary: r.summary,
    status: !shared ? 'draft' : r.server.state === 'changeset' ? 'shared' : 'pr', number: r.server?.number ?? 0, state: r.server?.state ?? null,
    server: r.server && { path: `${r.server.path}/prs/${r.server.id}`, projectName: r.server.projectName }, syncedAt: r.remote?.at ?? null,
    files: change.files.map(({ hunks, ...f }) => ({ ...f, hunks: hunks.length, ...(r.seen[f.path] && { seen: r.seen[f.path] === f.sig ? 'yes' : 'changed' }) })),
    notes, parts, drafts: r.drafts, fixes,
    counts: { notes: notes.filter((n) => !n.missing && !n.lost).length, missing: missing.length, local: missing.filter((m) => change.files.some((f) => f.untracked && f.path === m.path) && !placed.some((n) => n.path === m.path && !n.lost)).length, pending: shared ? notes.filter((n) => n.pending && !n.lost).length + parts.filter((p) => p.pending).length : 0, open: comments.filter((c) => !c.resolved && c.by !== 'me').length }
  }
}
export { changeOf }
