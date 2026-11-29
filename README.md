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

The user name and password are your EDAS DataService login; the `setup` skill shows where to turn it on. Signing in
the browser uses whatever browser tool your Claude has; without one, you click through EDAS yourself.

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
