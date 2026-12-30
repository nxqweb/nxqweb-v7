declare module "*/local-seo.mjs" {
  export type HoursRow = { weekday: number; start: string; end: string };
  export function cleanHours(value: unknown): HoursRow[];
  export function hoursForPeople(hours: unknown): { day: string; text: string }[];
}
