/** SEED_PASSWORD on the server is what turns demo mode on. Leave it unset in a real deployment. */
export const demoPassword = () => process.env.SEED_PASSWORD || null;

export const demoEmail = (user: string) => `${user}@monitoring.example`;

export const demoAccounts = [
  { user: "officer", name: "Monitoring officer", detail: "Imports emails and works on alerts" },
  { user: "admin", name: "Administrator", detail: "Also changes risk thresholds" },
  { user: "viewer.alpha", name: "Alpha viewer", detail: "Reads Alpha Commodities only" },
  { user: "viewer.horizon", name: "Horizon viewer", detail: "Reads Horizon Trading only" },
] as const;

/** Fictional email exports in `public/samples`, in the order to try them. */
export const samples = [
  { file: "transaction_alerts.mbox", detail: "The main set of bank emails for both companies. Start here." },
  { file: "transaction_alerts_raw.csv", detail: "The same emails as a CSV file. Importing it as well adds no transactions." },
  { file: "extra_batch.mbox", detail: "A few more emails, some late, conflicting or incomplete. Import it last to see balances and alerts change." },
] as const;
