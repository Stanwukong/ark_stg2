/** SEED_PASSWORD on the server is what turns demo mode on. Leave it unset in a real deployment. */
export const demoPassword = () => process.env.SEED_PASSWORD || null;

export const demoEmail = (user: string) => `${user}@monitoring.example`;

export const demoAccounts = [
  { user: "officer", name: "Monitoring officer", detail: "Imports emails and works on alerts" },
  { user: "admin", name: "Administrator", detail: "Also changes risk thresholds" },
  { user: "viewer.alpha", name: "Alpha viewer", detail: "Reads Alpha Commodities only" },
  { user: "viewer.horizon", name: "Horizon viewer", detail: "Reads Horizon Trading only" },
] as const;
