export type HeldOutcome =
  | "missing_or_invalid_amount" | "invalid_date" | "unknown_sender_or_account" | "failed" | "non_transaction" | "needs_review";
export const formats = ["mbox", "csv"] as const;
export type FileFormat = (typeof formats)[number];

/** An email in one shape, whichever file it came from. */
export type RawEmail = {
  source: string; message_id: string | null; sender: string | null; recipient: string | null; subject: string | null;
  sent_at: string | null; content_type: string; body: string; problem?: string;
};

/** The values a bank's email states, as written. Nothing here is checked yet. */
export type BankFields = Partial<Record<"account" | "type" | "amount" | "date" | "reference" | "description" | "balance" | "status", string>>;

export type Extraction = {
  /** Null when the email is ready to post. The database still checks the account, date and reference. */
  outcome: HeldOutcome | null; reason: string | null; fields: Record<string, string>;
  bank: string | null; suffix: string | null; reference: string | null; type: "credit" | "debit" | null;
  amount: string | null; occurred_at: string | null; reported_balance: string | null;
  description: string | null; counterparty: string | null; category: string;
};

/** A problem with the whole file, worded for the person importing it. */
export class FileError extends Error {}
