// 진짜 git 레포에서 기록 → 코드 바뀜 → 다시 붙기, 그리고 서버와 합치기.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'
import { changeOf, parseDiff, repoOf } from '../core/git.mjs'
import { load } from '../core/record.mjs'
import { editNote, noteWhy, putReview, revertNote, saveDraft, setLine } from '../core/ops.mjs'
import { findProjects, merge, payload, sync } from '../core/sync.mjs'
import { viewOf } from '../core/view.mjs'
import { answerFix, markSeen, markSent, rankAgents, resolveFix, saveFix, writeBrief } from '../core/fix.mjs'

const body = Array.from({ length: 40 }, (_, i) => `const v${i} = ${i}`)
function repo() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'prober-')))
  const git = (...a: string[]) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { stdio: 'pipe' }).toString()
  git('init', '-q', '-b', 'main')
  const put = (lines: string[], f = 'a.ts') => writeFileSync(join(root, f), `${lines.join('\n')}\n`)
  put(body)
  git('add', '.')
  git('commit', '-qm', 'one')
  git('remote', 'add', 'origin', 'git@github.com:acme/shop.git')
  git('switch', '-qc', 'feat/x')
  return { root, git, put, change: async () => (await changeOf(root)) as any }
}
const changed = [...body.slice(0, 5), 'const added = true', 'const why = "x"', ...body.slice(5, 30), 'const later = 1', ...body.slice(30)]

test('이유가 없는 조각을 찾고, 남기면 사라지고, 위에 줄이 늘어도 같은 코드에 붙는다', async () => {
  const { root, git, put, change } = repo()
  put(changed)
  put(['new file'], '새 파일.ts')
  let v = await viewOf(await change())
  assert.equal(v.counts.missing, 3)
  await noteWhy(await change(), [{ path: 'a.ts', startLine: 6, endLine: 7, what: '더했다', why: '필요해서', part: 'domain', lineNotes: [{ line: 7, text: '이 줄' }] }])
  v = await viewOf(await change())
  assert.equal(v.counts.missing, 2)
  put(['// 1', '// 2', '// 3', ...changed])
  const n = (await viewOf(await change())).notes.find((x: any) => x.what === '더했다') as any
  assert.deepEqual([n.start, n.end, n.stale, n.lineNotes], [9, 10, false, [{ at: 2, text: '이 줄' }]])
  // 가운데 줄을 고치면 따라가되 바뀌었다고 알린다
  put(['// 1', ...changed.slice(0, 6), 'const between = 0', ...changed.slice(6)])
  const m = (await viewOf(await change())).notes.find((x: any) => x.key === n.key) as any
  assert.deepEqual([m.start, m.end, m.stale, m.lineNotes[0].at], [7, 9, true, 3])
  put(body)
  assert.equal((await viewOf(await change())).notes.find((x: any) => x.key === n.key)!.lost, true)
  assert.ok(!git('status', '--porcelain').includes('.prober'))
  assert.ok(readFileSync(join(root, '.git/info/exclude'), 'utf8').includes('.prober/changes/'))
})

test('같은 자리를 다시 설명하면 하나, 사람이 고친 글은 에이전트가 못 덮는다', async () => {
  const { put, change } = repo()
  put(changed)
  const c = await change()
  const at = { path: 'a.ts', startLine: 6, endLine: 7 }
  const [a] = await noteWhy(c, [{ ...at, what: '하나' }])
  const [b] = await noteWhy(c, [{ ...at, what: '둘' }])
  assert.equal(a.key, b.key)
  await editNote(c, a.key, { what: '사람', why: '이유' })
  assert.ok((await noteWhy(c, [{ ...at, what: '셋' }]))[0].kept)
  const notes = (await load(c.root, c.branch)).notes
  assert.deepEqual(notes.map((n: any) => [n.what, n.previous.what]), [['사람', '둘']])
  await revertNote(c, a.key)
  assert.equal((await load(c.root, c.branch)).notes[0].what, '둘')
  await assert.rejects(noteWhy(c, [{ path: '../etc/passwd', startLine: 1, endLine: 1, what: 'x' }]))
  await assert.rejects(noteWhy(c, [{ ...at, what: '' }]))
  // 동시에 써도 잃지 않는다
  await Promise.all(Array.from({ length: 12 }, (_, i) => saveDraft(c, { noteKey: a.key, body: `댓글 ${i}` })))
  assert.equal((await load(c.root, c.branch)).drafts.length, 12)
})

test('지운 줄만 있는 조각에도 이유와 줄 설명을 단다', async () => {
  const { put, change } = repo()
  put([...body.slice(0, 10), ...body.slice(13)])
  const c = await change()
  const [m] = (await viewOf(c)).notes
  assert.deepEqual([m.side, m.start, m.end], ['old', 11, 13])
  await setLine(c, m.key, 2, '안 쓰던 값')
  await editNote(c, m.key, { what: '지웠다' })
  const [n] = (await viewOf(c)).notes
  assert.deepEqual([n.what, n.start, n.lineNotes], ['지웠다', 11, [{ at: 2, text: '안 쓰던 값' }]])
})

test('설명한 곳에서 떨어진 변경은 같은 조각이어도 따로 센다', async () => {
  const { put, change } = repo()
  put([...body.slice(0, 5), 'a', body[5], 'b', ...body.slice(6, 11), 'c', ...body.slice(11)])
  const c = await change()
  assert.equal(c.files[0].hunks.length, 1)
  assert.deepEqual((await viewOf(c)).notes.map((n: any) => [n.start, n.end]), [[6, 8], [14, 14]])
  await noteWhy(c, [{ path: 'a.ts', startLine: 6, endLine: 6, what: 'x' }])
  assert.equal((await viewOf(c)).counts.missing, 1)
})

test('이름 바꾼 파일 · 바이너리 · 줄 끝 표시를 읽는다', () => {
  const files = parseDiff('diff --git a/x y.ts b/z.ts\nsimilarity index 90%\nrename from x y.ts\nrename to z.ts\n--- a/x y.ts\t\n+++ b/z.ts\n@@ -1 +1 @@\n---- a\n\\ No newline at end of file\n+++ b\ndiff --git a/i.png b/i.png\nBinary files a/i.png and b/i.png differ\n')
  assert.deepEqual(files.map((f: any) => [f.path, f.previousPath, f.additions, f.deletions, f.generated]), [['z.ts', 'x y.ts', 1, 1, false], ['i.png', undefined, 0, 0, true]])
  assert.equal(files[0].hunks[0].lines[0].s, '--- a')
  assert.equal(repoOf('https://github.com/acme/shop.git'), 'acme/shop')
})

test('공유한 뒤 에이전트가 새로 쓴 글은 올릴 때까지 나만 본다', async () => {
  const { put, change } = repo()
  put(changed)
  const c = await change()
  const at = { path: 'a.ts', startLine: 6, endLine: 7 }
  await noteWhy(c, [{ ...at, what: '처음' }])
  await putReview(c, { title: '제목', parts: [{ part: 'domain', summary: 's', points: [{ text: '확인' }] }] })
  put(['비밀'], 'memo.txt')
  const calls: any[] = []
  const ids: Record<string, string> = {}
  let last: any = { notes: [] }
  const call = async (method: string, path: string, b: any) => {
    calls.push([method, path.split('/prs')[1] ?? path, b])
    if (path === '/users/me') return { id: 'u1' }
    if (path.endsWith('/members')) return [{ userId: 'u2', nickname: '리' }]
    if (path.endsWith('/change-set')) return (last = b), { id: 'pr', number: 0, state: 'changeset', notes: b.notes.map((n: any) => ({ key: n.key, id: (ids[n.key] ??= `id-${n.key}`) })) }
    if (path.endsWith('/page')) return { comments: [], codeNotes: last.notes.map((n: any) => ({ ...n, id: ids[n.key], sourceKey: `cs:${n.key}`, authorId: 'u1', updatedAt: '2026-01-01' })) }
    if (path.endsWith('/parts')) return { parts: [] }
    return { number: 0, state: 'changeset' }
  }
  await sync(await change(), call as any, { target: { teamId: 't', projectId: 'p' }, all: true } as any)
  assert.ok(!JSON.stringify(last).includes('memo.txt'), '추가하지 않은 파일은 안 보낸다')
  assert.equal((await viewOf(await change())).counts.local, 1)
  assert.deepEqual(last.notes.map((n: any) => n.what).sort(), ['이유 없음', '처음'])
  assert.ok(calls.some(([m, p]) => m === 'PUT' && p.endsWith('/parts/domain')))
  await noteWhy(c, [{ ...at, what: '나중' }])
  assert.equal((await viewOf(c)).counts.pending, 1)
  assert.equal((await payload(c, await load(c.root, c.branch), false)).body.notes[0].what, '처음')
  const puts = calls.filter(([m]) => m === 'PUT').length
  await sync(c, call as any)
  assert.equal(calls.filter(([m]) => m === 'PUT').length, puts, '바뀐 게 없으면 다시 안 보낸다')
  await sync(c, call as any, { all: true } as any)
  assert.equal(last.notes[0].what, '나중')
  assert.equal((await viewOf(c)).counts.pending, 0)
})

test('나중에 고친 쪽이 이기고, 진 글은 되돌릴 수 있다', () => {
  const mine = { key: 'k', id: 's', what: '내 글', why: '', example: '', area: '', lineNotes: [], text: 'a', editedAt: '2026-01-01T00:00:10Z', by: 'me' }
  const page = (editedAt: string) => ({ comments: [], codeNotes: [{ id: 's', sourceKey: 'cs:k', authorId: 'me', editedBy: 'u2', what: '팀원 글', hunkText: 'a', editedAt }] })
  const at = (t: string) => {
    const r: any = { notes: [{ ...mine }] }
    merge(r, page(t), { u2: '리' }, { id: 'me' })
    return [r.notes[0].what, r.notes[0].previous?.what, r.notes[0].previous?.by]
  }
  assert.deepEqual(at('2026-01-01T00:00:20Z'), ['팀원 글', '내 글', 'me'])
  assert.deepEqual(at('2026-01-01T00:00:05Z'), ['내 글', '팀원 글', '리'])
  const gone: any = { notes: [{ ...mine }] }
  merge(gone, { comments: [], codeNotes: [] }, {}, { id: 'me' })
  assert.equal(gone.notes[0].hidden, true)
})

test('처음 쓰는 저장소면 올릴 수 있는 프로젝트를 전부 주고, 아는 저장소면 그 프로젝트만 준다', async () => {
  const known = [{ teamId: 't1', projectId: 'p1', projectName: 'shop', path: '/o/acme/projects/shop' }]
  const call = (matches: any[]) => async (_: string, path: string) =>
    path.startsWith('/resolve/repo') ? { matches }
    : path === '/teams' ? [{ teamId: 't1', name: '에이크미', handle: 'acme' }, { teamId: 't2', name: '다른 팀', handle: null }]
    : path === '/teams/t1/projects' ? [{ projectId: 'p1', name: 'shop', slug: 'shop' }] : [{ projectId: 'p2', name: 'lab', slug: null }]
  assert.deepEqual(await findProjects(call(known) as any, 'acme/shop'), { first: false, projects: known })
  assert.deepEqual(await findProjects(call([]) as any, 'acme/new'), { first: true, projects: [
    { teamId: 't1', projectId: 'p1', projectName: 'shop', teamName: '에이크미', path: '/o/acme/projects/shop' },
    { teamId: 't2', projectId: 'p2', projectName: 'lab', teamName: '다른 팀', path: '/o/t2/projects/p2' },
  ] })
})

test('고칠 것: 남기기 → 보내기 → 답 → 다시 요청 → 해결, 코드를 고쳐도 따라간다', async () => {
  const { put, change } = repo()
  put(changed)
  const c = await change()
  const one = async () => (await viewOf(await change())).fixes[0] as any
  const id = await saveFix(c, { path: 'a.ts', side: 'new', start: 6, end: 7, body: '이름을 바꿔 주세요' })
  // 바뀌지 않은 줄에도 남길 수 있다
  await saveFix(c, { path: 'a.ts', side: 'new', start: 1, end: 1, body: '지울 말' })
  await saveFix(c, { id: (await viewOf(c)).fixes[1].id, body: '' })
  assert.equal((await viewOf(c)).fixes.length, 1)
  await assert.rejects(answerFix(c, { id, fixed: true, text: '먼저' }), /기다리는/)
  const file = await writeBrief(c, [id], '테스트도요')
  const brief = readFileSync(file, 'utf8')
  for (const part of [id, 'a.ts:6-7', 'const added = true', '이름을 바꿔 주세요', '테스트도요']) assert.ok(brief.includes(part), part)
  // 보내는 사이 고친 말은 안 보낸 채로 남는다
  await markSent(c, [{ id, body: '옛말' }], 't1')
  assert.equal((await one()).state, 'unsent')
  await markSent(c, [{ id, body: '이름을 바꿔 주세요' }], 't1')
  assert.equal((await one()).state, 'sent')
  await assert.rejects(saveFix(c, { id, body: '바꾸기' }), /이미 보냈어요/)
  put(['// 위에 한 줄', ...changed.map((l) => (l.includes('added') ? 'const isAdded = true' : l))])
  await answerFix(await change(), { id, fixed: true, text: '바꿨어요' })
  let f = await one()
  assert.deepEqual([f.state, f.start, f.end, f.thread.at(-1).fixed], ['answered', 7, 8, true])
  await saveFix(c, { id, body: '한 번 더' })
  f = await one()
  assert.deepEqual([f.state, f.thread.length], ['unsent', 3])
  await resolveFix(c, id, true)
  assert.equal((await one()).state, 'resolved')
  // Prober 로는 가지 않는다
  assert.ok(!JSON.stringify(await payload(c, await load(c.root, c.branch), true)).includes('한 번 더'))
})

test('고칠 것을 남긴 바로 그 줄이 고쳐져도 답은 그 자리에 붙는다', async () => {
  const { put, change } = repo()
  put(changed)
  const id = await saveFix(await change(), { path: 'a.ts', side: 'new', start: 6, end: 6, body: '바꿔 주세요' })
  const at = async (lines: string[]) => (put(lines), (await viewOf(await change())).fixes.map((f: any) => (f.lost ? 'lost' : [f.id === id, f.start, f.end]))[0])
  const swap = (...to: string[]) => changed.flatMap((l) => (l.includes('added') ? to : [l]))
  assert.deepEqual(await at(['// 위', ...swap('let done = 0')]), [true, 7, 7])
  assert.deepEqual(await at(swap('if (a) {', '  b()', '}')), [true, 6, 8])
  assert.equal(await at(swap()), 'lost')
})

test('확인한 파일은 커밋하거나 다른 파일을 고쳐도 그대로, 그 파일을 고치면 풀린다', async () => {
  const { git, put, change } = repo()
  put(changed)
  put(['x'], 'b.ts')
  const seen = async () => (await viewOf(await change())).files.find((f: any) => f.path === 'a.ts')?.seen
  const sig = (await change()).files.find((f: any) => f.path === 'a.ts').sig
  await markSeen(await change(), 'a.ts', sig)
  assert.equal(await seen(), 'yes')
  put(['y'], 'b.ts')
  git('add', '.')
  git('commit', '-qm', 'two')
  assert.equal(await seen(), 'yes')
  put([...changed, 'const z = 1'])
  assert.equal(await seen(), 'changed')
  await markSeen(await change(), 'a.ts', null)
  assert.equal(await seen(), undefined)
})

test('보낼 에이전트: 답을 기다리는 것은 뒤로, 코드를 쓴 세션이 먼저, 그다음 최근 것', () => {
  const a = (terminalId: string, state: string, stateStartedAt: number, sessionId?: string) => ({ terminalId, agent: 'claude', title: terminalId, state, stateStartedAt, sessionId })
  const list = [a('old', 'done', 1), a('ask', 'blocked', 9, 's1'), a('new', 'working', 5), a('wrote', 'done', 2, 's2'), { ...a('shell', 'done', 8), agent: null }]
  assert.deepEqual(rankAgents(list, ['s1', 's2']).map((x: any) => x.id), ['wrote', 'new', 'old', 'ask'])
})
