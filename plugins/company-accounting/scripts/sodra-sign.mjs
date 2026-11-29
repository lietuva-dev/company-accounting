#!/usr/bin/env node
// Checks, signs with the mobile signature and submits one Sodra EDAS draft, in the person's own Chrome started
// by browser.mjs and signed in to EDAS. Unofficial. Nothing is signed without the signer's PIN on their phone.
//
//   node sodra-sign.mjs <draft link> --insurer <7 digits> [--reg <text>] [--check-only] [--port 9333]
//
// The signer's personal code comes only from SIGNER_PERSONAL_CODE or a hidden prompt in a terminal; it is never
// printed or written. Every step stops, and prints what the page shows, when the page is not what it expects.
// Exit: 0 submitted (--check-only: checked), 1 failed or stopped, 2 usage.
import { parseArgs } from 'node:util';
import { connect, sleep, waitFor } from './cdp.mjs';

const EDAS = 'https://draudejai.sodra.lt';
const FORMS = `${EDAS}/esd-forms/`;
const SIGNING_TIME = 180_000;
const USAGE = 'usage: node sodra-sign.mjs <draft link> --insurer <7 digits> [--reg <text>] [--check-only] [--port 9333]';

class UsageError extends Error {
  name = 'UsageError';
}

/** The page is not what this step expects; `text` is what it shows instead. */
class StopError extends Error {
  name = 'StopError';
  constructor(message, text = undefined) {
    super(message);
    this.text = text;
  }
}

let secret; // the signer's personal code, kept out of every line printed
let tab;

const mask = (text) => {
  const masked = String(text).replace(/(?<!\d)\d{11}(?!\d)/g, '<asmens kodas>');
  return secret ? masked.replaceAll(secret, '<asmens kodas>') : masked;
};
const say = (line) => console.log(mask(line));

function parseCli() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      insurer: { type: 'string' },
      reg: { type: 'string' },
      'check-only': { type: 'boolean', default: false },
      port: { type: 'string', default: '9333' },
    },
  });
  if (positionals.length !== 1) throw new UsageError('one draft link, from sodra_status');
  let link;
  try {
    link = new URL(positionals[0]);
  } catch {
    throw new UsageError('the draft link is not a link');
  }
  const form = link.pathname.split('/')[2] ?? '';
  if (link.origin !== EDAS || link.username || link.password || !link.href.startsWith(FORMS) || !/^[\w-]+$/.test(form)) {
    throw new UsageError(`refused: only draft links under ${FORMS}`);
  }
  if (!/^\d{7}$/.test(values.insurer ?? '')) throw new UsageError('--insurer <the employer\'s 7-digit Sodra insurer code>');
  if (values.reg !== undefined && !values.reg.trim()) throw new UsageError('--reg needs a registration number');
  const port = Number(values.port);
  if (!/^\d+$/.test(values.port) || port < 1024 || port > 65535) throw new UsageError('--port is a number from 1024 to 65535');
  const checkOnly = values['check-only'];
  if (!checkOnly && process.env.SIGNER_PERSONAL_CODE === undefined && !process.stdin.isTTY) {
    throw new UsageError('set SIGNER_PERSONAL_CODE, or run this in a terminal to type the personal code');
  }
  return { link: link.href, form, insurer: values.insurer, reg: values.reg?.trim(), checkOnly, port };
}

function signerCode(code) {
  if (!/^\d{11}$/.test(code)) throw new UsageError('the personal code is 11 digits');
  secret = code;
  return code;
}

function askHidden(question) {
  return new Promise((resolve, reject) => {
    const { stdin, stderr } = process;
    let typed = '';
    const finish = (then) => {
      stdin.off('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      stderr.write('\n');
      then();
    };
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') return finish(() => resolve(typed));
        if (ch === '\u0003') return finish(() => reject(new UsageError('cancelled')));
        typed = ch === '\u007f' || ch === '\b' ? typed.slice(0, -1) : typed + ch;
      }
    };
    stdin.setRawMode(true); // before the question: nothing typed may be echoed
    stdin.setEncoding('utf8');
    stdin.on('data', onData);
    stdin.resume();
    stderr.write(question);
  });
}

// Read in the page: the draft's own fields, or that an earlier signing still holds it.
function readDraft() {
  const value = (name) => document.querySelector(`[name="${name}"]`)?.value?.trim();
  const controls = [...document.querySelectorAll('a, button, input[type=button], input[type=submit]')];
  if (controls.some((el) => (el.innerText || el.value || '').includes('Atšaukti pasirašymą'))) return { locked: true };
  if (value('fld_1') === undefined) return null;
  return { insurer: value('fld_1'), year: value('fld_7'), month: value('fld_8'), income: value('fld_15'), contributions: value('fld_16') };
}

async function openDraft(link) {
  await tab.goto(link);
  const draft = await waitFor(() => tab.evaluate(readDraft), { timeout: 15_000 });
  if (draft) return draft;
  const text = await tab.text();
  if (/Prisijungti/i.test(text) && !text.includes('Atsijungti')) {
    throw new StopError('not signed in to EDAS: sign in in that Chrome (browser.mjs start), then run this again', text);
  }
  throw new StopError('the link did not open a draft (an old link? get a fresh one from sodra_status)', text);
}

// Presses a control and waits until the top page has changed (a new page, or new text).
async function press(label, css = false) {
  await tab.evaluate(() => {
    window.companyAccountingBefore = document.body.innerText;
  });
  if (css) await tab.clickCss(label);
  else await tab.clickText(label);
}
const pageChanged = () => tab.evaluate(() => window.companyAccountingBefore !== document.body?.innerText);

async function check() {
  await press('Tikrinti');
  const verdict = await waitFor(async () => {
    if (!(await pageChanged())) return undefined;
    const text = await tab.text();
    if (/klaidų nėra/i.test(text)) return 'ok';
    if (/klaid/i.test(text)) return 'errors';
    return undefined;
  }, { timeout: 30_000 });
  if (verdict !== 'ok') throw new StopError('CHECK FAILED: the check did not say "klaidų nėra"');
  say('CHECK OK: Dokumente klaidų nėra');
}

async function sign(code) {
  await tab.clickText('Pasirašyti');
  const choose = 'toDo=infra';
  if (!(await waitFor(() => tab.has('input[name=personCode]', choose), { timeout: 20_000 }))) {
    throw new StopError('no signing form after "Pasirašyti"');
  }
  await tab.check('input[name=infra][value=mobili]', choose);
  await tab.fill('input[name=personCode]', code, choose);
  await tab.clickCss('#pushMe', choose);
  const confirm = 'stage=get_cert';
  if (!(await waitFor(() => tab.has('input[value="Taip"]', confirm), { timeout: 20_000 }))) {
    throw new StopError('no "Taip" to confirm the signing');
  }
  await tab.clickCss('input[value="Taip"]', confirm);

  let shown = false;
  let signedText = false;
  let leftSigningAt;
  const end = Date.now() + SIGNING_TIME;
  while (Date.now() < end) {
    for (const { text } of await tab.frameTexts()) {
      const code4 = text.match(/verifikacijos\s+kodas\D{0,20}(\d{4})(?!\d)/i)?.[1];
      if (code4 && !shown) {
        console.log(`VERIFICATION CODE ${code4}`);
        shown = true;
      }
      if (/sėkmingai pasirašytas/i.test(text)) signedText = true;
      if (/CANCEL|EXPIRED|[Kk]laida/.test(text) && text.length < 600) throw new StopError('SIGN FAILED', text);
    }
    const url = new URL(await tab.url());
    if (url.origin === EDAS && url.searchParams.get('storage') === 'upf' && /^\d+$/.test(url.searchParams.get('frm_rec_id') ?? '')) {
      if (signedText) return url.searchParams.get('frm_rec_id');
      leftSigningAt ??= Date.now();
      if (Date.now() - leftSigningAt > 10_000) throw new StopError('the signed page does not say "sėkmingai pasirašytas"');
    }
    await sleep(1000);
  }
  throw new StopError(shown ? 'SIGN TIMEOUT: not confirmed on the phone in time' : 'SIGN TIMEOUT: no verification code shown');
}

async function submit(form, signedId, reg) {
  const params = new URLSearchParams({ action: 'send', mode: 'view', state: 'nst', storage: 'upf', frm_rec_id: signedId });
  await tab.goto(`${FORMS}${form}/pgdf_0_ed.do?${params}`);
  if (!(await waitFor(() => tab.has('[name=regNumber]'), { timeout: 15_000 })) || !(await tab.has('#btnSend'))) {
    throw new StopError('the send page has no registration number field or send button');
  }
  await tab.fill('[name=regNumber]', reg);
  await press('#btnSend', true);
  const done = await waitFor(async () => (await tab.text()).match(/Dokumentas pateiktas[^\n]*/)?.[0], { timeout: 60_000 });
  if (!done) throw new StopError('no "Dokumentas pateiktas" after sending: check sodra_status before sending again');
  say(`SUBMITTED: ${done.trim()}`);
}

async function main() {
  const { link, form, insurer, reg, checkOnly, port } = parseCli();
  const envCode = checkOnly ? undefined : process.env.SIGNER_PERSONAL_CODE;
  if (envCode !== undefined) signerCode(envCode);

  const chrome = await connect(port).catch(() => {
    throw new StopError(`no Chrome on port ${port}: run browser.mjs start and sign in to EDAS`);
  });
  if (!(await chrome.tabs()).some((t) => t.url.startsWith(`${EDAS}/`))) {
    throw new StopError('no EDAS tab in that Chrome: run browser.mjs start and sign in to EDAS');
  }
  tab = await chrome.open('about:blank');
  tab.onDialog = ({ message }) => {
    say(`PAGE SAID: ${message}`);
    return false;
  };
  await tab.bringToFront();

  let draft = await openDraft(link);
  if (draft.locked) {
    say('An earlier signing was left half done: pressing "Atšaukti pasirašymą".');
    const usual = tab.onDialog;
    tab.onDialog = (dialog) => (usual(dialog), true);
    await tab.clickText('Atšaukti pasirašymą');
    await sleep(2500);
    tab.onDialog = usual;
    draft = await openDraft(link);
    if (draft.locked) throw new StopError('the draft still shows "Atšaukti pasirašymą"');
  }
  say(`DRAFT insurer ${draft.insurer}, period ${draft.year}-${String(draft.month).padStart(2, '0')}, income ${draft.income}, contributions ${draft.contributions}`);
  if (!/^\d{4}$/.test(draft.year ?? '') || !/^\d{1,2}$/.test(draft.month ?? '')) throw new StopError('the draft shows no period');
  if (draft.insurer !== insurer) throw new StopError(`this draft is insurer ${draft.insurer}'s, not ${insurer}'s: nothing was pressed`);

  await check();
  if (checkOnly) return 0;

  const code = secret ?? signerCode(await askHidden("Signer's personal code (hidden): "));
  const signedId = await sign(code);
  say('SIGNED: Ruošinys sėkmingai pasirašytas');
  await submit(form, signedId, reg ?? String(Number(draft.month)));
  return 0;
}

try {
  process.exit(await main());
} catch (error) {
  if (error instanceof UsageError || error.code?.startsWith?.('ERR_PARSE_ARGS')) {
    console.error(`${mask(error.message)}\n${USAGE}`);
    process.exit(2);
  }
  say(`STOPPED: ${error.message}`);
  const text = error.text ?? (await tab?.text().catch(() => ''));
  if (text) say(`PAGE: ${text.replace(/\s+/g, ' ').trim().slice(0, 1200)}`);
  process.exit(1);
}
