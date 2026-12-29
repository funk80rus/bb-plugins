/**
<module id="travel.trip_model" domain="dom.travel" layer="layer.data" tech="tech.zod">
  <purpose>Define the strict trip core and validate every candidate trip, so a bad agent write is turned into a readable refusal instead of a corrupted card.</purpose>
  <context>Strict only where things are counted or drawn (dates, places, day plans, budget, expenses); everything else lives in free Markdown sections keyed by name (decision.personal.alite). Money is stored in integer minor units of the trip currency so sums are exact. Dates are YYYY-MM-DD in the trip's local calendar; date math uses Date.UTC so time zones never shift a day. Expenses must use the trip currency until multi-currency support is requested.</context>
  <requirements refs="req.trip.cards spec.trip.core_model decision.personal.alite decision.personal.pure_lib"/>
  <map>
    <entry name="ISO_DATE" kind="const">Regular expression of a YYYY-MM-DD date.</entry>
    <entry name="placeSchema" kind="const">zod schema of a place (stay or visit) with dates and a map link.</entry>
    <entry name="expenseSchema" kind="const">zod schema of one expense in minor units.</entry>
    <entry name="tripSchema" kind="const">zod schema of a stored trip with cross-field rules.</entry>
    <entry name="Place" kind="class">Type of a place.</entry>
    <entry name="Expense" kind="class">Type of an expense.</entry>
    <entry name="Trip" kind="class">Type of a stored trip.</entry>
    <entry name="validateTrip" kind="func">Parse a candidate trip and return it or readable error lines.</entry>
    <entry name="dayNumber" kind="func">Days since epoch of an ISO date, for exact date arithmetic.</entry>
    <entry name="isoFromDayNumber" kind="func">ISO date of a day number.</entry>
    <entry name="parseDate" kind="func">Accept YYYY-MM-DD or DD.MM[.YYYY] and return an ISO date.</entry>
    <entry name="parseAmount" kind="func">Turn amounts like 120, 120,50 or 120.5 PLN into minor units and an optional currency.</entry>
  </map>
  <changes last="0.3.0 optional completedAt mark; trips stored before it stay valid"/>
</module>
*/
import { z } from "zod";

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const isoDate = z.string().regex(ISO_DATE, "date must be YYYY-MM-DD").refine((value) => {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year!, month! - 1, day!));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month! - 1 && date.getUTCDate() === day;
}, "not a real calendar date");
const currency = z.string().regex(/^[A-Z]{3}$/, "currency must be a 3-letter code like PLN");
const mapUrl = z.string().url().max(2000);

export const placeSchema = z.object({
  id: z.string().min(1).max(40),
  name: z.string().trim().min(1).max(200),
  kind: z.enum(["stay", "visit"]),
  from: isoDate,
  to: isoDate,
  url: mapUrl.optional(),
  note: z.string().max(1000).optional(),
});

export const expenseSchema = z.object({
  id: z.string().min(1).max(40),
  amountMinor: z.number().int().positive().max(1_000_000_000),
  currency,
  note: z.string().trim().min(1).max(200),
  date: isoDate.optional(),
  category: z.string().trim().min(1).max(40).optional(),
  createdAt: z.string(),
});

const sectionName = z.string().trim().min(1).max(60);

export const tripSchema = z
  .object({
    id: z.string().min(1).max(40),
    title: z.string().trim().min(1).max(120),
    startDate: isoDate,
    endDate: isoDate,
    currency,
    budgetMinor: z.number().int().nonnegative().max(10_000_000_000).nullable(),
    origin: z.object({ name: z.string().trim().min(1).max(200), url: mapUrl.optional() }).nullable(),
    places: z.array(placeSchema).max(100),
    days: z.record(isoDate, z.array(z.string().trim().min(1).max(500)).max(50)),
    expenses: z.array(expenseSchema).max(2000),
    sections: z.record(sectionName, z.string().max(20_000)),
    chatThreadId: z.string().nullable(),
    /** When the user marked the trip as having taken place; absent or null while it is still ahead. */
    completedAt: z.string().nullable().optional(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .superRefine((trip, ctx) => {
    if (trip.endDate < trip.startDate) {
      ctx.addIssue({ code: "custom", path: ["endDate"], message: `end ${trip.endDate} is before start ${trip.startDate}` });
    }
    for (const [index, place] of trip.places.entries()) {
      if (place.to < place.from) {
        ctx.addIssue({ code: "custom", path: ["places", index], message: `${place.name}: leaves ${place.to} before arriving ${place.from}` });
      }
      if (place.from < trip.startDate || place.to > trip.endDate) {
        ctx.addIssue({ code: "custom", path: ["places", index], message: `${place.name}: ${place.from}..${place.to} is outside the trip ${trip.startDate}..${trip.endDate}` });
      }
    }
    for (const date of Object.keys(trip.days)) {
      if (date < trip.startDate || date > trip.endDate) {
        ctx.addIssue({ code: "custom", path: ["days", date], message: `day ${date} is outside the trip ${trip.startDate}..${trip.endDate}` });
      }
    }
    for (const [index, expense] of trip.expenses.entries()) {
      if (expense.currency !== trip.currency) {
        ctx.addIssue({ code: "custom", path: ["expenses", index], message: `expense "${expense.note}" is in ${expense.currency}, the trip uses ${trip.currency}` });
      }
    }
    const ids = [...trip.places.map((place) => place.id), ...trip.expenses.map((expense) => expense.id)];
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: "custom", path: ["places"], message: "place and expense ids must be unique" });
    }
  });

export type Place = z.infer<typeof placeSchema>;
export type Expense = z.infer<typeof expenseSchema>;
export type Trip = z.infer<typeof tripSchema>;

/** Validate a candidate trip; errors are short lines an agent can act on. */
export function validateTrip(candidate: unknown): { ok: true; trip: Trip } | { ok: false; errors: string[] } {
  const parsed = tripSchema.safeParse(candidate);
  if (parsed.success) return { ok: true, trip: parsed.data };
  return {
    ok: false,
    errors: parsed.error.issues.map((issue) => {
      const where = issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
      return `${where}${issue.message}`;
    }),
  };
}

/** Days since 1970-01-01 of an ISO date. */
export function dayNumber(iso: string): number {
  const [year, month, day] = iso.split("-").map(Number);
  return Date.UTC(year!, month! - 1, day!) / 86_400_000;
}

/** ISO date of a day number. */
export function isoFromDayNumber(days: number): string {
  return new Date(days * 86_400_000).toISOString().slice(0, 10);
}

/** YYYY-MM-DD, or DD.MM / DD.MM.YYYY with the year taken from referenceIso when omitted. */
export function parseDate(text: string, referenceIso?: string): string | null {
  const trimmed = text.trim();
  if (ISO_DATE.test(trimmed)) return isoDate.safeParse(trimmed).success ? trimmed : null;
  const match = /^(\d{1,2})[./](\d{1,2})(?:[./](\d{4}))?$/.exec(trimmed);
  if (!match) return null;
  const year = match[3] ?? referenceIso?.slice(0, 4);
  if (!year) return null;
  const iso = `${year}-${match[2]!.padStart(2, "0")}-${match[1]!.padStart(2, "0")}`;
  return isoDate.safeParse(iso).success ? iso : null;
}

const CURRENCY_ALIASES: Record<string, string> = { "ZŁ": "PLN", "ZL": "PLN", "€": "EUR", "$": "USD", "₽": "RUB" };

/** Parse "120", "120,50", "1 200.5", "120 PLN", "PLN 120", "120zł" into minor units (2 decimals). */
export function parseAmount(text: string): { minor: number; currency: string | null } | null {
  let rest = text.trim().toUpperCase();
  let found: string | null = null;
  const codeMatch = /([A-Z]{3}|ZŁ|ZL|€|\$|₽)/.exec(rest);
  if (codeMatch) {
    found = CURRENCY_ALIASES[codeMatch[1]!] ?? codeMatch[1]!;
    rest = rest.replace(codeMatch[1]!, "");
  }
  rest = rest.replace(/\s+/g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(rest)) return null;
  const [whole, fraction = ""] = rest.split(".");
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(minor) || minor <= 0) return null;
  return { minor, currency: found };
}
