import { createHash } from "node:crypto";
import { extract } from "./extract";
import { formatOf, readEmails } from "./files";
import { tidy } from "./text";
import type { RawEmail } from "./types";

const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");

/** The same email gives the same fingerprint from either file format. */
const fingerprint = (email: RawEmail) =>
  sha256(JSON.stringify([email.message_id, email.sender, email.recipient, email.subject, email.sent_at, email.content_type, tidy(email.body)]));

/** Everything the database's import_emails function needs. It changes nothing by itself. */
export async function prepareImport(fileName: string, bytes: Uint8Array) {
  const format = formatOf(fileName);
  const emails = await readEmails(format, bytes);
  return {
    p_file_name: fileName, p_format: format, p_file_sha256: sha256(bytes),
    p_emails: emails.map((email) => {
      const { source, message_id, sender, recipient, subject, sent_at, content_type, body } = email;
      return { email: { fingerprint: fingerprint(email), source, message_id, sender, recipient, subject, sent_at, content_type, body }, extraction: extract(email) };
    }),
  };
}
