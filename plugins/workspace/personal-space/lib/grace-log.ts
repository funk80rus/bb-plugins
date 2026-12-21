/**
<module id="infra.grace_log" domain="dom.platform" layer="layer.infra" tech="tech.node_stdlib">
  <purpose>Write GRACE JSONL evidence from TypeScript so the host checkers can prove the plugin's invariants from records the production code emits.</purpose>
  <context>Port of the framework template grace_log.py: same envelope, key order, seq continuation from the file tail and point-relation semantics. TypeScript cannot read the caller's header at run time, so each module creates a bound logger with moduleLogger(id, dom, layer, file). Path comes from GRACE_LOG_PATH; when it is unset (inside the bb server) every call is a no-op, so production never writes into the plugin folder. proof is GRACE_PROOF or observe.</context>
  <requirements refs="decision.personal.ts_evidence"/>
  <map>
    <entry name="GraceRecord" kind="class">Shape of one JSONL record.</entry>
    <entry name="logPath" kind="func">Resolve the active evidence log or null when logging is off.</entry>
    <entry name="lastSeq" kind="func">Return the last seq in the active log.</entry>
    <entry name="startRun" kind="func">Write the grace.run.start marker and return the run id.</entry>
    <entry name="moduleLogger" kind="func">Create trace, decision and check writers bound to one module header.</entry>
    <entry name="records" kind="func">Read records filtered by since, invariant, event, kind and claim.</entry>
    <entry name="printRecords" kind="func">Print records before asserts so a failing test shows the evidence.</entry>
  </map>
  <changes last="0.1.0 initial port"/>
</module>
*/
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";

export type GraceRecord = Record<string, unknown> & { seq: number; event: string; signal: string; msg: string };

const KEY_ORDER = [
  "seq", "ts", "signal", "event", "claim", "invariant", "expectation", "proof", "role", "kind",
  "value", "expected", "residual", "msg", "at", "module", "dom", "layer", "imp", "run", "attrs",
] as const;
const POINT_RELATIONS = new Set(["eq", "ne", "lt", "le", "gt", "ge", "abs_residual_le", "exists"]);
const seqByPath = new Map<string, number>();
let runId = "";

/** GRACE_LOG_PATH, or null: without it evidence logging is switched off. */
export function logPath(): string | null {
  const configured = typeof process !== "undefined" ? process.env.GRACE_LOG_PATH : undefined;
  return configured && configured.length > 0 ? configured : null;
}

function tailSeq(path: string): number {
  if (!existsSync(path)) return 0;
  const lines = readFileSync(path, "utf8").split("\n");
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index]?.trim();
    if (!line) continue;
    try {
      const parsed = JSON.parse(line) as { seq?: unknown };
      if (typeof parsed.seq === "number") return parsed.seq;
    } catch {
      continue;
    }
  }
  return 0;
}

/** Last seq of the active log; 0 when logging is off or the log is empty. */
export function lastSeq(): number {
  const path = logPath();
  return path ? tailSeq(path) : 0;
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && !Number.isNaN(value);
}

function stable(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) => {
    if (inner && typeof inner === "object" && !Array.isArray(inner)) {
      return Object.fromEntries(Object.entries(inner as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)));
    }
    return inner;
  });
}

function holds(relation: string, value: unknown, expected: unknown): boolean {
  const [name, parameter] = relation.split(":");
  if (!name || !POINT_RELATIONS.has(name)) {
    throw new Error(`check() computes point relations only; got ${relation}`);
  }
  if (name === "exists") return true;
  if (name === "eq" || name === "ne") {
    const same = isNumber(value) && isNumber(expected) ? value === expected : stable(value) === stable(expected);
    return name === "eq" ? same : !same;
  }
  if (!isNumber(value) || !isNumber(expected)) return false;
  if (name === "abs_residual_le") return Math.abs(value - expected) <= Number(parameter ?? 0);
  if (name === "lt") return value < expected;
  if (name === "le") return value <= expected;
  if (name === "gt") return value > expected;
  return value >= expected;
}

function emit(fields: Record<string, unknown>): GraceRecord | null {
  const path = logPath();
  if (!path) return null;
  if (runId && fields.run === undefined) fields.run = runId;
  const seq = Math.max(seqByPath.get(path) ?? 0, tailSeq(path)) + 1;
  seqByPath.set(path, seq);
  fields.seq = seq;
  fields.ts = new Date().toISOString();
  const record: Record<string, unknown> = {};
  for (const key of KEY_ORDER) {
    const value = fields[key];
    if (value !== undefined && value !== null) record[key] = value;
  }
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, `${JSON.stringify(record)}\n`, "utf8");
  return record as GraceRecord;
}

/** Open an evidence run; later records carry its id. */
export function startRun(attrs?: Record<string, unknown>): string {
  runId = randomUUID().replace(/-/g, "").slice(0, 12);
  emit({ signal: "info", event: "grace.run.start", msg: "Evidence run started.", run: runId, attrs });
  return runId;
}

type CheckInput = {
  claim: string;
  invariant: string;
  value: unknown;
  expected: unknown;
  msg: string;
  relation?: string;
  expectation?: string;
  at?: string;
  attrs?: Record<string, unknown>;
};

/** Writers bound to one module header (id, domain, layer) and its file path. */
export function moduleLogger(module: string, dom: string, layer: string, file: string) {
  const base = (at?: string) => ({ module, dom, layer, at: at ? `${file}:${at}` : file });
  return {
    trace(event: string, msg: string, options: { signal?: string; at?: string; attrs?: Record<string, unknown> } = {}) {
      return emit({ ...base(options.at), signal: options.signal ?? "info", event, msg, attrs: options.attrs });
    },
    decision(event: string, msg: string, options: { claim?: string; at?: string; attrs?: Record<string, unknown> } = {}) {
      return emit({ ...base(options.at), signal: "info", event, kind: "decision", claim: options.claim, msg, attrs: options.attrs });
    },
    check(event: string, input: CheckInput): boolean {
      const relation = input.relation ?? "eq";
      const ok = holds(relation, input.value, input.expected);
      const residual = isNumber(input.value) && isNumber(input.expected) ? input.value - input.expected : undefined;
      emit({
        ...base(input.at),
        signal: ok ? "ok" : "fail",
        event,
        claim: input.claim,
        invariant: input.invariant,
        expectation: input.expectation,
        proof: process.env.GRACE_PROOF || "observe",
        role: "tool",
        kind: "check",
        value: input.value,
        expected: input.expected,
        residual,
        msg: input.msg,
        attrs: input.attrs,
      });
      return ok;
    },
  };
}

/** Records with seq greater than since, optionally filtered. */
export function records(
  since = 0,
  filter: { invariant?: string; event?: string; kind?: string; claim?: string } = {},
): GraceRecord[] {
  const path = logPath();
  if (!path || !existsSync(path)) return [];
  const selected: GraceRecord[] = [];
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line.trim()) continue;
    let record: GraceRecord;
    try {
      record = JSON.parse(line) as GraceRecord;
    } catch {
      continue;
    }
    if (typeof record.seq !== "number" || record.seq <= since) continue;
    if (filter.invariant !== undefined && record.invariant !== filter.invariant) continue;
    if (filter.event !== undefined && record.event !== filter.event) continue;
    if (filter.kind !== undefined && record.kind !== filter.kind) continue;
    if (filter.claim !== undefined && record.claim !== filter.claim) continue;
    selected.push(record);
  }
  return selected;
}

/** Print records as compact JSON lines. */
export function printRecords(items: GraceRecord[], title = "EVIDENCE"): void {
  console.log(`\n--- ${title} (${items.length} records) ---`);
  for (const record of items) console.log(JSON.stringify(record));
}
