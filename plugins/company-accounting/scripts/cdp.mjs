// A tiny Chrome DevTools Protocol client for the scripts that drive the person's own Chrome.
// Node 22+ (built-in fetch and WebSocket), no dependencies. Frames in other processes are reached too.

export class CdpError extends Error {
  name = 'CdpError';
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Calls `probe` until it gives something truthy or `timeout` ms pass; returns its last value. */
export async function waitFor(probe, { timeout, every = 500 }) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await probe().catch(() => undefined);
    if (value || Date.now() >= end) return value;
    await sleep(every);
  }
}

/** Connects to the Chrome whose DevTools port is 127.0.0.1:`port`. */
export async function connect(port) {
  let info;
  try {
    info = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  } catch {
    throw new CdpError(`no Chrome on 127.0.0.1:${port}`);
  }
  const ws = new WebSocket(info.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new CdpError(`cannot connect to Chrome on 127.0.0.1:${port}`));
  });
  return new Browser(ws);
}

class Browser {
  #ws;
  #next = 1;
  #pending = new Map();
  #listeners = new Set();

  constructor(ws) {
    this.#ws = ws;
    ws.onmessage = (event) => this.#receive(JSON.parse(event.data));
    ws.onclose = () => {
      for (const [id, call] of this.#pending) {
        this.#settle(id);
        call.reject(new CdpError('Chrome closed the connection'));
      }
    };
  }

  #receive(message) {
    const call = this.#pending.get(message.id);
    if (!call) {
      // A frame that went away takes its session along: calls still waiting there get no answer.
      if (message.method === 'Target.detachedFromTarget') this.#drop(message.params.sessionId, 'the frame went away');
      for (const listener of this.#listeners) listener(message);
      return;
    }
    this.#settle(message.id);
    if (message.error) call.reject(new CdpError(`${call.method}: ${message.error.message}`));
    else call.resolve(message.result);
  }

  #settle(id) {
    clearTimeout(this.#pending.get(id).timer);
    this.#pending.delete(id);
  }

  #drop(sessionId, why) {
    for (const [id, call] of this.#pending) {
      if (call.sessionId !== sessionId) continue;
      this.#settle(id);
      call.reject(new CdpError(`${call.method}: ${why}`));
    }
  }

  /** Sends one command; errors name the method only, never its parameters. */
  send(method, params = {}, sessionId = undefined, timeout = 30_000) {
    if (this.#ws.readyState !== WebSocket.OPEN) return Promise.reject(new CdpError('not connected to Chrome'));
    const id = this.#next++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#settle(id);
        reject(new CdpError(`${method}: no answer from Chrome`));
      }, timeout);
      timer.unref();
      this.#pending.set(id, { method, sessionId, resolve, reject, timer });
      this.#ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }

  on(listener) {
    this.#listeners.add(listener);
  }

  /** The open tabs: [{ targetId, url, title }]. */
  async tabs() {
    const { targetInfos } = await this.send('Target.getTargets');
    return targetInfos.filter((target) => target.type === 'page');
  }

  async open(url) {
    const { targetId } = await this.send('Target.createTarget', { url });
    return this.attach(targetId);
  }

  async attach(targetId) {
    const tab = new Tab(this, targetId);
    await tab.start();
    return tab;
  }

  disconnect() {
    this.#ws.close();
  }
}

class Tab {
  #browser;
  #sessions = new Set();
  #contexts = new Map();
  #loads = new Set();

  /** Decides each JavaScript dialog (alert, confirm): return true to accept it. Default: dismiss. */
  onDialog = () => false;

  constructor(browser, targetId) {
    this.#browser = browser;
    this.id = targetId;
  }

  async start() {
    const { sessionId } = await this.#browser.send('Target.attachToTarget', { targetId: this.id, flatten: true });
    this.session = sessionId;
    this.#browser.on((message) => this.#event(message));
    await this.#watch(sessionId);
  }

  // Each frame's page world is tracked, in this tab's session and in each frame that runs in a process of its own.
  async #watch(sessionId) {
    this.#sessions.add(sessionId);
    const send = (method, params) => this.#browser.send(method, params, sessionId);
    await Promise.all([
      send('Page.enable'),
      send('Runtime.enable'),
      send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }),
    ]);
  }

  #forget(sessionId) {
    for (const [key, context] of this.#contexts) if (context.sessionId === sessionId) this.#contexts.delete(key);
  }

  #event({ method, params, sessionId }) {
    if (!this.#sessions.has(sessionId)) return;
    switch (method) {
      case 'Runtime.executionContextCreated': {
        const { id, auxData } = params.context;
        if (auxData?.isDefault) this.#contexts.set(`${sessionId} ${id}`, { sessionId, id, frameId: auxData.frameId });
        break;
      }
      case 'Runtime.executionContextDestroyed':
        this.#contexts.delete(`${sessionId} ${params.executionContextId}`);
        break;
      case 'Runtime.executionContextsCleared':
        this.#forget(sessionId);
        break;
      case 'Target.attachedToTarget':
        if (params.targetInfo.type === 'iframe') this.#watch(params.sessionId).catch(() => {});
        break;
      case 'Target.detachedFromTarget':
        this.#sessions.delete(params.sessionId);
        this.#forget(params.sessionId);
        break;
      case 'Page.javascriptDialogOpening': {
        const accept = params.type === 'beforeunload' || this.onDialog(params) === true;
        this.#browser.send('Page.handleJavaScriptDialog', { accept }, sessionId).catch(() => {});
        break;
      }
      case 'Page.loadEventFired':
        if (sessionId === this.session) for (const done of this.#loads) done();
        break;
    }
  }

  async #call(context, fn, args = []) {
    const { result, exceptionDetails } = await this.#browser.send(
      'Runtime.callFunctionOn',
      {
        functionDeclaration: String(fn),
        executionContextId: context.id,
        arguments: args.map((value) => ({ value })),
        returnByValue: true,
        awaitPromise: true,
      },
      context.sessionId,
      10_000,
    );
    if (exceptionDetails) {
      throw new CdpError(`page script failed: ${exceptionDetails.exception?.description?.split('\n')[0] ?? exceptionDetails.text}`);
    }
    return result.value;
  }

  /** The tab's frames, the top one first: [{ url, context }]. */
  async frames() {
    const found = [];
    for (const context of this.#contexts.values()) {
      try {
        found.push({ url: await this.#call(context, () => location.href), context });
      } catch {
        // a frame that just went away
      }
    }
    const top = (frame) => (frame.context.frameId === this.id ? 1 : 0);
    return found.sort((a, b) => top(b) - top(a));
  }

  async #frame(part) {
    const frames = await this.frames();
    const found = part === undefined ? frames.find((f) => f.context.frameId === this.id) : frames.find((f) => f.url.includes(part));
    if (!found) throw new CdpError(part === undefined ? 'the tab shows no page' : `no frame with "${part}" in its address`);
    return found;
  }

  /** Runs fn(...args) in the frame whose address contains `frame` (the top frame when omitted). */
  async evaluate(fn, args = [], frame = undefined) {
    const { context } = await this.#frame(frame);
    return this.#call(context, fn, args);
  }

  /** Each frame's visible text, the top frame first: [{ url, text }]. */
  async frameTexts() {
    const texts = [];
    for (const { url, context } of await this.frames()) {
      try {
        texts.push({ url, text: await this.#call(context, () => document.body?.innerText ?? '') });
      } catch {
        // a frame that just went away
      }
    }
    return texts;
  }

  /** All the tab's visible text, frames included. */
  async text() {
    return (await this.frameTexts()).map((frame) => frame.text).join('\n');
  }

  async url() {
    const { targetInfo } = await this.#browser.send('Target.getTargetInfo', { targetId: this.id });
    return targetInfo.url;
  }

  async goto(url, timeout = 30_000) {
    const loaded = new Promise((resolve) => {
      const done = () => {
        this.#loads.delete(done);
        resolve();
      };
      this.#loads.add(done);
      setTimeout(done, timeout).unref();
    });
    const { errorText } = await this.#browser.send('Page.navigate', { url }, this.session);
    if (errorText) throw new CdpError(`cannot open ${url}: ${errorText}`);
    await loaded;
  }

  async has(selector, frame = undefined) {
    return this.evaluate((css) => document.querySelector(css) !== null, [selector], frame);
  }

  /** Presses the first visible link or button whose text (or value) is `text`, else one that contains it. */
  async clickText(text, frame = undefined) {
    if (!(await this.evaluate(clickByText, [text], frame))) throw new CdpError(`no "${text}" to press`);
  }

  async clickCss(selector, frame = undefined) {
    if (!(await this.evaluate(clickBySelector, [selector], frame))) throw new CdpError(`no ${selector} to press`);
  }

  /** Ticks a radio button or checkbox. */
  async check(selector, frame = undefined) {
    if (!(await this.evaluate(checkBySelector, [selector], frame))) throw new CdpError(`no ${selector} to choose`);
  }

  async fill(selector, value, frame = undefined) {
    if (!(await this.evaluate(fillField, [selector, value], frame))) throw new CdpError(`no ${selector} to fill`);
  }

  async bringToFront() {
    await this.#browser.send('Page.bringToFront', {}, this.session);
  }
}

// These run inside the page. The click waits for this call to return: it may navigate away.

function clickByText(text) {
  const label = (el) => (el.innerText || el.value || '').replace(/\s+/g, ' ').trim();
  const shown = [...document.querySelectorAll('a, button, input[type=button], input[type=submit], [role=button]')].filter(
    (el) => el.getClientRects().length > 0,
  );
  const el = shown.find((e) => label(e) === text) ?? shown.find((e) => label(e).includes(text));
  if (!el) return false;
  el.scrollIntoView({ block: 'center' });
  setTimeout(() => el.click(), 0);
  return true;
}

function clickBySelector(selector) {
  const el = document.querySelector(selector);
  if (!el) return false;
  el.scrollIntoView({ block: 'center' });
  setTimeout(() => el.click(), 0);
  return true;
}

function checkBySelector(selector) {
  const el = document.querySelector(selector);
  if (!el) return false;
  if (!el.checked) el.click();
  return el.checked;
}

function fillField(selector, value) {
  const el = document.querySelector(selector);
  if (!el) return false;
  el.focus();
  el.value = value;
  for (const type of ['input', 'change']) el.dispatchEvent(new Event(type, { bubbles: true }));
  return true;
}
