// An "every N minutes or hours" schedule, kept as the five-field cron that
// bb's Automations plugin stores. Cron counts from the top of the hour (and of
// the day), so only divisors of 60 minutes and 24 hours repeat evenly.

export type IntervalUnit = "minutes" | "hours";
export interface Interval {
  every: number;
  unit: IntervalUnit;
}

export const LIMITS: Record<IntervalUnit, number> = { minutes: 59, hours: 24 };

const NUMBER = "(\\d{1,2})";

/** The interval a cron runs at, or null for any other schedule. */
export function parseInterval(cron: string): Interval | null {
  const fields = cron.trim().split(/\s+/);
  if (fields.length !== 5) return null;
  const [minute, hour, day, month, weekday] = fields;
  if (day !== "*" || month !== "*" || weekday !== "*") return null;
  if (hour === "*") {
    if (minute === "*") return { every: 1, unit: "minutes" };
    const step = new RegExp(`^\\*/${NUMBER}$`).exec(minute);
    if (step) return { every: Number(step[1]), unit: "minutes" };
    if (/^\d{1,2}$/.test(minute)) return { every: 1, unit: "hours" };
    return null;
  }
  if (!/^\d{1,2}$/.test(minute)) return null;
  const step = new RegExp(`^\\*/${NUMBER}$`).exec(hour);
  if (step) return { every: Number(step[1]), unit: "hours" };
  if (/^\d{1,2}$/.test(hour)) return { every: 24, unit: "hours" };
  return null;
}

/** Keeps the minute of an hourly or daily cron, so 0:30 stays at :30. */
function minuteOf(cron: string): string {
  const minute = cron.trim().split(/\s+/)[0];
  return minute !== undefined && /^\d{1,2}$/.test(minute) ? minute : "0";
}

function hourOf(cron: string): string {
  const fields = cron.trim().split(/\s+/);
  const hour = fields[1];
  return fields.length === 5 && hour !== undefined && /^\d{1,2}$/.test(hour)
    ? hour
    : "0";
}

export function validInterval({ every, unit }: Interval): boolean {
  return Number.isInteger(every) && every >= 1 && every <= LIMITS[unit];
}

/** The cron for an interval; `previous` lends its minute and daily hour. */
export function intervalCron({ every, unit }: Interval, previous = ""): string {
  if (unit === "minutes") return every === 1 ? "* * * * *" : `*/${every} * * * *`;
  const minute = minuteOf(previous);
  if (every === 1) return `${minute} * * * *`;
  if (every === 24) return `${minute} ${hourOf(previous)} * * *`;
  return `${minute} */${every} * * *`;
}

/** Why runs will not be evenly spaced, or null when they will. */
export function unevenNote({ every, unit }: Interval): string | null {
  if (unit === "minutes" && 60 % every !== 0) {
    return `60 is not a multiple of ${every}: the count restarts every hour, so the last gap before :00 is shorter.`;
  }
  if (unit === "hours" && 24 % every !== 0) {
    return `24 is not a multiple of ${every}: the count restarts at midnight, so the last gap of the day is shorter.`;
  }
  return null;
}

export function intervalText({ every, unit }: Interval): string {
  if (unit === "hours" && every === 24) return "every day";
  if (every === 1) return unit === "minutes" ? "every minute" : "every hour";
  return `every ${every} ${unit === "minutes" ? "min" : "h"}`;
}
