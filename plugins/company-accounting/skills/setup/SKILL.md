---
name: setup
description: Use when @lietuva-mcp/sodra is not connected, its account tools answer how to set up an account, SODRA_USER or SODRA_PASSWORD is missing or refused, the company's company.md, filings.csv or private people file does not exist yet, there is no browser to sign in EDAS with, or someone asks where employees' personal codes are kept.
---

# Setup

Once per company; then `monthly-close` each month.

## 1. Connect @lietuva-mcp/sodra

Node.js 22 or newer. The person runs this in their own terminal, with their own values:

```sh
claude mcp add sodra -e SODRA_USER=<user name> -e SODRA_PASSWORD=<password> -- npx -y @lietuva-mcp/sodra
```

Claude Desktop: Settings → Developer → Edit Config, then restart it:

```json
{
  "mcpServers": {
    "sodra": {
      "command": "npx",
      "args": ["-y", "@lietuva-mcp/sodra"],
      "env": { "SODRA_USER": "<user name>", "SODRA_PASSWORD": "<password>" }
    }
  }
}
```

Without the two values `sodra_payroll`, `sodra_deadlines` and `sodra_employer` still work. Check: `sodra_forms`
lists the SAM among the notices it drafts.

## 2. Turn on the EDAS DataService (the person)

1. Sign in to [EDAS](https://draudejai.sodra.lt) and choose the employer.
2. Mano nustatymai → Tinklinė sąsaja → "Ar norite naudotis tinkline sąsaja?" Taip. The user name is shown there.
3. A password of 10 to 14 characters with a digit and a special character (or Generuoti slaptažodį) →
   Išsaugoti pasirinkimus.

- The user name contains the person's personal code. Never ask for it or the password in chat; never write either
  into a file in a repository.
- One refused sign-in stops the server until it is restarted (Sodra blocks the DataService after five in a row):
  ask the person to correct the values and restart. Never retry.

[Sodra's DataService instructions](https://sodra.lt/edas-dataservice-public-versionpdf?kam=draudejams)

## 3. The company's own files

In a folder of the person's own, not in this plugin.

`company.md`, no personal codes:

```markdown
# UAB Pavyzdys
- Company code (įmonės kodas): 300000000
- Sodra insurer code (draudėjo kodas): 1234567
- Manager, signs the SAM: Vardenis Pavardenis
- Accidents at work group: 1
- Pay day: the 10th of the next month

| Employee | From | Contract | Gross | NPD here | II pillar | Floor exception |
| --- | --- | --- | --- | --- | --- | --- |
| Vardenis Pavardenis | 2026-01-05 | indefinite | 2000 | yes | no | none |
```

`filings.csv`, one row per obligation per period:

```csv
obligation,period,due,amount,status,done,reference,note
SAM,2026-11,2026-12-15,,open,,,draft from 2026-12-01
Sodra 252,2026-11,2026-12-15,,open,,,
GPM 1311,2026-11,2026-12-15,,open,,,paid out 2026-12-10
GPM313,2026-12,2027-01-15,,open,,,payouts made in December
```

`status`: `open` (figures not final), `ready` (amount final), `filed`, `paid`. `done`: the day filed or paid.
`reference`: the Sodra draft id, then its registration number.

`people.private.csv`, outside any repository (or git-ignored), written by the person themselves:

```csv
name,personCode,insuranceSeries,insuranceNumber
Vardenis Pavardenis,<asmens kodas>,,
```

## 4. A browser for signing

The person signs in to EDAS themselves, in their own Chrome. For the clicks, in this order:

1. Recommended: a browser tool that drives their own Chrome, such as the
   [Selan browser extension](https://selan.ai/browser). If a click is rejected, use the scripts.
2. The scripts in this plugin's `scripts/` folder (Node.js 22+, nothing to install), run from the plugin's folder:
   `node scripts/browser.mjs start` opens EDAS in a Chrome of its own and the person signs in there;
   `node scripts/browser.mjs status` then says "Signed in to EDAS."; `node scripts/browser.mjs stop` closes it.
3. Neither: the person clicks through EDAS themselves.

## Privacy

- Personal codes go only into `sodra_sam_draft`'s `personCode`, read from `people.private.csv` for that call. Never
  repeat one in a message, a summary, `company.md`, `filings.csv` or a commit; write `<asmens kodas>` instead.
- Never ask for a personal code, a password or a PIN in chat. The person writes codes into the private file and types
  their own code when signing.
- Run on the person's own computer: the codes pass through the `sodra_sam_draft` call.
