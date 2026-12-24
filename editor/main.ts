// 전용 화면: 코드 옆에 설명 · 줄 설명 · 댓글, 그리고 파트별 리뷰. 파일은 어느 레포인지만 알려 주고, 읽기와 쓰기는 워커가 한다.
import type { Act, Agent, Comment, Draft, Fix, Hunk, Note, Part, Project, State, View } from '../src/protocol'
import { el } from './dom'
import { CSS } from './style'

type Lines = { side: 'new' | 'old'; from: number; to: number }
type Form = { id: string; note?: Note; at?: number; draft?: string; part?: string; lines?: Lines; a: string; b: string }
let root = ''
let state: State | null = null
let tab: 'code' | 'parts' = 'code'
let path = ''
let part = ''
let hunks: Hunk[] | null = null
let form: Form | null = null
let ask: { kind: 'share'; projects: Project[]; pick: string } | { kind: 'publish' } | { kind: 'fixes'; to?: string; file: boolean; message: string } | null = null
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
      if (!v.files.some((f) => f.path === path) && !v.notes.some((n) => n.path === path)) path = (v.notes.find((n) => n.missing) ?? v.files.find((f) => !f.generated) ?? v.files[0])?.path ?? ''
      if (!v.parts.some((p) => p.part === part)) part = v.parts[0]?.part ?? ''
      hunks = path ? (await orca.plugin.request('change.file', { root, path })).hunks : []
    }
  } catch (e) {
    error = (e as Error).message || '알 수 없는 오류예요.'
  }
  draw(force)
}
async function act(a: Act, close = true) {
  if (busy) return
  drag = null
  busy = true
  error = ''
  draw(true)
  try {
    state = await orca.plugin.request('change.act', JSON.parse(JSON.stringify({ ...a, root })), { timeoutMs: 120_000 })
    if (close) form = ask = null
  } catch (e) {
    error = (e as Error).message || '알 수 없는 오류예요.'
  }
  busy = false
  await load(true)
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
  document.getElementById('f-a')?.focus()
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
const target = () => agents().find((a) => ask?.kind === 'fixes' && a.id === ask.to && !a.asks) ?? (ask?.kind === 'fixes' && ask.to === '' ? undefined : agents().find((a) => !a.asks))
const unsent = (v: View, onlyFile = false) => v.fixes.filter((f) => f.state === 'unsent' && (!onlyFile || f.path === path))
const sendFixes = (v: View, ids: string[]) => {
  const q = ask?.kind === 'fixes' ? ask : null
  void act({ do: 'fixSend', ids, to: target()?.id, message: q?.message })
}
/** 보냈는데 에이전트가 답 없이 멈췄거나 닫혔다 */
const silent = (f: Fix) => {
  if (f.state !== 'sent') return false
  const a = agents().find((x) => x.id === f.to), at = +new Date(f.thread.at(-1)!.sentAt!)
  return Date.now() - at > 60_000 && (!a || (a.state === 'done' && a.since > at))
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
function fixBar(v: View) {
  if (ask?.kind !== 'fixes') return null
  const q = ask
  const to = target()
  const mine = unsent(v, true).length, all = unsent(v).length
  const radio = (name: string, on: boolean, label: string, note: string, pick: () => void, off = false) => el('label', { class: 'pick' }, el('input', { type: 'radio', name, id: `r-${name}-${label}-${note}`, checked: on, disabled: off || busy, onchange: () => (pick(), draw(true)) }), el('span', null, label), el('span', { class: 'muted' }, note))
  return el('div', { class: 'bar send' },
    el('fieldset', null, el('legend', null, '받을 에이전트'),
      agents().map((a) => radio('to', a === to, `${nameOf(a)}${a.title ? ` · ${a.title}` : ''}`, a.asks ? '터미널에서 먼저 답해 주세요' : [a.author && '이 코드를 썼어요', a.state === 'working' ? '작업 중. 하던 일을 마치면 읽어요' : '쉬는 중'].filter(Boolean).join(' · '), () => (q.to = a.id), a.asks)),
      radio('to', !to, '새 Claude 열기', '이 작업 공간에 새 터미널을 열어요', () => (q.to = ''))),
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
    return f ? el('div', null, button(e, () => ((tab = 'code'), pickFile(f.path)), 'text mono')) : el('div', { class: 'mono muted' }, e)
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
  if (ask?.kind === 'share') {
    const q = ask
    return el('div', { class: 'bar row', role: 'group', 'aria-label': '팀에 공유' }, el('span', { class: 'grow' }, `설명 ${v.counts.notes}개와 바뀐 코드 조각을 프로젝트 멤버가 볼 수 있어요. 이유 없는 코드 ${v.counts.missing - v.counts.local}개도 「이유 없음」 으로 보여요.${v.counts.local ? ' git 에 추가하지 않은 파일은 설명을 쓴 것만 보내요.' : ''}`),
      q.projects.length > 1 ? el('span', { class: 'row' }, q.projects.map((p) => button(p.projectName, () => ((q.pick = p.projectId), draw(true)), '', { 'aria-pressed': p.projectId === q.pick, style: p.projectId === q.pick ? 'font-weight:700;border-color:currentColor' : '' }))) : el('b', null, q.projects[0].projectName),
      button('취소', cancel), button('공유', () => act({ do: 'share', project: q.projects.find((p) => p.projectId === q.pick)! }), 'main'))
  }
  return ask && el('div', { class: 'bar row' }, el('span', { class: 'grow' }, `에이전트가 새로 쓴 설명과 파트 정리 ${v.counts.pending}개를 팀이 볼 수 있게 올릴까요?`), button('취소', cancel), button('올리기', () => act({ do: 'publish' }), 'main'))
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
  if (again) again.focus({ preventScroll: true }), caret.at != null && again.tagName === 'TEXTAREA' && again.setSelectionRange(caret.at, caret.at)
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
  const main = waiting || answers.length ? '' : 'main'
  const next = () => {
    const i = answers.findIndex((f) => f.id === nextFix)
    const f = answers[(i + 1) % answers.length]
    nextFix = f.id
    tab = 'code'
    pickFile(f.path, f.id)
  }
  const top = el('header', null, el('h1', null, v.title), el('span', { class: `pill ${status[1]}` }, status[0]), el('span', { class: 'mono muted' }, `${v.branch} → ${v.base}`), el('span', { class: 'grow' }),
    v.server && button('Prober 에서 열기', () => void orca.shell?.openExternal(console_ + v.server!.path)),
    v.server && v.counts.pending > 0 && button(`새 설명 ${v.counts.pending}개 올리기`, () => ((ask = { kind: 'publish' }), draw(true))),
    v.server && v.drafts.length > 0 && button(`초안 댓글 ${v.drafts.length}개 보내기`, () => act({ do: 'send' }), main),
    !v.server && v.branch !== v.base && v.files.length > 0 && button('팀에 공유', () => void share(), main),
    answers.length > 0 && button(`답 ${answers.length}개 보기`, next, waiting ? '' : 'main'),
    sendButtons(v))
  const problem = error || (state.error ? `${state.error} 쓴 글은 이 컴퓨터에 남아 있어요.` : '')
  const bars = el('div', null, askBar(v), sentBar(v), problem && el('div', { class: 'bar row red', role: 'alert' }, el('span', { class: 'grow' }, problem), !error && v.server && button('지금 다시 보내기', () => act({ do: 'sync' }, false))),
    el('nav', { role: 'tablist' }, (['code', 'parts'] as const).map((t) => el('button', { role: 'tab', type: 'button', 'aria-selected': String(tab === t), onclick: () => ((tab = t), (form = null), draw(true)) }, t === 'code' ? '코드 리뷰' : '파트별 리뷰'))))
  const body = tab === 'parts' ? parts(v) : !path ? [el('section', { style: 'grid-column:1/-1' }, el('div', { class: 'empty' }, `${v.base} 와 다른 코드가 없어요.`))] : [files(v), grip(), code(v)]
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
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && form) (document.activeElement?.closest('.card,.parts')?.querySelector('button.main') as HTMLButtonElement | null)?.click()
})
draw(true)
await load(true)
setInterval(() => document.visibilityState === 'visible' && !busy && void load(), 5000)
