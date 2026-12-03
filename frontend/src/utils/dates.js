// Bookable appointment slots. The backend accepts the same hourly slots.
export const TIME_SLOTS = [
  { value: "09:00", label: "09:00 AM" },
  { value: "10:00", label: "10:00 AM" },
  { value: "11:00", label: "11:00 AM" },
  { value: "12:00", label: "12:00 PM" },
  { value: "13:00", label: "01:00 PM" },
  { value: "14:00", label: "02:00 PM" },
  { value: "15:00", label: "03:00 PM" },
  { value: "16:00", label: "04:00 PM" },
  { value: "17:00", label: "05:00 PM" },
  { value: "18:00", label: "06:00 PM" },
  { value: "19:00", label: "07:00 PM" },
];

// Value from <input type="date"> ("YYYY-MM-DD") -> the same string if it is a
// real calendar date from 1900 on, otherwise "". While a year is still being
// typed, browsers report values such as "0202-12-10"; those count as invalid.
export function toIsoDate(value) {
  const match = String(value ?? "")
    .trim()
    .match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return "";

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900) return "";

  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return "";
  }

  return `${match[1]}-${match[2]}-${match[3]}`;
}

// Today's date in the user's local time zone, as "YYYY-MM-DD".
export function localToday() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

// Server timestamps (payments, notifications) are in UTC but are sent without
// a time zone, e.g. "2026-12-03T23:30:00". new Date() would read that as local
// time, so mark it as UTC first. Returns a Date, or null if invalid.
export function parseServerTimestamp(value) {
  if (!value) return null;

  const text = String(value);
  const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(text);
  const date = new Date(hasZone ? text : `${text}Z`);

  return Number.isNaN(date.getTime()) ? null : date;
}
