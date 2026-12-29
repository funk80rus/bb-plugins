/**
<module id="ui.trips_block" domain="dom.travel" layer="layer.ui" tech="tech.react tech.bb_plugin_sdk">
  <purpose>List the user's trips as cards with dates, stays and budget progress, keep the trips that took place in their own group, and create a new trip from a title and two dates.</purpose>
  <context>Only the strict core is entered here; everything else is told to the trip's mini chat, whose agent records it.</context>
  <requirements refs="req.trip.cards"/>
  <map>
    <entry name="TripsBlock" kind="func">Trip list with a new-trip form.</entry>
  </map>
</module>
*/
import { useState, type FormEvent } from "react";
import { useRpc } from "@get-bb/plugin-sdk/app";
import type { TripSummary, rpcContract } from "../server";
import { money, nights, rangeLabel, todayIso } from "@/components/format";
import { CheckIcon, TripIcon } from "@/components/icons";
import { useOpen, useTrips } from "@/components/personal-data";
import { cn } from "@/lib/utils";

function NewTripForm({ onDone }: { onDone: (id: string) => void }) {
  const rpc = useRpc<typeof rpcContract>();
  const today = todayIso();
  const [title, setTitle] = useState("");
  const [startDate, setStart] = useState(today);
  const [endDate, setEnd] = useState(today);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    rpc.call("trip_create", { title, startDate, endDate }).then(
      (result) => {
        setBusy(false);
        if (result.ok && result.id) onDone(result.id);
        else setError(result.errors.join("; "));
      },
      (cause) => { setBusy(false); setError(cause instanceof Error ? cause.message : String(cause)); },
    );
  };
  const field = "h-9 rounded-md border border-input bg-background px-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <form onSubmit={submit} className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3 sm:flex-row sm:items-end">
      <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-muted-foreground">
        Название
        <input className={field} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Например: Татры, декабрь" required maxLength={120} />
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        С
        <input type="date" className={field} value={startDate} onChange={(event) => setStart(event.target.value)} required />
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        По
        <input type="date" className={field} value={endDate} min={startDate} onChange={(event) => setEnd(event.target.value)} required />
      </label>
      <button type="submit" disabled={busy || !title.trim()} className="h-9 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-50">Создать</button>
      {error && <p className="text-xs text-destructive sm:basis-full">{error}</p>}
    </form>
  );
}

function TripCard({ trip }: { trip: TripSummary }) {
  const open = useOpen();
  const today = todayIso();
  const status = trip.done ? "состоялась" : trip.endDate < today ? "прошла" : trip.startDate <= today ? "сейчас" : `через ${nights(today, trip.startDate)} дн.`;
  const ratio = trip.budgetMinor ? Math.min(1, trip.spentMinor / trip.budgetMinor) : 0;
  return (
    <button
      type="button"
      onClick={() => open(`trips/${encodeURIComponent(trip.id)}`)}
      className="group flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-card p-4 text-left transition-colors hover:border-foreground/20 hover:bg-accent/30"
    >
      <div className="flex w-full items-start gap-2">
        <span className="min-w-0 flex-1 truncate text-base font-semibold">{trip.title}</span>
        <span className={cn("flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px]", trip.done || status === "сейчас" ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-muted text-muted-foreground")}>
          {trip.done && <CheckIcon className="size-3" />}
          {status}
        </span>
      </div>
      <span className="text-sm text-muted-foreground">{rangeLabel(trip.startDate, trip.endDate)} · {nights(trip.startDate, trip.endDate)} ноч.</span>
      {trip.places.length > 0 && <span className="max-w-full truncate text-sm">{trip.places.join(" → ")}</span>}
      <div className="mt-1 flex w-full items-center gap-2 text-xs text-muted-foreground">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
          <div className={cn("h-full rounded-full", ratio >= 1 ? "bg-destructive" : "bg-emerald-500")} style={{ width: `${ratio * 100}%` }} />
        </div>
        <span className="tabular-nums">{money(trip.spentMinor, trip.currency)}{trip.budgetMinor !== null ? ` / ${money(trip.budgetMinor, trip.currency)}` : ""}</span>
      </div>
    </button>
  );
}

export function TripsBlock() {
  const open = useOpen();
  const { trips, error } = useTrips();
  const [adding, setAdding] = useState(false);
  const active = (trips ?? []).filter((trip) => !trip.done);
  const done = (trips ?? []).filter((trip) => trip.done);
  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto">
      <div className="mx-auto w-full max-w-4xl px-3 py-4 sm:px-6">
        <div className="mb-4 flex items-center gap-2">
          <h1 className="mr-auto text-lg font-semibold">Поездки</h1>
          <button type="button" onClick={() => setAdding((value) => !value)} className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent">
            {adding ? "Отмена" : "Новая поездка"}
          </button>
        </div>
        {adding && <div className="mb-4"><NewTripForm onDone={(id) => { setAdding(false); open(`trips/${encodeURIComponent(id)}`); }} /></div>}
        {error && <p className="text-sm text-destructive">{error}</p>}
        {trips && trips.length === 0 && !adding && (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">
            <TripIcon className="size-8" />
            <p>Пока нет поездок. Создай первую — остальное расскажешь в её чате.</p>
          </div>
        )}
        {active.length > 0 && <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{active.map((trip) => <TripCard key={trip.id} trip={trip} />)}</div>}
        {done.length > 0 && (
          <section className={cn(active.length > 0 && "mt-6")}>
            <h2 className="mb-2 text-sm font-semibold text-muted-foreground">Состоялись</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{done.map((trip) => <TripCard key={trip.id} trip={trip} />)}</div>
          </section>
        )}
      </div>
    </div>
  );
}
