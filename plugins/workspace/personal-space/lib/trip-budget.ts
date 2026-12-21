/**
<module id="travel.trip_budget" domain="dom.travel" layer="layer.service" tech="tech.node_stdlib">
  <purpose>Compute spent and remaining budget exactly, so the user can trust the numbers the agent records.</purpose>
  <context>Totals are built through per-category buckets (what the card draws); the evidence compares their sum with a direct sum over the raw expense amounts, so an aggregation bug that drops or doubles an expense is caught. All amounts are integer minor units.</context>
  <requirements refs="spec.trip.budget"/>
  <map>
    <entry name="BudgetSummary" kind="class">Spent, remaining, per-category and per-day totals.</entry>
    <entry name="summarizeBudget" kind="func">Build the budget summary of a trip.</entry>
    <entry name="formatMoney" kind="func">Format minor units with a currency for display.</entry>
  </map>
  <invariants>
    <invariant id="inv.travel.trip_budget.spent_sum" checks="spec.trip.budget" accepts="eq" proof="exp.trip.budget" logs="trip.budget.spent"/>
  </invariants>
  <changes last="0.1.0 initial budget"/>
</module>
*/
import { moduleLogger } from "./grace-log.ts";
import type { Trip } from "./trip-model.ts";

const log = moduleLogger("travel.trip_budget", "dom.travel", "layer.service", "lib/trip-budget.ts");

export type BudgetSummary = {
  currency: string;
  budgetMinor: number | null;
  spentMinor: number;
  remainingMinor: number | null;
  byCategory: { category: string; minor: number }[];
  byDay: { date: string | null; minor: number }[];
};

/** Spent, remaining and breakdowns in minor units. */
export function summarizeBudget(trip: Trip): BudgetSummary {
  const categories = new Map<string, number>();
  const days = new Map<string | null, number>();
  for (const expense of trip.expenses) {
    const category = expense.category ?? "other";
    categories.set(category, (categories.get(category) ?? 0) + expense.amountMinor);
    const day = expense.date ?? null;
    days.set(day, (days.get(day) ?? 0) + expense.amountMinor);
  }
  const byCategory = [...categories].map(([category, minor]) => ({ category, minor })).sort((a, b) => b.minor - a.minor);
  const spentMinor = byCategory.reduce((sum, bucket) => sum + bucket.minor, 0);
  const rawSum = trip.expenses.map((expense) => expense.amountMinor).reduce((sum, amount) => sum + amount, 0);
  log.check("trip.budget.spent", {
    claim: "spec.trip.budget",
    invariant: "inv.travel.trip_budget.spent_sum",
    expectation: "exp.trip.budget",
    value: spentMinor,
    expected: rawSum,
    at: "summarizeBudget",
    msg: "Spent equals the direct sum of all expense amounts.",
    attrs: { expenses: trip.expenses.length, budget: trip.budgetMinor, remaining: trip.budgetMinor === null ? null : trip.budgetMinor - rawSum },
  });
  return {
    currency: trip.currency,
    budgetMinor: trip.budgetMinor,
    spentMinor,
    remainingMinor: trip.budgetMinor === null ? null : trip.budgetMinor - spentMinor,
    byCategory,
    byDay: [...days].map(([date, minor]) => ({ date, minor })).sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "")),
  };
}

/** 12050 PLN → "120,50 PLN" (whole amounts drop the fraction). */
export function formatMoney(minor: number, currency: string): string {
  const sign = minor < 0 ? "-" : "";
  const absolute = Math.abs(minor);
  const whole = Math.floor(absolute / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  const fraction = absolute % 100;
  return `${sign}${whole}${fraction === 0 ? "" : `,${fraction.toString().padStart(2, "0")}`} ${currency}`;
}
