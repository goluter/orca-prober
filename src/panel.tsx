// 사이드바: 지금 브랜치의 상태, 이유 없는 코드, 새 댓글, 파트별 리뷰. 코드는 전용 화면에서 본다.
import { atom, Badge, Button, Callout, Card, Code, Collapsible, EmptyState, Heading, Input, List, ListItem, Link, plugin, read, RelativeTime, Row, Select, set, shell, Spinner, Stack, Text, Textarea, type PanelContext } from 'orca'
import type { Act, Note, Project, State, Tab, View } from './protocol'
import { amount, metricSay, scoreSay } from './say'

const state = atom<State | null>(null)
const failed = atom<string | null>(null)
const working = atom<string | null>(null)
/** 펼친 줄: 설명 key · 'connect' · 'share' · 'publish' */
const open = atom<string | null>(null)
const what = atom('')
const why = atom('')
const token = atom('')
const projects = atom<Project[]>([])
const project = atom('')

const say = (e: unknown) => set(failed, (e as Error).message)
async function load() {
  try {
    const was = read(state), now = await plugin.request('change.get', {})
    set(state, now)
    // 브라우저에서 허용하고 돌아왔으면 연결 칸을 접는다
    if (was?.kind === 'ok' && was.login.url && now.kind === 'ok' && !now.login.url && !now.login.error && read(open) === 'connect') set(open, null)
  } catch (e) {
    say(e)
  }
}
async function run(name: string, f: () => Promise<unknown>) {
  if (read(working)) return
  set(working, name)
  set(failed, null)
  try {
    await f()
  } catch (e) {
    say(e)
  } finally {
    set(working, null)
    void load()
  }
}
const act = (name: string, a: Act) => run(name, async () => (set(state, await plugin.request('change.act', a, { timeoutMs: 120_000 })), set(open, null)))
const show = () => run('open', () => plugin.request('change.open', {}))
const showTab = (tab: Tab) => run('open', () => plugin.request('change.open', { tab }))
const share = () =>
  run('share', async () => {
    const s = read(state)
    if (s?.kind !== 'ok') return
    if (!s.connected) return set(open, 'connect')
    const { first, projects: found } = await plugin.request('change.projects', {})
    set(projects, found)
    // 처음 쓰는 저장소는 미리 골라 두지 않는다. 다른 팀에 올리면 지울 수 없다
    set(project, first ? '' : (found[0]?.projectId ?? ''))
    set(open, 'share')
  })
const connect = () =>
  run('connect', async () => {
    await plugin.request('account.connect', { token: read(token) })
    set(token, '')
    set(open, null)
  })

export function setup(ctx: PanelContext): () => void {
  ctx.subscriptions.push(plugin.on('change.changed', () => void load()))
  void load()
  const timer = setInterval(() => read(ctx.visible) && void load(), 5000)
  return () => clearInterval(timer)
}

const file = (n: { path: string; start?: number }) => `${n.path.split('/').at(-1)}${n.start ? `:${n.start}` : ''}`

/** 주소를 받는 데 오래 걸리면 Orca 가 브라우저를 열어 주지 않는다. 그때는 「브라우저 열기」 를 누른다 */
const browse = (url: string) => shell.openExternal(url).catch(() => {})
const login = () => run('login', async () => void (await browse((await plugin.request('account.login', undefined, { timeoutMs: 60_000 })).url)))
const stop = () => run('cancel', async () => (await plugin.request('account.cancel'), set(open, null)))
function Connect({ login: { url, error } }: { login: { url: string | null; error: string | null } }) {
  if (url)
    return (
      <Card title="브라우저에서 허용을 눌러 주세요" description="허용하면 이 화면이 저절로 바뀌어요.">
        <Row gap="xs">
          <Button size="sm" variant="outline" onPress={() => browse(url)}>브라우저 열기</Button>
          <Button size="sm" variant="ghost" onPress={stop}>취소</Button>
        </Row>
      </Card>
    )
  return (
    <Card title="Prober 에 연결" description="브라우저에서 Prober 에 로그인하고 허용하면 바로 연결돼요.">
      <Stack gap="sm">
        {error && <Callout tone="danger"><Text size="sm">{error}</Text></Callout>}
        <Row gap="xs">
          <Button size="sm" disabled={!!read(working)} onPress={login}>{read(working) === 'login' ? '여는 중' : '브라우저로 연결'}</Button>
          <Button size="sm" variant="ghost" onPress={() => set(open, null)}>취소</Button>
        </Row>
        <Collapsible title="토큰으로 연결" description="브라우저를 쓸 수 없을 때">
          <Stack gap="sm">
            <Text size="sm" muted>콘솔의 설정 › 연결에서 개인 토큰을 만들어 붙여 넣어요. 이 컴퓨터의 비밀 저장소에만 남아요.</Text>
            <Input label="개인 토큰" type="password" placeholder="pb_mcp_" value={read(token)} onChange={(v) => set(token, v)} onSubmit={connect} />
            <Row><Button size="sm" variant="outline" disabled={!read(token).trim() || !!read(working)} onPress={connect}>연결</Button></Row>
          </Stack>
        </Collapsible>
      </Stack>
    </Card>
  )
}
function Share({ view }: { view: View }) {
  const list = read(projects)
  if (!list.length)
    return (
      <Callout tone="warning" title="올릴 프로젝트가 없어요">
        <Text size="sm">Prober 콘솔에서 프로젝트를 먼저 만들어 주세요.</Text>
      </Callout>
    )
  const go = list.find((p) => p.projectId === read(project))
  return (
    <Card title="팀에 공유할까요?" description={!go ? `${view.repo} 는 처음 공유하는 저장소예요. 올릴 프로젝트를 골라 주세요.` : `${go.teamName ? `${go.teamName} 팀 ` : ''}${go.projectName} 프로젝트의 멤버가 설명 ${view.counts.notes}개와 바뀐 코드 조각을 볼 수 있어요. 이유 없는 코드 ${view.counts.missing - view.counts.local}개도 「이유 없음」 으로 보여요.${view.counts.local ? ' git 에 추가하지 않은 파일은 설명을 쓴 것만 보내요.' : ''}`}>
      <Stack gap="sm">
        {(list.length > 1 || !go) && <Select label="프로젝트" placeholder="프로젝트 고르기" value={read(project) || undefined} options={list.map((p) => ({ value: p.projectId, label: p.teamName ? `${p.teamName} · ${p.projectName}` : p.projectName }))} onChange={(v) => set(project, v)} />}
        <Row gap="xs">
          <Button size="sm" disabled={!go || !!read(working)} onPress={() => go && act('share', { do: 'share', project: go })}>공유</Button>
          <Button size="sm" variant="ghost" onPress={() => set(open, null)}>취소</Button>
        </Row>
      </Stack>
    </Card>
  )
}
function Reason({ note }: { note: Note }) {
  return (
    <Stack gap="sm">
      <Code block>{note.text.split('\n').slice(0, 8).join('\n').slice(0, 1200)}</Code>
      <Textarea label="무엇을 바꿨나요" rows={2} maxLength={2000} value={read(what)} onChange={(v) => set(what, v)} />
      <Textarea label="왜 이렇게 했나요" rows={3} maxLength={5000} value={read(why)} onChange={(v) => set(why, v)} placeholder="다른 방법을 고르지 않은 이유도 좋아요" />
      <Row gap="xs">
        <Button size="sm" disabled={(!read(what).trim() && !read(why).trim()) || !!read(working)} onPress={() => act('edit', { do: 'edit', key: note.key, what: read(what), why: read(why) })}>저장</Button>
        <Button size="sm" variant="ghost" onPress={() => set(open, null)}>취소</Button>
      </Row>
    </Stack>
  )
}
const write = (n: Note) => {
  set(what, n.what)
  set(why, n.why ?? '')
  set(open, n.key)
}

/** 여러 개를 늘어놓지 않고 맨 앞의 하나만. 에이전트가 기다리는 것부터 */
function nextOf(view: View): { say: string; go: string; tab: Tab; rest: string } | null {
  const answered = view.fixes.filter((f) => f.state === 'answered').length, unsent = view.fixes.filter((f) => f.state === 'unsent').length
  const asked = view.questions.filter((q) => !q.answer).length, due = view.metrics.filter((m) => m.due && m.due !== '목표에 못 미침').length
  const all: [number, string, string, string, Tab][] = [
    [answered, `에이전트의 답 ${answered}개를 봐 주세요`, '답 보기', `답 ${answered}개`, 'code'],
    [asked, `질문 ${asked}개에 답해 주세요`, '질문 보기', `질문 ${asked}개`, 'overview'],
    [unsent, `고칠 것 ${unsent}개를 보내 주세요`, '보내러 가기', `안 보낸 고칠 것 ${unsent}개`, 'code'],
    [due, `지표 ${due}개를 재 주세요`, '지표 보기', `안 잰 지표 ${due}개`, 'metric'],
    [view.counts.missing, `이유 없는 코드가 ${view.counts.missing}곳 있어요`, '코드 보기', `이유 없는 코드 ${view.counts.missing}곳`, 'code']
  ]
  const [first, ...rest] = all.filter(([n]) => n > 0)
  return first ? { say: first[1], go: first[2], tab: first[4], rest: rest.map((x) => x[3]).join(', ') } : null
}

export default function Panel() {
  const s = read(state)
  const error = read(failed)
  if (!s) return error ? <Callout tone="danger" title="불러오지 못했어요"><Stack gap="sm"><Text size="sm">{error}</Text><Button size="sm" onPress={load}>다시 불러오기</Button></Stack></Callout> : <Spinner label="바뀐 코드를 읽고 있어요" />
  if (s.kind === 'none') return <EmptyState icon="branch" title="볼 변경이 없어요" description={s.reason} />
  const { view } = s
  const busy = read(working)
  const missing = view.notes.filter((n) => n.missing)
  const notes = view.notes.filter((n) => !n.missing && !n.lost)
  const answered = view.fixes.filter((f) => f.state === 'answered')
  const next = nextOf(view)
  const talk = view.notes.flatMap((n) => n.comments.filter((c) => !c.resolved && c.by !== 'me').map((c) => ({ ...c, note: n })))
  const status = view.status === 'draft' ? <Badge tone="warning">초안</Badge> : view.status === 'shared' ? <Badge tone="success">팀에 공유됨</Badge> : <Badge tone="accent">PR #{view.number}</Badge>
  return (
    <Stack gap="md">
      <Stack gap="xs">
        <Row justify="between"><Heading>{view.title}</Heading>{status}</Row>
        <Text muted size="xs">{view.branch} → {view.base}</Text>
      </Stack>
      {next && (
        <Card title={next.say} description={next.rest ? `그다음: ${next.rest}` : undefined}>
          <Button size="sm" disabled={!!busy} onPress={() => showTab(next.tab)}>{next.go}</Button>
        </Card>
      )}
      <Row gap="xs" wrap>
        <Button size="sm" variant={next ? 'outline' : undefined} disabled={!!busy} onPress={show}>코드와 함께 보기</Button>
        {view.server ? (
          <Button size="sm" variant="outline" onPress={() => shell.openExternal(s.console + view.server!.path)}>Prober 에서 열기</Button>
        ) : view.branch !== view.base && (
          <Button size="sm" variant="outline" disabled={!view.files.length || !!busy} onPress={share}>팀에 공유</Button>
        )}
      </Row>
      {error && <Callout tone="danger"><Text size="sm">{error}</Text></Callout>}
      {s.error && !error && (
        <Callout tone="warning" title="보내지 못했어요">
          <Stack gap="sm">
            <Text size="sm">{s.error} 쓴 글은 이 컴퓨터에 남아 있어요.</Text>
            <Row gap="xs">
              <Button size="sm" disabled={!!busy} onPress={() => act('sync', { do: 'sync' })}>지금 다시 보내기</Button>
              <Button size="sm" variant="ghost" onPress={() => set(open, 'connect')}>다시 연결</Button>
            </Row>
          </Stack>
        </Callout>
      )}
      {(read(open) === 'connect' || (view.server && !s.connected)) && <Connect login={s.login} />}
      {read(open) === 'share' && <Share view={view} />}
      {!view.files.length && <EmptyState icon="code" title="바뀐 코드가 없어요" description={`${view.base} 와 다른 코드가 생기면 여기에 설명이 모여요.`} />}
      {view.status === 'pr' && <Text size="sm" muted>PR 이 생겨서 번호가 붙었어요. 설명과 댓글은 그대로 있어요.</Text>}
      {answered.length > 0 && (
        <Stack gap="xs">
          <Heading level={3}>에이전트의 답 {answered.length}</Heading>
          <List label="에이전트의 답">
            {answered.slice(0, 20).map((f) => <ListItem key={f.id} title={`${f.thread.at(-1)!.fixed ? '고침' : '고치지 않음'} · ${f.path.split('/').at(-1)}`} description={f.thread.at(-1)!.body.slice(0, 200)} onPress={show} />)}
          </List>
        </Stack>
      )}
      {view.metrics.length > 0 && (
        <Stack gap="xs">
          <Heading level={3}>지표 {view.metrics.length}</Heading>
          <List label="지표">
            {view.metrics.flatMap((m) => m.scores.map((x) => <ListItem key={`${m.id}${x.key}`} title={`${m.kind === 'ai' ? `${m.name} · ${x.name}` : m.name} ${x.now ? amount(x, x.now) : ''}`} description={(metricSay(m) ?? scoreSay(x))[0]} onPress={() => showTab('metric')} />))}
          </List>
        </Stack>
      )}
      {(view.about.doing || view.about.dont) && (
        <Collapsible title="할 것과 안 할 것" description="에이전트에게 맡길 때 같이 전해요">
          <Stack gap="sm">
            {view.about.doing && <Text size="sm">할 것: {view.about.doing}</Text>}
            {view.about.dont && <Text size="sm">안 할 것: {view.about.dont}</Text>}
          </Stack>
        </Collapsible>
      )}
      {talk.length > 0 && (
        <Stack gap="xs">
          <Heading level={3}>새 댓글 {talk.length}</Heading>
          <List label="새 댓글">
            {talk.slice(0, 20).map((c) => <ListItem key={c.id} title={`${c.by} · ${file(c.note)}`} description={c.body.slice(0, 200)} onPress={show} />)}
          </List>
        </Stack>
      )}
      {(view.counts.pending > 0 || (view.server && view.drafts.length > 0)) && (
        <Stack gap="xs">
          <Heading level={3}>아직 나만 보는 것</Heading>
          {view.counts.pending > 0 && (
            <Row justify="between"><Text size="sm">에이전트가 새로 쓴 설명 {view.counts.pending}개</Text><Button size="sm" variant="outline" disabled={!!busy} onPress={() => act('publish', { do: 'publish' })}>올리기</Button></Row>
          )}
          {view.drafts.length > 0 && (
            <Row justify="between"><Text size="sm">초안 댓글 {view.drafts.length}개</Text><Button size="sm" variant="outline" disabled={!!busy} onPress={() => act('send', { do: 'send' })}>보내기</Button></Row>
          )}
        </Stack>
      )}
      {missing.length > 0 && (
        <Stack gap="xs">
          <Heading level={3}>이유 없음 {view.counts.missing}</Heading>
          <List label="이유 없는 코드">
            {missing.slice(0, 30).map((n) => (
              <ListItem key={n.key} title={file(n)} description="왜 바꿨는지 아직 없어요.">
                {read(open) === n.key ? <Reason note={n} /> : <Button size="xs" variant="ghost" onPress={() => write(n)}>설명 쓰기</Button>}
              </ListItem>
            ))}
          </List>
          {view.counts.missing > 30 && <Link onPress={show}>모두 보기</Link>}
        </Stack>
      )}
      {notes.length > 0 && (
        <Stack gap="xs">
          <Heading level={3}>설명 {notes.length}</Heading>
          <List label="설명">
            {notes.slice(0, 30).map((n) => (
              <ListItem key={n.key} title={`${file(n)}${n.stale ? ' · 코드가 바뀜' : ''}`} description={n.what} onPress={show} />
            ))}
          </List>
          {notes.length > 30 && <Link onPress={show}>모두 보기</Link>}
        </Stack>
      )}
      {view.parts.length > 0 && (
        <Stack gap="xs">
          <Heading level={3}>파트별 리뷰</Heading>
          {view.parts.map((p) => (
            <Collapsible key={p.part} title={p.label} description={p.points.length ? `리뷰 포인트 ${p.points.length}개 중 ${p.points.filter((x) => x.checked).length}개 확인` : undefined}>
              <Stack gap="sm">
                {p.summary && <Text size="sm">{p.summary}</Text>}
                {p.points.map((x) => <Text key={x.key} size="sm" muted={!!x.checked}>{x.checked ? '확인함: ' : ''}{x.title || x.text}</Text>)}
              </Stack>
            </Collapsible>
          ))}
        </Stack>
      )}
      {view.syncedAt && <Text size="xs" muted>Prober 와 맞춘 때 <RelativeTime at={view.syncedAt} /></Text>}
    </Stack>
  )
}
