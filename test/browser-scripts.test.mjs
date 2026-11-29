// browser.mjs and sodra-sign.mjs, run as the person would, against a real headless Chrome and a fake EDAS
// (test/fake-edas). Without Chrome or openssl the browser tests are skipped, saying why; REQUIRE_CHROME=1 (CI)
// makes that a failure instead.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, before, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { connect, waitFor } from '../plugins/company-accounting/scripts/cdp.mjs';
import { startFakeEdas } from './fake-edas/server.mjs';

const SCRIPTS = fileURLToPath(new URL('../plugins/company-accounting/scripts/', import.meta.url));
const CODE = '4' + '0'.repeat(10); // a made-up personal code, built here so that no 11-digit number is written down
const link = (rec) => `https://draudejai.sodra.lt/esd-forms/frm_sam_07/pgdf_0_ed.do?mode=edit&frm_rec_id=${rec}`;

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const paths =
    process.platform === 'darwin'
      ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
      : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].flatMap((name) =>
          (process.env.PATH ?? '').split(delimiter).map((dir) => join(dir, name)),
        );
  return paths.find((path) => existsSync(path));
}

function hasOpenssl() {
  try {
    execFileSync('openssl', ['version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

const chrome = process.platform === 'win32' ? undefined : findChrome();
const missing = !chrome ? 'no Chrome found (set CHROME_PATH)' : !hasOpenssl() ? 'no openssl to make a test certificate' : '';
const skip = missing && !process.env.REQUIRE_CHROME ? `browser tests skipped: ${missing}` : false;
if (skip) console.log(skip);

let home;
let port;
let wrapper;
let fake;

function run(script, args, env = {}) {
  const base = { ...process.env, HOME: home ?? process.env.HOME, CHROME_PATH: wrapper ?? '' };
  delete base.SIGNER_PERSONAL_CODE;
  return new Promise((resolve) => {
    execFile(process.execPath, [join(SCRIPTS, script), ...args], { env: { ...base, ...env }, timeout: 240_000 }, (error, stdout, stderr) =>
      resolve({ code: error ? error.code : 0, out: stdout + stderr }),
    );
  });
}

const freePort = () =>
  new Promise((resolve) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port: free } = server.address();
      server.close(() => resolve(String(free)));
    });
  });

const events = () => fake.state.events.splice(0);

// Presses a control in the EDAS portal tab, as the person would there.
async function pressInEdas(label, then) {
  const browser = await connect(port);
  const portal = ['/', '/edas-portal/home.do'];
  const info = (await browser.tabs()).find((t) => t.url.startsWith('https://draudejai.sodra.lt/') && portal.includes(new URL(t.url).pathname));
  const tab = await browser.attach(info.targetId);
  await tab.clickText(label);
  assert.ok(await waitFor(async () => (await tab.text()).includes(then), { timeout: 10_000 }), `no "${then}" after "${label}"`);
  browser.disconnect();
}

test('sodra-sign.mjs refuses links outside EDAS forms and bad arguments, with exit 2', async () => {
  const cases = [
    ['https://example.com/esd-forms/frm_sam_07/pgdf_0_ed.do', '--insurer', '1234567', '--check-only'],
    ['http://draudejai.sodra.lt/esd-forms/frm_sam_07/pgdf_0_ed.do', '--insurer', '1234567', '--check-only'],
    ['https://draudejai.sodra.lt/edas-portal/home.do', '--insurer', '1234567', '--check-only'],
    ['https://draudejai.sodra.lt.example.com/esd-forms/frm_sam_07/x', '--insurer', '1234567', '--check-only'],
    ['https://draudejai.sodra.lt@example.com/esd-forms/frm_sam_07/x', '--insurer', '1234567', '--check-only'],
    ['https://draudejai.sodra.lt/esd-forms/../edas-portal/home.do', '--insurer', '1234567', '--check-only'],
    [link(501), '--check-only'],
    [link(501), '--insurer', '12345', '--check-only'],
    [link(501), '--insurer', '1234567', '--personal-code', 'x'],
    [link(501), '--insurer', '1234567'],
    [],
  ];
  for (const args of cases) {
    const { code, out } = await run('sodra-sign.mjs', args);
    assert.equal(code, 2, `${args.join(' ')}\n${out}`);
  }
  const short = '9'.repeat(10);
  const { code, out } = await run('sodra-sign.mjs', [link(501), '--insurer', '1234567'], { SIGNER_PERSONAL_CODE: short });
  assert.equal(code, 2, out);
  assert.ok(!out.includes(short), 'the personal code was printed');
});

test('browser.mjs answers bad arguments with exit 2', async () => {
  for (const args of [[], ['open'], ['start', '--port', '80'], ['start', '--port', 'x']]) {
    const { code, out } = await run('browser.mjs', args);
    assert.equal(code, 2, `${args.join(' ')}\n${out}`);
  }
});

describe('with a headless Chrome and a fake EDAS', { skip }, () => {
  before(async () => {
    assert.ok(!missing, missing);
    home = mkdtempSync(join(tmpdir(), 'company-accounting-test-'));
    const key = join(home, 'key.pem');
    const cert = join(home, 'cert.pem');
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-subj', '/CN=draudejai.sodra.lt', '-days', '1'], {
      stdio: 'ignore',
    });
    fake = await startFakeEdas({ key: readFileSync(key), cert: readFileSync(cert) });
    port = await freePort();
    // CHROME_PATH for the scripts: the real Chrome, headless, reaching the fake for EDAS's own addresses.
    const flags = [
      '--headless=new',
      '--ignore-certificate-errors',
      `--host-resolver-rules=MAP draudejai.sodra.lt 127.0.0.1:${fake.port}, MAP pasirasymas.test 127.0.0.1:${fake.port}`,
      ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
      ...(process.platform === 'darwin' ? ['--use-mock-keychain'] : []),
    ];
    const quote = (s) => `'${s.replaceAll("'", "'\\''")}'`;
    wrapper = join(home, 'chrome');
    writeFileSync(wrapper, `#!/bin/sh\nexec ${[chrome, ...flags].map(quote).join(' ')} "$@"\n`);
    chmodSync(wrapper, 0o755);
  });

  beforeEach(() => fake && events());

  after(async () => {
    if (port) await run('browser.mjs', ['stop', '--port', port]);
    await fake?.close();
    if (home) rmSync(home, { recursive: true, force: true });
  });

  test('start opens EDAS in a Chrome of its own; status says it is not signed in', async () => {
    const started = await run('browser.mjs', ['start', '--port', port]);
    assert.equal(started.code, 0, started.out);
    assert.match(started.out, /Sign in there yourself/);
    assert.ok(existsSync(join(home, '.company-accounting', 'chrome')), 'no profile under the home folder');
    const status = await run('browser.mjs', ['status', '--port', port]);
    assert.equal(status.code, 1, status.out);
    assert.match(status.out, /Not signed in/);
  });

  test('status says signed in once EDAS shows "Atsijungti"', async () => {
    await pressInEdas('Prisijungti', 'Atsijungti');
    const status = await run('browser.mjs', ['status', '--port', port]);
    assert.equal(status.code, 0, status.out);
    assert.match(status.out, /Signed in to EDAS/);
  });

  test('--check-only reads the draft, presses Tikrinti and stops', async () => {
    const { code, out } = await run('sodra-sign.mjs', [link(501), '--insurer', '1234567', '--check-only', '--port', port]);
    assert.equal(code, 0, out);
    assert.match(out, /DRAFT insurer 1234567, period 2026-11, income 2000\.00, contributions 35\.40/);
    assert.match(out, /CHECK OK/);
    assert.deepEqual(events(), ['check 501']);
  });

  test('another employer\'s draft is refused before anything is pressed', async () => {
    const { code, out } = await run('sodra-sign.mjs', [link(501), '--insurer', '7654321', '--port', port], { SIGNER_PERSONAL_CODE: CODE });
    assert.equal(code, 1, out);
    assert.match(out, /not 7654321's: nothing was pressed/);
    assert.deepEqual(events(), []);
  });

  test('errors found by Tikrinti stop it, with the page\'s text', async () => {
    const { code, out } = await run('sodra-sign.mjs', [link(502), '--insurer', '1234567', '--port', port], { SIGNER_PERSONAL_CODE: CODE });
    assert.equal(code, 1, out);
    assert.match(out, /CHECK FAILED/);
    assert.match(out, /Rasta klaidų: 1\. 15 laukas/);
    assert.deepEqual(events(), ['check 502']);
  });

  test('checks, signs with the mobile signature, shows the code and submits', async () => {
    const { code, out } = await run('sodra-sign.mjs', [link(501), '--insurer', '1234567', '--port', port], { SIGNER_PERSONAL_CODE: CODE });
    assert.equal(code, 0, out);
    const at = (pattern) => out.search(pattern);
    assert.ok(at(/CHECK OK/) < at(/VERIFICATION CODE 4821\n/) && at(/VERIFICATION CODE/) < at(/SIGNED/), out);
    assert.match(out, /SUBMITTED: Dokumentas pateiktas\. Jis tikrinamas\./);
    assert.deepEqual(events(), ['check 501', 'sign 501', 'signer 501 mobili', 'submit 1501 reg=11']);
    assert.equal(fake.state.personCodes.get('501'), CODE);
    assert.ok(!out.includes(CODE), 'the personal code was printed');
  });

  test('a signing left half done is cancelled first; --reg sets the registration number', async () => {
    const args = [link(503), '--insurer', '1234567', '--reg', 'SAM-11', '--port', port];
    const { code, out } = await run('sodra-sign.mjs', args, { SIGNER_PERSONAL_CODE: CODE });
    assert.equal(code, 0, out);
    assert.match(out, /left half done/);
    assert.match(out, /PAGE SAID: Ar tikrai norite atšaukti pasirašymą\?/);
    assert.deepEqual(events(), ['cancel 503', 'check 503', 'sign 503', 'signer 503 mobili', 'submit 1503 reg=SAM-11']);
  });

  test('an expired signing stops it, with the page\'s text and the personal code masked', async () => {
    const { code, out } = await run('sodra-sign.mjs', [link(504), '--insurer', '1234567', '--port', port], { SIGNER_PERSONAL_CODE: CODE });
    assert.equal(code, 1, out);
    assert.match(out, /SIGN FAILED/);
    assert.match(out, /EXPIRED\)\. Asmens kodas <asmens kodas>/);
    assert.ok(!out.includes(CODE), 'the personal code was printed');
    assert.deepEqual(events(), ['check 504', 'sign 504', 'signer 504 mobili']);
  });

  test('signed out of EDAS: status and sodra-sign say so', async () => {
    await pressInEdas('Atsijungti', 'Prisijungti');
    const status = await run('browser.mjs', ['status', '--port', port]);
    assert.equal(status.code, 1, status.out);
    const { code, out } = await run('sodra-sign.mjs', [link(501), '--insurer', '1234567', '--check-only', '--port', port]);
    assert.equal(code, 1, out);
    assert.match(out, /not signed in to EDAS/);
    assert.deepEqual(events(), []);
  });

  test('stop closes that Chrome', async () => {
    const stopped = await run('browser.mjs', ['stop', '--port', port]);
    assert.equal(stopped.code, 0, stopped.out);
    assert.ok(await waitFor(async () => (await run('browser.mjs', ['status', '--port', port])).out.includes('Not running'), { timeout: 10_000 }));
  });
});
