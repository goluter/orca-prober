// 바뀐 코드 읽기: 갈라진 지점부터 지금 파일까지(커밋 안 한 것 포함)의 diff 를 조각으로 나눈다.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFile, lstat, mkdir, readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

/** 레포 설정이 우리 대신 프로그램을 돌리지 못하게 fsmonitor · 외부 diff 는 끈다. */
export const git = (root, args, ok = [0]) =>
  new Promise((done, fail) =>
    execFile('git', ['-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false', '-C', root, ...args], { maxBuffer: 64 << 20, timeout: 20_000 }, (e, out, err) =>
      e && !ok.includes(e.code) ? fail(new Error(String(err || e.message).trim())) : done(out)
    )
  )
const line = (root, args) => git(root, args).then((s) => s.trim(), () => '')

export const topOf = (dir) => line(dir, ['rev-parse', '--show-toplevel'])

/** `git@github.com:a/b.git` · `https://github.com/a/b` → `a/b` */
export const repoOf = (url) => /[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(url)?.[1] ?? null

/** 견줄 브랜치: 후보 가운데 갈라진 뒤 커밋이 가장 적은 것. 같으면 앞의 것(origin/HEAD) */
async function baseOf(root) {
  const head = (await line(root, ['symbolic-ref', '-q', '--short', 'refs/remotes/origin/HEAD'])) || null
  const fork = async (ref, at = ref) => {
    const sha = await line(root, ['merge-base', at, 'HEAD'])
    return sha && { ref, sha, ahead: Number(await line(root, ['rev-list', '--count', `${sha}..HEAD`])) }
  }
  const refs = [...new Set([head, 'origin/main', 'origin/master', 'origin/develop', 'main', 'master', 'develop'])].filter(Boolean)
  const left = (await Promise.all(refs.map((ref) => fork(ref)))).filter(Boolean)
  // merge-base 만 보면 이미 머지된 브랜치(main 으로 갈 PR 을 develop 에 먼저 올린 것)는 바뀐 것이 0이 된다.
  // 가까운 것부터 보고, 머지돼서 가까운 것이면 본줄기에서 머지된 자리 앞으로 물려 다시 줄을 세운다
  // ponytail: fast-forward 로 합친 브랜치는 막 만든 브랜치와 구별되지 않아 여전히 0이다. 머지를 20번 넘게 했으면 거기서 멈춘다
  for (let i = 0; left.length; i++) {
    const x = left.sort((a, b) => a.ahead - b.ahead).shift()
    const range = `${x.sha}..${x.ref}`
    const [after, trunk] = await Promise.all([line(root, ['rev-list', '--ancestry-path', range]), line(root, ['rev-list', '--first-parent', range])])
    const inside = new Set(after.split('\n'))
    const landed = trunk.split('\n').findLast((c) => c && inside.has(c))
    const before = landed && (await line(root, ['rev-parse', `${landed}^1`]))
    if (!before || before === x.sha || i >= 20) return { name: x.ref.replace(/^origin\//, ''), sha: x.sha }
    const back = await fork(x.ref, before)
    if (back) left.push(back)
  }
  return null
}

export async function checkout(root) {
  const headSha = await line(root, ['rev-parse', '-q', '--verify', 'HEAD'])
  if (!headSha) return null
  const branch = (await line(root, ['symbolic-ref', '-q', '--short', 'HEAD'])) || null
  const base = (await baseOf(root)) ?? { name: branch ?? 'HEAD', sha: headSha }
  return { root, headSha, branch, base: base.name, baseSha: base.sha, repo: repoOf(await line(root, ['remote', 'get-url', 'origin'])) }
}

/** 사람이 이유를 쓸 일이 없는 파일 */
const GENERATED = /(^|\/)(yarn\.lock|package-lock\.json|pnpm-lock\.yaml|bun\.lockb?|Cargo\.lock|poetry\.lock|uv\.lock|go\.sum|Gemfile\.lock|composer\.lock)$|\.(min\.(js|css)|map|snap)$|(^|\/)(dist|vendor|node_modules|__snapshots__)\//

// diff 글 → 파일마다 조각. 줄 = { t: ' ' | '+' | '-', o: 옛 줄 번호, n: 새 줄 번호, s: 글 }
/** @returns {any[]} */
export function parseDiff(text) {
  const files = []
  let f, h, o, n, oldLeft = 0, newLeft = 0
  for (const l of text.split('\n')) {
    if (oldLeft > 0 || newLeft > 0) {
      const t = l[0]
      if (t === '\\') continue
      if (t === '+') h.lines.push({ t, n: n++, s: l.slice(1) }), newLeft--, f.additions++
      else if (t === '-') h.lines.push({ t, o: o++, s: l.slice(1) }), oldLeft--, f.deletions++
      else h.lines.push({ t: ' ', o: o++, n: n++, s: l.slice(1) }), oldLeft--, newLeft--
      continue
    }
    if (l.startsWith('diff --git ')) {
      files.push((f = { path: '', additions: 0, deletions: 0, hunks: [] }))
      // 이름만 바뀌거나 바이너리면 ---/+++ 줄이 없다. 양쪽 이름이 같으면 가운데서 자른다
      const both = l.slice(11)
      const half = both.slice(0, (both.length - 1) / 2)
      if (both === `${half} b/${half.slice(2)}`) f.path = half.slice(2)
    } else if (!f) continue
    else if (l.startsWith('--- ')) f.old = name(l.slice(4))
    else if (l.startsWith('+++ ')) f.path = name(l.slice(4)) ?? f.old
    else if (l.startsWith('rename from ')) f.previousPath = unquote(l.slice(12))
    else if (l.startsWith('rename to ')) f.path = unquote(l.slice(10))
    else if (l.startsWith('new file')) f.added = true
    else if (l.startsWith('deleted file')) f.deleted = true
    else if (l.startsWith('Binary files')) f.binary = true
    else if (l.startsWith('@@ ')) {
      const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(l)
      o = +m[1], n = +m[3], oldLeft = +(m[2] ?? 1), newLeft = +(m[4] ?? 1)
      f.hunks.push((h = { lines: [] }))
    }
  }
  return files.filter((x) => x.path).map(({ old, ...x }) => ({ ...x, generated: GENERATED.test(x.path) || !!x.binary }))
}
const unquote = (s) => (s.startsWith('"') ? s.slice(1, -1).replace(/\\(.)/g, '$1') : s)
const name = (s) => ((s = unquote(s.replace(/\t$/, ''))), s === '/dev/null' ? null : s.slice(2))

const MAX_NEW = 512 * 1024
/** 새로 만들었는데 git 이 아직 모르는 파일은 diff 에 안 나와서 직접 붙인다 */
async function untracked(root) {
  const out = []
  for (const path of (await git(root, ['ls-files', '--others', '--exclude-standard', '-z'])).split('\0').filter(Boolean).slice(0, 300)) {
    const at = join(root, path)
    const st = await lstat(at).catch(() => null)
    if (!st?.isFile()) continue
    const file = { path, additions: 0, deletions: 0, hunks: [], added: true, untracked: true, generated: GENERATED.test(path) }
    const text = st.size > MAX_NEW ? '\0' : await readFile(at, 'utf8').catch(() => '\0')
    if (text.includes('\0')) out.push({ ...file, binary: true, generated: true })
    else if (text) {
      const lines = split(text).map((s, i) => ({ t: '+', n: i + 1, s }))
      out.push({ ...file, additions: lines.length, hunks: [{ lines }] })
    } else out.push(file)
  }
  return out
}
export const split = (text) => text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n')

export async function changeOf(root) {
  const c = await checkout(root)
  if (!c) return null
  const diff = await git(root, ['diff', '--no-ext-diff', '--no-textconv', '--no-color', '--src-prefix=a/', '--dst-prefix=b/', '-M', '-U3', c.baseSha, '--'])
  const files = [...parseDiff(diff), ...(await untracked(root))].filter((f) => !f.path.startsWith('.prober/changes/')).sort((a, b) => (a.path < b.path ? -1 : 1))
  // 내용이 같으면 같은 값: 위에 줄이 늘거나 커밋해도 「확인함」 이 풀리지 않는다
  for (const f of files) f.sig = createHash('sha1').update(JSON.stringify([f.previousPath, f.deleted, f.hunks.map((h) => h.lines.flatMap((l) => (l.t === ' ' ? [] : [l.t + l.s])))])).digest('hex').slice(0, 16)
  return { ...c, files }
}

/** 기록 폴더를 이 컴퓨터에서만 git 이 못 보게 한다(레포의 .gitignore 는 건드리지 않는다) */
export async function hideRecords(root) {
  if (await git(root, ['check-ignore', '-q', '--no-index', '.prober/changes/x']).then(() => true, () => false)) return
  const file = resolve(root, (await git(root, ['rev-parse', '--git-path', 'info/exclude'])).trim())
  await mkdir(dirname(file), { recursive: true })
  const text = await readFile(file, 'utf8').catch(() => '')
  await appendFile(file, `${text && !text.endsWith('\n') ? '\n' : ''}.prober/changes/\n`)
}
