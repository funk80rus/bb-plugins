/**
<module id="ui.trip_view" domain="dom.travel" layer="layer.ui" tech="tech.react tech.bb_plugin_sdk">
  <purpose>Show one trip card: route picture, day-by-day timeline with calendar events, budget and expenses, free sections, and the trip's own mini chat beside it.</purpose>
  <context>The mini chat is the trip's single hidden thread (spec.trip.chat_single_thread, spec.trip.chat_hidden). Before it exists the user types the first message here and the server spawns the thread with it; afterwards bb's ThreadChat (with its own model picker) takes over. A model of the same provider changes inside that thread; picking another provider moves the panel to a fresh chat that replaces the old one, because bb would otherwise hand off to a thread outside Personal. Calendar events load separately, so the card is drawn at once. A trip that has started can be marked as having taken place. The card refreshes on personal-changed, so agent writes appear while the user talks. On wide screens the chat sits on the right; on phones it opens from a button above the card.</context>
  <requirements refs="req.trip.cards req.trip.chat spec.trip.timeline spec.trip.budget spec.trip.calendar_link"/>
  <map>
    <entry name="TripView" kind="func">Trip card with mini chat.</entry>
  </map>
</module>
*/
import { useCallback, useEffect, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import {
  Markdown,
  ThreadChat,
  experimental_ProviderModelPicker as ProviderModelPicker,
  useComposers,
  useRealtime,
  useRpc,
  type ExperimentalProviderModelPickerValue,
} from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "../server";
import type { CalEvent } from "../lib/calendar-events.ts";
import type { BudgetSummary } from "../lib/trip-budget.ts";
import type { Trip } from "../lib/trip-model.ts";
import type { RouteStop, TimelineDay } from "../lib/trip-timeline.ts";
import { dayLabel, money, nights, rangeLabel, todayIso } from "@/components/format";
import { ChatBubbleIcon, CheckIcon } from "@/components/icons";
import { useOpen } from "@/components/personal-data";
import { TripRoute } from "@/components/trip-route";
import { cn } from "@/lib/utils";

type TripData = {
  trip: Trip;
  timeline: TimelineDay[];
  route: RouteStop[];
  road: import("../lib/road-map").RoadMap | null;
  budget: BudgetSummary;
};

type TripEvents = { events: Record<string, CalEvent[]> | null; calendarError: string | null };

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

type ChatChoice = { providerId: string; model: string; reasoningLevel?: ExperimentalProviderModelPickerValue["reasoningLevel"] };

const OPEN_MENU = '[data-radix-popper-content-wrapper], [role="dialog"]:not([inert]):not([data-state="closed"])';

/** bb puts this block before the user's text while the composer is in handoff mode. */
const handoffBlock = (threadId: string) => `Continue from @thread:${threadId}`;
const isHandoff = (text: string, threadId: string) => text.startsWith(handoffBlock(threadId));
const withoutHandoff = (text: string, threadId: string) => (isHandoff(text, threadId) ? text.slice(handoffBlock(threadId).length).trimStart() : text);

/** Tailwind's lg: the chat is a side panel from here up, a panel above the card below. */
const WIDE = "(min-width: 1024px)";
function useWide(): boolean {
  return useSyncExternalStore(
    (notify) => { const query = window.matchMedia(WIDE); query.addEventListener("change", notify); return () => query.removeEventListener("change", notify); },
    () => window.matchMedia(WIDE).matches,
  );
}

/** State of the trip's chat, shared by the side panel and the phone panel. */
function useTripChat(tripId: string, boundThreadId: string | null) {
  const rpc = useRpc<typeof rpcContract>();
  const composers = useComposers();
  const [chat, setChat] = useState<{ threadId: string | null; providerId: string | null; defaults: { projectId: string; providerId: string; model: string } } | null>(null);
  // Set while the user moves to another provider: the old chat stays bound until the first message.
  const [switching, setSwitching] = useState(false);
  const [choice, setChoice] = useState<ChatChoice | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // boundThreadId changes when another window starts or replaces the chat.
  useEffect(() => {
    let live = true;
    rpc.call("trip_chat_thread", { id: tripId }).then(
      (result) => { if (live) setChat(result); },
      (cause) => { if (live) setError(cause instanceof Error ? cause.message : String(cause)); },
    );
    return () => { live = false; };
  }, [rpc, tripId, boundThreadId]);

  // In handoff mode ("Hand off to new thread", needed for another provider) bb opens a thread outside Personal
  // on send, so the panel moves to a fresh trip chat first: at once when another provider is picked, otherwise
  // when the model menu closes.
  const threadId = chat?.threadId ?? null;
  const providerId = chat?.providerId ?? null;
  const composer = threadId === null || switching ? undefined : composers.find((entry) => entry.scope.kind === "thread" && entry.scope.threadId === threadId);
  const picked = composer?.selection ?? null;
  const otherProvider = !!providerId && !!picked?.providerId && picked.providerId !== providerId;
  const handoff = !!composer && threadId !== null && isHandoff(composer.draft.text, threadId);
  useEffect(() => {
    if (!composer || threadId === null || !picked?.providerId || !picked.model || (!otherProvider && !handoff)) return;
    const next = { providerId: picked.providerId, model: picked.model, reasoningLevel: picked.reasoningLevel };
    const move = () => {
      setChoice(next);
      setText(withoutHandoff(composer.draft.text, threadId));
      setError(null);
      setSwitching(true);
      composer.replace({ text: "", mentions: [] });
    };
    if (otherProvider) return move();
    const timer = setInterval(() => { if (!document.querySelector(OPEN_MENU)) move(); }, 300);
    return () => clearInterval(timer);
  }, [composer, threadId, picked, otherProvider, handoff]);

  const send = () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError(null);
    rpc.call("trip_chat_start", { id: tripId, text, ...(choice ? { choice } : {}), replaceThreadId: switching ? chat?.threadId ?? null : null }).then(
      (result) => {
        setChat((current) => current && { ...current, threadId: result.threadId, providerId: result.providerId });
        setSwitching(false);
        setChoice(null);
        setText("");
        setBusy(false);
      },
      (cause) => { setBusy(false); setError(cause instanceof Error ? cause.message : String(cause)); },
    );
  };
  const back = () => { setSwitching(false); setChoice(null); setText(""); setError(null); };
  return { chat, switching, choice, setChoice, text, setText, busy, error, send, back };
}

const TASK_RE = /^(\s*[-*]\s+)\[([ xX])\]\s+(.*)$/;

function SectionContent({ name, content, onToggle }: { name: string; content: string; onToggle: (section: string, index: number) => void }) {
  const blocks: ReactNode[] = [];
  let markdown: string[] = [];
  let tasks: { text: string; done: boolean; index: number }[] = [];
  let count = 0;
  const flushMarkdown = () => {
    if (markdown.length === 0) return;
    blocks.push(<Markdown key={`md-${blocks.length}`} content={markdown.join("\n")} className="text-sm" />);
    markdown = [];
  };
  const flushTasks = () => {
    if (tasks.length === 0) return;
    blocks.push(
      <ul key={`tasks-${blocks.length}`} className="space-y-1.5 text-sm">
        {tasks.map((task) => (
          <li key={task.index}>
            <button type="button" onClick={() => onToggle(name, task.index)} className="group flex w-full items-start gap-2 text-left">
              <span className={cn("mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border transition-colors", task.done ? "border-emerald-500 bg-emerald-500 text-white" : "border-border group-hover:border-foreground/50")}>
                {task.done && (
                  <svg viewBox="0 0 16 16" className="size-3" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M3.5 8.5 6.5 11.5 12.5 4.5" />
                  </svg>
                )}
              </span>
              <span className={cn(task.done && "text-muted-foreground line-through")}>{task.text}</span>
            </button>
          </li>
        ))}
      </ul>,
    );
    tasks = [];
  };
  for (const line of content.split("\n")) {
    const match = TASK_RE.exec(line);
    if (match) {
      flushMarkdown();
      tasks.push({ text: match[3]!, done: match[2]!.toLowerCase() === "x", index: count });
      count += 1;
    } else {
      flushTasks();
      markdown.push(line);
    }
  }
  flushMarkdown();
  flushTasks();
  return <div className="space-y-2">{blocks}</div>;
}

function TripChat({ state, title }: { state: ReturnType<typeof useTripChat>; title: string }) {
  const { chat, switching, choice, setChoice, text, setText, busy, error, send, back } = state;
  if (!chat) return <p className="p-4 text-sm text-muted-foreground">{error ?? "Открываю чат…"}</p>;
  if (chat.threadId && !switching) {
    return <ThreadChat key={chat.threadId} threadId={chat.threadId} variant="compact" permissionPolicy="editable" className="min-h-0 flex-1" />;
  }
  const start = (event: FormEvent) => { event.preventDefault(); send(); };
  const picked = choice ?? chat.defaults;
  return (
    <form onSubmit={start} className="flex flex-1 flex-col justify-end gap-2 p-3">
      <p className="text-sm text-muted-foreground">
        {switching
          ? "Новый чат этой поездки на выбранной модели. Карточка остаётся как есть, а прежний чат уйдёт в архив после первого сообщения."
          : `Расскажи в свободной форме, что будет, что было и сколько потратили. Агент поездки «${title}» запишет это в карточку — и только в неё.`}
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
      <div className="flex items-center gap-2">
        <ProviderModelPicker
          value={{ providerId: picked.providerId, model: picked.model, reasoningLevel: choice?.reasoningLevel ?? "medium" }}
          // The picker reports its own corrections after every render; keeping an equal choice as is stops an endless loop.
          onChange={({ providerId, model, reasoningLevel }) => setChoice((current) => (current?.providerId === providerId && current.model === model && current.reasoningLevel === reasoningLevel ? current : { providerId, model, reasoningLevel }))}
          routing={{ kind: "project", projectId: chat.defaults.projectId }}
          disabled={busy}
          className="mr-auto min-w-0"
        />
        <button type="submit" disabled={busy || !text.trim()} className="h-9 shrink-0 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-50">
          {busy ? "Запускаю…" : "Отправить"}
        </button>
      </div>
      {switching && (
        <button type="button" onClick={back} disabled={busy} className="self-start text-xs text-muted-foreground hover:text-foreground">Вернуться к прежнему чату</button>
      )}
    </form>
  );
}

export function TripView({ tripId }: { tripId: string }) {
  const rpc = useRpc<typeof rpcContract>();
  const open = useOpen();
  const [data, setData] = useState<TripData | null>(null);
  // Loaded on its own: Google Calendar can take seconds, the card must not wait for it.
  const [calendar, setCalendar] = useState<TripEvents | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const wide = useWide();
  const chat = useTripChat(tripId, data?.trip.chatThreadId ?? null);
  const load = useCallback(() => {
    rpc.call("trip_get", { id: tripId }).then(
      (result) => { setData(result as TripData); setError(null); },
      (cause) => setError(cause instanceof Error ? cause.message : String(cause)),
    );
    rpc.call("trip_events", { id: tripId }).then(
      (result) => setCalendar((current) => {
        const next = result as TripEvents;
        // A failed refresh keeps the events already shown.
        return next.events ? next : { events: current?.events ?? null, calendarError: next.calendarError };
      }),
      (cause) => setCalendar((current) => ({ events: current?.events ?? null, calendarError: cause instanceof Error ? cause.message : String(cause) })),
    );
  }, [rpc, tripId]);
  useEffect(load, [load]);
  useRealtime("personal-changed", load);

  if (error) return <p className="p-6 text-sm text-destructive">{error}</p>;
  if (!data) return <p className="p-6 text-sm text-muted-foreground">Загружаю поездку…</p>;
  const { trip, timeline, route, budget } = data;
  const events = calendar?.events ?? null;
  const done = !!trip.completedAt;
  const ratio = budget.budgetMinor ? Math.min(1, budget.spentMinor / budget.budgetMinor) : 0;
  const remove = () => {
    if (!window.confirm(`Удалить поездку «${trip.title}» вместе с её чатом?`)) return;
    rpc.call("trip_delete", { id: trip.id }).then(() => open("trips"));
  };

  const setDone = (next: boolean) => {
    rpc.call("trip_complete", { id: trip.id, done: next }).then(load, (cause) => setError(cause instanceof Error ? cause.message : String(cause)));
  };

  const toggleSectionTask = (section: string, index: number) => {
    rpc.call("trip_section_toggle", { id: trip.id, section, index }).then(
      () => load(),
      (cause) => setError(cause instanceof Error ? cause.message : String(cause)),
    );
  };

  const card = (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-3 py-4 sm:px-6">
      <header className="flex flex-wrap items-start gap-2">
        <div className="mr-auto min-w-0">
          <h1 className="truncate text-xl font-semibold">{trip.title}</h1>
          <p className="text-sm text-muted-foreground">{rangeLabel(trip.startDate, trip.endDate)} · {nights(trip.startDate, trip.endDate)} ноч.{trip.origin ? ` · из ${trip.origin.name}` : ""}</p>
        </div>
        {done ? (
          <button type="button" onClick={() => setDone(false)} title="Снять отметку и вернуть поездку в боковой список" className="flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-sm text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300">
            <CheckIcon className="size-4" />
            Состоялась
          </button>
        ) : trip.startDate <= todayIso() && (
          <button type="button" onClick={() => setDone(true)} title="Поездка уйдёт из бокового списка и останется в разделе «Поездки»" className="flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent">
            <CheckIcon className="size-4" />
            Завершить поездку
          </button>
        )}
        <button type="button" onClick={() => setChatOpen((value) => !value)} className="flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent lg:hidden">
          <ChatBubbleIcon className="size-4" />
          {chatOpen ? "Скрыть чат" : "Чат поездки"}
        </button>
      </header>

      {chatOpen && !wide && (
        <div className="flex h-[60vh] flex-col overflow-hidden rounded-xl border border-border bg-card">
          <TripChat state={chat} title={trip.title} />
        </div>
      )}

      <Section title="Маршрут">
        <TripRoute key={trip.id} stops={route} road={data.road} />
      </Section>

      <Section title="По дням">
        {!calendar && <p className="mb-2 text-xs text-muted-foreground">Загружаю события календаря…</p>}
        {calendar?.calendarError && <p className="mb-2 text-xs text-muted-foreground">События календаря недоступны: {calendar.calendarError}</p>}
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
        {trip.expenses.length === 0 ? (
          <p className="text-sm text-muted-foreground">Трат пока нет — расскажи о них в чате поездки.</p>
        ) : (
          <>
            <div className="mb-3 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {budget.byCategory.map((bucket) => (
                <div key={bucket.category} className="flex items-center justify-between gap-2 rounded-lg bg-muted/50 px-2.5 py-1.5">
                  <span className="truncate text-xs text-muted-foreground">{CATEGORY[bucket.category] ?? bucket.category}</span>
                  <span className="shrink-0 text-xs font-semibold tabular-nums">{money(bucket.minor, trip.currency)}</span>
                </div>
              ))}
            </div>
            <div className="grid items-start gap-2 sm:grid-cols-2">
              {budget.byCategory.map((bucket) => {
                const items = trip.expenses
                  .filter((expense) => (expense.category ?? "other") === bucket.category)
                  .sort((a, b) => (a.date ?? "9999").localeCompare(b.date ?? "9999"));
                return (
                  <div key={bucket.category} className="overflow-hidden rounded-lg border border-border/70">
                    <div className="flex items-baseline justify-between gap-2 border-b border-border/60 bg-muted/30 px-2.5 py-1.5">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{CATEGORY[bucket.category] ?? bucket.category}</span>
                      <span className="text-[11px] tabular-nums text-muted-foreground">{items.length} · {money(bucket.minor, trip.currency)}</span>
                    </div>
                    <ul className="divide-y divide-border/60 text-[13px]">
                      {items.map((expense) => (
                        <li key={expense.id} className="flex items-center gap-1.5 px-2.5 py-1">
                          <span className="w-9 shrink-0 text-[11px] tabular-nums text-muted-foreground">{expense.date ? `${Number(expense.date.slice(8))}.${expense.date.slice(5, 7)}` : "—"}</span>
                          <span className="min-w-0 flex-1 truncate">{expense.note}</span>
                          <span className="shrink-0 tabular-nums">{money(expense.amountMinor, expense.currency)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </Section>

      {Object.entries(trip.sections).map(([name, content]) => (
        <Section key={name} title={name}>
          <SectionContent name={name} content={content} onToggle={toggleSectionTask} />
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
      {wide && <aside className="flex w-[380px] shrink-0 flex-col border-l border-border">
        <div className="flex items-center gap-2 border-b border-border px-3 py-2 text-sm font-medium">
          <ChatBubbleIcon className="size-4" />
          Чат поездки
        </div>
        <div className="flex min-h-0 flex-1 flex-col">
          <TripChat state={chat} title={trip.title} />
        </div>
      </aside>}
    </div>
  );
}
