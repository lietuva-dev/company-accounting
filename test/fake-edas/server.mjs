// A fake EDAS for the browser-script tests: the pages in ./pages, served over HTTPS on 127.0.0.1.
// Chrome reaches it as https://draudejai.sodra.lt (the portal and the forms) and https://pasirasymas.test
// (the signing frame, a site of its own) through --host-resolver-rules.
// Drafts by frm_rec_id: 501 clean, 502 the check finds errors, 503 a signing left half done, 504 the signing expires.
// A signed draft's id is its draft id + 1000.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';

const page = (name, values = {}) =>
  readFileSync(new URL(`pages/${name}.html`, import.meta.url), 'utf8').replace(/\{\{(\w+)\}\}/g, (_, key) => values[key] ?? '');

const readBody = async (req) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  return new URLSearchParams(body);
};

export async function startFakeEdas({ key, cert }) {
  const state = { events: [], locked: new Set(['503']), personCodes: new Map() };

  const portal = (req, url, body) => {
    const signedIn = /(?:^|;\s*)edas=1/.test(req.headers.cookie ?? '');
    const rec = url.searchParams.get('frm_rec_id') ?? '';
    const action = url.searchParams.get('action');
    switch (url.pathname) {
      case '/':
      case '/edas-portal/home.do':
        return { html: page(signedIn ? 'home' : 'login') };
      case '/login':
        return { to: '/edas-portal/home.do', cookie: 'edas=1; Path=/; Secure; SameSite=Lax' };
      case '/logout':
        return { to: '/', cookie: 'edas=; Path=/; Max-Age=0; Secure; SameSite=Lax' };
      case '/esd-forms/frm_sam_07/pgdf_0_ed.do':
        break;
      default:
        return { html: page('not-found') };
    }
    if (!signedIn) return { html: page('login') };
    const fields = page('fields');
    if (url.searchParams.get('storage') === 'upf') {
      if (action === 'send') return { html: page('send', { rec }) };
      return { html: page('signed', { rec }) };
    }
    switch (action) {
      case 'submit': {
        const reg = body.get('regNumber') ?? '';
        if (!reg) return { html: page('send', { rec, notice: '<p>Būtina nurodyti registracijos numerį.</p>' }) };
        state.events.push(`submit ${rec} reg=${reg}`);
        return { html: page('submitted') };
      }
      case 'check':
        state.events.push(`check ${rec}`);
        return { html: page(rec === '502' ? 'check-errors' : 'check-ok', { rec, fields }) };
      case 'sign':
        state.events.push(`sign ${rec}`);
        return { html: page('sign', { rec }) };
      case 'cancel':
        state.locked.delete(rec);
        state.events.push(`cancel ${rec}`);
        return { html: page('cancelled') };
      default:
        return { html: page(state.locked.has(rec) ? 'draft-locked' : 'draft', { rec, fields }) };
    }
  };

  const signing = (url, body) => {
    const rec = url.searchParams.get('frm_rec_id') ?? '';
    if (url.pathname !== '/sign') return { html: page('not-found') };
    if (url.searchParams.get('toDo') === 'infra') return { html: page('sign-choose', { rec }) };
    switch (url.searchParams.get('stage')) {
      case 'get_cert': {
        const infra = body.get('infra') ?? '';
        state.events.push(`signer ${rec} ${infra}`);
        state.personCodes.set(rec, body.get('personCode') ?? '');
        return { html: page(infra === 'mobili' ? 'sign-confirm' : 'sign-no-method', { rec }) };
      }
      case 'wait':
        return { html: page('sign-wait', { rec }) };
      case 'done':
        if (rec === '504') return { html: page('sign-expired', { personCode: state.personCodes.get(rec) }) };
        return { html: page('sign-done', { signed: String(Number(rec) + 1000) }) };
      default:
        return { html: page('not-found') };
    }
  };

  const server = createServer({ key, cert }, async (req, res) => {
    const url = new URL(req.url, `https://${req.headers.host}`);
    const body = req.method === 'POST' ? await readBody(req) : new URLSearchParams();
    const answer = url.hostname === 'pasirasymas.test' ? signing(url, body) : portal(req, url, body);
    if (answer.to) {
      res.writeHead(302, { location: answer.to, 'set-cookie': answer.cookie });
      res.end();
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html lang="lt"><head><meta charset="utf-8"></head><body>${answer.html}</body></html>`);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  return {
    port: server.address().port,
    state,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(resolve);
      }),
  };
}
