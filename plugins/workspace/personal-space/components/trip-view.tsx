/**
<module id="ui.trip_view" domain="dom.travel" layer="layer.ui" tech="tech.react tech.bb_plugin_sdk">
  <purpose>Show one trip card: route picture, day-by-day timeline with calendar events, budget and expenses, free sections, and the trip's own mini chat beside it.</purpose>
  <context>The mini chat is the trip's single hidden thread (spec.trip.chat_single_thread, spec.trip.chat_hidden). Before it exists the user types the first message here and the server spawns the thread with it; afterwards bb's ThreadChat (with its own model picker) takes over. The card refreshes on personal-changed, so agent writes appear while the user talks. On wide screens the chat sits on the right; on phones it opens from a button above the card.</context>
  <requirements refs="req.trip.cards req.trip.chat spec.trip.timeline spec.trip.budget spec.trip.calendar_link"/>
  <map>
    <entry name="TripView" kind="func">Trip card with mini chat.</entry>
  </map>
</module>
*/
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Markdown, ThreadChat, useRealtime, useRpc } from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "../server";
import type { CalEvent } from "../lib/calendar-events.ts";
import type { BudgetSummary } from "../lib/trip-budget.ts";
import type { Trip } from "../lib/trip-model.ts";
import type { RouteStop, TimelineDay } from "../lib/trip-timeline.ts";
import { dayLabel, money, nights, rangeLabel } from "@/components/format";
import { ChatBubbleIcon } from "@/components/icons";
import { useOpen } from "@/components/personal-data";
import { TripRoute } from "@/components/trip-route";
import { cn } from "@/lib/utils";

type TripData = {
  trip: Trip;
  timeline: TimelineDay[];
  route: RouteStop[];
  road: import("../lib/road-map").RoadMap | null;
  budget: BudgetSummary;
  events: Record<string, CalEvent[]> | null;
  calendarError: string | null;
};

const CATEGORY: Record<string, string> = { transport: "Дорога", stay: "Жильё", ski: "Лыжи", food: "Еда", fun: "Развлечения", other: "Другое" };

function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="mb-3 flex items-center gap-2">
        <h2 className="mr-auto text-sm font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function TripChat({ tripId, title }: { tripId: string; title: string }) {
  const rpc = useRpc<typeof rpcContract>();
  const [threadId, setThreadId] = useState<string | null | undefined>(undefined);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    rpc.call("trip_chat_thread", { id: tripId }).then((result) => setThreadId(result.threadId), () => setThreadId(null));
  }, [rpc, tripId]);
  const start = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    rpc.call("trip_chat_start", { id: tripId, text }).then(
      (result) => { setBusy(false); setText(""); setThreadId(result.threadId); },
      (cause) => { setBusy(false); setError(cause instanceof Error ? cause.message : String(cause)); },
    );
  };
  if (threadId === undefined) return <p className="p-4 text-sm text-muted-foreground">Открываю чат…</p>;
  if (threadId) {
    return <ThreadChat key={threadId} threadId={threadId} variant="compact" permissionPolicy="editable" className="min-h-0 flex-1" />;
  }
  return (
    <form onSubmit={start} className="flex flex-1 flex-col justify-end gap-2 p-3">
      <p className="text-sm text-muted-foreground">
        Расскажи в свободной форме, что будет, что было и сколько потратили. Агент поездки «{title}» запишет это в карточку — и только в неё.
      </p>
      <textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) start(event); }}
        rows={4}
        placeholder="Например: 25-го катались на Котельнице, ски-пасс 2 × 225 zł, ужин 140 zł"
        className="w-full resize-none rounded-md border border-input bg-background p-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      {error && <p className="text-xs text-destructive">{error}</p>}
      <button type="submit" disabled={busy || !text.trim()} className="h-9 self-end rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-50">
        {busy ? "Запускаю…" : "Отправить"}
      </button>
    </form>
  );
}

export function TripView({ tripId }: { tripId: string }) {
  const rpc = useRpc<typeof rpcContract>();
  const open = useOpen();
  const [data, setData] = useState<TripData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const load = useCallback(() => {
    rpc.call("trip_get", { id: tripId }).then(
      (result) => { setData(result as TripData); setError(null); },
      (cause) => setError(cause instanceof Error ? cause.message : String(cause)),
    );
  }, [rpc, tripId]);
  useEffect(load, [load]);
  useRealtime("personal-changed", load);

  if (error) return <p className="p-6 text-sm text-destructive">{error}</p>;
  if (!data) return <p className="p-6 text-sm text-muted-foreground">Загружаю поездку…</p>;
  const { trip, timeline, route, budget, events } = data;
  const ratio = budget.budgetMinor ? Math.min(1, budget.spentMinor / budget.budgetMinor) : 0;
  const remove = () => {
    if (!window.confirm(`Удалить поездку «${trip.title}» вместе с её чатом?`)) return;
    rpc.call("trip_delete", { id: trip.id }).then(() => open("trips"));
  };

  const card = (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-3 py-4 sm:px-6">
      <header className="flex flex-wrap items-start gap-2">
        <div className="mr-auto min-w-0">
          <h1 className="truncate text-xl font-semibold">{trip.title}</h1>
          <p className="text-sm text-muted-foreground">{rangeLabel(trip.startDate, trip.endDate)} · {nights(trip.startDate, trip.endDate)} ноч.{trip.origin ? ` · из ${trip.origin.name}` : ""}</p>
        </div>
        <button type="button" onClick={() => setChatOpen((value) => !value)} className="flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent lg:hidden">
          <ChatBubbleIcon className="size-4" />
          {chatOpen ? "Скрыть чат" : "Чат поездки"}
        </button>
      </header>

      {chatOpen && (
        <div className="flex h-[60vh] flex-col overflow-hidden rounded-xl border border-border bg-card lg:hidden">
          <TripChat tripId={trip.id} title={trip.title} />
        </div>
      )}

      <Section title="Маршрут">
        <TripRoute key={trip.id} stops={route} road={data.road} />
      </Section>

      <Section title="По дням">
        {data.calendarError && <p className="mb-2 text-xs text-muted-foreground">События календаря недоступны: {data.calendarError}</p>}
        <ol className="relative space-y-3 border-l border-border pl-5">
          {timeline.map((day) => {
            const dayEvents = events?.[day.date] ?? [];
            return (
              <li key={day.date} className="relative">
                <span className={cn("absolute -left-[26px] top-1 size-2.5 rounded-full border-2 border-background", day.visits.length > 0 ? "bg-sky-500" : "bg-emerald-500")} />
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-sm font-semibold capitalize">{dayLabel(day.date)}</span>
                  <span className="text-xs text-muted-foreground">день {day.index + 1}</span>
                </div>
                <div className="mt-0.5 space-y-0.5 text-sm">
                  {day.checkOut && <p className="text-muted-foreground">↗ выезд: {day.checkOut.name}</p>}
                  {day.stay && (
                    <p>🛏 {day.stay.url ? <a href={day.stay.url} target="_blank" rel="noreferrer" className="hover:underline">{day.stay.name}</a> : day.stay.name}</p>
                  )}
                  {day.visits.map((visit) => (
                    <p key={visit.id}>⛷ {visit.url ? <a href={visit.url} target="_blank" rel="noreferrer" className="hover:underline">{visit.name}</a> : visit.name}</p>
                  ))}
                  {day.plans.map((plan, index) => <p key={index}>• {plan}</p>)}
                  {dayEvents.map((event) => (
                    <p key={event.key} className="text-muted-foreground">📅 {event.allDay ? "" : `${event.startTime} `}{event.title}</p>
                  ))}
                  {!day.stay && !day.checkOut && day.visits.length === 0 && day.plans.length === 0 && dayEvents.length === 0 && <p className="text-muted-foreground">Пока без планов</p>}
                </div>
              </li>
            );
          })}
        </ol>
      </Section>

      <Section title="Бюджет и траты" action={<span className="text-sm tabular-nums text-muted-foreground">{money(budget.spentMinor, trip.currency)}{budget.budgetMinor !== null ? ` из ${money(budget.budgetMinor, trip.currency)}` : ""}</span>}>
        {budget.budgetMinor !== null && (
          <div className="mb-3">
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div className={cn("h-full rounded-full", ratio >= 1 ? "bg-destructive" : "bg-emerald-500")} style={{ width: `${ratio * 100}%` }} />
            </div>
            <p className="mt-1 text-xs text-muted-foreground">Осталось {money(budget.remainingMinor ?? 0, trip.currency)}</p>
          </div>
        )}
        {budget.byCategory.length > 0 && (
          <div className="mb-3 flex flex-wrap gap-1.5">
            {budget.byCategory.map((bucket) => (
              <span key={bucket.category} className="rounded-full bg-muted px-2.5 py-0.5 text-xs">{CATEGORY[bucket.category] ?? bucket.category} · {money(bucket.minor, trip.currency)}</span>
            ))}
          </div>
        )}
        {trip.expenses.length === 0 ? (
          <p className="text-sm text-muted-foreground">Трат пока нет — расскажи о них в чате поездки.</p>
        ) : (
          <ul className="divide-y divide-border text-sm">
            {[...trip.expenses].sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "")).map((expense) => (
              <li key={expense.id} className="flex items-center gap-2 py-1.5">
                <span className="w-14 shrink-0 text-xs tabular-nums text-muted-foreground">{expense.date ? `${Number(expense.date.slice(8))}.${expense.date.slice(5, 7)}` : "—"}</span>
                <span className="min-w-0 flex-1 truncate">{expense.note}</span>
                <span className="shrink-0 tabular-nums">{money(expense.amountMinor, expense.currency)}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {Object.entries(trip.sections).map(([name, content]) => (
        <Section key={name} title={name}>
          <Markdown content={content} className="text-sm" />
        </Section>
      ))}

      <div className="flex justify-end pb-4">
        <button type="button" onClick={remove} className="text-xs text-muted-foreground hover:text-destructive">Удалить поездку</button>
      </div>
    </div>
  );

  return (
    <div className="flex h-full min-h-0">
      <div className="min-w-0 flex-1 overflow-y-auto">{card}</div>
      <aside className="hidden w-[380px] shrink-0 flex-col border-l border-border lg:flex">
        <div className="flex items-center gap-2 border-b border-border px-3 py-2 text-sm font-medium">
          <ChatBubbleIcon className="size-4" />
          Чат поездки
        </div>
        <div className="flex min-h-0 flex-1 flex-col">
          <TripChat tripId={trip.id} title={trip.title} />
        </div>
      </aside>
    </div>
  );
}
