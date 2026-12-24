// 설명을 코드에 붙인다. 줄 번호가 아니라 적어 둔 코드 글로 찾아서, 위에 줄이 늘어도 같은 코드 옆에 남는다.
import { readFile } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { split } from './git.mjs'
import { sha } from './record.mjs'

export const HUNK_MAX = 20_000
const cut = (lines) => {
  let size = 0
  const out = []
  for (const s of lines) if ((size += s.length + 1) > HUNK_MAX) break
    else out.push(s)
  return out.length ? out : [lines[0].slice(0, HUNK_MAX)]
}

/** 파일 줄에서 `anchor` 자리(0부터). 같은 코드가 여러 곳이면 예전 자리에 가까운 곳. 반 넘게 같으면 `stale` */
export function locate(lines, anchor, near) {
  let best = null
  for (let i = 0; i <= Math.max(0, lines.length - anchor.length); i++) {
    let hit = 0
    for (let j = 0; j < anchor.length; j++) if (lines[i + j] === anchor[j]) hit++
    const score = hit / anchor.length
    const far = Math.abs(i - near)
    if (score > 0 && (!best || score > best.score || (score === best.score && far < best.far))) best = { i, score, far }
  }
  if (best?.score === 1) return { at: best.i, len: anchor.length, stale: false }
  // 가운데에 줄이 늘거나 줄었다: 앞뒤 줄이 그대로면 그 사이로 본다
  const real = anchor.filter((s) => s.trim())
  const first = lines.flatMap((s, i) => (s === real[0] ? [i] : [])).sort((a, b) => Math.abs(a - near) - Math.abs(b - near))[0]
  if (first !== undefined && real.length > 1) {
    const last = lines.indexOf(real.at(-1), first + 1)
    const same = last < 0 ? 0 : real.filter((s) => lines.slice(first, last + 1).includes(s)).length
    if (last - first < anchor.length * 2 + 5 && same / real.length > 0.5) return { at: first, len: last - first + 1, stale: true }
  }
  return best && best.score > 0.5 ? { at: best.i, len: Math.min(anchor.length, lines.length - best.i), stale: true } : null
}

/** 고칠 것은 바로 그 줄이 고쳐진다. 그 줄이 달라졌으면 앞뒤 줄(`around`) 사이를 본다 */
function between(lines, anchor, near, { before, after }) {
  const spot = locate(lines, anchor, near)
  if (spot && !spot.stale) return spot
  const wide = locate(lines, [...before, ...anchor, ...after], near - before.length)
  if (!wide) return spot
  const len = wide.len - before.length - after.length
  return len > 0 ? { at: wide.at + before.length, len, stale: true } : null
}
/** 앞뒤 세 줄. 빈 줄로 시작하거나 끝나지 않게 */
export async function aroundOf(change, path, start, end) {
  const lines = (await textOf(change.root, path)) ?? []
  const before = lines.slice(Math.max(0, start - 4), start - 1), after = lines.slice(end, end + 3)
  while (before.length && !before[0].trim()) before.shift()
  while (after.length && !after.at(-1).trim()) after.pop()
  return { before, after }
}

export async function textOf(root, path) {
  const at = resolve(root, path)
  if (!at.startsWith(resolve(root) + sep)) return null
  return readFile(join(root, path), 'utf8').then(split, () => null)
}
const oldLines = (file) => file.hunks.flatMap((h) => h.lines.filter((l) => l.t !== '+'))

/** 조각에서 바뀐 줄의 범위. 지운 줄만 있으면 옛 쪽 */
export function rangeOf(hunk) {
  const add = hunk.lines.filter((l) => l.t === '+')
  if (!add.length) {
    const del = hunk.lines.filter((l) => l.t === '-')
    return { side: 'old', start: del[0].o, end: del.at(-1).o, text: cut(hunk.lines.filter((l) => l.o >= del[0].o && l.o <= del.at(-1).o).map((l) => l.s)) }
  }
  return { side: 'new', start: add[0].n, end: add.at(-1).n, text: cut(hunk.lines.filter((l) => l.n >= add[0].n && l.n <= add.at(-1).n).map((l) => l.s)) }
}
/** git 은 여섯 줄 안에 있는 변경을 한 조각으로 묶는다. 세 줄 이상 떨어졌으면 이유를 따로 묻는다 */
export function lumps(hunk) {
  const out = []
  let last = -9
  hunk.lines.forEach((l, i) => {
    if (l.t === ' ') return
    if (i - last > 3) out.push({ lines: [] })
    else out.at(-1).lines.push(...hunk.lines.slice(last + 1, i))
    out.at(-1).lines.push(l)
    last = i
  })
  return out
}
const touches = (hunk, n) =>
  hunk.lines.some((l) => l.t === (n.side === 'old' ? '-' : '+') && (n.side === 'old' ? l.o : l.n) >= n.start && (n.side === 'old' ? l.o : l.n) <= n.end)

/** 고른 줄의 글. 새 쪽은 지금 파일에서, 옛 쪽은 지운 줄에서 */
export const linesAt = async (change, file, side, start, end) =>
  side === 'new' ? ((await textOf(change.root, file.path)) ?? []).slice(start - 1, end) : file.hunks.flatMap((h) => h.lines).filter((l) => l.t === '-' && l.o >= start && l.o <= end).map((l) => l.s)

/** 적어 둔 코드 글로 지금 자리를 찾는다. 설명과 고칠 것이 같이 쓴다. 기록은 바꾸지 않는다. */
export async function attach(change, notes) {
  const placed = []
  for (const note of notes) {
    if (note.hidden) continue
    const file = change.files.find((f) => f.path === note.path) ?? change.files.find((f) => f.previousPath === note.path)
    const path = file?.path ?? note.path
    const anchor = note.text.split('\n')
    let spot = null, text
    if (note.side === 'old') {
      const old = file ? oldLines(file) : []
      spot = locate(old.map((l) => l.s), anchor, old.findIndex((l) => l.o >= note.start))
      if (spot) text = old.slice(spot.at, spot.at + spot.len).map((l) => l.s), (spot = { ...spot, start: old[spot.at].o })
    } else if (file) {
      const lines = (await textOf(change.root, path)) ?? []
      spot = note.around ? between(lines, anchor, note.start - 1, note.around) : locate(lines, anchor, note.start - 1)
      if (spot) text = lines.slice(spot.at, spot.at + spot.len), (spot = { ...spot, start: spot.at + 1 })
    }
    if (!spot) {
      placed.push({ ...note, path, lost: true })
      continue
    }
    text = cut(text)
    const lineNotes = (note.lineNotes ?? []).flatMap((x) => {
      const at = spot.stale ? text.indexOf(anchor[x.at - 1]) + 1 : x.at
      return at > 0 && at <= text.length ? [{ at, text: x.text }] : []
    })
    placed.push({ ...note, path, start: spot.start, end: spot.start + text.length - 1, text: text.join('\n'), lineNotes, stale: spot.stale })
  }
  return placed
}

/** 지금 코드에 맞춘 설명 목록 + 이유 없는 조각. */
export async function place(change, notes) {
  const placed = await attach(change, notes)
  const missing = []
  for (const f of change.files) {
    if (f.generated) continue
    const mine = placed.filter((n) => !n.lost && n.path === f.path)
    for (const h of f.hunks.flatMap(lumps)) {
      if (mine.some((n) => touches(h, n))) continue
      const r = rangeOf(h)
      if (!r.text.some((s) => s.trim())) continue
      const text = r.text.join('\n')
      let key = `x${sha(`${f.path}\n${r.side}\n${text}`)}`
      if (missing.some((m) => m.key === key)) key = `x${sha(`${key}${r.start}`)}`
      missing.push({ key, path: f.path, side: r.side, start: r.start, end: r.start + r.text.length - 1, text, missing: true })
    }
  }
  return { placed, missing }
}
