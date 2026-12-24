// 전용 화면: 코드 옆에 설명 · 줄 설명 · 댓글, 그리고 파트별 리뷰. 파일은 어느 레포인지만 알려 주고, 읽기와 쓰기는 워커가 한다.
import type { Act, Agent, Asked, Comment, Draft, Fix, Hunk, Metric, MetricInput, Note, Part, Project, Run, State, Tab, View } from '../src/protocol'
import { amount, clock, goal, metricSay, scoreSay, type Tone } from '../src/say'
import { el, svg } from './dom'
import { CSS } from './style'

type Lines = { side: 'new' | 'old'; from: number; to: number }
type Form = { id: string; note?: Note; at?: number; draft?: string; part?: string; lines?: Lines; a: string; b: string; x?: Record<string, string>; m?: MetricInput & { id?: string; idea?: string; measure: boolean } }
let root = ''
let state: State | null = null
let tab: Tab = 'overview'
let openedAt = 0
const wide = new Set<string>() // 펼친 지표
let gone: { list: 'decisions' | 'questions' | 'links' | 'metrics'; id: string; name: string } | null = null
let copied = ''
let path = ''
let part = ''
let hunks: Hunk[] | null = null
let form: Form | null = null
let ask: { kind: 'share'; projects: Project[]; pick: string } | { kind: 'publish' } | { kind: 'fixes'; to?: string; file: boolean; message: string } | { kind: 'measure'; to?: string; ids: Set<string> } | null = null
let drag: Lines | null = null
let sideWidth = 320
let filesOpen = false // 좁은 화면에서만
let error = ''
let busy = false
let drawn = ''

const app = el('div', { id: 'app' })
document.head.append(el('style', null, CSS))
document.body.append(app)

/** 저장 중인 「확인함」. 그사이 읽은 옛 값이 덮지 않게 */
const saving = new Map<string, 'yes' | undefined>()
const view = () => {
  const v = state?.kind === 'ok' ? state.view : null
  for (const f of v?.files ?? []) if (saving.has(f.path)) f.seen = saving.get(f.path)
  return v
}
const connected = () => state?.kind === 'ok' && state.connected
const lineOf = (n: { start: number }, at: number) => n.start + at - 1
const when = (at?: string | null) => (at ? new Date(at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '')
const who = (by?: string | null) => (by === 'me' ? '나' : by === 'agent' || !by ? '에이전트' : by)

async function load(force = false) {
  try {
    state = await orca.plugin.request('change.get', { root })
    const v = view()
    if (v) {
      if (v.open && v.open.at > openedAt) (tab = v.open.tab), (openedAt = v.open.at)
      if (!v.files.some((f) => f.path === path) && !v.notes.some((n) => n.path === path)) path = (v.notes.find((n) => n.missing) ?? v.files.find((f) => !f.generated) ?? v.files[0])?.path ?? ''
      if (!v.parts.some((p) => p.part === part)) part = v.parts[0]?.part ?? ''
      hunks = path ? (await orca.plugin.request('change.file', { root, path })).hunks : []
    }
  } catch (e) {
    error = (e as Error).message || '알 수 없는 오류예요.'
  }
  draw(force)
}
async function act(a: Act, close = true): Promise<boolean> {
  if (busy) return false
  let ok = true
  drag = null
  busy = true
  error = ''
  draw(true)
  try {
    state = await orca.plugin.request('change.act', JSON.parse(JSON.stringify({ ...a, root })), { timeoutMs: 120_000 })
    if (close) form = ask = null
  } catch (e) {
    ok = false
    error = (e as Error).message || '알 수 없는 오류예요.'
  }
  busy = false
  await load(true)
  return ok
}
const go = (t: Tab) => {
  tab = t
  form = ask = null
  openedAt = Date.now()
  draw(true)
  orca.plugin.request('change.act', { root, do: 'tab', tab: t, at: openedAt }).catch(() => {}) // 못 적어도 보는 데는 지장이 없다
}
const pickFile = (p: string, id?: string) => {
  path = p
  hunks = null
  form = null
  filesOpen = false
  draw(true)
  void load(true).then(() => (id ? document.getElementById(id)?.scrollIntoView({ block: 'center' }) : document.querySelector('section')?.scrollTo(0, 0)))
}

const button = (label: string, onclick: () => void, cls = '', props = {}) => el('button', { class: cls, onclick, disabled: busy, type: 'button', ...props }, label)
const text = (label: string, key: 'a' | 'b', rows: number, max: number, placeholder = '') => {
  const id = `f-${key}`
  return [el('label', { for: id }, label), el('textarea', { id, rows, maxlength: max, placeholder, value: form![key], oninput: (e: Event) => (form![key] = (e.target as HTMLTextAreaElement).value) })]
}
const start = (f: Form) => {
  form = f
  draw(true)
  ;(document.getElementById('f-a') ?? document.querySelector<HTMLElement>('.form input,.form textarea'))?.focus()
}
const cancel = () => {
  form = ask = null
  draw(true)
}

function noteForm(n: Note) {
  return el('div', { class: `card ${n.missing ? 'miss' : 'note'}` }, n.missing && el('b', null, '이 코드는 이유가 없어요'),
    text('무엇을 바꿨나요', 'a', 2, 2000, '예: 올리기를 편집 권한이 있는 멤버로 제한해요'), text('왜 이렇게 했나요', 'b', 4, 5000, '다른 방법을 고르지 않은 이유도 좋아요'),
    el('div', { class: 'row', style: 'justify-content:flex-end;margin-top:8px' }, button('취소', cancel), button('저장', () => act({ do: 'edit', key: n.key, what: form!.a, why: form!.b }), 'main')))
}
function lineForm(n: Note, at: number) {
  return el('div', { class: 'card at' }, text(`${lineOf(n, at)}번째 줄 설명`, 'a', 2, 2000), el('span', { class: 'muted' }, '비우고 저장하면 삭제돼요.'),
    el('div', { class: 'row', style: 'justify-content:flex-end' }, button('취소', cancel), button('저장', () => act({ do: 'line', key: n.key, at, text: form!.a }), 'main')))
}
function commentForm(n: Note) {
  const f = form!
  const shared = view()!.status !== 'draft'
  return el('div', { class: 'card' }, text('댓글', 'a', 3, 10_000),
    el('div', { class: 'row', style: 'justify-content:flex-end;margin-top:8px' }, button('취소', cancel),
      button('초안으로 저장', () => f.a.trim() && act({ do: 'draft', id: f.draft, noteKey: n.key, body: f.a }), shared && !f.draft ? '' : 'main'),
      shared && !f.draft && button('바로 보내기', () => f.a.trim() && act({ do: 'comment', noteKey: n.key, body: f.a }), 'main')))
}
const commentCard = (c: Comment) =>
  el('div', { class: 'card' }, el('div', { class: 'row' }, el('b', null, who(c.by)), el('span', { class: 'muted' }, when(c.at)), c.resolved && el('span', { class: 'pill green' }, '해결됨'), el('span', { class: 'grow' }),
    button(c.resolved ? '다시 열기' : '해결로 표시', () => act({ do: 'resolve', id: c.id, resolved: !c.resolved }), 'text')), el('p', null, c.body))
const draftCard = (n: Note, d: Draft) =>
  form?.id === `draft:${d.id}` ? commentForm(n)
    : el('div', { class: 'card draft' }, el('div', { class: 'row' }, el('b', null, '나'), el('span', { class: 'pill amber' }, '초안'), el('span', { class: 'grow' }),
        button('수정', () => start({ id: `draft:${d.id}`, draft: d.id, a: d.body, b: '' }), 'text'), button('삭제', () => act({ do: 'draft', id: d.id, body: '' }), 'text')), el('p', null, d.body))

function noteBlock(n: Note) {
  const editing = form?.id === `note:${n.key}`
  const edit = () => start({ id: `note:${n.key}`, a: n.what, b: n.why ?? '' })
  return [
    editing ? noteForm(n)
      : n.missing ? el('div', { class: 'card miss row' }, el('span', null, '왜 바꿨는지 아직 없어요.'), el('span', { class: 'grow' }), button('설명 쓰기', edit, 'text'))
        : el('div', { class: 'card note', id: n.key },
            el('div', { class: 'row' }, el('span', { class: 'muted' }, `${n.start === n.end ? n.start : `${n.start}~${n.end}`}줄 · ${who(n.by)}`), n.pending && view()!.status !== 'draft' && el('span', { class: 'pill amber' }, '아직 나만 봄'), n.stale && el('span', { class: 'pill amber' }, '코드가 바뀜'), n.lost && el('span', { class: 'pill red' }, '코드가 없어짐'),
              el('span', { class: 'grow' }), n.previous && button('앞서 고친 글로 되돌리기', () => act({ do: 'revert', key: n.key }), 'text', { title: n.previous.what }), button('수정', edit, 'text')),
            el('p', null, el('b', null, n.what)), n.why && el('p', null, n.why), n.example && el('p', { class: 'muted' }, `예: ${n.example}`)),
    n.comments.map(commentCard),
    n.drafts.map((d) => draftCard(n, d)),
    form?.id === `comment:${n.key}` ? commentForm(n) : !editing && !n.lost && el('div', { class: 'under' }, button('댓글 쓰기', () => start({ id: `comment:${n.key}`, a: '', b: '' }), 'text'))
  ]
}

// 고칠 것: 나만 보고 에이전트에게 보내는 말
const NAMES: Record<string, string> = { claude: 'Claude', codex: 'Codex', gemini: 'Gemini', opencode: 'OpenCode', cursor: 'Cursor' }
const nameOf = (a: Agent) => NAMES[a.agent] ?? a.agent
const agents = () => (state?.kind === 'ok' ? state.agents : [])
/** 고르지 않으면 맨 앞. 질문이 떠 있는 에이전트에게는 보낼 수 없다 */
const picking = () => (ask?.kind === 'fixes' || ask?.kind === 'measure' ? ask : null)
const target = () => agents().find((a) => a.id === picking()?.to && !a.asks) ?? (picking()?.to === '' ? undefined : agents().find((a) => !a.asks))
const unsent = (v: View, onlyFile = false) => v.fixes.filter((f) => f.state === 'unsent' && (!onlyFile || f.path === path))
const sendFixes = (v: View, ids: string[]) => {
  const q = ask?.kind === 'fixes' ? ask : null
  void act({ do: 'fixSend', ids, to: target()?.id, message: q?.message })
}
/** 보냈는데 에이전트가 답 없이 멈췄거나 닫혔다 */
const quietSince = (to: string | undefined, sentAt: string) => {
  const a = agents().find((x) => x.id === to), at = +new Date(sentAt)
  return Date.now() - at > 60_000 && (!a || (a.state === 'done' && a.since > at))
}
const silent = (f: Fix) => f.state === 'sent' && quietSince(f.to, f.thread.at(-1)!.sentAt!)
const toWhom = () => {
  const a = target()
  return a ? `${nameOf(a)} 에게` : '새 Claude 열어서'
}
const range = (l: { start: number; end: number }) => (l.start === l.end ? `${l.start}줄` : `${l.start}~${l.end}줄`)

function fixForm(f?: Fix) {
  const q = form!
  const l = q.lines
  const again = f?.state === 'answered' || f?.state === 'resolved'
  // 설명이 붙은 줄 하나를 골랐으면 줄 설명도 쓸 수 있다
  const owner = l && l.from === l.to ? view()!.notes.find((n) => n.path === path && !n.lost && n.side === l.side && l.from >= n.start && l.from <= n.end) : undefined
  const at = owner ? l!.from - owner.start + 1 : 0
  return el('div', { class: again ? '' : 'card fix' },
    owner && el('div', { class: 'row' }, button('고칠 것', () => {}, 'on', { 'aria-pressed': 'true' }), button('줄 설명', () => start({ id: `line:${owner.key}:${at}`, a: owner.lineNotes?.find((x) => x.at === at)?.text ?? '', b: '' }), '', { 'aria-pressed': 'false' })),
    text(again ? '다시 요청할 말' : `${l ? range({ start: l.from, end: l.to }) : range(f!)}에서 고칠 것`, 'a', 3, 5000, again ? '' : '예: 이름이 같은 다른 저장소는 빼 주세요'),
    el('div', { class: 'row', style: 'margin-top:8px' }, l && el('span', { class: 'muted' }, '줄 번호를 끌면 여러 줄을 골라요'), el('span', { class: 'grow' }), button('취소', cancel),
      button('저장', () => form!.a.trim() && act({ do: 'fix', body: form!.a, ...(f ? { id: f.id } : { path, side: l!.side, start: l!.from, end: l!.to }) }), 'main')))
}
function fixCard(f: Fix) {
  if (form?.id === `fix:${f.id}` && f.state === 'unsent') return fixForm(f)
  const last = f.thread.at(-1)!
  if (f.state === 'resolved') return el('div', { class: 'card fix row', id: f.id }, el('b', null, '고칠 것'), el('span', { class: 'pill green' }, '해결됨'), el('span', { class: 'grow muted clip' }, f.thread[0].body), button('다시 열기', () => act({ do: 'fixDone', id: f.id, resolved: false }), 'text'))
  const quiet = silent(f)
  const edit = () => start({ id: `fix:${f.id}`, a: f.state === 'unsent' ? last.body : '', b: '' })
  return el('div', { class: 'card fix', id: f.id },
    el('div', { class: 'row' }, el('b', null, '고칠 것'), el('span', { class: 'muted' }, range(f)),
      f.state === 'unsent' ? el('span', { class: 'pill amber' }, '안 보냄') : f.state === 'sent' ? el('span', { class: `pill ${quiet ? 'amber' : 'muted'}` }, quiet ? '답 없음' : '보냄') : el('span', { class: `pill ${last.fixed ? 'green' : 'amber'}` }, last.fixed ? '고침' : '고치지 않음'),
      f.lost && el('span', { class: 'pill red' }, '코드가 없어짐'), el('span', { class: 'grow' }),
      f.state === 'unsent' && [button('수정', edit, 'text'), button('삭제', () => act({ do: 'fix', id: f.id, body: '' }), 'text')],
      quiet && button('다시 보내기', () => sendFixes(view()!, [f.id]), 'text'),
      f.state === 'answered' && [button('다시 요청', edit, 'text'), button('해결로 표시', () => act({ do: 'fixDone', id: f.id, resolved: true }), 'text')]),
    f.thread.map((t, i) => el('p', { class: i ? 'answer' : '' }, i > 0 && el('b', null, t.by === 'agent' ? '에이전트 ' : '나 '), t.body)),
    form?.id === `fix:${f.id}` && fixForm(f))
}
/** 고칠 것 보내기: 받을 에이전트는 미리 골라 두고, 바꾸고 싶을 때만 편다 */
function sendButtons(v: View) {
  const all = unsent(v)
  if (!all.length) return null
  const a = target()
  const open = ask?.kind === 'fixes'
  const list = open && (ask as { file: boolean }).file ? unsent(v, true) : all
  return el('span', { class: 'split' }, el('button', { type: 'button', class: 'main', disabled: busy || !list.length, title: a ? `${nameOf(a)} · ${a.title}` : '', onclick: () => sendFixes(v, list.map((f) => f.id)) }, el('span', { class: 'clip' }, a ? `${nameOf(a)}${a.title ? ` · ${a.title}` : ''}` : '새 Claude 열어서'), el('span', null, a ? `에게 ${list.length}개 보내기` : `${list.length}개 보내기`)),
    button('▾', () => ((ask = open ? null : { kind: 'fixes', file: false, message: '' }), draw(true)), 'main', { 'aria-label': '받을 에이전트와 보낼 것 고르기', 'aria-expanded': String(open) }))
}
const radio = (name: string, on: boolean, label: string, note: string, pick: () => void, off = false) => el('label', { class: 'pick' }, el('input', { type: 'radio', name, id: `r-${name}-${label}-${note}`, checked: on, disabled: off || busy, onchange: () => (pick(), draw(true)) }), el('span', null, label), el('span', { class: 'muted' }, note))
function receivers(q: { to?: string }) {
  const to = target()
  return el('fieldset', null, el('legend', null, '받을 에이전트'),
    agents().map((a) => radio('to', a === to, `${nameOf(a)}${a.title ? ` · ${a.title}` : ''}`, a.asks ? '터미널에서 먼저 답해 주세요' : [a.author && '이 코드를 썼어요', a.state === 'working' ? '작업 중. 하던 일을 마치면 읽어요' : '쉬는 중'].filter(Boolean).join(' · '), () => (q.to = a.id), a.asks)),
    radio('to', !to, '새 Claude 열기', '이 작업 공간에 새 터미널을 열어요', () => (q.to = '')))
}
function fixBar(v: View) {
  if (ask?.kind !== 'fixes') return null
  const q = ask
  const mine = unsent(v, true).length, all = unsent(v).length
  return el('div', { class: 'bar send' },
    receivers(q),
    el('fieldset', null, el('legend', null, '보낼 것'), radio('what', !q.file, `안 보낸 것 전부 ${all}개`, '', () => (q.file = false)), radio('what', q.file, `이 파일 것만 ${mine}개`, '', () => (q.file = true), !mine),
      el('label', { for: 'f-m' }, '함께 전할 말 (선택)'), el('textarea', { id: 'f-m', rows: 2, maxlength: 5000, placeholder: '예: 고친 뒤 테스트까지 돌려 주세요', value: q.message, oninput: (e: Event) => (q.message = (e.target as HTMLTextAreaElement).value) })))
}
/** 보낸 것이 어떻게 되고 있나 */
function sentBar(v: View) {
  const sent = v.fixes.filter((f) => f.state === 'sent')
  if (!sent.length) return null
  const a = agents().find((x) => x.id === sent.at(-1)!.to)
  const quiet = sent.filter(silent)
  return el('div', { class: 'bar row fixbar' }, el('b', null, a?.asks ? `${nameOf(a)} 가 답을 기다리고 있어요` : quiet.length ? `답 없이 멈춘 것이 ${quiet.length}개 있어요` : `${a ? nameOf(a) : '에이전트'} 에게 ${sent.length}개 보냈어요`), el('span', { class: 'muted' }, quiet.length ? '' : '끝나면 줄마다 답이 붙어요'), el('span', { class: 'grow' }),
    quiet.length > 0 && button('다시 보내기', () => sendFixes(v, quiet.map((f) => f.id)), 'text'), a && button('터미널 보기', () => act({ do: 'terminal', id: a.id }, false), 'text'))
}
// 줄 번호를 누르거나 끌어서 줄을 고른다
const paint = () => document.querySelectorAll<HTMLElement>('button.num').forEach((b) => b.parentElement!.classList.toggle('sel', !!drag && b.dataset.side === drag.side && +b.dataset.no! >= Math.min(drag.from, drag.to) && +b.dataset.no! <= Math.max(drag.from, drag.to)))
const pickLines = (l: Lines) => {
  drag = null
  const [from, to] = [Math.min(l.from, l.to), Math.max(l.from, l.to)]
  start({ id: 'fix', lines: { side: l.side, from, to }, a: '', b: '' })
}
addEventListener('pointerup', () => drag && pickLines(drag))
addEventListener('pointercancel', () => ((drag = null), paint()))

/** 여러 파일을 이어서 누르니 저장을 기다리지 않고 바로 바꾼다 */
const markSeen = (f: View['files'][number], seen: boolean) => {
  saving.set(f.path, seen ? 'yes' : undefined)
  draw(true)
  orca.plugin.request('change.act', { root, do: 'seen', path: f.path, sig: seen ? f.sig : null }).catch((e: Error) => void (error = e.message)).finally(() => (saving.delete(f.path), load()))
}
const seenBox = (f: View['files'][number], label?: string) => el('label', { class: 'seen', title: '다 봤으면 표시해 두세요' }, el('input', { type: 'checkbox', id: `${label ? 'h' : 's'}-${f.path}`, checked: f.seen === 'yes', 'aria-label': `${f.path} 확인함`, onchange: (e: Event) => markSeen(f, (e.target as HTMLInputElement).checked) }), label)

function code(v: View) {
  const f = v.files.find((x) => x.path === path)
  const notes = v.notes.filter((n) => n.path === path)
  const shown = new Set<string>()
  const fixes = v.fixes.filter((x) => x.path === path)
  const sel = form?.id === 'fix' ? form.lines : undefined
  const rows = (hunks ?? []).map((h, i) => [
    i > 0 && el('div', { class: 'gap' }),
    h.lines.map((l, j) => {
      const side = l.t === '-' ? 'old' : 'new'
      const no = side === 'old' ? l.o! : l.n!
      const here = notes.filter((n) => !n.lost && (n.side === side || (n.side === 'old' && l.t === ' ')) && (n.side === 'old' ? l.o! : no) >= n.start && (n.side === 'old' ? l.o! : no) <= n.end)
      const lines = here.flatMap((n) => (n.lineNotes ?? []).filter((x) => lineOf(n, x.at) === no).map((x) => ({ n, x })))
      const owner = here[0]
      const at = owner ? no - owner.start + 1 : 0
      const open = owner && form?.id === `line:${owner.key}:${at}`
      const fixed = fixes.filter((x) => !x.lost && x.side === side && x.end === no)
      fixed.forEach((x) => shown.add(x.id))
      const next = h.lines.slice(j + 1)
      // 설명은 그 범위의 마지막 줄 아래에. 조각 밖까지 이어지는 설명은 조각 끝에
      const ends = here.filter((n) => !shown.has(n.key) && !next.some((m) => (n.side === 'old' ? m.o : m.t !== '-' ? m.n : undefined)! <= n.end))
      ends.forEach((n) => shown.add(n.key))
      const num = el('button', { class: 'num', type: 'button', 'data-side': side, 'data-no': no, 'aria-label': `${no}번째 줄에 고칠 것 남기기`, title: '누르거나 끌어서 고칠 것 남기기',
        onpointerdown: (e: PointerEvent) => e.button === 0 && !busy && (e.preventDefault(), (drag = { side, from: no, to: no }), paint()),
        onpointerenter: () => drag?.side === side && ((drag.to = no), paint()),
        onclick: (e: MouseEvent) => e.detail === 0 && pickLines({ side, from: no, to: no }) }, String(no))
      return [
        el('div', { class: `line ${lines.length ? 'mark' : l.t === '+' ? 'add' : l.t === '-' ? 'del' : ''}${sel && sel.side === side && no >= sel.from && no <= sel.to ? ' sel' : ''}` }, l.t === '-' ? num : el('span', { class: 'num' }, l.t === ' ' ? String(l.o) : ''), l.t === '-' ? el('span', { class: 'num' }) : num, el('span', null, l.t === ' ' ? '' : l.t), el('span', null, l.s || ' ')),
        open ? lineForm(owner, at) : lines.map(({ n, x }) => el('div', { class: 'card at row' }, el('p', { class: 'grow' }, x.text), button('수정', () => start({ id: `line:${n.key}:${x.at}`, a: x.text, b: '' }), 'text'))),
        ends.map(noteBlock),
        fixed.map(fixCard),
        sel && sel.side === side && sel.to === no && fixForm()
      ]
    })
  ])
  const rest = notes.filter((n) => !shown.has(n.key))
  const lostFixes = hunks ? fixes.filter((x) => !shown.has(x.id)) : []
  return el('section', null, el('div', { class: 'path row' }, el('span', { class: 'mono grow' }, f?.previousPath ? `${f.previousPath} → ${path}` : path), f && seenBox(f, '확인함')),
    hunks === null ? el('p', { class: 'empty muted' }, '코드를 읽고 있어요') : rows,
    hunks && !hunks.length && el('p', { class: 'empty muted' }, f?.binary ? '글이 아닌 파일이라 코드가 없어요.' : f?.previousPath ? '이름만 바뀌었어요.' : '보여 줄 코드가 없어요.'),
    rest.length > 0 && [el('h3', { style: 'margin-left:16px' }, '지금 코드에서 자리를 못 찾은 설명'), rest.map((n) => [el('div', { class: 'card mono', style: 'white-space:pre-wrap;margin-bottom:0' }, n.text.slice(0, 600)), noteBlock(n)])],
    lostFixes.length > 0 && [el('h3', { style: 'margin-left:16px' }, '지금 바뀐 코드에 없는 줄에 남긴 고칠 것'), lostFixes.map((x) => [el('div', { class: 'card mono', style: 'white-space:pre-wrap;margin-bottom:0' }, x.text), fixCard(x)])])
}

function files(v: View) {
  // 설명에 적힌 파트로 묶는다. 없으면 「나머지」
  const paths = [...new Set([...v.files.map((f) => f.path), ...v.notes.map((n) => n.path), ...v.fixes.map((x) => x.path)])]
  const done = v.files.filter((f) => f.seen === 'yes').length
  const labels: Record<string, string> = { spec: '스펙', screen: '화면', api: 'API · 작업', domain: '도메인', data: '데이터', external: '외부 연동', deploy: '배포 · 운영', rules: '규칙 · 컨벤션' }
  const of = (p: string) => labels[v.notes.find((n) => n.path === p && n.area)?.area ?? ''] ?? '나머지'
  // 오른쪽 글자는 하나만: 지금 할 일이 먼저
  const label = (p: string): [string, string] => {
    const ns = v.notes.filter((n) => n.path === p), fs = v.fixes.filter((x) => x.path === p)
    const miss = ns.filter((n) => n.missing).length, answered = fs.filter((x) => x.state === 'answered').length, open = fs.filter((x) => x.state === 'unsent' || x.state === 'sent').length
    if (answered) return [`답 ${answered}`, 'green']
    if (open) return [`고칠 것 ${open}`, 'fixed']
    if (v.files.find((f) => f.path === p)?.seen === 'changed') return ['확인 뒤 바뀜', 'amber']
    return miss ? [`이유 없음 ${miss}`, 'red'] : [ns.length ? `설명 ${ns.length}` : '', 'muted']
  }
  return el('aside', { 'aria-label': '바뀐 파일', class: filesOpen ? 'open' : '' },
    el('div', { class: 'row head' }, el('b', { class: 'grow' }, `바뀐 파일 ${v.files.length}`), el('span', { class: 'muted' }, `${done}개 확인함`), button(filesOpen ? '접기' : '파일 고르기', () => ((filesOpen = !filesOpen), draw(true)), 'text narrow', { 'aria-expanded': String(filesOpen) })),
    el('progress', { max: v.files.length || 1, value: done, 'aria-label': '확인한 파일' }), [...Object.values(labels), '나머지'].flatMap((g) => {
    const mine = paths.filter((p) => of(p) === g)
    return mine.length ? [el('p', { class: 'muted' }, g === '나머지' && mine.length === paths.length ? '바뀐 파일' : g), ...mine.map((p) => {
      const f = v.files.find((x) => x.path === p)
      const [say, tone] = label(p)
      const cut = p.lastIndexOf('/')
      return el('div', { class: `file ${p === path ? 'here' : ''} ${f?.seen === 'yes' ? 'done' : ''}` }, f ? seenBox(f) : el('span', { class: 'seen' }),
        el('button', { type: 'button', title: p, 'aria-current': p === path, onclick: () => pickFile(p) }, el('span', { class: 'name' }, el('span', null, p.slice(cut + 1)), cut > 0 && el('span', { class: 'muted' }, p.slice(0, cut))), el('span', { class: tone }, say)))
    })] : []
  }))
}

const SEVERITY = { must: ['꼭', 'red'], should: ['권장', 'amber'], nice: ['참고', 'muted'] } as const
function parts(v: View) {
  const p = v.parts.find((x) => x.part === part)
  if (!p) return [el('section', { style: 'grid-column:1/-1' }, el('div', { class: 'empty' }, el('b', null, '아직 파트별 리뷰가 없어요'), el('p', { class: 'muted' }, '에이전트가 작업을 마치면 파트마다 요약과 확인할 것을 정리해요.')))]
  const go = (e: string) => {
    const m = /^(.+?):(\d+)/.exec(e)
    const f = m && v.files.find((x) => x.path === m[1] || x.path.endsWith(`/${m[1]}`))
    return f ? el('div', null, button(e, () => (go('code'), pickFile(f.path)), 'text mono')) : el('div', { class: 'mono muted' }, e)
  }
  return [
    el('aside', { 'aria-label': '파트' }, v.parts.map((x: Part) => el('button', { type: 'button', 'aria-current': x.part === part, onclick: () => ((part = x.part), (form = null), draw(true)) }, el('span', null, x.label), el('span', { class: 'muted' }, x.points.length ? `${x.points.filter((q) => q.checked).length}/${x.points.length}` : '')))),
    el('section', null, el('div', { class: 'parts' }, el('div', { class: 'row' }, el('h2', null, p.label), p.pending && el('span', { class: 'pill amber' }, '아직 나만 봄')), p.summary && el('p', { style: 'white-space:pre-wrap' }, p.summary),
      el('h3', null, '리뷰 포인트'), !p.points.length && el('p', { class: 'muted' }, '확인할 것이 없어요.'),
      p.points.map((q) => el('div', { class: 'point' }, el('input', { type: 'checkbox', id: `p-${q.key}`, checked: q.checked, disabled: busy, onchange: (e: Event) => act({ do: 'check', part: p.part, key: q.key, checked: (e.target as HTMLInputElement).checked }) }),
        el('div', { class: 'grow' }, el('label', { for: `p-${q.key}`, style: 'margin:0' }, q.severity && el('span', { class: `pill ${SEVERITY[q.severity][1]}`, style: 'margin-right:6px' }, SEVERITY[q.severity][0]), q.title || q.text), q.title && el('p', null, q.text), q.evidence?.map(go)),
        q.checked && el('span', { class: 'muted' }, [q.by && who(q.by), when(q.at)].filter(Boolean).join(' · ')))),
      form?.id === `point:${p.part}` ? [text('리뷰 포인트', 'a', 2, 2000, '예: 닫힌 PR 은 이어받지 않는지 확인해요'), el('div', { class: 'row', style: 'justify-content:flex-end;margin-top:8px' }, button('취소', cancel), button('추가', () => form!.a.trim() && act({ do: 'point', part: p.part, text: form!.a }), 'main'))] : el('p', null, button('리뷰 포인트 추가', () => start({ id: `point:${p.part}`, a: '', b: '' }), 'text'))))
  ]
}

async function share() {
  if (!connected()) {
    error = '오른쪽 사이드바의 Prober 에서 「팀에 공유」 를 눌러 먼저 연결해 주세요.'
    return draw(true)
  }
  busy = true
  draw(true)
  try {
    const { projects } = await orca.plugin.request('change.projects', { root })
    if (projects.length) ask = { kind: 'share', projects, pick: projects[0].projectId }
    else error = '이 저장소를 쓰는 Prober 프로젝트가 없어요. 콘솔에서 저장소를 먼저 연결해 주세요.'
  } catch (e) {
    error = (e as Error).message || '알 수 없는 오류예요.'
  }
  busy = false
  draw(true)
}
function askBar(v: View) {
  if (ask?.kind === 'fixes') return fixBar(v)
  if (ask?.kind === 'measure') return measureBar(v, ask)
  if (ask?.kind === 'share') {
    const q = ask
    return el('div', { class: 'bar row', role: 'group', 'aria-label': '팀에 공유' }, el('span', { class: 'grow' }, `설명 ${v.counts.notes}개와 바뀐 코드 조각을 프로젝트 멤버가 볼 수 있어요. 이유 없는 코드 ${v.counts.missing - v.counts.local}개도 「이유 없음」 으로 보여요.${v.counts.local ? ' git 에 추가하지 않은 파일은 설명을 쓴 것만 보내요.' : ''}`),
      q.projects.length > 1 ? el('span', { class: 'row' }, q.projects.map((p) => button(p.projectName, () => ((q.pick = p.projectId), draw(true)), '', { 'aria-pressed': p.projectId === q.pick, style: p.projectId === q.pick ? 'font-weight:700;border-color:currentColor' : '' }))) : el('b', null, q.projects[0].projectName),
      button('취소', cancel), button('공유', () => act({ do: 'share', project: q.projects.find((p) => p.projectId === q.pick)! }), 'main'))
  }
  return ask && el('div', { class: 'bar row' }, el('span', { class: 'grow' }, `에이전트가 새로 쓴 설명과 파트 정리 ${v.counts.pending}개를 팀이 볼 수 있게 올릴까요?`), button('취소', cancel), button('올리기', () => act({ do: 'publish' }), 'main'))
}

// 개요
const field = (label: string, key: string, rows = 1, placeholder = '', hint = '') => {
  const x = form!.x!
  const props = { id: `f-${key}`, placeholder, value: x[key] ?? '', oninput: (e: Event) => (x[key] = (e.target as HTMLInputElement).value) }
  return [el('label', { for: `f-${key}` }, label), rows > 1 ? el('textarea', { ...props, rows }) : el('input', { ...props, type: 'text' }), hint && el('span', { class: 'muted' }, hint)]
}
const formBox = (label: string, save: () => void, ...body: Parameters<typeof el>[2][]) => el('div', { class: 'form' }, body, el('div', { class: 'row end' }, button('취소', cancel), button(label, save, 'main')))
const fill = (id: string, x: Record<string, string> = {}) => start({ id, a: '', b: '', x })
const remove = (list: NonNullable<typeof gone>['list'], id: string, name: string) => void act({ do: 'drop', list, id }).then((ok) => ok && ((gone = { list, id, name: name.slice(0, 40) }), draw(true)))
const web = (url: string, label: string) => el('a', { href: url, title: url, onclick: (e: Event) => (e.preventDefault(), void orca.shell?.openExternal(url)) }, label)
/** 에이전트에게 맡긴 일이 어떻게 되고 있나 */
const waitingFor = (x: Asked, doing: string, stopped: string, again: () => void) => {
  const quiet = quietSince(x.to, x.at)
  return el('div', { class: 'row' }, el('span', { class: quiet ? 'amber' : 'live' }, quiet ? stopped : doing), quiet && button('다시 맡기기', again, 'text'), agents().some((a) => a.id === x.to) && button('터미널 보기', () => act({ do: 'terminal', id: x.to }, false), 'text'))
}
function overview(v: View) {
  const { about } = v
  const issue = about.issue
  const x = form?.x
  const summarize = () => void act({ do: 'delegate', what: 'issue', to: target()?.id })
  const connect = async () => {
    const ref = form!.x!.ref?.trim()
    if (ref && (await act({ do: 'about', issue: { ref } }))) summarize()
  }
  const issueForm = () => formBox('이슈 연결', () => void connect(), field('이슈 주소나 번호', 'ref', 1, '예: ABC-123 또는 이슈 주소', `${toWhom()} 읽고 요약해 달라고 해요. 이 플러그인은 이슈를 직접 읽지 않아요.`))
  const writeSummary = () => fill('summary', { summary: about.summary })
  const summaryForm = () => formBox('저장', () => act({ do: 'about', summary: x!.summary }), field('무엇을 왜 하나요', 'summary', 5, '지금 무엇이 문제이고 무엇을 하려는지'))
  const bare = !issue && !about.summary && !v.summary && !about.doing && !about.dont && !v.decisions.length && !v.questions.length && !v.links.length
  if (bare && (!form || form.id === 'issue')) {
    form ??= { id: 'issue', a: '', b: '', x: {} }
    return el('section', { class: 'full' }, el('div', { class: 'start' }, el('h2', null, '어떤 이슈를 하고 있나요?'), el('p', null, '브랜치 이름에서 이슈를 찾지 못했어요. 이슈를 연결하면 무엇을 왜 하는지 짧게 적어 둬요.'),
      el('div', { class: 'form' }, field('이슈 주소나 번호', 'ref', 1, '예: ABC-123 또는 이슈 주소'), el('div', { class: 'row', style: 'margin-top:10px' }, button('이슈 연결', () => void connect(), 'main'), button('직접 쓰기', writeSummary), button('링크부터 추가', () => fill('links:')))),
      el('p', { class: 'muted' }, `연결하면 ${toWhom()} 읽고 요약해 달라고 해요. 여기 적은 것은 이 컴퓨터에만 있어요.`)))
  }
  const box = (title: string, add: Node | false, ...body: Parameters<typeof el>[2][]) => el('div', { class: 'box' }, el('div', { class: 'row' }, el('h3', { class: 'grow' }, title), add), body)
  const lines = (s: string) => s.split('\n').filter((l) => l.trim()).map((l) => el('li', null, l.replace(/^\s*[-*]\s+/, '')))
  const saveItem = (list: 'decisions' | 'questions' | 'links', id?: string) => act({ do: 'item', list, id, ...x })
  const tools = (list: 'decisions' | 'questions' | 'links', q: { id: string }, name: string, edit: () => void) => el('span', { class: 'tools' }, button('수정', edit, 'text'), button('삭제', () => remove(list, q.id, name), 'text'))
  const decisionForm = (id?: string) => formBox('저장', () => saveItem('decisions', id), field('무엇으로 정했나요', 'text'), field('왜 그렇게 정했나요', 'why', 2))
  const questionForm = (id?: string) => formBox('저장', () => saveItem('questions', id), field('무엇을 확인해야 하나요', 'text', 2), id && field('답', 'answer', 3, '', '저장하면 에이전트가 다음에 이 브랜치를 볼 때 같이 읽어요.'))
  const linkForm = (id?: string) => formBox('저장', () => saveItem('links', id), field('주소', 'url', 1, 'https://'), field('제목 (선택)', 'title'), field('메모 (선택)', 'note', 1, '예: 인덱스를 고른 근거'))
  return el('section', { class: 'full' }, el('div', { class: 'about' },
    el('div', null,
      el('div', { class: 'box first' },
        form?.id === 'issue' ? issueForm()
          : el('div', { class: 'row' }, issue ? [issue.url ? web(issue.url, issue.title || issue.ref) : el('b', null, issue.title ? `${issue.ref} · ${issue.title}` : issue.ref), issue.found && el('span', { class: 'muted' }, '브랜치 이름에서 찾았어요')] : el('span', { class: 'muted' }, '연결한 이슈가 없어요'), el('span', { class: 'grow' }),
            button(issue ? '이슈 변경' : '이슈 연결', () => fill('issue'), 'text'), issue && !issue.found && button('연결 해제', () => act({ do: 'about', issue: null }), 'text')),
        v.asked.issue ? waitingFor(v.asked.issue, '이슈를 읽고 있어요', '개요를 채우지 않고 멈췄어요', summarize)
          : issue && !about.summary && form?.id !== 'summary' && el('div', { class: 'row' }, button(`${toWhom()} 요약 맡기기`, summarize), button('직접 쓰기', writeSummary, 'text')),
        form?.id === 'summary' ? summaryForm() : about.summary ? el('div', { class: 'row top' }, el('p', { class: 'grow lead' }, about.summary), button('요약 수정', writeSummary, 'text')) : !issue && button('요약 쓰기', writeSummary, 'text')),
      v.summary && box('바꾼 것', false, el('p', { class: 'lead' }, v.summary)),
      box('할 것과 안 할 것', form?.id !== 'scope' && button('수정', () => fill('scope', { doing: about.doing, dont: about.dont }), 'text'),
        form?.id === 'scope' ? formBox('저장', () => act({ do: 'about', doing: x!.doing, dont: x!.dont }), field('할 것', 'doing', 3, '한 줄에 하나씩'), field('안 할 것', 'dont', 3, '한 줄에 하나씩'))
          : about.doing || about.dont ? el('div', { class: 'two' }, el('div', null, el('b', null, '할 것'), el('ul', null, lines(about.doing))), el('div', null, el('b', null, '안 할 것'), el('ul', null, lines(about.dont))))
            : el('p', { class: 'muted' }, '적어 두면 에이전트에게 맡길 때 같이 전해요.')),
      box('결정', button('결정 추가', () => fill('decisions:'), 'text'), form?.id === 'decisions:' && decisionForm(), !v.decisions.length && form?.id !== 'decisions:' && el('p', { class: 'muted' }, '아직 없어요.'),
        v.decisions.map((d) => form?.id === `decisions:${d.id}` ? decisionForm(d.id) : el('div', { class: 'item' }, el('div', { class: 'grow' }, el('p', null, d.text), el('p', { class: 'muted' }, [d.why, `${who(d.by)} · ${when(d.at)}`].filter(Boolean).join(' · '))), tools('decisions', d, d.text, () => fill(`decisions:${d.id}`, { text: d.text, why: d.why }))))),
      box('확인할 것', button('질문 추가', () => fill('questions:'), 'text'), form?.id === 'questions:' && questionForm(), !v.questions.length && form?.id !== 'questions:' && el('p', { class: 'muted' }, '아직 없어요. 에이전트가 물어볼 것이 생겨도 여기에 남겨요.'),
        [...v.questions].sort((a, b) => Number(!!a.answer) - Number(!!b.answer)).map((q) => form?.id === `questions:${q.id}` ? questionForm(q.id) : el('div', { class: 'item' }, el('div', { class: 'grow' }, el('p', null, q.text), q.answer ? el('p', null, el('b', null, '답 '), q.answer) : el('p', { class: 'muted' }, `${who(q.by)} · ${when(q.at)}`)),
          q.answer ? !v.decisions.some((d) => d.text === q.answer) && button('결정으로 추가', () => act({ do: 'item', list: 'decisions', text: q.answer.slice(0, 500), why: q.text.slice(0, 2000) }), 'text') : button('답하기', () => fill(`questions:${q.id}`, { text: q.text, answer: '' })),
          tools('questions', q, q.text, () => fill(`questions:${q.id}`, { text: q.text, answer: q.answer })))))),
    el('div', null, box('관련 링크', button('링크 추가', () => fill('links:'), 'text'), form?.id === 'links:' && linkForm(), !v.links.length && form?.id !== 'links:' && el('p', { class: 'muted' }, '같이 볼 아티팩트, 문서, 이슈를 모아 두세요.'),
      v.links.map((l) => form?.id === `links:${l.id}` ? linkForm(l.id) : el('div', { class: 'item' }, el('div', { class: 'grow' }, el('p', null, web(l.url, l.title || l.url)), el('p', { class: 'muted' }, [new URL(l.url).hostname, l.note].filter(Boolean).join(' · '))), tools('links', l, l.title || l.url, () => fill(`links:${l.id}`, { url: l.url, title: l.title, note: l.note }))))),
      el('p', { class: 'muted' }, '개요는 이 컴퓨터에만 있어요. 팀에 공유해도 보내지 않아요.'))))
}

// 지표
const say = ([t, tone]: [string, Tone]) => t && el('span', { class: `say ${tone}` }, t)
const dueNow = (v: View) => v.metrics.filter((m) => m.due && !m.ask)
const openMeasure = (v: View, ids = dueNow(v).map((m) => m.id)) => ((ask = { kind: 'measure', ids: new Set(ids) }), draw(true))
const newMetric = (kind: 'number' | 'ai' = 'number'): NonNullable<Form['m']> => ({
  kind, name: '', how: '', ask: kind === 'ai', set: '', find: '', measure: true,
  scores: kind === 'ai' ? [{ name: '놓침', unit: '건', better: 'low', target: '' }, { name: '잘못 잡음', unit: '건', better: 'low', target: '' }] : [{ name: '', unit: '', better: 'low', target: '' }]
})
const editMetric = (m: NonNullable<Form['m']>) => start({ id: 'metric', a: '', b: '', m })
function measureButtons(v: View) {
  const picked = ask?.kind === 'measure' ? [...ask.ids] : null
  const ids = picked ?? dueNow(v).map((m) => m.id)
  const paid = v.metrics.some((m) => m.ask && !m.asked)
  return [form?.id !== 'metric' && v.metrics.length > 0 && button('지표 추가', () => editMetric(newMetric())),
    v.metrics.length > 0 && form?.id !== 'metric' && (ids.length || picked
      ? el('span', { class: 'split' }, el('button', { type: 'button', class: 'main', disabled: busy || !ids.length, onclick: () => act({ do: 'measure', ids, to: target()?.id }) }, `${toWhom()} ${ids.length}개 재 달라고 하기`), button('▾', () => (picked ? cancel() : openMeasure(v)), 'main', { 'aria-label': '잴 것과 받을 에이전트 고르기', 'aria-expanded': String(!!picked) }))
      : button('잴 것 고르기', () => openMeasure(v), paid ? 'main' : ''))]
}
function measureBar(v: View, q: { to?: string; ids: Set<string> }) {
  return el('div', { class: 'bar send' }, el('fieldset', null, el('legend', null, '잴 것'), v.metrics.map((m) => el('label', { class: 'pick top' }, el('input', { type: 'checkbox', id: `m-${m.id}`, checked: q.ids.has(m.id), disabled: busy || !!m.asked, onchange: (e: Event) => ((e.target as HTMLInputElement).checked ? q.ids.add(m.id) : q.ids.delete(m.id), draw(true)) }),
    el('span', { class: 'grow' }, el('b', null, m.name), ' ', el('span', { class: 'muted' }, m.asked ? '재는 중' : m.due ?? '방금 잼'), el('br'), m.how.slice(0, 300), m.ask && el('span', { class: 'amber', style: 'display:block' }, '돈이 들거나 운영 서버를 불러요. 잴 때마다 직접 골라야 해요.'))))), receivers(q))
}
/** 조사: 받침이 있으면 앞, 없으면 뒤 */
const josa = (w: string, a: string, b: string) => w + ((w.charCodeAt(w.length - 1) - 0xac00) % 28 > 0 ? a : b)
const meaning = (name: string, find?: string) => {
  const f = find?.trim()
  return name === '놓침' ? (f ? `${f}인데 아니라고 한 것` : '찾아야 하는데 못 찾은 것') : name === '잘못 잡음' ? (f ? `${josa(f, '이', '가')} 아닌데 맞다고 한 것` : '아닌데 맞다고 한 것') : ''
}
function metricForm(v: View) {
  const m = form!.m!
  const bind = (o: object, key: string, label: string, props: Record<string, unknown> = {}, rows = 1) => {
    const p = { id: `g-${key}`, 'aria-label': label, value: String((o as Record<string, unknown>)[key] ?? ''), oninput: (e: Event) => ((o as Record<string, unknown>)[key] = (e.target as HTMLInputElement).value), ...props }
    return rows > 1 ? el('textarea', { ...p, rows }) : el('input', { ...p, type: 'text' })
  }
  const lab = (key: string, label: string, input: Node, hint = '') => el('div', { class: 'grow' }, el('label', { for: `g-${key}` }, label), input, hint && el('span', { class: 'muted' }, hint))
  const better = (s: MetricInput['scores'][number], i: number) => el('span', { class: 'split seg', role: 'group', 'aria-label': '어느 쪽이 좋은가요' }, (['low', 'high'] as const).map((b) => button(b === 'low' ? '낮을수록 좋아요' : '높을수록 좋아요', () => ((s.better = b), draw(true)), s.better === b ? 'picked' : '', { 'aria-pressed': String(s.better === b), id: `b-${i}-${b}` })))
  const check = (key: 'ask' | 'measure', label: string, hint: string, off = false) => el('label', { class: 'pick top' }, el('input', { type: 'checkbox', id: `g-${key}`, checked: m[key] && !off, disabled: off, onchange: (e: Event) => ((m[key] = (e.target as HTMLInputElement).checked), draw(true)) }), el('span', { class: 'grow' }, label, el('span', { class: 'muted', style: 'display:block' }, hint)))
  const measure = m.measure && !m.ask
  const save = () => act({ do: 'metric', ...m, name: m.name, scores: m.scores.map((s) => ({ ...s, name: m.kind === 'ai' ? s.name : m.name, means: s.means || meaning(s.name, m.find), target: s.target === '' ? null : s.target })), measure, to: target()?.id })
  const s0 = m.scores[0]
  return el('div', { class: 'form metric' }, el('h2', null, m.id ? '지표 수정' : '지표 추가'),
    !m.id && el('div', { class: 'row kinds', role: 'group', 'aria-label': '지표 종류' }, (['number', 'ai'] as const).map((k) => el('button', { type: 'button', class: m.kind === k ? 'picked' : '', 'aria-pressed': String(m.kind === k), onclick: () => ((form!.m = { ...newMetric(k), name: m.name }), draw(true)) }, el('b', null, k === 'number' ? '숫자 하나' : 'AI 정확도'), el('span', { class: 'muted' }, k === 'number' ? '응답 시간, 조회 수, 파일 크기' : '정답이 있는 케이스로 채점해요')))),
    lab('name', '무엇을 재나요', bind(m, 'name', '무엇을 재나요', { placeholder: m.kind === 'ai' ? '예: 스팸 판정' : '예: PR 목록 응답 시간', maxlength: 100 })),
    m.kind === 'number' ? el('div', { class: 'row fields' }, lab('target', '목표 (선택)', bind(s0, 'target', '목표', { placeholder: '300', inputmode: 'decimal' })), lab('unit', '단위', bind(s0, 'unit', '단위', { placeholder: 'ms', maxlength: 20 })), better(s0, 0))
      : [el('div', { class: 'row fields' }, lab('find', 'AI 가 찾아야 하는 것', bind(m, 'find', 'AI 가 찾아야 하는 것', {
        placeholder: '예: 스팸', maxlength: 60,
        // 다시 그리면 옆 칸으로 옮긴 커서와 글이 날아간다
        oninput: (e: Event) => {
          m.find = (e.target as HTMLInputElement).value
          m.scores.forEach((s, i) => document.getElementById(`s-${i}-means`)?.setAttribute('placeholder', meaning(s.name, m.find) || '무엇을 센 것인지'))
        }
      })), lab('set', '정답 묶음', bind(m, 'set', '정답 묶음', { placeholder: '파일 경로나 주소', maxlength: 500 }))),
        el('span', { class: 'muted' }, '정답 묶음은 사람이 정답을 적어 둔 케이스 모음이에요. AI 의 답을 이것과 맞춰 봐요.'),
        el('label', null, '점수마다 목표'),
        m.scores.map((s, i) => el('div', { class: 'score' }, el('div', { class: 'row' }, bind(s, 'name', '점수 이름', { id: `s-${i}-name`, maxlength: 60, class: 'short' }), bind(s, 'target', '목표', { id: `s-${i}-target`, placeholder: '목표', inputmode: 'decimal', class: 'tiny' }), bind(s, 'unit', '단위', { id: `s-${i}-unit`, placeholder: '건 · %', class: 'tiny' }), better(s, i), m.scores.length > 1 && button('빼기', () => (m.scores.splice(i, 1), draw(true)), 'text')),
          bind(s, 'means', '무엇을 센 것인지', { id: `s-${i}-means`, placeholder: meaning(s.name, m.find) || '무엇을 센 것인지', maxlength: 200 }))),
        m.scores.length < 6 && button('점수 추가', () => (m.scores.push({ name: '', unit: '건', better: 'low', target: '' }), draw(true)), 'text')],
    lab('how', '어떻게 재나요', bind(m, 'how', '어떻게 재나요', { placeholder: m.kind === 'ai' ? '예: 정답 묶음을 한 번 돌리고, 답이 갈리는 케이스만 두 번 더 돌려요' : '예: 로컬 서버에 PR 500건을 넣고 목록을 20번 불러 가운데 값을 적어요', maxlength: 3000 }, 3), m.id ? '방법을 바꾸면 앞의 값과 견줄 수 없어서 다시 재야 해요.' : '매번 같은 방법으로 재야 견줄 수 있어요. 에이전트가 이 글을 그대로 따라요.'),
    check('ask', '돈이 들거나 운영 서버 · 외부 API 를 불러요', '켜면 저장해도 바로 재지 않고, 잴 때마다 직접 골라요.'),
    check('measure', '저장하고 바로 재 달라고 하기', m.kind === 'number' ? `${toWhom()} 맡겨요. 고치기 전 값은 ${v.base} 의 코드를 따로 받아서 재요.` : `${toWhom()} 맡겨요.`, m.ask),
    el('div', { class: 'row end' }, button('취소', cancel), button(measure ? '저장하고 재기' : '저장', () => void save(), 'main')))
}
/** 견줄 수 있는 값만 이어 그린다 */
function chart(m: Metric) {
  const s = m.scores[0]
  const cut = m.runs.findIndex((r) => r.cut)
  const runs = (cut < 0 ? m.runs : m.runs.slice(0, cut)).slice(0, 10).reverse()
  if (runs.length < 2) return null
  const ys = runs.map((r) => r.values[s.key]?.value ?? 0)
  const all = s.target === null ? ys : [...ys, s.target]
  const lo = Math.min(...all), hi = Math.max(...all)
  const y = (v: number) => 104 - ((v - lo) / (hi - lo || 1)) * 74, x = (i: number) => 36 + (i * 300) / (runs.length - 1)
  return svg('svg', { viewBox: '0 0 372 130', width: 372, role: 'img', 'aria-label': `${m.name}: ${ys.join(', ')}${s.unit}` },
    s.target !== null && [svg('line', { x1: 10, x2: 362, y1: y(s.target), y2: y(s.target), class: 'aim' }), svg('text', { x: 362, y: y(s.target) + 14, 'text-anchor': 'end' }, `목표 ${amount(s, { value: s.target })}`)],
    svg('polyline', { points: ys.map((v, i) => `${x(i)},${y(v)}`).join(' ') }), ys.map((v, i) => [svg('circle', { cx: x(i), cy: y(v), r: 4 }), svg('text', { x: x(i), y: y(v) - 9, 'text-anchor': 'middle', class: 'num' }, v.toLocaleString('ko-KR'))]))
}
const place = (label: string, at: string) => at && (/^https?:/i.test(at) ? web(at, label) : el('span', { class: 'mono muted', title: at }, `${label} ${at.split('/').at(-1)}`))
function runTable(m: Metric) {
  const ai = m.kind === 'ai'
  const cols = ai ? ['버전', '모델', ...m.scores.map((s) => s.name), '채점', '바꾼 것', ''] : ['잰 때', '값', '달라진 것', '잰 곳']
  const row = (r: Run) => ai
    ? [el('b', null, r.version || clock(r.at)), r.model, ...m.scores.map((s) => amount(s, r.values[s.key] ?? null)), `${r.graded} / ${r.total}`, r.note, el('span', { class: 'row' }, place('프롬프트', r.prompt), place('결과', r.result))]
    : [clock(r.at), el('b', null, amount(m.scores[0], r.values[m.scores[0].key] ?? null)), [r.side === 'base' ? '고치기 전 코드. ' : '', r.note], r.env]
  return el('div', { class: 'scroll' }, el('table', null, el('thead', null, el('tr', null, cols.map((c) => el('th', null, c)))), el('tbody', null, m.runs.map((r) => [r.cut && el('tr', { class: 'cut' }, el('td', { colspan: cols.length }, ai ? '여기부터는 재는 방법이나 정답 묶음, 채점한 수가 달라요. 위의 값과 견주지 마세요.' : '여기부터는 재는 방법이나 잰 곳이 달라요. 위의 값과 견주지 마세요.')), el('tr', null, row(r).map((c) => el('td', null, c)))]))))
}
function wrongList(m: Metric) {
  const last = m.runs[0]
  if (m.kind !== 'ai' || !last) return null
  if (!last.wrong) return m.scores.some((s) => s.better === 'low' && s.now?.value) && el('p', { class: 'muted' }, '마지막에 틀린 케이스는 적혀 있지 않아요.')
  return el('div', null, el('b', null, `${last.version || '마지막'} 에서 틀린 케이스 ${last.wrong.length}`), m.scores.map((s) => {
    const mine = last.wrong!.filter((w) => w.score === s.key)
    return mine.length > 0 && el('details', { open: mine.length <= 5 }, el('summary', null, `${s.name} ${mine.length}`), mine.map((w) => el('div', { class: 'item' }, el('div', { class: 'grow' }, el('p', null, el('b', null, w.case), (w.expected || w.got) && ` 정답 ${w.expected || '없음'}, AI 의 답 ${w.got || '없음'}`), w.why && el('p', { class: 'muted' }, w.why)), w.link && place('열기', w.link))))
  }))
}
const summaryOf = (m: Metric) => m.scores.map((s) => `${m.kind === 'ai' ? `${m.name} ${s.name}` : m.name} ${s.base ? `${amount(s, s.base)} → ` : ''}${amount(s, s.now)}${s.target === null ? '' : ` (목표 ${goal(s)})`}`).join('\n')
async function copy(m: Metric) {
  try {
    await navigator.clipboard.writeText(summaryOf(m))
    copied = m.id
  } catch {
    copied = `!${m.id}` // 복사를 막은 화면이면 글을 보여 주고 직접 고르게 한다
  }
  draw(true)
}
function metricRow(v: View, m: Metric) {
  const open = wide.has(m.id)
  const top = metricSay(m)
  const quiet = m.asked && quietSince(m.asked.to, m.asked.at)
  const old = !!top && !m.asked
  const s0 = m.scores[0]
  const cells = (s: Metric['scores'][number], tell: Node | '' | null) => [el('span', { class: 'muted v' }, el('i', null, '처음 '), s.base ? amount(s, s.base) : m.asked?.sides.includes('base') ? '재는 중' : m.baseMissing === 'redo' ? '다시 재야 해요' : '없음'), el('span', { class: `v ${old || !s.now ? 'muted' : 'strong'}` }, s.now ? amount(s, s.now) : '아직 없음'), el('span', { class: 'v' }, el('i', null, '목표 '), goal(s)), el('span', { class: 'tell' }, tell)]
  const headline = quiet ? say(['재지 않고 멈췄어요', 'amber']) : top ? say(top) : null
  const again = () => (m.ask ? openMeasure(v, [m.id]) : act({ do: 'measure', ids: [m.id], to: target()?.id }))
  return el('div', { class: `metricrow ${open ? 'open' : ''}` },
    el('button', { type: 'button', class: 'mrow', id: `w-${m.id}`, 'aria-expanded': String(open), onclick: () => (open ? wide.delete(m.id) : wide.add(m.id), draw(true)) }, el('b', { class: 'n' }, `${open ? '▾' : '▸'} ${m.name}`), m.kind === 'number' ? cells(s0, headline ?? (say(scoreSay(s0)) || null)) : el('span', { class: 'tell wide' }, headline)),
    m.kind === 'ai' && m.scores.map((s) => el('div', { class: 'mrow sub' }, el('span', { class: 'n' }, s.name, s.means && el('span', { class: 'muted', style: 'display:block' }, s.means)), cells(s, old && !m.stale ? null : say(scoreSay(s)) || null))),
    (m.failed || quiet) && el('div', { class: 'why row' }, el('span', { class: 'grow' }, quiet ? '에이전트가 값을 적지 않고 멈췄어요. 터미널을 확인해 보세요.' : `${m.failed!.text} 앞의 값은 그대로 뒀어요.`), button('다시 재기', again, 'text')),
    open && el('div', { class: 'detail' }, el('div', { class: 'chart' }, m.kind === 'number' && chart(m), m.runs.length ? runTable(m) : el('p', { class: 'muted' }, '아직 잰 값이 없어요.')), wrongList(m),
      el('p', null, el('b', null, '재는 방법 '), m.how), m.set && el('p', null, el('b', null, '정답 묶음 '), m.set),
      el('div', { class: 'row' }, m.asked && agents().some((a) => a.id === m.asked!.to) && button('터미널 보기', () => act({ do: 'terminal', id: m.asked!.to }, false), 'text'), !m.asked && button('다시 재기', again, 'text'), m.measuredAt && button(copied === m.id ? '복사했어요' : '요약 복사', () => void copy(m), 'text'), el('span', { class: 'grow' }),
        button('지표 수정', () => editMetric({ id: m.id, kind: m.kind, name: m.name, how: m.how, ask: m.ask, set: m.set, find: m.find, measure: false, scores: m.scores.map(({ key, name, means, unit, better, target }) => ({ key, name, means, unit, better, target: target ?? '' })) }), 'text'), button('지표 삭제', () => remove('metrics', m.id, m.name), 'text')),
      copied === `!${m.id}` && el('textarea', { rows: 3, readonly: true, 'aria-label': '요약', value: summaryOf(m) })))
}
function metrics(v: View) {
  if (form?.id === 'metric') return el('section', { class: 'full' }, metricForm(v))
  const suggest = () => void act({ do: 'delegate', what: 'metrics', to: target()?.id })
  const suggesting = v.asked.metrics ? waitingFor(v.asked.metrics, '잴 만한 것을 고르고 있어요', '추천하지 않고 멈췄어요', suggest) : null
  const ideas = v.ideas.length > 0 && el('div', { class: 'list' }, el('div', { class: 'why' }, el('b', null, `에이전트가 추천한 지표 ${v.ideas.length}`), el('span', { class: 'muted', style: 'display:block' }, '내용을 보고 저장해야 지표가 돼요.')), v.ideas.map((x) => el('div', { class: 'item' }, el('div', { class: 'grow' }, el('p', null, el('b', null, x.name)), el('p', { class: 'muted' }, x.why || x.how)),
    button('보고 저장하기', () => editMetric({ kind: x.kind, name: x.name, how: x.how, ask: x.ask, set: x.set, find: x.find, scores: x.scores.map((s) => ({ ...s, target: s.target ?? '' })), idea: x.id, measure: true })), button('빼기', () => act({ do: 'drop', list: 'ideas', id: x.id }), 'text'))))
  if (!v.metrics.length) return el('section', { class: 'full' }, el('div', { class: 'metrics' }, ideas), el('div', { class: 'empty' }, el('h2', null, '이 브랜치에서 숫자로 확인할 것이 있나요?'), el('p', null, '응답 시간이나 AI 정확도처럼 재고 싶은 것과 목표를 정해 두면, 에이전트가 재서 여기에 적어요.'),
    v.asked.noIdeas && !v.ideas.length && el('p', { class: 'amber' }, '이 변경에서는 숫자로 잴 만한 것을 찾지 못했어요.'),
    el('div', { class: 'row', style: 'justify-content:center' }, button('지표 추가', () => editMetric(newMetric()), 'main'), suggesting ?? button(`${toWhom()} 추천받기`, suggest)), el('p', { class: 'muted' }, '잰 값은 이 컴퓨터에만 있어요.')))
  return el('section', { class: 'full' }, el('div', { class: 'metrics' }, ideas, el('div', { class: 'list' }, el('div', { class: 'mrow cap', 'aria-hidden': 'true' }, el('span', { class: 'n' }, '지표'), el('span', { class: 'v' }, '처음'), el('span', { class: 'v' }, '지금'), el('span', { class: 'v' }, '목표'), el('span', { class: 'tell' }, '상태')), v.metrics.map((m) => metricRow(v, m))),
    el('div', { class: 'row' }, suggesting ?? button('지표 더 추천받기', suggest, 'text'), el('span', { class: 'grow' }), el('span', { class: 'muted' }, '잰 값은 이 컴퓨터에만 있어요. 팀에 공유해도 보내지 않아요.'))))
}

function draw(force = false) {
  // 읽는 중에 5초마다 다시 그리면 자리를 잃는다: 달라졌을 때만
  if (drag) return // 줄을 끄는 중
  const now = JSON.stringify([state?.kind === 'ok' ? { ...state, view: { ...state.view, syncedAt: 0 } } : state, hunks, error])
  if (!force && now === drawn) return
  drawn = now
  const focus = document.activeElement as HTMLTextAreaElement | null
  const caret = focus?.id ? { id: focus.id, at: focus.selectionStart } : null
  const top = ['aside', 'section'].map((s) => document.querySelector(s)?.scrollTop ?? 0)
  app.replaceChildren(...page())
  document.querySelector('main')?.style.setProperty('--side', `${sideWidth}px`)
  for (const [i, s] of ['aside', 'section'].entries()) document.querySelector(s)?.scrollTo(0, top[i])
  const again = caret && (document.getElementById(caret.id) as HTMLTextAreaElement | null)
  if (again) again.focus({ preventScroll: true }), caret.at != null && again.setSelectionRange(caret.at, caret.at)
}
let nextFix = ''
/** 목록과 코드 사이 경계. 끌거나 화살표로 폭을 바꾼다 */
function grip() {
  const set = (w: number) => ((sideWidth = Math.min(Math.max(w, 180), innerWidth * 0.6)), document.querySelector('main')!.style.setProperty('--side', `${sideWidth}px`))
  return el('div', { class: 'grip', id: 'grip', role: 'separator', tabindex: '0', 'aria-orientation': 'vertical', 'aria-label': '파일 목록 폭', title: '끌어서 폭 바꾸기',
    onpointerdown: (e: PointerEvent) => (e.preventDefault(), (e.target as HTMLElement).setPointerCapture(e.pointerId)),
    onpointermove: (e: PointerEvent) => (e.target as HTMLElement).hasPointerCapture(e.pointerId) && set(e.clientX),
    onkeydown: (e: KeyboardEvent) => (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && set(sideWidth + (e.key === 'ArrowLeft' ? -20 : 20)) })
}
function page(): HTMLElement[] {
  if (!state) return [el('div', { class: 'empty' }, error ? [el('p', { class: 'red', role: 'alert' }, error), button('다시 불러오기', () => ((error = ''), void load(true)))] : '바뀐 코드를 읽고 있어요')]
  if (state.kind === 'none') return [el('div', { class: 'empty' }, state.reason)]
  const v = view()!
  const console_ = state.console
  const status = v.status === 'draft' ? ['초안', 'amber'] : v.status === 'shared' ? ['팀에 공유됨', 'green'] : [`PR #${v.number}`, 'green']
  const waiting = unsent(v).length
  const answers = v.fixes.filter((f) => f.state === 'answered')
  // 채운 버튼은 하나만: 에이전트에게 보낼 것 → 볼 답 → 팀에게 보낼 것
  const main = waiting || answers.length || tab === 'metric' ? '' : 'main'
  const next = () => {
    const i = answers.findIndex((f) => f.id === nextFix)
    const f = answers[(i + 1) % answers.length]
    nextFix = f.id
    go('code')
    pickFile(f.path, f.id)
  }
  const top = el('header', null, el('h1', null, v.title), el('span', { class: `pill ${status[1]}` }, status[0]), el('span', { class: 'mono muted' }, `${v.branch} → ${v.base}`), el('span', { class: 'grow' }),
    v.server && button('Prober 에서 열기', () => void orca.shell?.openExternal(console_ + v.server!.path)),
    v.server && v.counts.pending > 0 && button(`새 설명 ${v.counts.pending}개 올리기`, () => ((ask = { kind: 'publish' }), draw(true))),
    v.server && v.drafts.length > 0 && button(`초안 댓글 ${v.drafts.length}개 보내기`, () => act({ do: 'send' }), main),
    !v.server && v.branch !== v.base && v.files.length > 0 && button('팀에 공유', () => void share(), main),
    answers.length > 0 && button(`답 ${answers.length}개 보기`, next, waiting || tab === 'metric' ? '' : 'main'),
    tab === 'metric' ? measureButtons(v) : sendButtons(v))
  const problem = error || (state.error ? `${state.error} 쓴 글은 이 컴퓨터에 남아 있어요.` : '')
  const bars = el('div', null, askBar(v), tab !== 'metric' && sentBar(v), gone && el('div', { class: 'bar row', role: 'status' }, el('span', { class: 'grow' }, `삭제했어요: ${gone.name}`), button('되돌리기', () => void act({ do: 'drop', list: gone!.list, id: gone!.id, undo: true }, false).then(() => ((gone = null), draw(true))), 'text'), button('닫기', () => ((gone = null), draw(true)), 'text')), problem && el('div', { class: 'bar row red', role: 'alert' }, el('span', { class: 'grow' }, problem), !error && v.server && button('지금 다시 보내기', () => act({ do: 'sync' }, false))),
    el('nav', { role: 'tablist' }, (['overview', 'parts', 'code', 'metric'] as const).map((t) => el('button', { role: 'tab', type: 'button', 'aria-selected': String(tab === t), onclick: () => go(t) }, { overview: '개요', parts: '파트별 리뷰', code: '코드 리뷰', metric: '지표' }[t]))))
  const body = tab === 'overview' ? [overview(v)] : tab === 'metric' ? [metrics(v)] : tab === 'parts' ? parts(v) : !path ? [el('section', { style: 'grid-column:1/-1' }, el('div', { class: 'empty' }, `${v.base} 와 다른 코드가 없어요.`))] : [files(v), grip(), code(v)]
  return [top, bars, el('main', null, body)]
}

const doc = await orca.document!.session<string>({
  decode: (c) => {
    try {
      return String(JSON.parse(c.kind === 'text' ? c.text : '').root ?? '')
    } catch {
      return ''
    }
  },
  encode: () => {
    throw new Error('read only') // 이 화면은 파일을 직접 고치지 않는다
  }
})
root = doc.value
doc.onReplace((next) => ((root = next), void load()))
orca.plugin.on('change.changed', (p) => p.root === root && void load())
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && drag) (drag = null), paint()
  else if (e.key === 'Escape' && (form || ask)) cancel()
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && form) (document.activeElement?.closest('.form,.card,.parts')?.querySelector('button.main') as HTMLButtonElement | null)?.click()
})
draw(true)
await load(true)
setInterval(() => document.visibilityState === 'visible' && !busy && void load(), 5000)
