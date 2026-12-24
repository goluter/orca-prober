// 「고칠 것」: 사람이 코드 줄에 남기고 에이전트에게 보내는 말. 이 컴퓨터에만 있고 Prober 로는 보내지 않는다.
// 말은 thread 에 쌓인다. 마지막 말이 내 것이고 안 보냈으면 「안 보냄」, 보냈으면 「보냄」, 에이전트 것이면 「답」.
import { rename, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { fileOf, load, update } from './record.mjs'
import { HUNK_MAX, aroundOf, attach, linesAt } from './match.mjs'
import { bad, now } from './ops.mjs'
import { scopeText } from './about.mjs'

const MAX = 5000
const said = (v) => {
  const t = typeof v === 'string' ? v.trim() : ''
  if (t.length > MAX) throw bad(`${MAX}자까지 쓸 수 있어요. 지금 ${t.length}자예요.`)
  return t
}
/** @returns {'unsent' | 'sent' | 'answered' | 'resolved'} */
export const stateOf = (f) => (f.resolved ? 'resolved' : f.thread.at(-1).by === 'agent' ? 'answered' : f.thread.at(-1).sentAt ? 'sent' : 'unsent')

/** 새로 남기기, 안 보낸 말 고치기(비우면 삭제), 답에 다시 요청하기 */
export const saveFix = (change, x) =>
  update(change.root, change.branch, async (r) => {
    const body = said(x.body)
    if (x.id) {
      const f = r.fixes.find((y) => y.id === x.id)
      if (!f) throw bad('이미 삭제한 고칠 것이에요.', 'conflict')
      const s = stateOf(f)
      if (s === 'sent') throw bad('이미 보냈어요. 답이 오면 다시 요청할 수 있어요.', 'conflict')
      if (s === 'unsent') {
        if (body) f.thread.at(-1).body = body
        else if (f.thread.length > 1) f.thread.pop()
        else r.fixes.splice(r.fixes.indexOf(f), 1)
      } else if (body) f.thread.push({ by: 'me', body, at: now() }), (f.resolved = false)
      return f.id
    }
    if (!body) throw bad('고칠 것을 적어 주세요.')
    const side = x.side === 'old' ? 'old' : 'new'
    const file = change.files.find((f) => f.path === x.path)
    if (!file || !Number.isInteger(x.start) || !Number.isInteger(x.end) || x.start < 1 || x.end < x.start) throw bad('그사이 코드가 바뀌었어요. 다시 골라 주세요.', 'conflict')
    const lines = await linesAt(change, file, side, x.start, x.end)
    const text = lines.join('\n')
    if (!lines.length || text.length > HUNK_MAX) throw bad(lines.length ? '너무 많은 줄을 골랐어요. 나눠서 남겨 주세요.' : '그 자리에 코드가 없어요.')
    const f = { id: `f${randomUUID().slice(0, 8)}`, path: x.path, side, start: x.start, end: x.start + lines.length - 1, text, ...(side === 'new' && { around: await aroundOf(change, x.path, x.start, x.start + lines.length - 1) }), thread: [{ by: 'me', body, at: now() }] }
    r.fixes.push(f)
    return f.id
  })

export const resolveFix = (change, id, resolved) =>
  update(change.root, change.branch, (r) => {
    const f = r.fixes.find((x) => x.id === id)
    if (!f) throw bad('이미 삭제한 고칠 것이에요.', 'conflict')
    f.resolved = !!resolved
  })

/** 에이전트의 답 */
export const answerFix = (change, { id, fixed, text }) =>
  update(change.root, change.branch, (r) => {
    const f = r.fixes.find((x) => x.id === id)
    if (!f || !['sent', 'answered'].includes(stateOf(f))) throw bad(`${id}: 답을 기다리는 고칠 것이 아니에요. list_changes 의 fixes 를 보세요.`)
    if (typeof fixed !== 'boolean') throw bad('fixed 는 true 또는 false 예요.')
    const body = said(text)
    if (!body) throw bad('text 에 무엇을 고쳤는지, 또는 왜 고치지 않았는지 적어 주세요.')
    if (stateOf(f) === 'answered') f.thread.pop()
    f.thread.push({ by: 'agent', body, fixed, at: now() })
    return { ok: true }
  })

/** 에이전트가 읽을 글. 터미널에는 이 파일의 위치만 보낸다: 글자 수 제한도, 줄바꿈 때문에 잘리는 일도 없다 */
export const briefOf = (change) => fileOf(change.root, change.branch).replace(/\.proberchange$/, '.md')
export async function writeBrief(change, ids, message) {
  const r = await load(change.root, change.branch)
  // 앞서 보냈는데 답이 없는 것도 같이 적는다: 에이전트가 두 번 보낸 말을 나중에 한 번에 읽어도 빠지지 않게
  const open = (await attach(change, r.fixes)).filter((f) => ids.includes(f.id) || stateOf(f) === 'sent')
  const fence = (s) => '`'.repeat(Math.max(3, ...[...s.matchAll(/`+/g)].map((m) => m[0].length + 1)))
  const scope = await scopeText(change)
  const text = `# 고칠 것 ${open.length}개

브랜치 \`${change.branch}\` 의 코드를 사람이 읽고 남긴 말이에요. 하나씩 고치세요.

- 고칠 때마다 prober-changes 의 \`answer_fix\` 로 답하세요: id, 고쳤으면 fixed=true 와 한 일, 고치지 않았으면 fixed=false 와 까닭. 물어볼 것이 있어도 fixed=false 로 물어보세요.
- 고친 코드에 설명이 붙어 있었으면 \`note_why\` 로 지금 코드에 맞게 다시 남기세요.
- \`answer_fix\` 도구가 없으면 id 마다 결과를 터미널에 적으세요.
- 적힌 것만 고치고, 커밋과 푸시는 하지 마세요.
${message ? `\n## 함께 전하는 말\n\n${message}\n` : ''}${scope ? `\n${scope}\n` : ''}
${open.map((f) => `## ${f.id} · ${f.path}:${f.start}${f.end > f.start ? `-${f.end}` : ''}${f.side === 'old' ? ' (지운 줄, 옛 줄 번호)' : ''}${f.lost ? ' (지금은 없는 코드)' : ''}

${fence(f.text)}
${f.text.slice(0, 4000)}
${fence(f.text)}

${f.thread.map((t) => `${t.by === 'me' ? '사람' : '에이전트'}: ${t.body}`).join('\n\n')}`).join('\n\n')}
`
  return putBrief(change, text)
}
/** 맡기는 일마다 파일이 다르다: 앞서 맡긴 글을 아직 안 읽었는데 덮지 않게 */
export async function putBrief(change, text, kind = '') {
  const file = briefOf(change).replace(/\.md$/, `${kind && `.${kind}`}.md`)
  await writeFile(`${file}.tmp`, text)
  await rename(`${file}.tmp`, file)
  return file
}
export const markSent = (change, sent, to) =>
  update(change.root, change.branch, (r) => {
    // 보내는 동안 고친 말은 아직 안 보낸 것이다
    for (const { id, body } of sent) {
      const f = r.fixes.find((x) => x.id === id)
      const last = f?.thread.at(-1)
      if (last?.by === 'me' && last.body === body) (last.sentAt = now()), (f.to = to)
    }
  })

/** 이 작업 공간의 에이전트. 고칠 코드의 설명을 쓴 세션이 먼저, 그다음 답을 받을 수 있는 것, 그다음 가장 최근에 움직인 것 */
export function rankAgents(agents, sessions) {
  const own = (a) => (a.sessionId && sessions.includes(a.sessionId) ? sessions.length - sessions.indexOf(a.sessionId) : 0)
  const asks = (a) => a.state === 'blocked' || a.state === 'waiting'
  return agents
    .filter((a) => a.terminalId && a.agent)
    .sort((a, b) => Number(asks(a)) - Number(asks(b)) || own(b) - own(a) || b.stateStartedAt - a.stateStartedAt)
    .map((a) => ({ id: a.terminalId, agent: a.agent, title: a.title ?? '', state: a.state, since: a.stateStartedAt, asks: asks(a), author: own(a) > 0 }))
}

/** 다 본 파일. 화면에서 본 diff 의 값(`sig`)을 기억해서, 그 뒤 바뀌면 확인이 풀린다 */
export const markSeen = (change, path, sig) =>
  update(change.root, change.branch, (r) => {
    if (typeof sig === 'string' && change.files.some((x) => x.path === path)) r.seen[path] = sig
    else delete r.seen[path]
  })
