---
name: monthly-close
description: Use when a Lithuanian company's month has to be closed with the state ("sutvarkyk Sodrą", "uždaryk mėnesį", "sumokėk mokesčius"), when the owner asks what to do for a month's pay, SAM, GPM or Sodra payments, or before the 15th of any month.
---

# Monthly close

Month M is the month asked about. Answer in the person's language. Each step names the skill that holds its rules.

| # | Step | Who, with what | Earliest | Due | Done when |
| --- | --- | --- | --- | --- | --- |
| 1 | Figures | Claude: `sodra_payroll` per person, `sodra_deadlines {"month": M}` (`payroll`) | any day | before 2 | M's rows in `filings.csv` have amounts |
| 2 | SAM draft | Claude: `sodra_sam_draft` with `period` M and the arguments in `sodra-sam`, once | 1st of M+1 | 15th of M+1 | draft id in `filings.csv` |
| 3 | Sign and submit | the person, PIN2 on their phone; Claude clicks in their browser (`sodra-sam`) | after 2 | 15th of M+1 | "Dokumentas pateiktas. Jis tikrinamas." |
| 4 | Status | Claude: `sodra_status {"id": "<draft id>"}` | after 3 | | FNS |
| 5 | Payments | the person, in their bank | figures final | per row below | the bank shows it |
| 6 | VMI | the person, in VMI's EDS | | GPM313: 15th of the month after the payout | EDS shows it filed |

## Before M has ended

Sodra refuses M's SAM until M ends (EDAS C2579 "SAM pranešimas gali būti teikiamas tik pasibaigus kalendoriniam
mėnesiui"). Do step 1 and any payment already due; do not call `sodra_sam_draft`, even when asked for "now". Tell
the person the day: "<M> SAM Sodra priima tik pasibaigus mėnesiui: juodraštį paruošiu <the 1st of M+1>, pateikti
ir sumokėti iki <the due day from sodra_deadlines>."

## Steps

1. Read the person's `company.md` and `filings.csv`; missing: `setup` first. Earlier months' rows that are not
   `filed` or `paid` go first.
2. Figures (`payroll`): per person, `sodra_payroll {"year", "gross" or "net", "npd", "secondPillar", "contract",
   "accidentGroup", "floor"}`, every value from `company.md`; anything missing, ask the person. Never invent a name,
   personal code or amount. Write M's rows: SAM, Sodra 252, each salary, GPM 1311 by payout day, GPM313.
3. SAM draft (`sodra-sam`): from the 1st of M+1, one call; its id into the SAM row.
4. Signing (full steps in `sodra-sam`): in the person's own browser, signed in to EDAS: open the draft's link →
   "Tikrinti" says "Dokumente klaidų nėra" → "Pasirašyti", mobile signature, the person types their personal code,
   confirm → show "Pasirašomo dokumento verifikacijos kodas: NNNN" to the person at once → they confirm with PIN2 →
   "Ruošinys sėkmingai pasirašytas" → "Registruoti", fill the required registration number, send → "Dokumentas
   pateiktas. Jis tikrinamas." Never ask for or type a PIN. A page that differs: stop.
5. Status: `sodra_status` with the draft id (not a month). FNS: SAM row `filed`. ERR: the reason is only in EDAS,
   Dokumentai, the document's view (`sodra-sam`).
6. Payments: give this table, then stop. The person pays in their own bank; Claude never moves money.

   | Payee | Payment code (įmokos kodas) | Amount | Due |
   | --- | --- | --- | --- |
   | each employee | | `sodra_payroll` "Net pay" | as the employment contract sets |
   | Sodra (Valstybinio socialinio draudimo fondo valdyba) | 252 | sum of the "Sodra, code 252" lines, = the SAM draft's contributions | 15th of M+1 |
   | VMI (Valstybinė mokesčių inspekcija) | 1311 | sum of the "VMI, code 1311" lines of pay paid out in the same half of a month | paid out on the 1st–15th: that month's 15th; later: that month's last day |

   GPM follows the payout day: the GPM on M's pay paid out in M itself is due before the SAM. Accounts: the ones Sodra and
   VMI publish; EDAS, Įmokų mokėjimas also shows what is owed under 252.
7. What remains: GPM313 (the payouts of a month, by the 15th of the next) and any VAT return are filed by a person in
   VMI's EDS today; `@lietuva-mcp/vmi` is coming. End with one table: done, and what remains with its due day.

[VMI's due days for GPM](https://www.vmi.lt/evmi/kokie-yra-deklaracij%C5%B3-pateikimo-ir-pajam%C5%B3-mokes%C4%8Dio-sumok%C4%97jimo-terminai-)
