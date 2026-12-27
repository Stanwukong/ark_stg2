/** A naira amount as "1234.50", or the reason it cannot be used. Works on text, so nothing is rounded. */
export function parseNaira(text: string | undefined, allowNegative = false): { value: string } | { reason: string } {
  if (!text) return { reason: "The email has no amount." };
  const match = text.match(/^(-?)(NGN|₦|N)\s*(-?)((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)$/i);
  if (!match) {
    return { reason: /^(?!NGN\b)[A-Z]{3}\s*[\d.,]+$|^[$€£]/.test(text) ? `The amount is not in naira: ${text}` : `The amount cannot be read: ${text}` };
  }
  const [whole, kobo = ""] = match[4].replaceAll(",", "").split(".");
  const digits = whole.replace(/^0+(?=\d)/, "");
  const negative = Boolean(match[1] || match[3]);
  if (digits.length > 16) return { reason: `The amount is too large: ${text}` };
  if (negative && !allowNegative) return { reason: `The amount is negative: ${text}` };
  const value = `${digits}.${kobo.padEnd(2, "0")}`;
  if (!allowNegative && /^[0.]+$/.test(value)) return { reason: "The amount is zero." };
  return { value: negative ? `-${value}` : value };
}

const pad = (value: number) => String(value).padStart(2, "0");

/** A Nigerian time as an ISO timestamp, or null if the date or time does not exist. */
export function lagosTime(year: number, month: number, day: number, hour: number, minute: number): string | null {
  const check = new Date(Date.UTC(year, month - 1, day));
  const real = check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day;
  if (!real || year < 2000 || hour > 23 || minute > 59) return null;
  return `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:00+01:00`;
}
