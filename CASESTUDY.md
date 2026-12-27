# Transaction monitoring: case study

**Status, 27 December 2026:** the foundation from stage one is in place. The database tables, access rules and company registry are on a hosted Supabase project. The application is deployed at https://monitor.femiajanaku.com, where all four demo accounts can sign in. The public site still runs an earlier version, with the import and review queue only. The import and review queue have been used in a browser with the hosted database. Balances, alerts and the page for changing alert limits are built, and the hosted database has them too. The dashboard, company pages, transaction register and alert pages are built and work against the hosted database from a local copy. They are not on the public site yet. AI is not built yet. Decisions below marked "Planned" may change.

## The problem

A financial institution receives bank alerts by email from the companies it finances. Reading them by hand is slow, and a missed or double-counted email gives a wrong picture of a company's cash. The institution needs reliable figures first, and early warnings built on those figures.

The main user is a monitoring officer who is not technical. They need to know which company needs attention, why, and which email proves it.

## What the data showed

Both supplied files contain the same 200 emails. 182 are valid transactions. The other 18 are duplicates, incomplete alerts, unknown accounts, a failed payment and service notices.

Three findings shaped the design:

- **Real transactions can look like duplicates.** Eight transactions form four pairs with the same time, amount and type. Only the bank reference tells them apart.
- **A duplicate can look new.** Banks resend alerts under a new message ID, sometimes placed before the original in the file.
- **The banks' own figures can check ours.** 145 emails include a balance, covering 137 transactions. Every one matches the balance calculated from the valid transactions.

## Decisions

### 1. Start from the stage one foundation
Sign-in, session handling, form handling, shared screen parts and the test setup were copied from the stage one project and adapted to three new roles: administrator, officer and viewer. Its business screens, migrations and price feeds were left behind. The repository, database and data model are new, because the two products share almost no business rules.

**Trade-off:** some copied code must be adapted, and later fixes have to be made in both projects.

### 2. A transaction is identified by its bank, account and reference
Matching on amount and time would delete real payments. If a reference returns with the same details, the email is linked to the transaction as another source. If the amount, type, time, description or reported balance differs, it is held for a person to review and the posted transaction does not change.

**Trade-off:** an alert without a reference cannot be posted automatically.

### 3. Uncertain emails go to a review queue
Nothing is guessed. The officer sees the original email, what was extracted and why it was held. An email from a sender we do not recognise is not read at all, so a false alert cannot put figures in front of the officer. Only our own staff domain can forward a bank email.

**Trade-off:** some emails need manual attention.

### 4. The database calculates every figure
Balances, totals and daily cash flow are database views. They are worked out from the transactions each time they are read, in time order, so a late email corrects every later balance by itself. The plan was to store balances and rebuild them after each import. A view is simpler and cannot be out of date.

Alerts are stored, because they carry notes and a status. They are recalculated in the same database transaction as each import or change of limit.

**Trade-off:** more logic lives in SQL, and every page view repeats the calculation. That is fast for hundreds of transactions, but has not been measured with a large volume.

### 5. One alert for each period below the floor
In the supplied emails, Alpha's balance is below its floor after 40 transactions, in 22 separate periods. One alert per period keeps the list usable. Each alert holds its transactions, lowest balance, start and end.

**Trade-off:** the alert count is lower than a simple count of transactions, so the company page shows both numbers.

### 6. AI explains the figures and never produces them
**Planned.** The model receives calculated facts and must name the ones it relies on. Code checks each reference and figure before anything is shown. If the check fails, the officer sees a plain summary written by code.

**Trade-off:** reports are less free-flowing, and some valid wording may be rejected.

### 7. Risk thresholds belong to the company
The brief asks for thresholds at company level. Each one applies to every account the company holds. An administrator can change them, the change is recorded in the audit log, and past transactions are checked again straight away.

**Trade-off:** two accounts of one company cannot have different floors.

### 8. Categories come from fixed rules
Each transaction gets a category from its description, or "Uncategorised" when no rule matches. AI is not used, so the same email always gives the same category.

A counterparty is recorded only when the description is written like a company name, such as "XYZ Suppliers". "Trade supplier" is left blank.

**Trade-off:** new wording stays uncategorised until a rule is added, and an unusual company name can be missed.

### 9. Review items are closed with a note, not corrected by hand
An officer can close a held email with a note, but cannot edit it or post it. This keeps every posted figure tied to what a bank email said.

**Trade-off:** if the wrong version of a reference arrives first, the application cannot replace it.

### 10. The database decides who can read what
Each company's records are protected by row-level security, so a mistake in a page cannot expose another company. One database function defines which companies a user can read, and every rule uses it. Administrators and officers see all companies. A viewer sees only assigned ones, and sees an email only when it supports a transaction or alert of that company. Emails that match no company are visible to staff only.

**Trade-off:** viewers cannot see who wrote a note, because staff profiles are hidden from them.

### 11. History cannot be edited
Emails, import results, transactions, notes and the audit log can be added but not changed or deleted, even by the server's own key. Clearing them works only in a database marked as a demo, which the planned demo reset needs.

**Trade-off:** a mistake can only be corrected by adding a new record.

### 12. Each distinct email is stored once
The same email can appear twice in a file, or in both file formats. It is stored once, and each appearance gets its own result. Import counts therefore still add up to the number of emails in the file.

Two copies count as the same email when the message ID, sender, recipient, subject, date, type and text all match. A test imports the mailbox file and then the CSV, and no email or transaction is added.

**Trade-off:** a copy with any change to its text is stored as a separate email.

### 13. Reading emails is separate from posting them
TypeScript reads the file and turns each email into fields. One database function then matches the account, looks for duplicates and conflicts, and posts. The whole import is one database transaction, so a failure leaves nothing behind, and only one import runs at a time. Each bank has its own small parser, so adding a bank does not change the others.

**Trade-off:** an unfamiliar layout is held for review until its parser is updated.

### 14. Three extra warning signs, with simple rules
- **Failed debit:** every failed debit attempt raises an alert. The same attempt reported twice raises one.
- **Net outflow:** more money leaves than arrives for 3 days in a row.
- **Concentration:** one named counterparty receives more than 20% of all money paid out.

The defaults of 3 days and 20% were chosen after looking at the supplied data, where each flags Alpha once and Horizon not at all. They are starting points and not tested predictors of risk. An administrator can change both for each company.

**Trade-off:** concentration counts only payments whose description names a company, so the real share may be higher.

### 15. An alert keeps its history when the facts change
Recalculating updates the existing alert and does not make a second copy. If a late email moves the start of a low period, the alert moves with it and keeps its notes. An alert that no longer applies is marked as cleared, not deleted. A resolved alert reopens if its transactions or lowest balance change, but not when only the limit changes. Resolving needs a note.

**Trade-off:** when two low periods merge into one, only one alert stays current. The other is cleared and keeps its notes.

### 16. Pages show figures and never calculate them
Totals for the whole portfolio, each company and each day are added up in the database, including the total of what a viewer is allowed to see. Amounts travel to the page as text, so none are rounded. Charts use rounded positions to draw, but every figure shown is the exact one.

Estimated and bank-reported balances are always separate and labelled. The bank's figure shows its date, because it can be older than the estimate. The company page lists every transaction where the two disagree.

**Trade-off:** each new total needs a small database migration.

### 17. The exported file is safe to open
The transaction list can be exported as CSV with the same filters and the same access rules as the page. Text that starts like a spreadsheet formula is quoted, because descriptions come from emails and could be written by anyone.

**Trade-off:** such a description shows an extra quote mark in the spreadsheet.

## Assumptions

- Opening balances are taken from Ark's README and are not verified.
- Only naira transactions are accepted.
- A transaction dated before the account's opening balance is held, because the opening balance already includes it.
- "Below" and "above" a threshold exclude the exact value.
- Dates up to 31 December 2026 are valid, although some were still in the future during development.
- Some descriptions name a purpose, such as "Diesel purchase", and no company. The counterparty is then left blank.

## What went wrong

### The tests were not found when run from VS Code
- **What we saw:** the first test run failed with "Vitest failed to find the runner", although the tests were correct.
- **Cause:** VS Code opened the folder as `c:\` while Node resolved files as `C:\`. Vitest loaded itself twice. The same tests passed from the upper case path.
- **Fix:** correcting the path in the Vitest configuration was too late to help. `npm test` now uses a short script that starts Vitest from the corrected path.

### The demo accounts could not be created at first
- **What we saw:** the hosted project answered "Invalid API key" when the account script ran. The setup commands then carried on and tried to load the seed.
- **Cause:** the local settings held the secret key of the stage one project. The setup commands were also not stopping at the first failure.
- **Fix:** the key was replaced, and the setup now stops at the first failure. The seed had refused to run without the accounts, so nothing was left half done.

### A test timed out when everything ran at once
- **What we saw:** the seed test passed its 20 second limit while the build, lint and other tests were running.
- **Cause:** each database test file holds a full Postgres in memory, and the laptop had about 2 GB free.
- **Fix:** at most three test files run at once, the build runs after the tests, and tests copy a prepared database instead of building one each time.

### Merged alerts came back on the wrong period
- **What we saw:** a test raised the balance floor so that 22 low periods became one, then lowered it again. The periods came back, but some alerts were attached to a different period from before, so their notes would have been too.
- **Cause:** the merged alert was offered to the first overlapping period before checking whether that period had an earlier alert of its own.
- **Fix:** a period now takes back its own earlier alert first. The test checks that every alert returns to its original period with its status.

## Testing

Expected results were calculated by a separate script before the application was written. The application must match them for both file formats, and again after a second batch of invented emails with late, conflicting and invalid records. On 27 December both file formats matched the expected email outcomes, transaction counts, inflows and outflows for each company, and matched again after the second batch. Once balances and alerts were built, every company figure in the expected results was compared as well: daily cash flow, estimated and reported balances, low periods and large payments. All of them matched for both file formats, before and after the second batch.

The access tests run the real migrations on an in-memory Postgres. They place a marked record of every kind in both companies, sign in as each role, and search every table for the other company's markers. New tables and views are included automatically.

On 27 December the same rules were checked on the hosted project with real sign-ins. Each viewer saw only their own company, account and profile. Officers and viewers could not change thresholds, and anonymous requests were refused for every table. There were no emails or transactions in it at that point.

Later that day the mailbox file, the CSV and the second batch were imported through the application into the hosted project, in that order. They posted 182, 0 and 6 transactions, and nine emails were left waiting for review.

The balance and alert migration was then applied to the hosted project, with those emails already in it. Every company figure read back from it matched the expected results after the second batch. It raised 30 alerts for Alpha and 6 for Horizon. Each viewer saw all of their own company's figures and alerts and none of the other's, and requests without a sign-in were refused. The alert limits page opened correctly in a browser. Saving a change there has been tested only on the local test database.

The new screens were checked in a browser against a local test database that runs the real migrations behind a small stand-in for the Supabase service. Importing both mailbox files, acknowledging, adding a note, resolving, reopening, filtering, exporting and changing a limit all worked. A viewer saw one company, no action buttons and an export of their own 95 transactions. The pages did not overflow at phone width.

The migration for these screens was then applied to the hosted project. Portfolio totals and daily cash flow matched the sum of the expected company figures, for officers and for each viewer. Every new page opened against the hosted data, and Alpha's viewer could not open Horizon's page or export its transactions.

## Known limitations

- The sender address is taken from the email file. The application cannot prove that an email really came from the bank, because the export has no signature results.
- If the wrong version of a reference arrives first, it stays posted and the correct one is held.
- One import can hold up to 2,000 emails or 3.5 MB.
- Sign-in accounts and company access are created by a script, not in the application.

## Before production

To be recorded during the build.

## Use of AI

- **Claude, before the build:** analysed the brief and the emails, wrote the separate script and the extra test emails, and drafted the plan and this document.
- **Claude Code, during the build:** checked the plan against the brief, recalculated the main expected results from the emails with a second script, proposed the data model, copied and adapted the stage one foundation, wrote the database schema, access rules, email import, review queue, balances, alert rules and screens, and wrote their tests.
- **The candidate:** to be recorded.

## Working hours

To be supplied by the candidate, for stage two only.
