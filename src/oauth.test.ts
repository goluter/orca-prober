// 진짜 HTTP 로: 브라우저가 돌아온 뒤의 저장, 갱신, 끊김. 서버는 잽 · Prober 와 같은 규칙(PKCE, 갱신하면 옛 토큰이 바로 죽음)이다.
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { assert, test } from 'orca/testing'
import { auth } from '../core/oauth.mjs'

test('브라우저로 연결하고, 갱신하고, 끊긴다', async () => {
  let n = 0, live: any = null, asked: any = null, refreshes = 0
  const web = createServer(async (req, res) => {
    let raw = ''
    for await (const c of req) raw += c
    const b = JSON.parse(raw), send = (s: number, o: unknown) => res.writeHead(s, { 'content-type': 'application/json' }).end(JSON.stringify(o))
    const issue = () => (n++, (live = { a: `acc-${n}`, r: `ref-${n}` }), send(200, { access_token: live.a, refresh_token: live.r, expires_in: 3600 }))
    if (req.url === '/oauth/register') return send(201, { client_id: 'c1', redirect_uris: b.redirect_uris })
    if (b.grant_type === 'refresh_token') return refreshes++, b.refresh_token === live?.r && b.client_id === 'c1' ? issue() : send(400, { error: 'invalid_grant' })
    return createHash('sha256').update(b.code_verifier).digest('base64url') === asked.get('code_challenge') && b.redirect_uri === asked.get('redirect_uri') && b.code === 'good' ? issue() : send(400, { error: 'invalid_grant' })
  })
  await new Promise<void>((r) => web.listen(0, '127.0.0.1', r))
  let base = `http://127.0.0.1:${(web.address() as any).port}`
  const box: Record<string, string> = {}
  const secrets = { get: async (k: string) => box[k] ?? null, set: async (k: string, v: string) => void (box[k] = v), delete: async (k: string) => void delete box[k] }
  let saved = 0
  const a = auth({ api: async () => base, secrets, saved: async () => void saved++ })
  const open = async () => ((asked = new URL((await a.start()).url).searchParams), (q: Record<string, string>) => fetch(`${asked.get('redirect_uri')}?${new URLSearchParams(q)}`))
  try {
    let back = await open()
    assert.equal((await back({ code: 'good', state: 'x' })).status, 400) // 남이 보낸 것
    assert.equal((await back({ code: 'good', state: asked.get('state')!, iss: 'https://evil.example' })).status, 400)
    assert.ok(a.status().url && !box.token)
    assert.equal((await back({ code: 'good', state: asked.get('state')!, iss: base })).status, 200)
    assert.deepEqual([await a.token(), a.status(), saved], ['acc-1', { url: null, error: null }, 1])
    await assert.rejects(back({ code: 'good', state: asked.get('state')! })) // 임시 주소는 닫혔다

    // 거절된 토큰으로 여럿이 물어도 갱신은 한 번, 이미 바뀌었으면 갱신하지 않는다
    assert.deepEqual(await Promise.all([a.token('acc-1'), a.token('acc-1'), a.token()]), ['acc-2', 'acc-2', 'acc-2'])
    assert.deepEqual([await a.token('acc-1'), refreshes], ['acc-2', 1])
    // 끝나기 5분 전이면 미리
    box.token = JSON.stringify({ ...JSON.parse(box.token), until: Date.now() + 60_000 })
    assert.equal(await a.token(), 'acc-3')

    // 서버가 잠깐 멈춘 것으로 연결을 버리지 않는다
    const good = base, kept = box.token
    base = 'http://127.0.0.1:1'
    box.token = JSON.stringify({ ...JSON.parse(kept), api: base })
    await assert.rejects(a.token('acc-3'), /닿지 못했/)
    assert.ok(box.token)
    base = good
    await assert.rejects(a.token(), /주소가 바뀌었/)
    box.token = kept
    live = null // 콘솔에서 끊음
    await assert.rejects(a.token('acc-3'), /끊겼어요/)
    assert.deepEqual([box.token, await a.token(), /끊겼/.test(a.status().error!)], [undefined, null, true])

    box.token = 'pat'
    assert.equal(await a.token('pat'), 'pat') // 직접 넣은 토큰은 그대로
    back = await open()
    assert.equal((await back({ error: 'access_denied', state: asked.get('state')! })).status, 400)
    assert.deepEqual([box.token, /허용하지/.test(a.status().error!)], ['pat', true])
    back = await open()
    a.cancel()
    await assert.rejects(back({ code: 'good', state: asked.get('state')! }))
  } finally {
    web.close()
    web.closeAllConnections()
  }
})
