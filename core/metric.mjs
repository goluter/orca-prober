// 지표: 사람이 무엇을 어떻게 재고 어디까지 가야 하는지 정하고, 에이전트가 재서 적는다. 이 컴퓨터에만 있다.
// 숫자 하나짜리도 점수(scores)가 하나인 지표다. AI 정확도는 점수가 여럿이고 프롬프트 버전 · 정답 묶음이 붙는다.
import { randomUUID } from 'node:crypto'
import { hostname } from 'node:os'
import { sha, update } from './record.mjs'
import { bad, now } from './ops.mjs'
import { text } from './about.mjs'

const num = (v, label) => {
  if (v === undefined || v === null || v === '') return null
  const n = typeof v === 'string' ? Number(v.replaceAll(',', '')) : v
  if (typeof n !== 'number' || !Number.isFinite(n)) throw bad(`${label}: 숫자로 적어 주세요.`)
  return n
}
function defined(x) {
  const kind = x.kind === 'ai' ? 'ai' : 'number'
  const name = text(x.name, 100, '이름'), how = text(x.how, 3000, '재는 방법')
  if (!name) throw bad('무엇을 재는지 적어 주세요.')
  if (!how) throw bad('재는 방법을 적어 주세요. 에이전트가 이 글을 보고 재요.')
  const raw = kind === 'ai' ? (x.scores ?? []) : (x.scores ?? []).slice(0, 1).map((s) => ({ ...s, name }))
  if (!raw.length || raw.length > 6) throw bad('점수는 1~6개예요.')
  const scores = raw.map((s, i) => {
    const n = text(s.name, 60, '점수 이름')
    if (!n) throw bad('점수 이름을 적어 주세요.')
    return { key: s.key || (kind === 'ai' ? `s${sha(n, 6)}` : 'v'), name: n, means: text(s.means, 200, '뜻'), unit: text(s.unit, 20, '단위'), better: s.better === 'high' ? 'high' : 'low', target: num(s.target, '목표') }
  })
  if (new Set(scores.map((s) => s.key)).size < scores.length) throw bad('이름이 같은 점수가 있어요.')
  return { kind, name, how, ask: !!x.ask, ...(kind === 'ai' && { set: text(x.set, 500, '정답 묶음'), find: text(x.find, 60, '찾아야 하는 것') }), scores }
}

/** 새로 만들기와 고치기. 추천(idea)에서 왔으면 그 추천은 내린다 */
export const saveMetric = (change, x) =>
  update(change.root, change.branch, (r) => {
    const m = defined(x)
    const old = x.id && r.metrics.find((y) => y.id === x.id && !y.deletedAt)
    if (x.id && !old) throw bad('이미 삭제한 지표예요.', 'conflict')
    if (m.kind === 'ai' && !m.set) throw bad('정답 묶음을 적어 주세요. 같은 문제로 채점해야 견줄 수 있어요.')
    if (old && old.kind !== m.kind) throw bad('종류는 바꿀 수 없어요. 새로 추가해 주세요.')
    const idea = r.ideas.find((y) => y.id === x.idea)
    if (idea) idea.deletedAt = now()
    if (old) {
      // 방법이 바뀌면 앞서 맡긴 측정은 옛 방법이다
      if (old.how !== m.how || old.set !== m.set) delete old.asked
      Object.assign(old, m)
      return old.id
    }
    const id = `m${randomUUID().slice(0, 8)}`
    r.metrics.push({ id, ...m, runs: [], at: now() })
    return id
  })

/** 에이전트의 추천. 사람이 저장해야 지표가 된다 */
export const proposeMetrics = (change, list) => {
  if (!Array.isArray(list) || list.length > 10) throw bad('metrics 는 0~10개예요.')
  const ready = list.map((x) => ({ ...defined(x), why: text(x.why, 500, 'why') }))
  return update(change.root, change.branch, (r) => {
    for (const m of ready) if (![...r.ideas, ...r.metrics].some((y) => y.name === m.name)) r.ideas.push({ id: `p${randomUUID().slice(0, 8)}`, ...m, at: now() })
    r.asked = { ...r.asked, metrics: undefined, ...(!list.length && { noIdeas: now() }) }
    return { ok: true, note: '추천으로 보여요. 사람이 저장해야 지표가 돼요. 저장하기 전에는 재지 마세요.' }
  })
}

/**
 * 견줄 수 있나. 숫자는 방법과 잰 곳이, AI 정확도는 방법과 시험(정답 묶음의 내용 · 돌린 수 · 채점한 수)이 같아야 한다.
 * 이름이 같은 묶음도 내용이 바뀔 수 있고, 판정 못 한 케이스가 빠지면 틀린 수가 저절로 줄어든다
 */
const same = (a, b) => a.how === b.how && (a.kind === 'ai' ? ['set', 'setHash', 'total', 'graded'].every((k) => (a[k] ?? null) === (b[k] ?? null)) : a.env === b.env)
export const codeSig = (change) => sha(change.files.map((f) => `${f.path}:${f.sig}`).join('\n'))

/** 에이전트가 잰 값. 고치지 않고 쌓는다 */
export const recordMetric = (change, x) =>
  update(change.root, change.branch, (r) => {
    const m = r.metrics.find((y) => y.id === x.id && !y.deletedAt)
    if (!m) throw bad(`${x.id}: 없는 지표예요. list_changes 의 metrics 를 보세요.`)
    const wanted = m.asked
    if (m.ask && !wanted) throw bad('돈이 들거나 운영 서버를 부르는 지표예요. 사람이 Orca 에서 재 달라고 해야 잴 수 있어요.')
    const failed = text(x.failed, 1000, 'failed')
    if (failed) {
      m.failed = { text: failed, at: now() }
      delete m.asked
      return { ok: true }
    }
    const values = {}
    for (const s of m.scores) {
      const v = x.values?.[s.key]
      if (!v) throw bad(`values.${s.key} (${s.name}) 가 없어요.`)
      const n = num(v.value, s.name), of = num(v.of, `${s.name} 전체`)
      if (n === null) throw bad(`${s.name}: value 를 적어 주세요.`)
      if (of !== null && (of <= 0 || n > of)) throw bad(`${s.name}: ${n} / ${of} 는 맞지 않아요.`)
      values[s.key] = { value: n, ...(of !== null && { of }) }
    }
    const side = m.kind === 'number' && x.side === 'base' ? 'base' : 'now'
    const wrong = (x.wrong ?? []).slice(0, 300).map((w) => {
      if (!values[w.score]) throw bad(`wrong 의 score 는 ${m.scores.map((s) => s.key).join(' · ')} 중 하나예요.`)
      return { score: w.score, case: text(w.case, 200, 'case'), expected: text(w.expected, 300, 'expected'), got: text(w.got, 300, 'got'), why: text(w.why, 1000, 'why'), ...(w.link && { link: text(w.link, 2000, 'link') }) }
    })
    const total = num(x.total, 'total'), graded = num(x.graded, 'graded')
    if (m.kind === 'ai' && (total === null || graded === null || graded > total)) throw bad('total(돌린 케이스 수)과 graded(그중 채점한 수)를 적어 주세요.')
    // 틀린 케이스는 마지막 것만: 버전마다 쌓으면 기록 파일이 너무 커진다
    for (const y of m.runs) delete y.wrong
    m.runs.push({
      id: `v${randomUUID().slice(0, 8)}`, side, values, kind: m.kind, how: m.how, ...(m.kind === 'ai' && { set: text(x.set, 500, 'set') || m.set, setHash: text(x.setHash, 80, 'setHash'), total, graded }), env: text(x.env, 100, 'env') || hostname(),
      version: text(x.version, 60, 'version'), model: text(x.model, 80, 'model'), note: text(x.note, 500, 'note'), prompt: text(x.prompt, 2000, 'prompt'), result: text(x.result, 2000, 'result'),
      ...(wrong.length && { wrong }), sig: codeSig(change), head: change.headSha, at: now()
    })
    if (m.runs.length > 300) m.runs.splice(0, m.runs.length - 300)
    delete m.failed
    const left = wanted?.sides.filter((s) => s !== side)
    if (left?.length) m.asked = { ...wanted, sides: left }
    else delete m.asked
    return { ok: true, ...(left?.length && { left: left.includes('base') ? '처음 값도 재 주세요 (side=base)' : '지금 값도 재 주세요 (side=now)' }) }
  })

const amount = (s, v) => (s.unit === '%' && v.of ? (v.value / v.of) * 100 : v.value)
export function metricView(m, sig) {
  const now_ = m.runs.findLast((x) => x.side === 'now')
  const fits = (x) => !!now_ && now_.how === m.how && same(now_, x)
  // 방법을 고친 뒤 다시 안 쟀으면 지금 값도 옛 방법의 값이다
  const redo = !!now_ && now_.how !== m.how
  const first = m.kind === 'ai' ? m.runs.find((x) => x !== now_ && fits(x)) : m.runs.findLast((x) => x.side === 'base' && (now_ && !redo ? fits(x) : x.how === m.how))
  const others = m.runs.some((x) => x.side === 'base')
  const scores = m.scores.map((s) => {
    const a = first?.values[s.key], b = now_?.values[s.key]
    const x = a && amount(s, a), y = b && amount(s, b)
    const sign = s.better === 'high' ? -1 : 1
    const gap = y === undefined || s.target === null ? null : +((y - s.target) * sign).toFixed(2)
    return { ...s, base: a ?? null, now: b ?? null, gap, worse: x !== undefined && y !== undefined && (y - x) * sign > 0 }
  })
  const runs = m.runs.slice(-60).reverse().map((x, i, all) => ({ ...x, cut: i > 0 && !same(all[i - 1], x) }))
  return {
    id: m.id, kind: m.kind, name: m.name, how: m.how, set: m.set, find: m.find, ask: m.ask, scores, runs, asked: m.asked ?? null, failed: m.failed ?? null,
    stale: !!now_ && now_.sig !== sig, redo, baseMissing: m.kind === 'number' && !first ? (others ? 'redo' : 'none') : null, measuredAt: now_?.at ?? null
  }
}
/** 지금 잴 까닭. 없으면 null */
export const dueOf = (v) => (v.asked ? null : !v.measuredAt ? '아직 안 쟀어요' : v.redo ? '재는 방법이 바뀜' : v.failed ? '재지 못함' : v.stale ? '코드가 바뀜' : v.baseMissing ? '처음 값 없음' : v.scores.some((s) => s.gap > 0) ? '목표에 못 미침' : null)

export const markAsked = (change, ids, to) =>
  update(change.root, change.branch, (r) => {
    const sig = codeSig(change)
    for (const m of r.metrics) if (ids.includes(m.id) && !m.deletedAt) (m.asked = { at: now(), to, sides: sidesOf(metricView(m, sig)) }), delete m.failed
  })
export const sidesOf = (v) => (v.kind === 'number' && v.baseMissing ? ['base', 'now'] : ['now'])

export function measureBrief(change, views, scope) {
  return `# 지표 ${views.length}개 재기

브랜치 \`${change.branch}\` 의 지표예요. 사람이 정한 방법 그대로 재고, 하나를 잴 때마다 prober-changes 의 \`record_metric\` 으로 적으세요.

- 여기 적힌 지표만 재세요. 방법에 없는 운영 서버, 운영 DB, 외부 API 는 부르지 마세요.
- 실제로 잰 값만 적으세요. 못 쟀으면 failed 에 까닭을 적으세요. 어림하거나 앞의 값을 옮겨 적지 마세요.
- 목표에 닿게 하려고 코드나 재는 방법을 고치지 마세요. 방법이 이상하면 failed 로 알려 주세요.
- 처음 값(side=base)은 지금 폴더를 건드리지 말고 \`git worktree add --detach <새 임시 폴더> ${change.baseSha}\` 로 따로 받아서 재고, 끝나면 그 worktree 를 지우세요.
- 커밋과 푸시는 하지 마세요.
${scope ? `\n${scope}\n` : ''}
${views.map((m) => `## ${m.id} · ${m.name}

잴 것: ${sidesOf(m).map((s) => (s === 'base' ? '처음 값(side=base)' : '지금 값(side=now)')).join(', ')}
점수: ${m.scores.map((s) => `\`${s.key}\` ${s.name}${s.means ? `(${s.means})` : ''}${s.unit ? `, 단위 ${s.unit}` : ''}`).join(' / ')}
${m.kind === 'ai' ? `정답 묶음: ${m.set || '적혀 있지 않음'}\n같이 적을 것: version(프롬프트 버전), model, total(돌린 케이스 수), graded(그중 채점한 수. 판정 못 한 것은 빼요), setHash(정답 파일 내용의 sha1 앞 12자리), note(이번에 바꾼 것), prompt 와 result(주소나 파일 경로), 점수마다 of(전체 수), wrong(틀린 케이스마다 score, case, expected, got, why, link)\n` : ''}재는 방법:

${m.how}`).join('\n\n')}
`
}
export const suggestBrief = (change, scope) => `# 잴 지표 추천하기

브랜치 \`${change.branch}\` 의 변경을 읽고, 좋아졌는지 숫자로 확인할 만한 것을 1~3개 추천하세요. 재지는 마세요.

- prober-changes 의 \`list_changes\` 로 바뀐 코드를 보고 \`propose_metric\` 을 한 번 부르세요. 잴 만한 것이 없으면 빈 목록으로 부르세요.
- 이 변경 때문에 달라질 숫자만 고르세요. 속도 · 조회 수 · 파일 크기처럼 숫자 하나면 kind=number, 프롬프트나 모델을 바꾸는 일이면 kind=ai 로 하고 틀리면 안 되는 것(놓침, 잘못 잡음)을 틀린 건수로 나눠 점수로 두세요.
- how 는 다른 사람이 똑같이 다시 잴 수 있게 적으세요: 어디서, 무엇을 넣고, 몇 번, 어떤 값을 적는지. 되도록 이 컴퓨터에서 끝나는 방법으로요.
- 돈이 들거나 운영 서버 · 외부 API 를 부르면 ask=true 로 하세요.
- 코드는 고치지 마세요.
${scope ? `\n${scope}\n` : ''}`
