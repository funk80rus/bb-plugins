/**
<module id="travel.trip_commands" domain="dom.travel" layer="layer.service" tech="tech.node_stdlib">
  <purpose>Turn the arguments of the bb personal trip command family into one validated change of the trip bound to the calling thread, so the trip agent records what the user says without ever reaching another trip.</purpose>
  <context>No subcommand accepts a trip id: the trip is resolved from the caller's thread through TripStore bindings, and a thread without a binding is refused (spec.trip.isolation). Isolation evidence compares the stored JSON of every other trip before and after the command. Output is capped at OUTPUT_LIMIT characters so agent context stays small. Place and expense ids are local to the bound trip.</context>
  <requirements refs="req.trip.chat spec.trip.isolation spec.trip.cli decision.personal.alite"/>
  <map>
    <entry name="OUTPUT_LIMIT" kind="const">Maximum characters of command output.</entry>
    <entry name="TRIP_USAGE" kind="const">Usage text of the trip command family.</entry>
    <entry name="CommandResult" kind="class">Exit code and text of one command.</entry>
    <entry name="describeTrip" kind="func">Bounded plain-text summary of a trip for agents.</entry>
    <entry name="runTripCommand" kind="func">Parse argv, resolve the trip from the thread, apply one change, return bounded text.</entry>
  </map>
  <invariants>
    <invariant id="inv.travel.trip_commands.isolation" checks="spec.trip.isolation" accepts="all_ok" proof="exp.trip.isolation" logs="trip.cmd.isolation"/>
    <invariant id="inv.travel.trip_commands.bounded" checks="spec.trip.cli" accepts="all_ok" proof="exp.trip.cli" logs="trip.cmd.applied"/>
  </invariants>
  <changes last="0.1.0 initial command family"/>
</module>
*/
import { moduleLogger } from "./grace-log.ts";
import { formatMoney, summarizeBudget } from "./trip-budget.ts";
import { parseAmount, parseDate, type Trip } from "./trip-model.ts";
import { newId, type TripStore } from "./trip-store.ts";
import { buildTimeline } from "./trip-timeline.ts";

const log = moduleLogger("travel.trip_commands", "dom.travel", "layer.service", "lib/trip-commands.ts");

export const OUTPUT_LIMIT = 4000;

export const TRIP_USAGE = [
  "Usage (changes only the trip of this chat; no trip id is ever needed):",
  "  bb personal trip show",
  "  bb personal trip title <text>",
  "  bb personal trip dates <start> <end>",
  "  bb personal trip origin <name> [--url <maps link>]",
  "  bb personal trip place add <name> --from <date> --to <date> [--visit] [--url <maps link>] [--note <text>]",
  "  bb personal trip place remove <place-id>",
  "  bb personal trip day add <date> <plan text>",
  "  bb personal trip day remove <date> <number>",
  "  bb personal trip day clear <date>",
  "  bb personal trip budget <amount> [currency]",
  "  bb personal trip expense add <amount> <note> [--date <date>] [--category <name>]",
  "  bb personal trip expense remove <expense-id>",
  "  bb personal trip section set <name> <markdown>",
  "  bb personal trip section append <name> <markdown>",
  "  bb personal trip section remove <name>",
  "Dates: YYYY-MM-DD or DD.MM (the trip's year). Amounts: 120, 120,50, 120 PLN.",
].join("\n");

export type CommandResult = { exitCode: number; stdout?: string; stderr?: string };

type Parsed = { positional: string[]; flags: Map<string, string | true> };

const VALUE_FLAGS = new Set(["from", "to", "url", "note", "date", "category"]);

function parseArgs(argv: string[]): Parsed {
  const positional: string[] = [];
  const flags = new Map<string, string | true>();
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;
    if (arg.startsWith("--")) {
      const name = arg.slice(2);
      if (VALUE_FLAGS.has(name)) {
        const value = argv[index + 1];
        if (value === undefined) throw new UsageError(`--${name} needs a value`);
        flags.set(name, value);
        index += 1;
      } else {
        flags.set(name, true);
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

class UsageError extends Error {}

function cap(text: string): string {
  return text.length <= OUTPUT_LIMIT ? text : `${text.slice(0, OUTPUT_LIMIT - 20)}\n… (output trimmed)`;
}

/** Plain-text summary of a trip, bounded. */
export function describeTrip(trip: Trip): string {
  const budget = summarizeBudget(trip);
  const lines = [
    `${trip.title} · ${trip.startDate} → ${trip.endDate} · ${trip.currency}`,
    trip.origin ? `Origin: ${trip.origin.name}` : "Origin: not set",
    "Places:",
    ...(trip.places.length === 0 ? ["  none"] : trip.places.map((place) => `  [${place.id}] ${place.kind} ${place.name} ${place.from}→${place.to}${place.url ? ` ${place.url}` : ""}`)),
    "Days:",
    ...buildTimeline(trip).map((day) => `  ${day.date}${day.stay ? ` · ${day.stay.name}` : ""}${day.plans.length ? `: ${day.plans.map((plan, index) => `${index + 1}) ${plan}`).join(" ")}` : ""}`),
    `Budget: ${budget.budgetMinor === null ? "not set" : formatMoney(budget.budgetMinor, trip.currency)} · spent ${formatMoney(budget.spentMinor, trip.currency)}${budget.remainingMinor === null ? "" : ` · left ${formatMoney(budget.remainingMinor, trip.currency)}`}`,
    "Expenses:",
    ...(trip.expenses.length === 0 ? ["  none"] : trip.expenses.map((expense) => `  [${expense.id}] ${formatMoney(expense.amountMinor, expense.currency)} ${expense.note}${expense.date ? ` · ${expense.date}` : ""}${expense.category ? ` · ${expense.category}` : ""}`)),
    `Sections: ${Object.keys(trip.sections).join(", ") || "none"}`,
  ];
  return cap(lines.join("\n"));
}

function requireDate(text: string | undefined, trip: Trip, what: string): string {
  const date = text === undefined ? null : parseDate(text, trip.startDate);
  if (!date) throw new UsageError(`${what}: expected a date like 2026-12-25 or 25.12, got "${text ?? ""}"`);
  return date;
}

function flagText(parsed: Parsed, name: string): string | undefined {
  const value = parsed.flags.get(name);
  return typeof value === "string" ? value : undefined;
}

/** Build the mutation for one subcommand; throws UsageError on bad arguments. */
function planChange(trip: Trip, parsed: Parsed): { label: string; mutate: (draft: Trip) => void; done: (after: Trip) => string } | null {
  const [command, action, ...rest] = parsed.positional;
  switch (command) {
    case "title": {
      const title = [action, ...rest].filter(Boolean).join(" ").trim();
      if (!title) throw new UsageError("title: text is required");
      return { label: "title", mutate: (draft) => { draft.title = title; }, done: () => `Title: ${title}` };
    }
    case "dates": {
      const start = requireDate(action, trip, "dates start");
      const end = requireDate(rest[0], trip, "dates end");
      return { label: "dates", mutate: (draft) => { draft.startDate = start; draft.endDate = end; }, done: () => `Dates: ${start} → ${end}` };
    }
    case "origin": {
      const name = [action, ...rest].filter(Boolean).join(" ").trim();
      if (!name) throw new UsageError("origin: name is required");
      const url = flagText(parsed, "url");
      return { label: "origin", mutate: (draft) => { draft.origin = url ? { name, url } : { name }; }, done: () => `Origin: ${name}` };
    }
    case "place": {
      if (action === "add") {
        const name = rest.join(" ").trim();
        if (!name) throw new UsageError("place add: name is required");
        const from = requireDate(flagText(parsed, "from"), trip, "place add --from");
        const to = requireDate(flagText(parsed, "to") ?? flagText(parsed, "from"), trip, "place add --to");
        const id = newId();
        const place = {
          id,
          name,
          kind: parsed.flags.has("visit") ? ("visit" as const) : ("stay" as const),
          from,
          to,
          ...(flagText(parsed, "url") ? { url: flagText(parsed, "url")! } : {}),
          ...(flagText(parsed, "note") ? { note: flagText(parsed, "note")! } : {}),
        };
        return { label: "place add", mutate: (draft) => { draft.places.push(place); }, done: () => `Added ${place.kind} [${id}] ${name} ${from}→${to}` };
      }
      if (action === "remove") {
        const id = rest[0];
        if (!id || !trip.places.some((place) => place.id === id)) throw new UsageError(`place remove: no place "${id ?? ""}" in this trip`);
        return { label: "place remove", mutate: (draft) => { draft.places = draft.places.filter((place) => place.id !== id); }, done: () => `Removed place ${id}` };
      }
      throw new UsageError("place: use add or remove");
    }
    case "day": {
      const date = requireDate(rest[0], trip, `day ${action ?? ""}`);
      if (action === "add") {
        const text = rest.slice(1).join(" ").trim();
        if (!text) throw new UsageError("day add: plan text is required");
        return { label: "day add", mutate: (draft) => { draft.days[date] = [...(draft.days[date] ?? []), text]; }, done: (after) => `${date}: ${(after.days[date] ?? []).length} plan(s)` };
      }
      if (action === "remove") {
        const number = Number(rest[1]);
        const plans = trip.days[date] ?? [];
        if (!Number.isInteger(number) || number < 1 || number > plans.length) throw new UsageError(`day remove: ${date} has ${plans.length} plan(s); give a number 1..${plans.length}`);
        return {
          label: "day remove",
          mutate: (draft) => {
            const next = (draft.days[date] ?? []).filter((_plan, index) => index !== number - 1);
            if (next.length === 0) delete draft.days[date];
            else draft.days[date] = next;
          },
          done: () => `Removed plan ${number} of ${date}`,
        };
      }
      if (action === "clear") {
        return { label: "day clear", mutate: (draft) => { delete draft.days[date]; }, done: () => `Cleared ${date}` };
      }
      throw new UsageError("day: use add, remove or clear");
    }
    case "budget": {
      const amount = parseAmount([action, ...rest].filter(Boolean).join(" "));
      if (!amount) throw new UsageError("budget: expected an amount like 4000 or 4000 PLN");
      const currency = amount.currency ?? trip.currency;
      return {
        label: "budget",
        mutate: (draft) => { draft.budgetMinor = amount.minor; draft.currency = currency; },
        done: () => `Budget: ${formatMoney(amount.minor, currency)}`,
      };
    }
    case "expense": {
      if (action === "add") {
        const amount = parseAmount(rest[0] ?? "");
        const note = rest.slice(1).join(" ").trim();
        if (!amount) throw new UsageError(`expense add: expected an amount first, got "${rest[0] ?? ""}"`);
        if (!note) throw new UsageError("expense add: a short note is required");
        const dateText = flagText(parsed, "date");
        const date = dateText === undefined ? undefined : requireDate(dateText, trip, "expense add --date");
        const category = flagText(parsed, "category");
        const id = newId();
        const expense = {
          id,
          amountMinor: amount.minor,
          currency: amount.currency ?? trip.currency,
          note,
          ...(date ? { date } : {}),
          ...(category ? { category } : {}),
          createdAt: new Date().toISOString(),
        };
        return { label: "expense add", mutate: (draft) => { draft.expenses.push(expense); }, done: (after) => `Added expense [${id}] ${formatMoney(expense.amountMinor, expense.currency)} ${note} · spent ${formatMoney(summarizeBudget(after).spentMinor, after.currency)}` };
      }
      if (action === "remove") {
        const id = rest[0];
        if (!id || !trip.expenses.some((expense) => expense.id === id)) throw new UsageError(`expense remove: no expense "${id ?? ""}" in this trip`);
        return { label: "expense remove", mutate: (draft) => { draft.expenses = draft.expenses.filter((expense) => expense.id !== id); }, done: () => `Removed expense ${id}` };
      }
      throw new UsageError("expense: use add or remove");
    }
    case "section": {
      const name = rest[0]?.trim();
      if (!name) throw new UsageError(`section ${action ?? ""}: name is required`);
      const text = rest.slice(1).join(" ");
      if (action === "set" || action === "append") {
        if (!text.trim()) throw new UsageError(`section ${action}: markdown text is required`);
        return {
          label: `section ${action}`,
          mutate: (draft) => {
            draft.sections[name] = action === "append" && draft.sections[name] ? `${draft.sections[name]}\n${text}` : text;
          },
          done: (after) => `Section "${name}": ${(after.sections[name] ?? "").length} chars`,
        };
      }
      if (action === "remove") {
        if (!(name in trip.sections)) throw new UsageError(`section remove: no section "${name}"`);
        return { label: "section remove", mutate: (draft) => { delete draft.sections[name]; }, done: () => `Removed section "${name}"` };
      }
      throw new UsageError("section: use set, append or remove");
    }
    default:
      return null;
  }
}

/** Run one `trip` subcommand for the thread that invoked the CLI. argv excludes the word "trip". */
export async function runTripCommand(argv: string[], threadId: string | undefined | null, store: TripStore): Promise<CommandResult> {
  const before = await store.snapshot();
  const trip = await store.resolveByThread(threadId);
  if (!trip) {
    const after = await store.snapshot();
    const changed = [...before.keys()].filter((id) => before.get(id) !== after.get(id)).length;
    log.check("trip.cmd.isolation", {
      claim: "spec.trip.isolation",
      invariant: "inv.travel.trip_commands.isolation",
      expectation: "exp.trip.isolation",
      value: changed,
      expected: 0,
      at: "runTripCommand",
      msg: "Command from a thread without a trip was refused and changed no trip.",
      attrs: { refused: true, argv: argv.slice(0, 3) },
    });
    return { exitCode: 1, stderr: "This chat is not a trip chat. Trip commands work only inside a trip's chat in Personal." };
  }

  let result: CommandResult;
  let subcommand = argv[0] ?? "show";
  try {
    const parsed = parseArgs(argv);
    subcommand = parsed.positional.slice(0, 2).join(" ") || "show";
    if (parsed.positional.length === 0 || parsed.positional[0] === "show") {
      result = { exitCode: 0, stdout: describeTrip(trip) };
    } else if (["help", "--help"].includes(parsed.positional[0]!) || parsed.flags.has("help")) {
      result = { exitCode: 0, stdout: TRIP_USAGE };
    } else {
      const change = planChange(trip, parsed);
      if (!change) {
        result = { exitCode: 1, stderr: `Unknown trip command "${parsed.positional[0]}".\n${TRIP_USAGE}` };
      } else {
        const written = await store.update(trip.id, change.mutate, change.label);
        result = written.ok
          ? { exitCode: 0, stdout: change.done(written.trip) }
          : { exitCode: 1, stderr: `Not saved: ${written.errors.join("; ")}` };
      }
    }
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    result = { exitCode: 1, stderr: `${error.message}\n${TRIP_USAGE}` };
  }
  result = { ...result, ...(result.stdout !== undefined ? { stdout: cap(result.stdout) } : {}), ...(result.stderr !== undefined ? { stderr: cap(result.stderr) } : {}) };

  const after = await store.snapshot();
  const changedOthers = [...new Set([...before.keys(), ...after.keys()])].filter((id) => id !== trip.id && before.get(id) !== after.get(id));
  log.check("trip.cmd.isolation", {
    claim: "spec.trip.isolation",
    invariant: "inv.travel.trip_commands.isolation",
    expectation: "exp.trip.isolation",
    value: changedOthers.length,
    expected: 0,
    at: "runTripCommand",
    msg: "The command changed no trip other than the one bound to the calling thread.",
    attrs: { bound: trip.id, subcommand, changed_others: changedOthers, bound_changed: before.get(trip.id) !== after.get(trip.id) },
  });
  const length = (result.stdout ?? result.stderr ?? "").length;
  log.check("trip.cmd.applied", {
    claim: "spec.trip.cli",
    invariant: "inv.travel.trip_commands.bounded",
    expectation: "exp.trip.cli",
    value: length,
    expected: OUTPUT_LIMIT,
    relation: "le",
    at: "runTripCommand",
    msg: `Command "${subcommand}" finished with bounded output.`,
    attrs: { subcommand, exit: result.exitCode },
  });
  return result;
}
