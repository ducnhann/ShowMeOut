import { runInNewContext } from 'node:vm';
import { mcpAppHtml } from '../../apps/api/mcp-app-view.ts';

// Runs the real view script against a minimal DOM and a fake host speaking the MCP Apps postMessage protocol.
export class FakeNode {
  children: FakeNode[] = []; className = ''; ownText = ''; attributes: Record<string, string> = {};
  listeners: Record<string, ((event?: unknown) => void)[]> = {};
  classList = { add: () => {}, remove: () => {} };
  [key: string]: unknown;
  constructor(public tag: string) {}
  get firstChild(): FakeNode | null { return this.children[0] ?? null; }
  appendChild(child: FakeNode) { this.children.push(child); return child; }
  removeChild(child: FakeNode) { this.children = this.children.filter(node => node !== child); return child; }
  get textContent(): string { return [this.ownText, ...this.children.map(child => child.textContent)].filter(Boolean).join(' '); }
  set textContent(value: string) { this.ownText = value; this.children = []; }
  setAttribute(name: string, value: string) { this.attributes[name] = value; }
  addEventListener(type: string, listener: (event?: unknown) => void) { (this.listeners[type] ??= []).push(listener); }
  fire(type: string) { for (const listener of this.listeners[type] ?? []) listener(); }
  getBoundingClientRect() { return { height: 100 }; }
  find(match: (node: FakeNode) => boolean): FakeNode | undefined {
    if (match(this)) return this;
    for (const child of this.children) { const found = child.find(match); if (found) return found; }
    return undefined;
  }
}

export type Posted = { id?: number; method?: string; params?: Record<string, any> };
const last = (posted: Posted[], method: string) => [...posted].reverse().find(message => message.method === method)!;

// fastWatch: the view re-reads an unconfirmed checkout every 4 seconds; a test that waits for that runs the 4-second timer in 25 ms.
export function mountView(onPost: (message: Posted) => void = () => {}, options: { fastWatch?: boolean } = {}) {
  const app = new FakeNode('main'); const root = new FakeNode('html');
  const posted: Posted[] = [];
  const listeners: Record<string, ((event: unknown) => void)[]> = {};
  let focused = true;
  const setFocus = (value: boolean) => {
    focused = value;
    for (const listener of listeners[value ? 'focus' : 'blur'] ?? []) listener({});
  };
  const parent = { postMessage: (message: Posted) => { posted.push(message); onPost(message); } };
  const window: Record<string, unknown> = {
    parent, addEventListener: (type: string, listener: (event: unknown) => void) => { (listeners[type] ??= []).push(listener); } };
  const document = { hasFocus: () => focused, getElementById: () => app, createElement: (tag: string) => new FakeNode(tag),
    createElementNS: (_namespace: string, tag: string) => new FakeNode(tag), documentElement: root };
  Object.assign(window, { window, document, requestAnimationFrame: () => 0, Intl, Date, Promise, Math, Uint8Array, JSON,
    setTimeout: (run: () => void, ms: number) => { const timer = setTimeout(run, options.fastWatch && ms === 4000 ? 25 : ms); timer.unref(); return timer; }, clearTimeout });
  const script = /<script>([\s\S]*)<\/script>/.exec(mcpAppHtml)![1]!;
  runInNewContext(script, window);
  const send = (data: Record<string, unknown>) => { for (const listener of listeners.message ?? []) listener({ source: parent, data: { jsonrpc: '2.0', ...data } }); };
  const notify = (method: string, params: unknown) => send({ method, params });
  const reply = (method: string, result: unknown, error?: unknown) =>
    send({ id: last(posted, method).id, ...(error ? { error } : { result }) });
  return { app, root, posted, send, notify, reply, setFocus, text: () => app.textContent };
}
export const tick = () => new Promise(resolve => setImmediate(resolve));
