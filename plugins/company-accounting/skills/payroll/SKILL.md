---
name: payroll
description: Use when working out a Lithuanian employee's gross or net pay, GPM, Sodra contributions or the cost of a pay; when an employee asks for the NPD, joins or leaves the II pillar, or starts, changes or ends a contract; or when a pay is about to be paid out and its GPM due day is needed.
---

# Payroll

Every figure comes from `sodra_payroll`: it carries the year's published rates (MMA, VSD, PSD, II pillar, employer
rates, GPM, NPD). Never work a rate out from memory or write one into a file. One call per person per month.

## Inputs

All are required except one of `gross`/`net`. Take them from `company.md`; ask the person for what is missing, one
question per input, and write the answer back (no personal codes).

| Argument | Meaning | Ask |
| --- | --- | --- |
| `year` | the year the pay is for | |
| `gross` or `net` | EUR, one of them | "Koks <vardas> mėnesio atlyginimas: bruto (prieš mokesčius) ar į rankas?" |
| `npd` | the employee asked this employer to apply the NPD (neapmokestinamasis pajamų dydis); one employer only | "Ar <vardas> prašė taikyti NPD jūsų įmonėje?" |
| `secondPillar` | accumulates in the II pillar (II pakopa) | "Ar <vardas> kaupia pensijai II pakopoje?" |
| `contract` | `indefinite` (neterminuota) or `fixed-term` (terminuota) | from the employment contract |
| `accidentGroup` | the employer's accidents at work group, 1–4; 1 for most offices | "Kokia įmonės nelaimingų atsitikimų darbe draudimo grupė?" |
| `floor` | contributions on at least the MMA; `true` unless, that month, the employee works for another employer as well or is insured by the state, gets a pension, is 24 or younger, or another Sodra exception applies | "Ar <vardas> šį mėnesį dirba dar kitur, gauna pensiją, yra 24 m. ar jaunesnis, ar draudžiamas valstybės lėšomis?" |

Unknown is never a default: ask. Ask again each January (rates change) and when a contract, the II pillar or an NPD
request changes.

## Reading the answer

| Line | Use |
| --- | --- |
| Net pay | the salary transfer to the employee |
| "Sodra, code 252, at X % on Y" | the amount to Sodra; Y is the SAM `income` (`sodra-sam`) |
| "VMI, code 1311 (GPM)" | the GPM transfer |
| Cost of the pay | gross plus the employer's contributions |
| Floor | present when the MMA raised the base: the employer pays both parts on the difference; tell the person |

## By the day paid

GPM follows the payout day, not the month worked. Sodra follows the month worked.

| Paid out | GPM 1311 due | Declared in GPM313 |
| --- | --- | --- |
| 1st–15th of month P | the 15th of P | P's, by the 15th of P+1 |
| 16th–last day of P | the last day of P | P's, by the 15th of P+1 |

SAM and code 252 for month M: by the 15th of M+1 (`sodra_deadlines`). A due day that is not a working day moves to
the next. Record each payout's date in `filings.csv`: it sets the GPM row's due day.

Source: [VMI, due days](https://www.vmi.lt/evmi/kokie-yra-deklaracij%C5%B3-pateikimo-ir-pajam%C5%B3-mokes%C4%8Dio-sumok%C4%97jimo-terminai-).
