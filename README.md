# Prober for Orca

에이전트가 코드를 **왜 이렇게 썼는지** 코드 줄 옆에 남기고, PR 을 열기 전부터 팀과 설명과 댓글을 주고받는 [Orca](https://github.com/stablyai/orca) 플러그인이에요. 팀과 나누는 곳은 [Prober](https://prober.im) 예요.

![코드 옆에 붙은 설명과 줄 설명](assets/review.png)

## 설치

```bash
orca plugin install goluter/orca-prober
```

Orca 1.4.276 이상, `git`, Node 20 이상이 필요해요. 설치한 뒤에 **새로 연** 에이전트 세션부터 이유를 남겨요.

## 어떻게 쓰나요

1. Orca 에서 에이전트에게 일을 시켜요. 에이전트가 코드를 고치면서 `note_why` 로 이유를 남겨요.
2. 오른쪽 사이드바의 Prober 에서 「코드와 함께 보기」 를 눌러요. 설명은 코드 옆에 있고, 이유가 없는 코드는 따로 보여요.
3. 설명을 고치거나 줄 번호를 눌러 그 줄에 설명을 달아요. 댓글은 초안으로 모아 둘 수 있어요.
4. 「팀에 공유」 를 누르면 Prober 의 변경(PR) 목록에 「PR 전」 으로 보여요. 콘솔에서 단 댓글과 고친 설명이 Orca 로 돌아와요.
5. PR 을 열면 같은 항목에 번호가 붙어요. 설명과 댓글은 그대로예요.

코드 위쪽에 줄이 늘어도 설명은 같은 코드에 붙어 있어요. 설명한 코드가 바뀌면 「코드가 바뀜」, 없어지면 「코드가 없어짐」 으로 알려요.

## 무엇이 어디에 있나요

| | |
|---|---|
| 공유 전 | 이 컴퓨터에만. `<레포>/.prober/changes/` 이고 git 에는 안 잡혀요 |
| 공유할 때 보내는 것 | 저장소 이름, 브랜치, 바뀐 파일 이름, 설명, 설명이 붙은 코드 조각, 이유 없는 코드 조각, 파트별 리뷰. git 에 추가하지 않은 파일은 설명을 쓴 것만 보내요 |
| 공유한 뒤 | 사람이 고친 설명과 코드 자리는 바로 보내고, 에이전트가 새로 쓴 설명은 「올리기」 를 눌러야 보내요 |
| 토큰 | Orca 의 비밀 저장소에만. 에이전트 도구는 토큰도 네트워크도 안 써요 |

같은 설명을 두 곳에서 고치면 나중에 고친 글이 남고, 앞서 고친 글로 되돌릴 수 있어요.

## 에이전트가 쓰는 도구

| 도구 | 하는 일 |
|---|---|
| `note_why` | 코드 줄 범위에 무엇을 · 왜 · 줄 설명을 남겨요. 사람이 고친 설명은 덮지 않아요 |
| `list_changes` | 바뀐 코드, 이유 없는 조각, 다시 볼 설명, 팀 댓글을 봐요 |
| `put_review` | 제목 · 요약 · 파트별 리뷰 포인트를 정리해요 |

Claude Code 에서 이유를 빠뜨리지 않게 하려면 Stop 훅을 걸어요. 이 세션이 코드를 고쳤는데 이유 없는 코드가 남으면 끝나기 전에 한 번 되물어요.

```json
{ "hooks": { "Stop": [{ "hooks": [{ "type": "command", "timeout": 20, "command": "p=$(cat ~/.prober/mcp-server 2>/dev/null) && node \"${p%server.mjs}stop-hook.mjs\" || true" }] }] } }
```

## 아직 안 되는 것

- 공유한 것을 거둬들이기
- SSH · WSL 작업 공간
- 파트 댓글, 리뷰 포인트 수정과 삭제

## 개발

빌드가 없어요. 고치면 Orca 가 다시 읽어요.

```bash
orca plugin dev load .
orca plugin test .
orca plugin check .
```

`core/` 는 워커와 MCP 서버가 같이 쓰는 로직, `mcp/` 는 에이전트 쪽, `src/` 는 워커와 사이드바, `editor/` 는 전용 화면이에요.

MIT. Verdict([selenehyun/orca-verdict](https://github.com/selenehyun/orca-verdict)) 의 구조에서 배웠어요. 가져온 코드는 MCP 서버 위치를 찾는 방식 하나예요. Copyright (c) 2026 selenehyun, MIT.
