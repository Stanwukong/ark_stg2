const zone = "Africa/Lagos";

const nairaFormat = new Intl.NumberFormat("en-NG", {
  style: "currency", currency: "NGN", currencyDisplay: "narrowSymbol",
  minimumFractionDigits: 2, maximumFractionDigits: 2, trailingZeroDisplay: "stripIfInteger",
});
const numberFormat = new Intl.NumberFormat("en-NG", { maximumFractionDigits: 3 });
const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const timeFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: zone });

/** Takes the database's text form, so a large amount is never rounded by a JavaScript number. */
export const naira = (value: string) => nairaFormat.format(value as Intl.StringNumericLiteral);
export const number = (value: number) => numberFormat.format(value);
/** For date-only values such as "2026-12-24". */
export const day = (value: string | null) => (value ? dateFormat.format(new Date(`${value}T00:00:00Z`)) : "Not known");
/** For timestamps, shown in Nigerian time. */
export const moment = (value: string | null) => (value ? timeFormat.format(new Date(value)) : "Not known");

/** "low_liquidity" becomes "Low liquidity". */
export const label = (value: string) => {
  const words = value.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const sortableFormat = new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeStyle: "short", timeZone: zone });
/** "2026-12-24 09:30" in Nigerian time, for spreadsheets. */
export const sortableTime = (value: string) => sortableFormat.format(new Date(value));
