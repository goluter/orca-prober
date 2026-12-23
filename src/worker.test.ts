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
  const orca = {
    log() {}, commands: { register() {} }, secrets: { get: async () => null }, settings: { get: async () => undefined },
    panels: { handle: (n: string, f: (input: unknown) => Promise<any>) => void (handlers[n] = f), post() {} },
    host: { call: async () => ({ workspaces: [{ id: 'w', path: root }] }) }
  }
  await (await import('./worker')).default(orca as any)
  const state = await handlers['change.get']({ root })
  assert.deepEqual(state, JSON.parse(JSON.stringify(state)))
  assert.ok(Buffer.byteLength(JSON.stringify(state)) < 1 << 20)
  assert.equal(state.view.counts.missing, 30)
  const after = await handlers['change.act']({ root, do: 'draft', noteKey: state.view.notes[0].key, body: '초안' })
  assert.equal(after.view.drafts.length, 1)
  await assert.rejects(handlers['change.get']({ root: '/etc' }))
})
