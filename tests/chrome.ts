/** Drives Chrome or Chromium over its own protocol, with nothing but Node. For tests and for screenshots. */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PLACES = [
  process.env['CHROME'],
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
];
export const chromePath = PLACES.find((p) => p && existsSync(p));

export interface Page {
  /** The value of an expression in the page. */
  readonly run: (expression: string) => Promise<any>;
  readonly until: (expression: string, seconds?: number) => Promise<void>;
  readonly click: (x: number, y: number) => Promise<void>;
  readonly press: (selector: string) => Promise<void>;
  readonly picture: () => Promise<Buffer>;
  /** Where files go that the page saves. */
  readonly saved: string;
  /** Addresses that the page asked for, and errors in it. */
  readonly requests: readonly string[];
  readonly errors: readonly string[];
  readonly close: () => Promise<void>;
}

export async function openPage(url: string, size: { width: number; height: number; scale?: number; mobile?: boolean; /** Leaves the dialog of the first opening. */ greet?: boolean }): Promise<Page> {
  const folder = mkdtempSync(join(tmpdir(), 'chrome-'));
  const child = spawn(chromePath!, ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${folder}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const address = await new Promise<string>((resolve, reject) => {
    let text = '';
    child.stderr.on('data', (d) => {
      text += d;
      const found = /listening on ws:\/\/([^/]+)\//.exec(text);
      if (found) resolve(found[1]!);
    });
    child.on('exit', () => reject(new Error(`Chrome ended: ${text}`)));
  });
  const targets = (await (await fetch(`http://${address}/json`)).json()) as { type: string; webSocketDebuggerUrl: string }[];
  const socket = new WebSocket(targets.find((t) => t.type === 'page')!.webSocketDebuggerUrl);
  await new Promise((resolve) => socket.addEventListener('open', resolve, { once: true }));
  const waiting = new Map<number, (reply: any) => void>();
  const requests: string[] = [];
  const errors: string[] = [];
  let id = 0;
  let loaded = (): void => undefined;
  socket.addEventListener('message', ({ data }) => {
    const m = JSON.parse(String(data));
    if (m.id) waiting.get(m.id)?.(m);
    else if (m.method === 'Network.requestWillBeSent') requests.push(m.params.request.url);
    else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === 'Page.loadEventFired') loaded();
  });
  const send = (method: string, params: object = {}): Promise<any> =>
    new Promise((resolve, reject) => {
      waiting.set(++id, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
      socket.send(JSON.stringify({ id, method, params }));
    });
  for (const part of ['Page', 'Runtime', 'Network']) await send(`${part}.enable`);
  // Saved files go to a folder of their own. Otherwise Chrome may wait for an answer.
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: join(folder, 'saved') });
  await send('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: size.scale ?? 1, mobile: size.mobile ?? false });
  const ready = new Promise<void>((resolve) => (loaded = resolve));
  await send('Page.navigate', { url });
  await ready;

  const run = async (expression: string): Promise<any> => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  const click = async (x: number, y: number): Promise<void> => {
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  };
  if (!size.greet) await run(`document.getElementById('welcome').close()`);
  return {
    run,
    click,
    requests,
    errors,
    saved: join(folder, 'saved'),
    press: async (selector) => {
      const at = await run(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.scrollIntoView({ block: 'nearest' }); const b = e.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; })()`);
      await click(at[0], at[1]);
    },
    until: async (expression, seconds = 60) => {
      const end = Date.now() + seconds * 1000;
      while (!(await run(expression))) {
        if (Date.now() > end) throw new Error(`never true: ${expression}`);
        await new Promise((r) => setTimeout(r, 100));
      }
    },
    picture: async () => Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'),
    close: async () => {
      const ended = new Promise((resolve) => child.on('exit', resolve));
      void send('Browser.close').catch(() => undefined);
      const late = setTimeout(() => child.kill('SIGKILL'), 5000);
      await ended;
      clearTimeout(late);
      socket.close();
      rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
}
