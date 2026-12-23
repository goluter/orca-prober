// Claude Code Stop 훅: 이 세션이 코드를 고쳤는데 이유 없는 조각이 남았으면 한 번 되묻는다. 틀리면 조용히 지나간다.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { changeOf, topOf } from '../core/git.mjs'
import { load, sha } from '../core/record.mjs'
import { place } from '../core/match.mjs'

let input = ''
for await (const c of process.stdin) input += c
try {
  const { stop_hook_active, cwd, transcript_path, session_id } = JSON.parse(input || '{}')
  // note_why 는 Orca 가 띄운 세션에만 있다
  const log = !stop_hook_active && Object.keys(process.env).some((k) => k.startsWith('ORCA_')) ? await readFile(transcript_path, 'utf8') : ''
  const mine = /"name":\s*"(Edit|Write|MultiEdit|NotebookEdit)"/.test(log)
  const root = mine && (await topOf(cwd ?? process.cwd()))
  const change = root && (await changeOf(root))
  if (change?.branch && change.branch !== change.base) {
    const { missing } = await place(change, (await load(root, change.branch)).notes)
    // 물었는데 그대로 둔 조각은 모르는 것이다. 새 조각이 생겼을 때만 다시 묻는다
    const dir = join(homedir(), '.prober', 'asked'), file = join(dir, sha(`${session_id}\n${root}\n${change.branch}`))
    const asked = (await readFile(file, 'utf8').catch(() => '')).split('\n')
    const fresh = missing.filter((m) => !asked.includes(m.key) && log.includes(basename(m.path)))
    if (fresh.length) {
      await mkdir(dir, { recursive: true })
      await writeFile(file, [...asked, ...fresh.map((m) => m.key)].join('\n'))
      const rows = fresh.slice(0, 20).map((m) => `- ${m.path}:${m.start}-${m.end}${m.side === 'old' ? ' (지운 줄, side=old)' : ''}`)
      console.log(JSON.stringify({ decision: 'block', reason: `Prober: 이유가 없는 코드가 ${fresh.length}곳 있어요. 이 세션에서 고친 것만 prober-changes 의 note_why 로 이유를 남기고, 작업이 끝났으면 put_review 로 파트별 리뷰를 정리하세요. 이유를 모르는 곳은 지어내지 말고 그대로 두세요. note_why 도구가 없으면 아무것도 하지 말고 마치세요.\n${rows.join('\n')}` }))
    }
  }
} catch {}
