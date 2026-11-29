---
name: obligations
description: Use when asking what a Lithuanian UAB with employees must file with or pay to Sodra, VMI or Registrų centras this month or this year, when a Sodra or VMI reminder arrives, when someone starts or stops working, or when checking what is still open.
---

# Obligations of a small UAB with employees

A due day that is not a working day moves to the next.

## Monthly

| What | Where | Due | Skill |
| --- | --- | --- | --- |
| SAM for month M | Sodra EDAS (draudejai.sodra.lt) | 15th of M+1, only after M has ended | `sodra-sam` |
| Contributions for M, code 252 | bank, to Sodra | 15th of M+1 | `payroll` |
| GPM withheld, code 1311 | bank, to VMI | pay paid out on the 1st–15th of P: the 15th of P; later: P's last day | `payroll` |
| GPM313 for the payouts of P | VMI EDS, a person | 15th of P+1 | VMI: coming |
| Net pay | bank, to each employee | as the employment contract sets | `payroll` |
| VAT return, if the company files one | VMI EDS, a person | VMI's due day | VMI: coming |

A month with no payouts: check EDS, Nepateikti dokumentai; file an empty GPM313 if it is listed.

## When someone starts or stops

| What | Where | Due |
| --- | --- | --- |
| 1-SD, work starts | Sodra EDAS | the working day before (`sodra_deadlines {"starts": "YYYY-MM-DD"}`) |
| 2-SD, employment ends | Sodra EDAS | `sodra_deadlines {"ends": "YYYY-MM-DD"}` |

`@lietuva-mcp/sodra` does not draft these yet: a person files them in EDAS.

## Yearly

| What | Where | Due |
| --- | --- | --- |
| Annual financial statements, approved by the shareholders | Registrų centras | within 5 months of the year's end (31 May) |
| Corporate income tax return, PLN204 | VMI EDS | 15 June |
| Shareholders (JADIS) and beneficial owners (JANGIS) | Registrų centras | within 10 days of a change |

## What is open

| Where | Shows |
| --- | --- |
| `filings.csv` | rows not `filed` or `paid` |
| `sodra_deadlines {"month": "YYYY-MM"}` | the SAM's and code 252's due day |
| `sodra_status {"id": "<draft id>"}` | a drafted SAM's state |
| EDAS, Dokumentai | notices submitted, and why one was rejected |
| EDAS, Įmokų mokėjimas | what is owed under code 252 |
| EDS, Deklaravimas, Nepateikti dokumentai | VMI forms not filed |
| Mano VMI | the tax account's balance and arrears |
| `sodra_employer {"code": "<company code>"}` | Sodra's public figure of the company's debt, a month behind |
