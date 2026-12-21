/**
<module id="ui.format" domain="dom.travel dom.calendar" layer="layer.ui" tech="tech.react">
  <purpose>Format money and dates for the Personal views in the user's Russian locale without pulling server modules into the browser bundle.</purpose>
  <context>lib/trip-budget.ts writes evidence through node:fs, so the UI keeps its own copy of the money formatter with the same output.</context>
  <map>
    <entry name="money" kind="func">Minor units with currency, like 4 000 PLN.</entry>
    <entry name="dayLabel" kind="func">Weekday and day, like пт, 25 дек.</entry>
    <entry name="rangeLabel" kind="func">Date range label, like 24–28 дек 2026.</entry>
    <entry name="nights" kind="func">Number of nights between two ISO dates.</entry>
    <entry name="addDays" kind="func">ISO date shifted by whole days.</entry>
    <entry name="todayIso" kind="func">Today's local ISO date.</entry>
  </map>
</module>
*/
export function money(minor: number, currency: string): string {
  const sign = minor < 0 ? "-" : "";
  const absolute = Math.abs(minor);
  const whole = Math.floor(absolute / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  const fraction = absolute % 100;
  return `${sign}${whole}${fraction === 0 ? "" : `,${fraction.toString().padStart(2, "0")}`} ${currency}`;
}

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);

export function dayLabel(iso: string): string {
  return new Intl.DateTimeFormat("ru-RU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(utc(iso));
}

export function rangeLabel(start: string, end: string): string {
  const format = (iso: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("ru-RU", { ...options, timeZone: "UTC" }).format(utc(iso));
  if (start.slice(0, 7) === end.slice(0, 7)) {
    return `${Number(start.slice(8))}–${format(end, { day: "numeric", month: "short", year: "numeric" })}`;
  }
  return `${format(start, { day: "numeric", month: "short" })} – ${format(end, { day: "numeric", month: "short", year: "numeric" })}`;
}

export function nights(start: string, end: string): number {
  return Math.round((utc(end).getTime() - utc(start).getTime()) / 86_400_000);
}

export function addDays(iso: string, days: number): string {
  const date = utc(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
