---
name: sodra-sam
description: Use when drafting, signing, submitting or checking a Lithuanian employer's monthly SAM notice (Pranešimas apie apdraustuosius) in Sodra EDAS, before calling sodra_sam_draft or sodra_status, when EDAS answers C2579 or a SAM comes back ERR, when running scripts/sodra-sign.mjs, or when it is unclear whether the MMA floor applies to someone's pay.
---

# SAM in Sodra EDAS

`@lietuva-mcp/sodra` drafts the SAM; a person signs it. One SAM per month M, listing everyone insured in M.

## When

- Call `sodra_sam_draft` for M only on or after the 1st of M+1. Sodra refuses a SAM before its month ends (EDAS:
  C2579 "SAM pranešimas gali būti teikiamas tik pasibaigus kalendoriniam mėnesiui"). The tool accepts the current
  month; EDAS does not.
- Due, with its contributions (code 252), by the 15th of M+1; a due day that is not a working day moves to the next.
  `sodra_deadlines {"month": "YYYY-MM"}` gives the day.
- Asked before M has ended: gather the inputs and figures now, then tell the person, in their language, the day of
  the draft and the due day, e.g. "Lapkričio SAM Sodra priima tik pasibaigus mėnesiui: juodraštį paruošiu
  2026-12-01, pateikti ir sumokėti iki 2026-12-15."

| Thought | Answer |
| --- | --- |
| "The owner said dabar / now" | Now is the inputs and figures. The draft waits for the 1st. |
| "Upload today, sign on the 1st" | No draft before the 1st of M+1. |
| "It is the month's last working day" | The month has not ended. |

## Arguments, from the company's own records

Every value comes from `company.md`, the private people file (see `setup`), `sodra_payroll`, or the person. Missing:
ask the person. Never invent a name, code or amount; for a personal code, ask the person to add it to the private
people file themselves, never to type it in chat.

```json
{
  "period": "2026-11",
  "insurer": { "name": "UAB Pavyzdys", "code": "1234567", "companyCode": "300000000", "manager": "Vardenis Pavardenis" },
  "accidentGroup": 1,
  "people": [
    { "personCode": "<asmens kodas>", "firstName": "Vardenis", "lastName": "Pavardenis",
      "income": 2000, "secondPillar": false, "contract": "indefinite" }
  ]
}
```

| Argument | Value |
| --- | --- |
| `period` | M, `YYYY-MM` |
| `insurer.code` | draudėjo kodas, 7 digits |
| `insurer.companyCode` | įmonės kodas, 9 digits |
| `insurer.manager` | the manager or authorised person who signs |
| `insurer.address`, `phone`, `preparer` | optional |
| `accidentGroup` | the employer's group, 1–4 |
| `people` | everyone insured in M once, including anyone who started or left in M |
| `personCode` | from the private people file only; never in a message, a file or a commit |
| `insuranceSeries` + `insuranceNumber` | optional, both or neither |
| `income` | `sodra_payroll`'s base: Y in its line "Sodra, code 252, at X % on Y" (call it per person with `year`, `gross`, `npd`, `secondPillar`, `contract`, `accidentGroup`, `floor`: see `payroll`) |
| `secondPillar`, `contract` | the same values given to `sodra_payroll` |

## The floor (MMA)

Contributions are due on at least the MMA. `sodra_payroll`'s `floor` is `true` unless, in that month, the person
works for another employer as well or is insured by the state, gets a pension, is 24 or younger, or another
exception Sodra lists applies ([Sodra's rates](https://sodra.lt/imoku-tarifai/imoku-tarifai-taikomi-uz-samdomus-darbuotojus)).

- Not known: ask the person. Never assume an exception. Write the answer (which exception, nothing more) in
  `company.md`; ask again each January and when the person's work changes.
- `floor: true` and gross below the MMA: the base, and so the SAM `income`, is the MMA.

## One draft per month

- M's SAM row in `filings.csv` names a draft id: call `sodra_status`, not `sodra_sam_draft`. Every
  `sodra_sam_draft` call uploads another draft.
- After the call: write the draft id in the SAM row. The answer's "Contributions (EUR)" must equal the sum of the
  people's code-252 amounts from `sodra_payroll`; not equal: stop, do not sign.
- A wrong draft: the person deletes it in EDAS, Formos ir šablonai; draft again; record the new id.

## Status: `sodra_status {"id": "<draft id>"}`

| State | Means | Do |
| --- | --- | --- |
| DRF | unsigned draft | sign it with the fresh link in this answer |
| NST | signed, not submitted | step 7 below |
| PRC | being processed | ask again later |
| FNS | accepted | SAM row `filed`, today's date |
| ERR | rejected | the reason is only in EDAS, Dokumentai, the document's view: read it there or ask the person. Fix the record, make a new draft, record its id, sign it. |

## Sign in EDAS

The person signs in to EDAS (draudejai.sodra.lt) themselves, with Smart-ID or Mobile-ID, in their own Chrome. The
steps below, in this order:

1. Recommended: a browser tool that drives their own Chrome, such as the
   [Selan browser extension](https://selan.ai/browser). If a click is rejected (the tool says the page rejected its
   scripted click or typing), use the scripts.
2. The scripts, in this plugin's `scripts/` folder (see `setup`): `node scripts/browser.mjs start`, the person signs
   in, then `node scripts/sodra-sign.mjs <link> --insurer <insurer code> --check-only` (steps 2 and 3): its DRAFT
   line must match the draft's totals. Then the same without `--check-only` (steps 3 to 8); exit 0 only when
   submitted, and wherever a page differs it stops and prints the page. The personal code only through the script's
   hidden prompt (the person runs it in their own terminal) or `SIGNER_PERSONAL_CODE` in the environment Claude was
   started from: never as an argument, never in chat. Run it in the background and show `VERIFICATION CODE NNNN` to
   the person the moment it prints, as in step 5.
3. Neither: give the person the link and these steps.

Steps:

1. `sodra_status` (DRF) gives a fresh link ("Sign it in EDAS"). Open it.
2. The draft shows the right insurer code, period, people and the totals of the draft's answer. Otherwise stop.
3. Press "Tikrinti". It must say "Dokumente klaidų nėra"; anything else: stop and show the person the message.
4. Press "Pasirašyti", choose the mobile signature (mobilusis parašas). The person types their own personal code
   into the field. Confirm.
5. The page shows "Pasirašomo dokumento verifikacijos kodas: NNNN". Show it to the person at once, alone on its line:
   "Patikrink, ar telefone tas pats kodas, ir patvirtink PIN2: **NNNN**".
6. Wait for "Ruošinys sėkmingai pasirašytas". It is signed, not yet submitted.
7. Press "Registruoti". The send page requires the registration number (the company's own number for the notice,
   such as the month: 11). Fill it and send.
8. EDAS says "Dokumentas pateiktas. Jis tikrinamas." Then `sodra_status` until FNS or ERR.

- Never ask for, type or read a PIN. Never type a personal code: the person does.
- A page that differs from these steps: stop and tell the person what it shows. Do not look for another way through.
- The draft shows "Atšaukti pasirašymą": an earlier signing was left half done. Press it, open the link again.
- The phone request was cancelled or timed out: start again from step 4.
