// A date as YYYY-MM-DD on the user's own calendar, for filenames. toISOString() gives the UTC
// date, which is already tomorrow's in the evening in the Americas.
export function localDateStamp(date: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
