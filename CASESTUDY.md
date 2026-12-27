# Transaction monitoring: case study

**Status, 27 December 2026:** the foundation from stage one is in place. The database tables, access rules and company registry are on a hosted Supabase project. All four demo accounts can sign in to it, and the application has been used against it from a local copy. It is not deployed to a public address yet. The import, alerts, screens and AI are not built yet. Decisions below marked "Planned" may change.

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
**Planned.** Matching on amount and time would delete real payments. If a reference returns with different details, it is held for a person to review.

**Trade-off:** an alert without a reference cannot be posted automatically.

### 3. Uncertain emails go to a review queue
**Planned.** Nothing is guessed. The officer sees the original email, what was extracted and why it was held.

**Trade-off:** some emails need manual attention.

### 4. The database calculates every figure
**Planned.** Balances are rebuilt in time order after each import, because a late email changes everything after it.

**Trade-off:** more logic lives in SQL.

### 5. One alert for each period below the floor
**Planned.** Alpha's balance is below its floor after 40 transactions, in 22 separate periods. One alert per period keeps the list usable, and each alert lists its transactions.

**Trade-off:** the alert count is lower than a simple count of transactions, so both numbers are shown.

### 6. AI explains the figures and never produces them
**Planned.** The model receives calculated facts and must name the ones it relies on. Code checks each reference and figure before anything is shown. If the check fails, the officer sees a plain summary written by code.

**Trade-off:** reports are less free-flowing, and some valid wording may be rejected.

### 7. Risk thresholds belong to the company
**Planned.** The brief asks for thresholds at company level. Each one applies to every account the company holds.

**Trade-off:** two accounts of one company cannot have different floors.

### 8. Categories come from fixed rules
**Planned.** Each transaction gets a category from its description, or "Uncategorised" when no rule matches. AI is not used, so the same email always gives the same category.

**Trade-off:** new wording stays uncategorised until a rule is added.

### 9. Review items are closed with a note, not corrected by hand
**Planned.** An officer can close a held email with a note, but cannot edit it or post it. This keeps every posted figure tied to what a bank email said.

**Trade-off:** if the wrong version of a reference arrives first, the application cannot replace it.

### 10. The database decides who can read what
Each company's records are protected by row-level security, so a mistake in a page cannot expose another company. One database function defines which companies a user can read, and every rule uses it. Administrators and officers see all companies. A viewer sees only assigned ones, and sees an email only when it supports a transaction or alert of that company. Emails that match no company are visible to staff only.

**Trade-off:** viewers cannot see who wrote a note, because staff profiles are hidden from them.

### 11. History cannot be edited
Emails, import results, transactions, notes and the audit log can be added but not changed or deleted, even by the server's own key. Clearing them works only in a database marked as a demo, which the planned demo reset needs.

**Trade-off:** a mistake can only be corrected by adding a new record.

### 12. Each distinct email is stored once
The same email can appear twice in a file, or in both file formats. It is stored once, and each appearance gets its own result. Import counts therefore still add up to the number of emails in the file.

**Trade-off:** the import must decide when two copies are the same email. That part is planned for the import step.

## Assumptions

- Opening balances are taken from Ark's README and are not verified.
- Only naira transactions are accepted.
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

## Testing

Expected results were calculated by a separate script before the application was written. The application must match them for both file formats, and again after a second batch of invented emails with late, conflicting and invalid records. Results will be added here once the tests have run.

The access tests run the real migrations on an in-memory Postgres. They place a marked record of every kind in both companies, sign in as each role, and search every table for the other company's markers. New tables and views are included automatically.

On 27 December the same rules were checked on the hosted project with real sign-ins. Each viewer saw only their own company, account and profile. Officers and viewers could not change thresholds, and anonymous requests were refused for every table. There were no emails or transactions in it yet, so separation of those records has so far been tested locally only.

## Known limitations

- Sign-in accounts and company access are created by a script, not in the application.

## Before production

To be recorded during the build.

## Use of AI

- **Claude, before the build:** analysed the brief and the emails, wrote the separate script and the extra test emails, and drafted the plan and this document.
- **Claude Code, during the build:** checked the plan against the brief, recalculated the main expected results from the emails with a second script, proposed the data model, copied and adapted the stage one foundation, and wrote the database schema, access rules and their tests.
- **The candidate:** to be recorded.

## Working hours

To be supplied by the candidate, for stage two only.
