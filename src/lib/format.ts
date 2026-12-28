/** Events have no time zone column, so every time is entered and shown in UTC. */
const LOCALE = "en-GB";

const digits = (currency: string) =>
  new Intl.NumberFormat(LOCALE, { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;

export function formatMoney(minor: number, currency: string): string {
  return new Intl.NumberFormat(LOCALE, { style: "currency", currency }).format(minor / 10 ** digits(currency));
}

/** Minor units to a plain decimal for an input: 4500 to "45.00". */
export const toDecimal = (minor: number, currency: string) => (minor / 10 ** digits(currency)).toFixed(digits(currency));

/** "45", "45.5" or "45,50" to minor units, without floating point. Undefined when invalid or zero. */
export function parsePrice(input: string, currency: string): number | undefined {
  const match = /^(\d{1,7})(?:[.,](\d+))?$/.exec(input.trim());
  const fraction = match?.[2] ?? "";
  if (!match || fraction.length > digits(currency)) return undefined;
  const minor = Number(`${match[1]}${fraction.padEnd(digits(currency), "0")}`);
  return minor > 0 ? minor : undefined;
}

const date = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(LOCALE, { timeZone: "UTC", ...options });
const dayFormat = date({ day: "2-digit" });
const monthFormat = date({ month: "short" });
const weekdayTimeFormat = date({ weekday: "short", hour: "2-digit", minute: "2-digit" });
const dateTimeFormat = date({ day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const timestampFormat = date({ day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
const clockFormat = date({ hour: "2-digit", minute: "2-digit", second: "2-digit" });

export const formatDay = (value: Date) => dayFormat.format(value);
export const formatMonth = (value: Date) => monthFormat.format(value);
export const formatWeekdayTime = (value: Date) => `${weekdayTimeFormat.format(value)} UTC`;
export const formatDateTime = (value: Date) => `${dateTimeFormat.format(value)} UTC`;
/** With seconds, to tell two scans of one ticket apart. */
export const formatTimestamp = (value: Date) => `${timestampFormat.format(value)} UTC`;
export const formatClock = (value: Date) => `${clockFormat.format(value)} UTC`;
/** For datetime-local inputs. */
export const toInputDateTime = (value: Date) => value.toISOString().slice(0, 16);

export const formatSeat = (seat: { section: string; rowLabel: string; seatNumber: string }) =>
  `${seat.section}, row ${seat.rowLabel}, seat ${seat.seatNumber}`;
