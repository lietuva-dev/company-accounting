# company-accounting

Claude Code skills for a small Lithuanian company (a UAB with a few employees) to run its monthly accounting with
the state: what is due and when, payroll, the month's Sodra SAM notice drafted for you to sign, the payments, and
VMI (coming).

| Skill | Use it to |
| --- | --- |
| `monthly-close` | close a month: figures, SAM, signing, status, payments, what remains |
| `sodra-sam` | draft, sign, submit and check the SAM |
| `obligations` | see what is filed and paid, where and when, and what is open |
| `payroll` | work out gross, net, GPM and Sodra with the year's rates |
| `setup` | connect Sodra and keep the company's own facts |

## Install

```sh
claude plugin marketplace add lietuva-dev/company-accounting
claude plugin install company-accounting@lietuva-dev
```

## MCP servers

| Server | For | Add |
| --- | --- | --- |
| [`@lietuva-mcp/sodra`](https://github.com/lietuva-mcp/sodra) | pay, deadlines, the SAM draft and its status | `claude mcp add sodra -e SODRA_USER=<user name> -e SODRA_PASSWORD=<password> -- npx -y @lietuva-mcp/sodra` |
| `@lietuva-mcp/vmi` | GPM313 and VAT returns | coming; until then you file them in VMI's EDS |

The user name and password are your EDAS DataService login; the `setup` skill shows where to turn it on.

## Signing in your browser

You sign in to EDAS yourself; then Claude does the clicks, in this order:

1. Recommended: a browser tool that drives your own Chrome, such as the
   [Selan browser extension](https://selan.ai/browser). If a click is rejected, use the scripts.
2. The scripts in [`plugins/company-accounting/scripts`](plugins/company-accounting/scripts), when there is no such
   tool or it cannot press EDAS's buttons.
3. By hand: Claude gives you the link and the steps.

| Script | Does |
| --- | --- |
| `node scripts/browser.mjs start` | opens EDAS in a Chrome of its own (profile `~/.company-accounting/chrome`, DevTools port 9333 on 127.0.0.1 only) for you to sign in; `status` says whether you are; `stop` closes it |
| `node scripts/sodra-sign.mjs <draft link> --insurer <code>` | checks the draft, signs it with your mobile signature, shows the verification code, submits it |

Node.js 22 or newer, nothing to install. The scripts drive your own signed-in browser, sign nothing without your PIN
on your phone, and are unofficial: not made or checked by Sodra. Your personal code goes only into the script's
hidden prompt or `SIGNER_PERSONAL_CODE`; it is never printed or saved. In EDAS, pressing "Registruoti" or "Pateikti"
counts as your signature (EDAS rules, V-665 p. 5), so run it only for a draft you mean to submit.

Tests: `node --test test/*.test.mjs` drives a real headless Chrome through a fake EDAS.

## How it works

1. **Set up once**: connect the server, turn on the EDAS DataService, write `company.md`.
2. **Claude drafts**: the month's figures, the SAM draft in EDAS after the month ends, the list of payments.
3. **You sign**: in EDAS with your mobile signature; Claude shows you the verification code to confirm.
4. **You pay**: in your own bank.

## What it never does

- Sign: only your PIN2 signs.
- Submit anything you have not signed.
- Pay: you pay in your bank.
- Store personal data: personal codes stay in your own private file.

## Licence

MIT, see [LICENSE](LICENSE). Not affiliated with Sodra or VMI.
