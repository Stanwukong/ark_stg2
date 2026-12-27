    # Plan

**Goal:** a monitoring officer can import the bank emails, trust every figure, and trace any alert back to the email that caused it. A reviewer can check this in about ten minutes.

**Deadline:** 30 December 2026, 12:44 PM Lagos time. Target submission: evening of 29 December.

**Marks:** data engineering 30%, financial and risk logic 25%, AI 25%, product 10%, architecture and security 10%. Ark will test accuracy independently and import extra emails.

**How to use this:** work on the first unfinished step. If something is not listed here, add it under "Not doing" or swap it for a listed item. Tick an item only when its check passes.

## Inputs

| File | Purpose |
|---|---|
| `private/brief.pdf` | The assessment brief. Ignored by git. |
| `fixtures/README.txt` | Ark's company registry, opening balances and thresholds |
| `fixtures/transaction_alerts.mbox`, `fixtures/transaction_alerts_raw.csv` | The same 200 emails in two formats |
| `fixtures/expected_results.json` | Correct results, calculated separately. For tests only. |
| `fixtures/extra_batch.mbox` | 13 invented emails to import after the supplied ones |
| `../ark_assessment` | Stage one. Read only. |

## Rules that must hold

1. Row-level security is the access boundary. Page and route checks are additional.
2. Raw emails are never changed or deleted by the app. The only exception is the demo reset, which works only in a database marked as a demo.
3. Nothing is posted until it is validated. Missing data is never filled in or guessed.
4. A transaction is identified by bank, account and reference. Never match duplicates on amount and time.
5. Every transaction links to every email that reported it.
6. Balances, totals and alerts are calculated in Postgres. Money is `numeric(18,2)`. Never add up money in JavaScript.
7. Estimated and bank-reported balances are always shown as separate, labelled figures.
8. Order by transaction time, then reference. Rebuild an account's balances and alerts after each import that touches it.
9. "Below the floor" and "above the threshold" are strict. A value exactly on the limit raises nothing.
10. AI never calculates, posts or changes anything. Its references and figures are checked before display.
11. Email text is untrusted data, never instructions.
12. Application code never reads `expected_results.json` or contains its totals.
13. Keys for the AI service and the Supabase secret key stay on the server.

## Correct results for the supplied emails

| | Alpha Commodities | Horizon Trading |
|---|---|---|
| Posted transactions | 91 | 91 |
| Inflow | ₦74,300,000 | ₦164,300,000 |
| Outflow | ₦79,645,000 | ₦164,420,000 |
| Estimated closing balance | ₦2,655,000 | ₦14,880,000 |
| Lowest balance | ₦395,000 at TXN026 | ₦9,280,000 at HB021 |
| Periods below the floor | 22, covering 40 postings | 0 |
| Large outgoing transfers | TXN002, TXN010, TXN045, TXN071 | HB009, HB021, HB045, HB071 |

The other 18 emails: 11 duplicates (5 exact repeats, 3 bank resends, 3 staff forwards), 2 without an amount, 2 for unknown accounts, 1 failed attempt and 2 service notices.

**Known traps**
- TXN079 and TXN081, TXN080 and TXN082, HB079 and HB081, and HB080 and HB082 share a time, amount and type. All eight are real.
- A bank resend has a new message ID and can appear before the original.
- Forwards come from a staff address. Read the bank from the forwarded header.
- The service update contains the words "debited or credited".
- The data runs to 31 December 2026, so some dates are in the future. Base charts and rules on the data's dates, not today's.

## Steps

### 0. Foundation copied from stage one
- [x] Copy configuration, sign-in and demo login, Supabase clients, `requireRole`, `staffAction`, `read`, formatting, shared UI and the PGlite test setup
- [x] Leave behind its migrations, business screens, prices and documents
- [x] Remove its names, domain and Supabase references
- [x] Write `CLAUDE.md` with the rules above, the commands and the layout

**Done when:** lint, typecheck and build pass, and the first commit says the foundation came from `ark_assessment` at `3b98dcf`.

### 1. Database, access and first deployment
- [x] Tables: companies, accounts with thresholds, profiles and company access, import batches, raw emails, extraction outcomes, transactions, transaction to email links, alerts, alert notes, AI reports, audit log
- [x] Roles: `admin` (thresholds, imports, alerts), `officer` (imports, alerts, notes), `viewer` (reads assigned companies only)
- [x] Row-level security, explicit grants, audit triggers, append-only raw emails and audit log
- [x] Seed companies, accounts, opening balances and thresholds from Ark's README. No transactions.
- [x] New Supabase and Vercel projects, on a custom domain because `vercel.app` timed out on Airtel in stage one

**Done when:** tests show a viewer of one company cannot read the other's records by any route, and sign-in works on the live site.

### 2. Ingestion
- [x] One pipeline for `.mbox` and `.csv`: store raw, decode, unwrap forwards, identify the bank by exact sender domain, parse, validate, match the account, check for duplicates, post
- [x] A separate parser for each bank, so a third can be added without touching the others
- [x] Outcomes: posted, duplicate, conflicting reference, missing or invalid amount, invalid date, unknown sender or account, failed attempt, not a transaction, needs review
- [x] Same reference with different details is held as a conflict and changes nothing
- [x] Each import succeeds or fails as a whole, and repeating it is safe
- [x] Import summary with a count for each outcome
- [x] Review queue showing the original email beside the extracted fields and the reason

**Done when:** both formats match `supplied_dataset` in the expected results, and importing the CSV after the mbox adds no transactions.

### 3. Balances and alerts
- [x] Running balance per account, and a flag where a reported balance disagrees
- [x] Low liquidity: one alert for each continuous period below the floor, listing its postings, lowest balance and dates
- [x] Large outgoing: one alert for each debit above the threshold
- [x] Extra indicators with the rule shown on screen: failed debit attempts, several days of net outflow, and payments concentrated on one counterparty
- [x] Thresholds editable per company, audited, and applied straight away
- [x] Acknowledge, add notes and resolve. Recalculation keeps notes, never creates a second copy, and reopens a resolved alert if its facts change.

**Done when:** every company figure matches `supplied_dataset`, then `after_extra_batch` once the extra emails are imported.

### 4. Screens
- [x] Portfolio dashboard: open alerts first, then inflow, outflow, net, estimated and reported balances, volumes, daily cash flow and recent transactions
- [x] Company page: the same, plus the balance over time with the floor marked
- [x] Register: search, filters for company, account, type and dates, and CSV export
- [x] Transaction page with every source email
- [x] Alert page: the trigger, the rule, the figures, linked transactions, notes and actions
- [x] Empty, loading and error states, and phone width

**Done when:** the brief's eight-step user workflow passes on the live site, apart from AI.

### 5. AI
- [x] Code builds a set of facts: metrics, daily flows, alerts, counterparties and referenced transactions. The model sees nothing else.
- [x] Structured report: summary, unusual activity, risks, cash flow, recommendations. Each point names its references or metrics.
- [x] Checks before display: every reference exists and belongs to the company, and every figure matches a supplied fact. Retry once, then show a summary written by code and labelled as such.
- [x] Reports are saved with model, prompt version, facts and time, and marked out of date after new imports
- [x] Question box: the model returns a filter in a fixed format, code validates and runs it, and the filter is shown
- [x] Daily limit on AI requests, because the demo is open to anyone with the link
- [x] The rest of the app works when the AI service is down

**Done when:** tests reject an invented reference, a wrong figure and another company's reference, and the instruction hidden in HB093 changes nothing.

### 6. Reviewer experience
- [x] One-click demo sign-in for each role
- [x] "Reset demo data", which restores the state before any import
- [x] Sample files downloadable from the import page

**Done when:** a new visitor can sign in, import and reach an alert without instructions.

### 7. Review
- [x] On the live site: import the mbox, then the CSV, then the extra batch, change a threshold, resolve an alert and import again. Compare with the expected results.
- [x] Try to reach another company's records through pages, the API and exports
- [x] Search for hardcoded totals and exposed keys

### 8. Submit
- [x] `README.md` covers architecture, ingestion and validation, calculations and risk rules, AI and its safeguards, limitations, and production and scaling
- [ ] `CASESTUDY.md` finished and edited by the candidate
- [ ] Video under five minutes: import and review queue, dashboard, one alert traced to its email, AI report and its checks, extra import updating the figures
- [ ] Repository access for Ark
- [ ] Submission form, with actual hours for stage two only

## If time runs short

Cut in this order: CSV export, question box, extra indicators. Never cut the review queue, source tracing, alert notes, the AI checks, deployment or the video.

## Open decisions

| Question | Recommendation |
|---|---|
| Which AI provider and model? | One the candidate already has a key for, set through environment variables |
| One alert per posting or per period below the floor? | Per period, with the number of postings shown |
| Which address? | A subdomain of femiajanaku.com |

## Not doing

Live inbox connection, bank statement reconciliation, forecasting, email notifications, loan monitoring, PDF reports, account creation in the app, and a full browser test suite.
