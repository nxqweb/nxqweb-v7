// Minimum notice is stored in minutes, but nobody thinks "2880 minutes": the page shows it in the largest unit that fits.
export type NoticeUnit = "minutes" | "hours" | "days";
export const noticeUnits: { value: NoticeUnit; minutes: number }[] = [{ value: "minutes", minutes: 1 }, { value: "hours", minutes: 60 }, { value: "days", minutes: 1440 }];
export const MAX_NOTICE_MINUTES = 43200; // 30 days, the same limit as the database

export function noticeParts(minutes: number): { amount: string; unit: NoticeUnit } {
  const found = [...noticeUnits].reverse().find((u) => minutes > 0 && minutes % u.minutes === 0) ?? noticeUnits[1];
  return { amount: String(minutes / found.minutes), unit: found.value };
}
// Whole minutes, or null when it is not a number between 0 and 30 days.
export function noticeMinutes(amount: string, unit: NoticeUnit): number | null {
  const factor = noticeUnits.find((u) => u.value === unit)?.minutes ?? 0;
  const value = Number(amount.trim() || "x") * factor;
  return factor > 0 && Number.isInteger(value) && value >= 0 && value <= MAX_NOTICE_MINUTES ? value : null;
}
