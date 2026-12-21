/**
<module id="ui.calendar_block" domain="dom.calendar" layer="layer.ui" tech="tech.react tech.bb_plugin_sdk">
  <purpose>Show the user's Google Calendar month by month, read-only, with trips drawn as bands over their dates and a day agenda below the grid.</purpose>
  <context>Weeks start on Monday. Calendar toggles save the user's choice (the server falls back to primary plus Russian holidays). A trip band opens the trip card. Events link to Google Calendar; nothing here can change an event (spec.cal.read_only).</context>
  <requirements refs="req.cal.view spec.cal.default_calendars spec.trip.calendar_link"/>
  <map>
    <entry name="CalendarBlock" kind="func">Month view with toggles, trip bands and a day agenda.</entry>
  </map>
</module>
*/
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRealtime, useRpc } from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "../server";
import type { CalEvent, TripBand } from "../lib/calendar-events.ts";
import { addDays, dayLabel, todayIso } from "@/components/format";
import { useOpen } from "@/components/personal-data";
import { cn } from "@/lib/utils";

type Window = { calendars: { id: string; summary: string; selected: boolean }[]; events: CalEvent[]; bands: TripBand[]; error: string | null };

const WEEKDAYS = ["пн", "вт", "ср", "чт", "пт", "сб", "вс"];
const CAL_COLORS = ["bg-sky-500", "bg-rose-500", "bg-amber-500", "bg-violet-500", "bg-emerald-500"];

function monthGrid(month: string): string[] {
  const first = `${month}-01`;
  const weekday = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const start = addDays(first, -weekday);
  return Array.from({ length: 42 }, (_unused, index) => addDays(start, index));
}

function monthTitle(month: string): string {
  const label = new Intl.DateTimeFormat("ru-RU", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function shiftMonth(month: string, delta: number): string {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + delta);
  return date.toISOString().slice(0, 7);
}

export function CalendarBlock() {
  const rpc = useRpc<typeof rpcContract>();
  const open = useOpen();
  const today = todayIso();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [selectedDay, setSelectedDay] = useState(today);
  const [data, setData] = useState<Window | null>(null);
  const [loading, setLoading] = useState(false);
  const days = useMemo(() => monthGrid(month), [month]);

  const load = useCallback(() => {
    setLoading(true);
    rpc.call("calendar_window", { from: days[0]!, to: days.at(-1)! }).then(
      (result) => { setData(result as Window); setLoading(false); },
      (cause) => { setData({ calendars: [], events: [], bands: [], error: cause instanceof Error ? cause.message : String(cause) }); setLoading(false); },
    );
  }, [rpc, days]);
  useEffect(load, [load]);
  useRealtime("personal-changed", load);

  const colorOf = useMemo(() => {
    const map = new Map<string, string>();
    (data?.calendars ?? []).forEach((calendar, index) => map.set(calendar.id, CAL_COLORS[index % CAL_COLORS.length]!));
    return (id: string) => map.get(id) ?? "bg-muted-foreground";
  }, [data]);

  const toggle = (id: string) => {
    const current = (data?.calendars ?? []).filter((calendar) => calendar.selected).map((calendar) => calendar.id);
    const next = current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id];
    rpc.call("calendar_select", { ids: next }).then(load, load);
  };

  const eventsOn = (iso: string) => (data?.events ?? []).filter((event) => event.startDate <= iso && iso <= event.endDate);
  const bandsOn = (iso: string) => (data?.bands ?? []).filter((band) => band.startDate <= iso && iso <= band.endDate);
  const agenda = eventsOn(selectedDay);
  const agendaBands = bandsOn(selectedDay);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto">
      <div className="mx-auto w-full max-w-5xl px-3 py-4 sm:px-6">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h1 className="mr-auto text-lg font-semibold">{monthTitle(month)}</h1>
          <div className="flex items-center gap-1">
            <button type="button" className="rounded-md border border-border px-2.5 py-1 text-sm hover:bg-accent" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Предыдущий месяц">‹</button>
            <button type="button" className="rounded-md border border-border px-2.5 py-1 text-sm hover:bg-accent" onClick={() => { setMonth(today.slice(0, 7)); setSelectedDay(today); }}>Сегодня</button>
            <button type="button" className="rounded-md border border-border px-2.5 py-1 text-sm hover:bg-accent" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Следующий месяц">›</button>
          </div>
        </div>

        {data && data.calendars.length > 0 && (
          <div className="mb-3 flex flex-wrap gap-1.5">
            {data.calendars.map((calendar) => (
              <button
                key={calendar.id}
                type="button"
                onClick={() => toggle(calendar.id)}
                className={cn(
                  "flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs transition-colors",
                  calendar.selected ? "border-border bg-accent text-foreground" : "border-dashed border-border text-muted-foreground",
                )}
              >
                <span className={cn("size-2 shrink-0 rounded-full", calendar.selected ? colorOf(calendar.id) : "bg-muted-foreground/40")} />
                <span className="truncate">{calendar.summary.includes("@") ? "Мой календарь" : calendar.summary}</span>
              </button>
            ))}
          </div>
        )}
        {data?.error && <p className="mb-3 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">Календарь сейчас недоступен: {data.error}</p>}

        <div className={cn("overflow-hidden rounded-lg border border-border", loading && !data && "opacity-60")}>
          <div className="grid grid-cols-7 border-b border-border bg-muted/40 text-center text-[11px] uppercase tracking-wide text-muted-foreground">
            {WEEKDAYS.map((weekday) => <div key={weekday} className="py-1.5">{weekday}</div>)}
          </div>
          <div className="grid grid-cols-7">
            {days.map((iso, index) => {
              const inMonth = iso.slice(0, 7) === month;
              const events = eventsOn(iso);
              const bands = bandsOn(iso);
              const isToday = iso === today;
              return (
                <button
                  type="button"
                  key={iso}
                  onClick={() => setSelectedDay(iso)}
                  className={cn(
                    "flex min-h-[4.5rem] min-w-0 flex-col gap-0.5 border-border p-1 text-left align-top transition-colors hover:bg-accent/40 sm:min-h-[6.5rem]",
                    index % 7 !== 6 && "border-r",
                    index < 35 && "border-b",
                    !inMonth && "bg-muted/20 text-muted-foreground",
                    iso === selectedDay && "bg-accent/60",
                  )}
                >
                  <span className={cn("mb-0.5 flex size-6 items-center justify-center rounded-full text-xs", isToday && "bg-primary font-semibold text-primary-foreground")}>{Number(iso.slice(8))}</span>
                  {bands.map((band) => (
                    <span
                      key={band.id}
                      className={cn(
                        "truncate bg-emerald-500/20 px-1 text-[10px] font-medium text-emerald-700 dark:text-emerald-300",
                        (iso === band.startDate || index % 7 === 0) && "rounded-l",
                        (iso === band.endDate || index % 7 === 6) && "rounded-r",
                      )}
                    >
                      {iso === band.startDate || index % 7 === 0 ? `✈ ${band.title}` : "\u00a0"}
                    </span>
                  ))}
                  {events.slice(0, 3).map((event) => (
                    <span key={event.key} className="flex min-w-0 items-center gap-1 text-[10px] leading-tight sm:text-[11px]">
                      <span className={cn("size-1.5 shrink-0 rounded-full", colorOf(event.calendarId))} />
                      <span className="truncate">{event.startTime && event.startDate === iso ? `${event.startTime} ` : ""}{event.title}</span>
                    </span>
                  ))}
                  {events.length > 3 && <span className="text-[10px] text-muted-foreground">ещё {events.length - 3}</span>}
                </button>
              );
            })}
          </div>
        </div>

        <section className="mt-4">
          <h2 className="mb-2 text-sm font-semibold capitalize">{dayLabel(selectedDay)}</h2>
          {agendaBands.map((band) => (
            <button key={band.id} type="button" onClick={() => open(`trips/${encodeURIComponent(band.id)}`)} className="mb-1.5 flex w-full items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-left text-sm hover:bg-emerald-500/20">
              <span>✈</span>
              <span className="font-medium">{band.title}</span>
              <span className="ml-auto text-xs text-muted-foreground">открыть поездку</span>
            </button>
          ))}
          {agenda.length === 0 && agendaBands.length === 0 && <p className="text-sm text-muted-foreground">{loading ? "Загружаю…" : "Ничего не запланировано."}</p>}
          <ul className="space-y-1">
            {agenda.map((event) => (
              <li key={event.key} className="flex items-start gap-2 rounded-md px-1 py-1 text-sm">
                <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", colorOf(event.calendarId))} />
                <span className="w-24 shrink-0 text-xs tabular-nums text-muted-foreground">{event.allDay ? "весь день" : `${event.startTime}–${event.endTime}`}</span>
                {event.link ? (
                  <a href={event.link} target="_blank" rel="noreferrer" className="min-w-0 flex-1 hover:underline">{event.title}</a>
                ) : (
                  <span className="min-w-0 flex-1">{event.title}</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
