import PostalMime, { addressParser } from "postal-mime";
import { FileError, type FileFormat, type RawEmail } from "./types";

export const maxEmails = 2000;

const date = (value: string | undefined) => {
  const time = value ? new Date(value).getTime() : NaN;
  return Number.isNaN(time) ? null : new Date(time).toISOString();
};
/** Postgres text cannot hold a null character. */
const safe = (text: string) => text.replaceAll("\0", "\ufffd");

/** The one mailbox in a From header, or null if there are none, several, or a malformed one. */
export function mailbox(value: string | null | undefined) {
  const found = addressParser(value ?? "", { flatten: true });
  return found.length === 1 && found[0].address ? { name: found[0].name, address: found[0].address.toLowerCase() } : null;
}
const address = (value: string | undefined) => {
  const box = mailbox(value);
  return box ? (box.name ? `${box.name} <${box.address}>` : box.address) : value?.trim() || null;
};

// "From ", a sender and a date in the fixed mailbox style. A sentence that starts with "From" does not match.
const separator = /^From \S+ +(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) +\d{1,2} \d{2}:\d{2}(?::\d{2})?.* \d{4}[^\r\n]*\r?\n/gm;

async function readMbox(bytes: Uint8Array): Promise<RawEmail[]> {
  // Latin-1 maps each byte to one character, so splitting cannot damage any email's own encoding.
  const file = Buffer.from(bytes).toString("latin1").replace(/^\u00ef\u00bb\u00bf/, "");
  const marks = [...file.matchAll(separator)];
  if (marks.length === 0 || file.slice(0, marks[0].index).trim()) throw new FileError("This is not a valid .mbox file.");
  checkCount(marks.length);
  return Promise.all(marks.map(async (mark, i) => {
    const raw = file.slice(mark.index + mark[0].length, marks[i + 1]?.index).replace(/\r?\n$/, "").replace(/^>(>*From )/gm, "$1");
    const message = Buffer.from(raw, "latin1");
    let source: string;
    try {
      source = new TextDecoder("utf-8", { fatal: true }).decode(message);
    } catch {
      source = raw;
    }
    try {
      const email = await PostalMime.parse(message);
      const header = (key: string) => email.headers.filter((h) => h.key === key);
      const froms = header("from");
      return {
        source: safe(source), message_id: email.messageId || null, sender: address(froms[0]?.value), recipient: address(header("to")[0]?.value),
        subject: email.subject ?? null, sent_at: date(header("date")[0]?.value),
        content_type: email.text === undefined && email.html !== undefined ? "text/html" : "text/plain",
        body: safe(email.text ?? email.html ?? ""),
        problem: froms.length > 1 ? "The email has more than one sender." : undefined,
      };
    } catch (error) {
      console.error("Could not decode email", i + 1, error);
      return { source: safe(source), message_id: null, sender: null, recipient: null, subject: null, sent_at: null,
        content_type: "text/plain", body: safe(source), problem: "The email could not be decoded." };
    }
  }));
}

/** Splits CSV text into rows, keeping each row's original text. Quoted values can hold commas, quotes and new lines. */
export function parseCsv(text: string): { cells: string[]; source: string }[] {
  const rows: { cells: string[]; source: string }[] = [];
  let cells: string[] = [], cell = "", quoted = false, start = 0;
  const endRow = (end: number) => {
    cells.push(cell);
    if (cells.length > 1 || cells[0] !== "") rows.push({ cells, source: text.slice(start, end) });
    cells = [];
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (char === '"' && cell === "") quoted = true;
    else if (char === ",") { cells.push(cell); cell = ""; }
    else if (char === "\n" || char === "\r") {
      endRow(i);
      if (char === "\r" && text[i + 1] === "\n") i++;
      start = i + 1;
    } else cell += char;
  }
  if (quoted) throw new FileError("The .csv file ends in the middle of a quoted value. It may be cut short.");
  endRow(text.length);
  return rows;
}

function readCsv(bytes: Uint8Array): RawEmail[] {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); // also removes a byte order mark
  } catch {
    throw new FileError("Save the .csv file as UTF-8 and try again.");
  }
  const [header, ...rows] = parseCsv(text);
  const columns = header?.cells.map((name) => name.trim().toLowerCase()) ?? [];
  for (const name of ["Message-ID", "From", "Date", "Subject", "Body"]) {
    if (!columns.includes(name.toLowerCase())) throw new FileError(`The .csv file has no "${name}" column.`);
  }
  checkCount(rows.length);
  return rows.map(({ cells, source }, i) => {
    if (cells.length !== columns.length) throw new FileError(`Row ${i + 2} of the .csv file has ${cells.length} columns instead of ${columns.length}.`);
    const get = (name: string) => cells[columns.indexOf(name)]?.trim() || undefined;
    return {
      source: safe(source), message_id: get("message-id") ?? null, sender: address(get("from")), recipient: address(get("to")),
      subject: get("subject") ?? null, sent_at: date(get("date")),
      content_type: /^text\/html\b/i.test(get("content-type") ?? "") ? "text/html" : "text/plain",
      body: safe(cells[columns.indexOf("body")]),
    };
  });
}

function checkCount(count: number) {
  if (count === 0) throw new FileError("The file contains no emails.");
  if (count > maxEmails) throw new FileError(`The file has ${count} emails. Import at most ${maxEmails} at a time.`);
}

export function formatOf(name: string): FileFormat {
  const format = name.toLowerCase().match(/\.(mbox|csv)$/)?.[1];
  if (!format) throw new FileError("Choose a .mbox or .csv file.");
  return format as FileFormat;
}

export const readEmails = async (format: FileFormat, bytes: Uint8Array) => (format === "mbox" ? readMbox(bytes) : readCsv(bytes));
