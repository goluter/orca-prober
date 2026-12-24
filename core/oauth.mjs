// 브라우저로 연결하기(OAuth 2.1, PKCE). orca-prober 와 orca-zapp 이 같은 파일을 쓴다: 한쪽을 고치면 다른 쪽에도 옮긴다.
// 비밀 저장소의 `token` 칸에는 직접 넣은 개인 토큰(글)이나 브라우저로 받은 연결(JSON)이 들어 있다.
import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'

const no = (message, code = 'not_permitted') => Object.assign(new Error(message), { code })
const EARLY = 5 * 60_000
const page = (title, text) => `<!doctype html><html lang="ko"><meta charset="utf-8"><title>${title}</title><body style="font:16px/1.6 system-ui;display:grid;place-content:center;min-height:90vh;text-align:center;background:#fff;color:#222"><h1 style="font-size:20px;margin:0">${title}</h1><p>${text}</p></body></html>`

/** api: 지금 서버 주소. saved: 새 연결을 저장한 뒤. changed: 화면을 다시 그릴 때 */
export function auth({ api, secrets, saved = async (_api) => {}, changed = () => {}, fetch: f = fetch, wait = EARLY }) {
  let line = Promise.resolve()
  let login = null
  let error = null

  async function post(base, path, body) {
    const url = new URL(path, base)
    if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw no('API 주소는 https 로 시작해야 해요.')
    let res, json
    try {
      res = await f(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20_000), headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      json = await res.json().catch(() => null)
    } catch {
      throw no('서버에 닿지 못했어요. 인터넷 연결을 확인해 주세요.', 'unavailable')
    }
    if (res.ok && json) return json
    throw Object.assign(no(`서버가 연결을 받지 않았어요 (${res.status}).`, 'unavailable'), { refused: json?.error })
  }
  const pack = (base, clientId, t) => {
    if (!t.access_token || !t.refresh_token) throw no('서버의 답을 읽지 못했어요.', 'unavailable')
    return { api: base, clientId, access: t.access_token, refresh: t.refresh_token, until: Date.now() + (Number(t.expires_in) || 3600) * 1000 }
  }

  /** 지금 쓸 토큰. used 는 서버가 방금 거절한 토큰: 그사이 바뀌었으면 새것을, 아니면 갱신한 것을 준다 */
  async function fresh(used) {
    const raw = await secrets.get('token')
    if (!raw) return null
    if (!raw.startsWith('{')) return raw
    const s = JSON.parse(raw)
    if (s.api !== (await api())) throw no('API 주소가 바뀌었어요. 다시 연결해 주세요.')
    if (s.access !== used && s.until - Date.now() > EARLY) return s.access
    try {
      const next = pack(s.api, s.clientId, await post(s.api, '/oauth/token', { grant_type: 'refresh_token', refresh_token: s.refresh, client_id: s.clientId }))
      // 기다리는 사이 끊었거나 새로 연결했으면 덮어쓰지 않는다
      if ((await secrets.get('token')) === raw) await secrets.set('token', JSON.stringify(next))
      return next.access
    } catch (e) {
      if (e.refused !== 'invalid_grant') throw e
      if ((await secrets.get('token')) !== raw) throw no('그사이 연결이 바뀌었어요. 다시 해 주세요.')
      await secrets.delete('token')
      error = '연결이 끊겼어요. 다시 연결해 주세요.'
      changed()
      throw no(error)
    }
  }
  /** 갱신하면 옛 토큰은 둘 다 바로 죽는다. 그래서 한 줄로 세워 하나씩만 답한다 */
  const token = (used) => (line = line.catch(() => {}).then(() => fresh(used)))

  /** 브라우저에서 열 주소를 준다. 허용하면 이 컴퓨터의 임시 주소로 돌아와 저장까지 한다 */
  async function start() {
    cancel()
    error = null
    const base = await api()
    const state = randomBytes(24).toString('base64url'), verifier = randomBytes(48).toString('base64url')
    const server = createServer()
    const mine = { url: null, close: () => (clearTimeout(timer), server.close()) }
    const timer = setTimeout(() => end('시간이 지나서 연결을 멈췄어요. 다시 눌러 주세요.'), wait).unref()
    const end = (why) => {
      if (login !== mine) return
      login = null
      error = why
      mine.close()
      changed()
    }
    login = mine
    try {
      await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok))
      server.unref()
      const redirect = `http://127.0.0.1:${server.address().port}/callback`
      const { client_id: clientId } = await post(base, '/oauth/register', { client_name: 'Orca', redirect_uris: [redirect], token_endpoint_auth_method: 'none' })
      if (login !== mine) throw no('연결을 취소했어요.')
      let taken = false
      server.on('request', async (req, res) => {
        const say = (status, title, text) => res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', connection: 'close' }).end(page(title, text))
        const back = new URL(req.url, redirect), q = back.searchParams
        // 내가 연 창에서 온 것만 받는다. 다른 요청은 기다리던 연결을 건드리지 못한다
        if (req.method !== 'GET' || back.pathname !== '/callback' || q.get('state') !== state || (q.has('iss') && q.get('iss') !== new URL(base).origin) || taken || login !== mine) return say(400, '연결 요청이 맞지 않아요', 'Orca 에서 다시 연결해 주세요.')
        taken = true
        try {
          if (!q.get('code')) throw no('브라우저에서 연결을 허용하지 않았어요.')
          const next = pack(base, clientId, await post(base, '/oauth/token', { grant_type: 'authorization_code', code: q.get('code'), code_verifier: verifier, client_id: clientId, redirect_uri: redirect }))
          if (login !== mine) throw no('연결을 취소했어요.')
          await secrets.set('token', JSON.stringify(next))
          await saved(base)
          say(200, '연결했어요', '이 창을 닫고 Orca 로 돌아가세요.')
          end(null)
        } catch (e) {
          say(400, '연결하지 못했어요', 'Orca 에서 다시 연결해 주세요.')
          end(e.message)
        }
      })
      const url = new URL('/oauth/authorize', base)
      url.search = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: redirect, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', state }).toString()
      mine.url = url.href
      changed()
      return { url: url.href }
    } catch (e) {
      end(e.message)
      throw e
    }
  }
  function cancel() {
    const was = login
    login = null
    was?.close()
  }
  return { token, start, cancel, status: () => ({ url: login?.url ?? null, error }) }
}
