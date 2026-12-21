/** Shared fixtures for trip tests: a demo mountain trip of December 2026 built through the command family. */
import { memoryKv, TripStore } from "../lib/trip-store.ts";
import { runTripCommand } from "../lib/trip-commands.ts";

export const TATRY = {
  chalet: "https://maps.example.com/chalet-halny",
  panorama: "https://maps.example.com/hotel-panorama",
  skiArena: "https://maps.example.com/ski-arena",
};

/** A store with the Tatry trip bound to thread "thr_tatry" and a second trip bound to "thr_other". */
export async function tatryStore() {
  const store = new TripStore(memoryKv());
  const tatry = await store.create({ title: "Татры, декабрь 2026", startDate: "2026-12-24", endDate: "2026-12-28" });
  const other = await store.create({ title: "Gdańsk weekend", startDate: "2027-02-06", endDate: "2027-02-08" });
  if (!tatry.ok || !other.ok) throw new Error("fixture trips must validate");
  await store.bind("thr_tatry", tatry.trip.id);
  await store.bind("thr_other", other.trip.id);
  const run = (line: string[]) => runTripCommand(line, "thr_tatry", store);
  for (const argv of [
    ["origin", "Warszawa"],
    ["place", "add", "Chalet Halny, Zakopane", "--from", "2026-12-24", "--to", "2026-12-27", "--url", TATRY.chalet],
    ["place", "add", "Hotel Panorama, Szczawnica", "--from", "27.12", "--to", "28.12", "--url", TATRY.panorama],
    ["place", "add", "Ski Arena Gubałówka", "--from", "2026-12-25", "--to", "2026-12-25", "--visit", "--url", TATRY.skiArena],
    ["place", "add", "Ski Arena Gubałówka", "--from", "2026-12-27", "--to", "2026-12-27", "--visit", "--url", TATRY.skiArena],
    ["day", "add", "2026-12-24", "Дорога из Кракова"],
    ["day", "add", "25.12", "Катаемся на Gubałówka"],
    ["budget", "4000", "PLN"],
  ]) {
    const result = await run(argv);
    if (result.exitCode !== 0) throw new Error(`fixture command failed: ${argv.join(" ")} → ${result.stderr}`);
  }
  return { store, tatryId: tatry.trip.id, otherId: other.trip.id, run };
}
