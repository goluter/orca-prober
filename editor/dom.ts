type Child = Node | string | null | undefined | false | Child[]
type Props = Record<string, unknown>
/** 글은 전부 textNode 로 들어간다: 설명 · 댓글 · 코드에 든 HTML 이 실행되지 않는다 */
export const el = (tag: string, props?: Props | null, ...children: Child[]): HTMLElement => build(document.createElement(tag), props, children)
export const svg = (tag: string, props?: Props | null, ...children: Child[]) => build(document.createElementNS('http://www.w3.org/2000/svg', tag), props, children)
function build<E extends Element>(e: E, props: Props | null | undefined, children: Child[]): E {
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener)
    else if (k === 'value') (e as unknown as HTMLTextAreaElement).value = String(v)
    else e.setAttribute(k, v === true ? '' : String(v))
  }
  const add = (c: Child): void => (Array.isArray(c) ? c.forEach(add) : c ? void e.append(c) : undefined)
  add(children)
  return e
}
