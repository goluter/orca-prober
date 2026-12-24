// 브랜치마다 기록 하나: <레포>/.prober/changes/<브랜치>.proberchange (JSON). 에이전트와 화면이 같이 쓴다.
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { hideRecords } from './git.mjs'

export const sha = (s, n = 16) => createHash('sha1').update(s).digest('hex').slice(0, n)
export const EXT = '.proberchange'
/** 이름을 다듬으면 겹칠 수 있어(a/b · a-b) 해시를 붙인다 */
export const fileOf = (root, branch) => join(root, '.prober', 'changes', `${branch.replace(/[^\w.-]+/g, '-').slice(0, 60)}-${sha(branch, 6)}${EXT}`)
const blank = (root, branch) => ({ v: 1, root, branch, title: '', summary: '', notes: [], parts: {}, drafts: [], fixes: [], seen: {}, about: {}, decisions: [], questions: [], links: [], metrics: [], ideas: [], asked: {}, open: null, server: null, remote: null })

export async function load(root, branch) {
  const text = await readFile(fileOf(root, branch), 'utf8').catch((e) => (e.code === 'ENOENT' ? null : Promise.reject(e)))
  if (text === null) return blank(root, branch)
  const r = JSON.parse(text)
  if (r.v !== 1) throw new Error('더 새로운 Prober 플러그인이 쓴 기록이에요. 플러그인을 업데이트해 주세요.')
  return { ...blank(root, branch), ...r, root, branch }
}

const LOCK_MS = 10_000
async function locked(file, run) {
  const lock = `${file}.lock`
  await mkdir(dirname(file), { recursive: true })
  for (let i = 0; ; i++) {
    try {
      await mkdir(lock)
      break
    } catch (e) {
      if (e.code !== 'EEXIST') throw e
      const st = await stat(lock).catch(() => null)
      if (st && Date.now() - st.mtimeMs > LOCK_MS) await rm(lock, { recursive: true, force: true })
      else if (i > 200) throw new Error('다른 곳에서 기록을 쓰고 있어요. 잠시 뒤에 다시 해 주세요.')
      else await new Promise((r) => setTimeout(r, 25))
    }
  }
  try {
    return await run()
  } finally {
    await rm(lock, { recursive: true, force: true })
  }
}

/** 읽고 → 고치고 → 쓰기를 한 번에. 네트워크를 기다리는 일은 이 안에서 하지 않는다. */
export async function update(root, branch, change) {
  const file = fileOf(root, branch)
  await hideRecords(root).catch(() => {})
  return locked(file, async () => {
    const r = await load(root, branch)
    const before = JSON.stringify(r)
    const out = await change(r)
    if (JSON.stringify(r) !== before) {
      const tmp = `${file}.${randomUUID()}.tmp`
      await writeFile(tmp, JSON.stringify(r, null, 1))
      await rename(tmp, file)
    }
    return out ?? r
  })
}

export const newKey = () => `n${randomUUID().replaceAll('-', '').slice(0, 15)}`
