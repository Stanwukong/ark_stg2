const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

const decodeEntities = (text: string) =>
  text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]+));/gi, (whole, decimal, hex, name) => {
    if (name) return entities[name.toLowerCase()] ?? whole;
    const code = decimal ? Number(decimal) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

/** Turns HTML into plain lines so that both kinds of email are read the same way. The result is text, never markup. */
export function htmlToText(html: string): string {
  const lines = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|head|title)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/\s+/g, " ")
    .replace(/<br\b[^>]*>|<\/?(p|div|tr|table|li|ul|ol|h[1-6]|blockquote|hr)\b[^>]*>/gi, "\n")
    .replace(/<\/t[dh]\s*>/gi, " ")
    .replace(/<\/?[a-z][^>]*>/gi, "");
  return tidy(decodeEntities(lines));
}

/** One line ending, ordinary spaces and no trailing space, so that copies of an email compare equal. */
export const tidy = (text: string) =>
  text.replace(/\r\n?/g, "\n").replace(/[\u00a0\u2007\u202f]/g, " ").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();

/** Readable text of a stored email. */
export const readable = (email: { content_type: string | null; body: string }) =>
  email.content_type === "text/html" ? htmlToText(email.body) : tidy(email.body);
