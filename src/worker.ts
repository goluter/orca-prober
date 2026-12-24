// 사이드바와 전용 화면에 답하고, Prober 와 맞춘다. 토큰은 Orca 의 비밀 저장소에만 있다.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { OrcaWorkerApi } from 'orca/worker'
import { changeOf, topOf } from '../core/git.mjs'
import { fileOf, load, update } from '../core/record.mjs'
import { bad, editNote, revertNote, saveDraft, setLine, setPoint } from '../core/ops.mjs'
import { auth } from '../core/oauth.mjs'
import { client, findProjects, remote, sync } from '../core/sync.mjs'
import { viewOf } from '../core/view.mjs'
import { aboutView, drop, editAbout, issueBrief, saveItem, scopeText } from '../core/about.mjs'
import { markAsked, measureBrief, saveMetric, suggestBrief } from '../core/metric.mjs'
import { markSeen, markSent, putBrief, rankAgents, resolveFix, saveFix, stateOf as fixState, writeBrief } from '../core/fix.mjs'
import type { Act, Agent, At, State, Tab } from './protocol'

type Change = NonNullable<Awaited<ReturnType<typeof changeOf>>> & { branch: string }
const SYNC_MS = 20_000
const POINTER = join(homedir(), '.prober', 'mcp-server')

export default async function activate(orca: OrcaWorkerApi): Promise<void> {
  // 매니페스트에는 설치 위치를 적을 수 없어서, 에이전트 쪽이 읽을 자리에 적어 둔다
  const server = fileURLToPath(new URL('../mcp/server.mjs', import.meta.url))
  if ((await readFile(POINTER, 'utf8').catch(() => '')) !== server)
    await mkdir(dirname(POINTER), { recursive: true }).then(() => writeFile(POINTER, server)).catch((e: Error) => orca.log(`MCP 서버 위치를 못 적었어요: ${e.message}`))

  const errors = new Map<string, string>()
  const lastSync = new Map<string, number>()
  const busy = new Map<string, Promise<unknown>>()

  /** 화면이 준 폴더는 Orca 에 열린 작업 공간일 때만 받는다 */
  async function rootOf(at: At | undefined): Promise<string | null> {
    const { workspaces } = await orca.host.call('workspace.list')
    const local = workspaces.filter((w) => !w.hostId || w.hostId === 'local')
    if (at?.root) {
      const root = at.root
      if (!local.some((w) => root === w.path || w.path.startsWith(`${root}/`) || root.startsWith(`${w.path}/`))) throw bad('Orca 에 열린 작업 공간이 아니에요.', 'not_permitted')
      return root
    }
    const here = await orca.host.call('workspace.readContext')
    const ws = here && (local.find((w) => w.id === here.workspaceId) ?? local.find((w) => here.workspaceId?.includes(w.path)))
    return ws ? (await topOf(ws.path)) || null : null
  }
  async function changeAt(at: At | undefined): Promise<Change | string> {
    const root = await rootOf(at)
    if (!root) return '이 컴퓨터에 있는 git 작업 공간을 열면 바뀐 코드가 보여요.'
    const c = await changeOf(root)
    if (!c) return '아직 커밋이 없는 레포예요.'
    if (!c.branch) return '브랜치에 있지 않아요. 브랜치를 만들면 기록을 시작해요.'
    return c as Change
  }
  const need = async (at: At | undefined) => {
    const c = await changeAt(at)
    if (typeof c === 'string') throw bad(c)
    return c
  }
  const call = async () => {
    if (!(await orca.secrets.get('token'))) throw bad('먼저 Prober 에 연결해 주세요.')
    return client({ api: await apiUrl(), token: door.token })
  }
  const apiUrl = async () => String((await orca.settings.get('apiUrl')) ?? 'https://api.prober.im')
  const door = auth({ api: apiUrl, secrets: orca.secrets, saved: async () => errors.clear(), changed: () => orca.panels.post('change.changed', { root: '' }) })
  const id = (c: Change) => `${c.root}\n${c.branch}`
  /** 같은 변경은 한 번에 하나씩 맞춘다 */
  function alone<T>(c: Change, run: () => Promise<T>): Promise<T> {
    const next = (busy.get(id(c)) ?? Promise.resolve()).catch(() => {}).then(run)
    busy.set(id(c), next)
    return next
  }
  async function syncNow(c: Change, options: Parameters<typeof sync>[2] = {}) {
    lastSync.set(id(c), Date.now())
    try {
      await alone(c, async () => sync(c, await call(), options))
      errors.delete(id(c))
    } catch (e) {
      errors.set(id(c), (e as Error).message)
      throw e
    } finally {
      orca.panels.post('change.changed', { root: c.root })
    }
  }
  async function workspaceOf(root: string) {
    const { workspaces } = await orca.host.call('workspace.list')
    const local = workspaces.filter((w) => !w.hostId || w.hostId === 'local')
    // 작업 공간 안에 다른 작업 공간이 있으면 더 가까운 쪽
    return local.filter((w) => root === w.path || root.startsWith(`${w.path}/`)).sort((a, b) => b.path.length - a.path.length)[0] ?? local.find((w) => w.path.startsWith(`${root}/`))
  }
  async function agentsOf(c: Change): Promise<Agent[]> {
    const ws = await workspaceOf(c.root)
    if (!ws) return []
    const { agents } = await orca.host.call('agents.list', { workspaceId: ws.id })
    const r = await load(c.root, c.branch)
    // 고칠 것이 있는 파일의 설명을 쓴 세션, 최근 것부터
    const paths = new Set(r.fixes.filter((f: any) => fixState(f) === 'unsent').map((f: any) => f.path))
    const wrote = [...r.notes].filter((n: any) => n.session).sort((a: any, b: any) => Number(paths.has(b.path)) - Number(paths.has(a.path)) || (a.at < b.at ? 1 : -1))
    return rankAgents(agents, [...new Set(wrote.map((n: any) => n.session as string))])
  }
  /** 에이전트에게 한 줄을 건넨다. to 가 없으면 새 에이전트. 받은 터미널을 돌려준다 */
  async function deliver(c: Change, to: string | undefined, prompt: string, file: string): Promise<string> {
    const ws = await workspaceOf(c.root)
    if (!ws) throw bad('작업 공간을 찾지 못했어요.')
    if (!to) return (await orca.host.call('agent.launch', { workspaceId: ws.id, agent: 'claude', prompt })).terminalId
    // 치기 바로 전에 다시 본다: 질문이 떠 있는 터미널에 치면 그 질문의 답이 된다
    const now = (await orca.host.call('agents.list', { workspaceId: ws.id })).agents.find((x) => x.terminalId === to)
    if (!now) throw bad('그 에이전트가 닫혔어요. 다시 골라 주세요.', 'conflict')
    if (now.state === 'blocked' || now.state === 'waiting') throw bad('그 에이전트가 답을 기다리고 있어요. 터미널에서 먼저 답해 주세요.', 'conflict')
    const { accepted } = await orca.host.call('terminal.sendText', { terminalId: to, text: prompt, enter: true })
    if (!accepted) throw bad(`터미널이 글을 받지 않았어요. 에이전트에게 이 파일을 읽으라고 해 주세요: ${file}`)
    return to
  }
  async function measure(c: Change, ids: string[], to?: string) {
    const views = (await viewOf(c)).metrics.filter((m) => ids.includes(m.id))
    if (!views.length) throw bad('잴 지표가 없어요.')
    const file = await putBrief(c, measureBrief(c, views, await scopeText(c)), 'metrics')
    await markAsked(c, ids, await deliver(c, to, `Prober 에서 지표 ${views.length}개를 재 달라고 했어요. 이 파일을 읽고 적힌 방법대로 재 주세요: ${file}`, file))
  }
  async function delegate(c: Change, what: 'issue' | 'metrics', to?: string) {
    const { about } = aboutView(await load(c.root, c.branch), c.branch)
    if (what === 'issue' && !about.issue) throw bad('이슈를 먼저 연결해 주세요.')
    const file = await putBrief(c, what === 'issue' ? issueBrief(c, about.issue) : suggestBrief(c, await scopeText(c)), what === 'issue' ? 'overview' : 'suggest')
    const got = await deliver(c, to, `Prober 에서 ${what === 'issue' ? '이슈를 읽고 개요를 채워' : '잴 지표를 추천해'} 달라고 했어요. 이 파일을 읽고 해 주세요: ${file}`, file)
    await update(c.root, c.branch, (r) => void (r.asked = { ...r.asked, noIdeas: undefined, [what]: { at: new Date().toISOString(), to: got } }))
  }
  async function sendFixes(c: Change, a: Extract<Act, { do: 'fixSend' }>) {
    const r = await load(c.root, c.branch)
    const mine = r.fixes.filter((f: any) => a.ids.includes(f.id) && ['unsent', 'sent'].includes(fixState(f)))
    if (!mine.length) throw bad('보낼 것이 없어요.')
    const sent = mine.map((f: any) => ({ id: f.id, body: f.thread.at(-1).body }))
    const file = await writeBrief(c, sent.map((s: { id: string }) => s.id), (a.message ?? '').trim().slice(0, 5000))
    const prompt = `Prober 에서 고칠 것 ${sent.length}개를 보냈어요. 이 파일을 읽고 하나씩 고쳐 주세요: ${file}`
    await markSent(c, sent, await deliver(c, a.to, prompt, file))
  }
  async function stateOf(c: Change | string): Promise<State> {
    if (typeof c === 'string') return { kind: 'none', reason: c }
    const view = await viewOf(c)
    // 코드는 change.file 로 따로 준다. 목록에는 알아볼 만큼만 싣고, 개수(counts)는 그대로 둔다
    let left = 300
    view.notes = view.notes.filter((n) => !n.missing || left-- > 0).map((n) => ({ ...n, text: n.text.slice(0, 400) }))
    view.files = view.files.slice(0, 2000)
    return { kind: 'ok', view, connected: !!(await orca.secrets.get('token')), login: door.status(), agents: await agentsOf(c).catch(() => []), console: String((await orca.settings.get('consoleUrl')) ?? 'https://console.prober.im'), error: errors.get(id(c)) ?? null }
  }

  // Orca 는 undefined 가 섞인 답과 1MiB 넘는 답을 거절한다
  const handle: typeof orca.panels.handle = (name, run) => orca.panels.handle(name, (async (...input: Parameters<typeof run>) => JSON.parse(JSON.stringify((await run(...input)) ?? null))) as typeof run)
  handle('change.get', async (at) => {
    const c = await changeAt(at)
    if (typeof c !== 'string' && (await load(c.root, c.branch)).server && Date.now() - (lastSync.get(id(c)) ?? 0) > SYNC_MS && (await orca.secrets.get('token')))
      void syncNow(c).catch(() => {}) // 못 보내도 기록은 남아 있다. 까닭은 error 로 보인다
    return stateOf(c)
  })
  handle('change.file', async ({ path, ...at }) => {
    const c = await need(at)
    const hunks = c.files.find((f) => f.path === path)?.hunks ?? []
    // 답 하나가 1MiB 까지라 아주 큰 파일은 앞부분만
    let left = 700_000
    return { hunks: hunks.flatMap((h) => ((left -= h.lines.reduce((n, l) => n + l.s.length + 40, 0)) > 0 ? [h] : [])) }
  })
  handle('change.projects', async (at) => findProjects(await call(), (await need(at)).repo))
  handle('account.login', () => door.start())
  handle('account.cancel', async () => (door.cancel(), { done: true as const }))
  handle('account.connect', async ({ token }) => {
    const t = token.trim()
    if (!/^pb_mcp_[\w-]+$/.test(t)) throw bad('Prober 개인 토큰은 pb_mcp_ 로 시작해요.')
    const me = await client({ api: await apiUrl(), token: t })('GET', '/users/me')
    door.cancel()
    await orca.secrets.set('token', t)
    errors.clear()
    return { name: me.nickname || me.email }
  })

  async function open(tab?: Tab) {
    const c = await need(undefined)
    const ws = await workspaceOf(c.root)
    if (!ws) throw bad('작업 공간을 찾지 못했어요.')
    await update(c.root, c.branch, (r) => {
      r.openedAt ??= Date.now() // 아직 기록이 없어도 열 파일은 있어야 한다
      if (tab) r.open = { tab, at: Date.now() }
    })
    await orca.host.call('editor.open', { workspaceId: ws.id, path: relative(ws.path, fileOf(c.root, c.branch)) })
    return { opened: true }
  }
  handle('change.open', (input) => open(input?.tab))
  orca.commands.register('open', async () => void (await open()))

  const act = async (c: Change, a: Act) => {
    const shared = !!(await load(c.root, c.branch)).server
    const push = (o?: Parameters<typeof sync>[2]) => syncNow(c, o)
    // 사람이 고친 글은 공유 중이면 바로 보낸다. 못 보내도 저장은 됐으니 실패로 답하지 않는다
    const later = () => (shared ? push().catch(() => {}) : undefined)
    const other = (key: string) => (key.startsWith('s:') ? key.slice(2) : null)
    const direct = async (action: Record<string, unknown>) => (await remote(c, await call(), action), push())
    switch (a.do) {
      case 'edit':
        if (other(a.key)) return direct({ kind: 'other', id: other(a.key), fields: { what: a.what, why: a.why || null } })
        await editNote(c, a.key, { what: a.what, why: a.why })
        return later()
      case 'line': {
        const o = other(a.key)
        if (o) {
          const n = (await viewOf(c)).notes.find((x: { key: string }) => x.key === a.key)
          const rest = (n?.lineNotes ?? []).filter((l: { at: number }) => l.at !== a.at)
          return direct({ kind: 'other', id: o, fields: { lineNotes: [...rest, ...(a.text.trim() ? [{ at: a.at, text: a.text.trim() }] : [])] } })
        }
        await setLine(c, a.key, a.at, a.text)
        return later()
      }
      case 'revert':
        await revertNote(c, a.key)
        return later()
      case 'draft':
        return void (await saveDraft(c, a))
      case 'comment':
        // 먼저 초안으로 남기고 그것만 보낸다: 보내다 끊겨도 글을 잃지 않는다
        return push({ sendDrafts: await saveDraft(c, { noteKey: a.noteKey, body: a.body }) })
      case 'resolve':
        return direct({ kind: 'resolve', id: a.id, resolved: a.resolved })
      case 'check':
        await setPoint(c, a.part, { key: a.key, checked: a.checked })
        return shared && !(await pendingPart(c, a.part)) ? direct({ kind: 'check', part: a.part, key: a.key, checked: a.checked }) : undefined
      case 'point':
        if (shared && !(await pendingPart(c, a.part))) return direct({ kind: 'point', part: a.part, text: a.text.trim() })
        return void (await setPoint(c, a.part, { text: a.text }))
      case 'fix':
        return void (await saveFix(c, a))
      case 'fixDone':
        return void (await resolveFix(c, a.id, a.resolved))
      case 'fixSend':
        return alone(c, () => sendFixes(c, a))
      case 'seen':
        return void (await markSeen(c, a.path, a.sig))
      case 'about':
        return void (await editAbout(c, a))
      case 'item':
        return void (await saveItem(c, a.list, a))
      case 'drop':
        return void (await drop(c, a.list, a.id, a.undo))
      case 'metric': {
        const saved = await saveMetric(c, a)
        // 돈이 들거나 운영을 부르는 지표는 저장만 한다: 잴 때마다 사람이 고른다
        return a.measure && !a.ask ? alone(c, () => measure(c, [saved], a.to)) : undefined
      }
      case 'measure':
        return alone(c, () => measure(c, a.ids, a.to))
      case 'delegate':
        return alone(c, () => delegate(c, a.what, a.to))
      case 'tab':
        return void (await update(c.root, c.branch, (r) => void (r.open = { tab: a.tab, at: a.at })))
      case 'terminal':
        return void (await orca.host.call('terminal.focus', { terminalId: a.id }))
      case 'share':
        if (c.branch === c.base) throw bad(`${c.branch} 에서는 공유할 수 없어요. 브랜치를 만들어 주세요.`)
        return push({ target: a.project, all: true })
      case 'publish':
        return push({ all: true })
      case 'send':
        return push({ sendDrafts: 'all' })
      case 'sync':
        return push()
    }
  }
  const pendingPart = async (c: Change, part: string) => !!(await viewOf(c)).parts.find((p: { part: string; pending: boolean }) => p.part === part)?.pending

  handle('change.act', async (a) => {
    const c = await need(a)
    await act(c, a)
    orca.panels.post('change.changed', { root: c.root })
    return stateOf(await need(a))
  })
}
