# Transaction Monitoring

A web application for a financial institution that monitors the companies it finances. A monitoring officer imports bank alert emails and gets transactions, balances, risk alerts and AI insights. Every figure can be traced back to the bank's email.

**Live application:** https://monitor.femiajanaku.com

All companies, people and emails in it are fictional.

## Try it in five minutes

The sign-in page has a button for each demo account, so no password is needed.

| Account | What it can do |
|---|---|
| Monitoring officer | Imports emails, reviews held emails, works on alerts, requests AI reports |
| Administrator | The same, and changes the alert limits |
| Alpha viewer, Horizon viewer | Read one company only |

1. Sign in as the **Monitoring officer**. The overview shows open alerts first.
2. Open an alert, then a transaction, then the bank's original email.
3. Open **AI insights** for a company. Each point lists the facts behind it.
4. On **Transactions**, ask "How much did Alpha spend on fuel after 27 December?".
5. On **Imports**, reset the demo and import the sample files yourself, or import your own `.mbox` or `.csv` file.

The demo is shared. A reset clears the data for everyone using it.

## Architecture

```mermaid
flowchart LR
  A[".mbox or .csv file"] --> B["TypeScript: read emails, extract fields"]
  B --> C["Postgres: match account, check, post"]
  C --> D["Transactions, linked to emails"]
  C --> E["Review queue"]
  D --> F["Views: balances and totals"]
  D --> G["Alerts"]
  F --> H["Pages"]
  G --> H
  F --> I["Facts for one company"]
  G --> I
  I --> J["Claude"] --> K["Code checks the report"] --> H
```

- **Next.js 16, React 19, TypeScript, Tailwind** on Vercel. Pages are rendered on the server.
- **Supabase**: Postgres, sign-in and row-level security. The app and database both run in Ireland.
- **Claude** through the Anthropic SDK, called only from the server.
- **Vitest and PGlite**: tests run the real migrations on an in-memory Postgres.

| Folder | Contents |
|---|---|
| `src/lib/ingest/` | Reads files and emails. One small parser for each bank |
| `src/lib/ai/` | Facts, prompt, report check and question filters |
| `src/app/` | Pages and server actions |
| `supabase/migrations/` | Tables, access rules, import, balances, alerts |
| `tests/`, `fixtures/` | Tests, the supplied emails and the expected results |

**Access:** row-level security in the database decides who can read what, so a mistake in a page cannot expose another company. Emails, transactions, notes and the audit log can be added but not edited or deleted. Secret keys stay on the server.

## Ingestion and validation

1. The file is read and each email decoded. Forwards are unwrapped, and accepted only from the institution's own staff domain.
2. The bank is identified by its exact sender domain. An email from an unknown sender is not read for figures.
3. The bank's parser extracts the amount, type, time, reference, description and reported balance. Missing data is never guessed.
4. One database function matches the account, looks for duplicates and conflicts, and posts. The whole file succeeds or fails together.

Every email gets one result: posted, duplicate, conflicting reference, missing or invalid amount, invalid date, unknown sender or account, failed attempt, not a transaction, or needs review.

- **A transaction is identified by bank, account and reference.** Amount and time are not used, because the supplied data has real payments that share both.
- **A duplicate adds a source, not a transaction.** Every transaction links to every email that reported it.
- **The same reference with different details is held for review.** The posted transaction does not change.
- **Importing a file again is safe.** The `.mbox` and `.csv` hold the same emails, so importing both posts each transaction once.

## Calculations and risk rules

All money is calculated in Postgres as `numeric(18,2)`. JavaScript never adds up amounts.

- **Estimated balance:** opening balance plus credits minus debits, in order of transaction time and then reference. It is recalculated on every read, so a late email corrects all later balances.
- **Reported balance:** the figure in the bank's email. It is always shown separately, and differences are listed.

| Alert | Rule |
|---|---|
| Low balance | The estimated balance is below the company's floor. One alert for each period below it |
| Large payment | One debit is above the company's limit |
| Failed debit | The bank reports a debit that did not go through |
| Net outflow | More leaves than arrives, 3 days in a row by default |
| Concentration | One named counterparty receives over 20% of money paid out, by default |

A value exactly on a limit raises nothing. An administrator can change the limits for each company, and past transactions are checked again straight away. Officers can acknowledge, add notes to and resolve alerts.

## AI and its safeguards

Code calculates. The AI explains.

- **What it receives:** facts calculated by the database for one company. It never receives an email or its description, because that text could contain instructions.
- **What it returns:** a report with a summary, unusual activity, risks, cash flow and recommendations. Each point names the facts it relies on.
- **What is checked:** every named fact must exist for that company, and every amount, percentage, count, date and reference must appear in the facts the point names.
- **If the check fails:** the report is requested once more. After that, or if the service is down, a summary written by code is shown and labelled.
- **If the data changes:** the report is marked out of date.
- **Questions:** the AI turns a question into search filters. It sees no transactions. The database finds the results, and the filters are shown.
- **Limits:** 20 reports and 60 questions in 24 hours for all users together. The AI has no tools and cannot change anything.

## Testing

The expected results were calculated by a separate script before the application was written. Tests compare every company figure with them, for both file formats and again after a second batch of late, conflicting and invalid emails. Other tests sign in as each role and search every table for the other company's records. The same comparisons were made on the live site.

## Assumptions

- The opening balances and limits supplied with the dataset are correct.
- All amounts are in naira and all times are West Africa Time.
- A transaction dated before the account's opening balance is held for review.

## Known limitations

- The application cannot prove that an email came from the bank, because the export has no signature results.
- If the wrong version of a reference arrives first, it stays posted and the correct one is held.
- The AI check covers figures and references. It does not judge whether the wording is fair.
- A new bank or email layout needs a parser. Until then its emails are held.
- One import can hold up to 2,000 emails or 3.5 MB. There is no live inbox connection.
- Accounts and company access are created by a script.

## Production and scaling

**Before real data:** remove demo mode, require two-step sign-in, connect a mailbox and check email signatures, agree data retention with the institution and the AI provider, add monitoring and tested backups, and separate the test and production databases.

**As volume grows:** run imports as background jobs in smaller batches, and store a daily closing balance for each account so that a page reads only recent transactions. Neither is needed at the current size, and performance with large volumes has not been measured.

The [case study](CASESTUDY.md) explains each decision, its trade-off and what went wrong.

## Run it yourself

You need Node 24 and an empty Supabase project.

1. Run `npm install`.
2. Copy `.env.example` to `.env.local` and fill it in. The AI key is optional.
3. Apply the migrations with `npx supabase db push --remote=<project ref>`. Then run `npx supabase config push --remote=<project ref>`, which turns off public sign-up.
4. Create the demo accounts with `npm run seed:users`.
5. Run `supabase/seed.sql` once in the project's SQL editor.
6. Run `npm run dev`.

`npm test`, `npm run lint`, `npm run build` and `npm run typecheck` run the checks. The tests need no Supabase project and no keys.
