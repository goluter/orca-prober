// 진짜 Orca 가 거절하는 답(undefined · 1MiB 초과)을 워커가 내지 않는지 본다.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'

test('큰 변경에도 답이 JSON 그대로이고 1MiB 를 넘지 않는다', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'prober-w-')))
  const home = (process.env.HOME = mkdtempSync(join(tmpdir(), 'prober-h-'))) // 위치 파일을 진짜 홈에 쓰지 않게, 워커를 부르기 전에
  assert.equal(homedir(), home)
  const git = (...a: string[]) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { stdio: 'pipe' })
  git('init', '-q', '-b', 'main')
  git('commit', '-q', '--allow-empty', '-m', 'one')
  git('switch', '-qc', 'feat/x')
  for (let i = 0; i < 30; i++) writeFileSync(join(root, `f${i}.md`), `${'가나다라마바사 '.repeat(10)}\n`.repeat(400))
  const handlers: Record<string, (input: unknown) => Promise<any>> = {}
  const calls: [string, any][] = []
  let agents: any[] = [{ terminalId: 't1', agent: 'claude', title: '일', state: 'working', stateStartedAt: 1 }]
  const orca = {
    log() {}, commands: { register() {} }, secrets: { get: async () => null }, settings: { get: async () => undefined },
    panels: { handle: (n: string, f: (input: unknown) => Promise<any>) => void (handlers[n] = f), post() {} },
    host: {
      call: async (method: string, input: any) => {
        calls.push([method, input])
        return method === 'agents.list' ? { agents } : method === 'terminal.sendText' ? { accepted: true } : method === 'agent.launch' ? { terminalId: 't-new' } : { workspaces: [{ id: 'w', path: root }] }
      }
    }
  }
  await (await import('./worker')).default(orca as any)
  const state = await handlers['change.get']({ root })
  assert.deepEqual(state, JSON.parse(JSON.stringify(state)))
  assert.ok(Buffer.byteLength(JSON.stringify(state)) < 1 << 20)
  assert.equal(state.view.counts.missing, 30)
  const after = await handlers['change.act']({ root, do: 'draft', noteKey: state.view.notes[0].key, body: '초안' })
  assert.equal(after.view.drafts.length, 1)
  // 고칠 것 보내기: 터미널에는 파일 위치만 짧게 한 줄로, 질문이 떠 있는 에이전트에는 치지 않는다
  const act = (a: any) => handlers['change.act']({ root, ...a })
  const fix = (body: string) => act({ do: 'fix', path: 'f0.md', side: 'new', start: 1, end: 2, body })
  let s = await fix('첫\n줄')
  assert.equal(s.agents[0].id, 't1')
  s = await act({ do: 'fixSend', ids: [s.view.fixes[0].id], to: 't1' })
  assert.equal(s.view.fixes[0].state, 'sent')
  const [, typed] = calls.find(([m]) => m === 'terminal.sendText')!
  assert.ok(typed.terminalId === 't1' && typed.enter && typed.text.length < 1000 && !typed.text.includes('\n'))
  agents = [{ ...agents[0], state: 'blocked' }]
  s = await fix('둘째')
  const ids = [s.view.fixes[1].id]
  await assert.rejects(act({ do: 'fixSend', ids, to: 't1' }), /답을 기다리고/)
  assert.equal(calls.filter(([m]) => m === 'terminal.sendText').length, 1)
  s = await act({ do: 'fixSend', ids })
  assert.deepEqual([s.view.fixes[1].state, s.view.fixes[1].to], ['sent', 't-new'])
  // 지표: 돈이 드는 것은 저장해도 보내지 않고, 골라서 보낼 때만 간다
  const sent = () => calls.filter(([m]) => m === 'terminal.sendText' || m === 'agent.launch').length
  const before = sent()
  const metric = { do: 'metric', kind: 'ai', name: '판정', how: '한 번', ask: true, set: 'cases.jsonl', measure: true, scores: [{ name: '놓침', unit: '건', better: 'low', target: 0 }] }
  await assert.rejects(act({ ...metric, set: '' }), /정답 묶음/)
  s = await act(metric)
  assert.deepEqual([sent(), s.view.metrics[0].asked], [before, null])
  s = await act({ do: 'measure', ids: [s.view.metrics[0].id] })
  assert.deepEqual([sent(), s.view.metrics[0].asked.to], [before + 1, 't-new'])
  await assert.rejects(act({ do: 'delegate', what: 'issue' }), /이슈를 먼저/)
  await act({ do: 'about', issue: { ref: 'ABC-1' } })
  s = await act({ do: 'delegate', what: 'issue' })
  assert.deepEqual([sent(), s.view.asked.issue.to], [before + 2, 't-new'])
  await assert.rejects(handlers['change.get']({ root: '/etc' }))
})
