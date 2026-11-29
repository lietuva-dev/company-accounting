#!/usr/bin/env node
// The person's own Chrome for EDAS: a profile of its own, the DevTools port on 127.0.0.1 only.
//   node browser.mjs start|status|stop [--port 9333]
// start opens https://draudejai.sodra.lt/ for the person to sign in; status says whether EDAS is signed in.
// CHROME_PATH overrides where Chrome is. Exit: 0 done (status: signed in), 1 not, 2 usage.
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { connect, waitFor } from './cdp.mjs';

const EDAS = 'https://draudejai.sodra.lt/';
const PROFILE = join(homedir(), '.company-accounting', 'chrome');
const HERE = relative(process.cwd(), process.argv[1]);
const ME = `node ${HERE.startsWith('..') ? process.argv[1] : HERE}`;
const USAGE = `usage: ${ME} start|status|stop [--port 9333]`;

class UsageError extends Error {
  name = 'UsageError';
}

function findChrome() {
  const env = process.env;
  if (env.CHROME_PATH) return env.CHROME_PATH;
  const candidates = {
    darwin: [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      join(homedir(), 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
    ],
    win32: [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA]
      .filter(Boolean)
      .map((dir) => join(dir, 'Google', 'Chrome', 'Application', 'chrome.exe')),
  }[process.platform] ?? (env.PATH ?? '').split(delimiter).flatMap((dir) =>
    ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].map((name) => join(dir, name)),
  );
  return candidates.find((path) => existsSync(path));
}

async function edasTab(chrome) {
  const tab = (await chrome.tabs()).find((t) => t.url.startsWith(EDAS));
  return tab && chrome.attach(tab.targetId);
}

// Page.bringToFront raises the tab; on macOS the window is raised too, where the system allows it.
async function bringForward(chrome, tab) {
  await tab.bringToFront();
  if (process.platform !== 'darwin') return;
  const { processInfo } = await chrome.send('SystemInfo.getProcessInfo').catch(() => ({ processInfo: [] }));
  const pid = processInfo.find((p) => p.type === 'browser')?.id;
  if (!pid) return;
  const script = `tell application "System Events" to set frontmost of (first process whose unix id is ${pid}) to true`;
  await new Promise((resolve) => execFile('osascript', ['-e', script], { timeout: 5000 }, resolve));
}

async function start(port) {
  let chrome = await connect(port).catch(() => undefined);
  if (!chrome) {
    const path = findChrome();
    if (!path || !existsSync(path)) {
      console.log('Chrome not found: install Google Chrome, or set CHROME_PATH to it.');
      return 1;
    }
    mkdirSync(PROFILE, { recursive: true, mode: 0o700 });
    const args = [
      `--user-data-dir=${PROFILE}`,
      `--remote-debugging-port=${port}`,
      '--remote-debugging-address=127.0.0.1',
      '--no-first-run',
      '--no-default-browser-check',
      EDAS,
    ];
    const child = spawn(path, args, { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
    chrome = await waitFor(() => connect(port), { timeout: 20_000 });
    if (!chrome) {
      console.log(`Chrome did not open port ${port}: close what uses it, or choose another with --port.`);
      return 1;
    }
  }
  const tab = (await waitFor(() => edasTab(chrome), { timeout: 10_000 })) ?? (await chrome.open(EDAS));
  await bringForward(chrome, tab);
  const portArg = port === 9333 ? '' : ` --port ${port}`;
  console.log(`EDAS is open in Chrome (port ${port}, profile ${PROFILE}).`);
  console.log('Sign in there yourself and choose the employer.');
  console.log(`Then check: ${ME} status${portArg}. Close it when done: ${ME} stop${portArg}`);
  return 0;
}

async function status(port) {
  const chrome = await connect(port).catch(() => undefined);
  if (!chrome) {
    console.log(`Not running on port ${port}. Start it: ${ME} start`);
    return 1;
  }
  const tabs = (await chrome.tabs()).filter((t) => t.url.startsWith(EDAS));
  if (!tabs.length) {
    console.log(`No EDAS tab. Open one: ${ME} start`);
    return 1;
  }
  for (const { targetId } of tabs) {
    const tab = await chrome.attach(targetId);
    if ((await tab.text()).includes('Atsijungti')) {
      console.log('Signed in to EDAS.');
      return 0;
    }
  }
  console.log('Not signed in: sign in to EDAS in that Chrome.');
  return 1;
}

async function stop(port) {
  const chrome = await connect(port).catch(() => undefined);
  if (!chrome) {
    console.log(`Not running on port ${port}.`);
    return 0;
  }
  await chrome.send('Browser.close').catch(() => {});
  console.log('Closed.');
  return 0;
}

function parseCli() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { port: { type: 'string', default: '9333' } } });
  const port = Number(values.port);
  if (!/^\d+$/.test(values.port) || port < 1024 || port > 65535) throw new UsageError('--port is a number from 1024 to 65535');
  const command = { start, status, stop }[positionals[0]];
  if (positionals.length !== 1 || !command) throw new UsageError('start, status or stop');
  return () => command(port);
}

try {
  const run = parseCli();
  process.exit(await run());
} catch (error) {
  if (error instanceof UsageError || error.code?.startsWith('ERR_PARSE_ARGS')) {
    console.error(`${error.message}\n${USAGE}`);
    process.exit(2);
  }
  console.log(`Failed: ${error.message}`);
  process.exit(1);
}
