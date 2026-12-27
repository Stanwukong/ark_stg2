import { banks } from "./banks";
import { readFields } from "./banks/bank";
import { describe } from "./describe";
import { mailbox } from "./files";
import { readable } from "./text";
import type { Extraction, HeldOutcome, RawEmail } from "./types";
import { parseNaira } from "./values";

/** Only this exact domain may forward a bank's email. Anyone else could invent the forwarded header. */
const forwarderDomain = "bas-finance.example";
const domainOf = (address: string | undefined) => address?.slice(address.lastIndexOf("@") + 1);

type Message = { sender: string | null; subject: string; text: string };

/** The email inside a forward, read from the header block under the forwarding line. */
function unwrap(text: string): Message | null {
  const body = text.split("\n").map((line) => line.replace(/^(?:> ?)+/, "")).join("\n");
  const start = body.match(/^-+ ?(?:Forwarded|Original) message ?-+$/im);
  if (!start) return null;
  const [head, ...rest] = body.slice(start.index! + start[0].length).trimStart().split(/\n\s*\n/);
  const header = (name: string) => head.match(new RegExp(`^${name}: *(.*)$`, "im"))?.[1].trim();
  return { sender: header("From") ?? null, subject: header("Subject") ?? "", text: rest.join("\n\n") };
}

const failedWords = /\b(failed|declined|unsuccessful|rejected)\b/i;
const successWords = /^(successful|success|completed|posted|approved)\b/i;

/** Reads one email. Nothing is guessed: anything missing or unclear is held with a reason. */
export function extract(email: RawEmail): Extraction {
  const result: Extraction = {
    outcome: null, reason: null, fields: {}, bank: null, suffix: null, reference: null, type: null, amount: null,
    occurred_at: null, reported_balance: null, description: null, counterparty: null, category: "Uncategorised",
  };
  const hold = (outcome: HeldOutcome, reason: string): Extraction => ({ ...result, outcome, reason });
  if (email.problem) return hold("needs_review", email.problem);

  let message: Message = { sender: email.sender, subject: email.subject ?? "", text: readable(email) };
  if (domainOf(mailbox(message.sender)?.address) === forwarderDomain) {
    const inner = unwrap(message.text);
    if (!inner) return hold("unknown_sender_or_account", "A colleague sent this, and it contains no forwarded bank email.");
    message = inner;
  }
  const domain = domainOf(mailbox(message.sender)?.address);
  const bank = banks.find((candidate) => candidate.domain === domain);
  if (!bank) return hold("unknown_sender_or_account", `The sender is not a known bank: ${message.sender ?? "none given"}`);
  result.bank = bank.name;

  const { fields, ambiguous, other } = readFields(bank, message.text);
  result.fields = fields;
  if (Object.keys(fields).length === 0) {
    // A notice has no money or account in it. If it does, the layout may simply be new to us.
    return /(NGN|₦|\bN)\s*\d|[*X•]{2,}\d{3,}/i.test(message.text)
      ? hold("needs_review", "The email mentions money or an account, but not in a layout we recognise.")
      : hold("non_transaction", "The email is a notice and reports no transaction.");
  }

  // Read everything first, so that a held email shows as much as possible.
  const amount = parseNaira(fields.amount);
  if ("value" in amount) result.amount = amount.value;
  const balance = fields.balance === undefined ? null : parseNaira(fields.balance, true);
  if (balance && "value" in balance) result.reported_balance = balance.value;
  result.occurred_at = fields.date ? bank.parseDate(fields.date) : null;
  result.reference = fields.reference?.match(/^[a-z0-9][a-z0-9/_-]{2,49}$/i)?.[0].toUpperCase() ?? null;
  const type = fields.type?.toUpperCase();
  result.type = type === "CREDIT" ? "credit" : type === "DEBIT" ? "debit" : null;
  result.description = fields.description || null;
  Object.assign(result, describe(result.description, result.type));

  result.suffix = fields.account?.match(/^[*X•\s-]*(\d{4})$/i)?.[1] ?? null;
  if (!result.suffix) return hold("unknown_sender_or_account", fields.account ? `The account number cannot be read: ${fields.account}` : "The email has no account number.");

  if (ambiguous.length) return hold("needs_review", `The email gives more than one ${ambiguous.join(" and ")}.`);
  if (failedWords.test(fields.status ?? "") || failedWords.test(message.subject)) {
    return hold("failed", fields.status ? `The bank reported: ${fields.status}` : "The subject says the attempt did not succeed.");
  }
  if (fields.status && !successWords.test(fields.status)) return hold("needs_review", `The status is not one we recognise: ${fields.status}`);
  if (failedWords.test(other)) return hold("needs_review", "The email may describe an attempt that did not succeed.");
  if ("reason" in amount) return hold("missing_or_invalid_amount", amount.reason);
  if (!result.occurred_at) return hold("invalid_date", fields.date ? `The date does not exist or cannot be read: ${fields.date}` : "The email has no transaction date.");
  if (!result.reference) return hold("needs_review", fields.reference ? `The reference cannot be read: ${fields.reference}` : "The email has no transaction reference.");
  if (!result.type) return hold("needs_review", "The email does not say whether this is a credit or a debit.");
  const subjectType = bank.subjectType(message.subject);
  if (subjectType && subjectType !== type) return hold("needs_review", "The subject and the body disagree on credit or debit.");
  if (balance && "reason" in balance) result.reason = "Posted without a reported balance, because it could not be read.";
  return result;
}
