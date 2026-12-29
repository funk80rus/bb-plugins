/**
<module id="ui.personal_shell" domain="dom.platform" layer="layer.ui" tech="tech.react tech.bb_plugin_sdk">
  <purpose>Host the Personal section: one block list drives the sidebar, the header title and the page, so a new block is one more entry in BLOCKS.</purpose>
  <context>Routes live in the nav panel sub-path: calendar, trips, trips/&lt;id&gt;. The sidebar replaces the thread list while Personal is open (like My BB) and lists the trips that have not taken place yet under the Trips block.</context>
  <requirements refs="spec.personal.nav_panel"/>
  <map>
    <entry name="BLOCKS" kind="const">The blocks of the Personal section, in order.</entry>
    <entry name="parseRoute" kind="func">Turn the sub-path into a block and an optional item id.</entry>
    <entry name="PersonalSidebar" kind="func">Sidebar with blocks and trips.</entry>
    <entry name="PersonalTitle" kind="func">Header title of the section.</entry>
    <entry name="PersonalPage" kind="func">Page that renders the current block.</entry>
  </map>
</module>
*/
import type { ComponentType, ReactNode, SVGProps } from "react";
import { CalendarIcon, PersonalIcon, TripIcon } from "@/components/icons";
import { CalendarBlock } from "@/components/calendar-block";
import { useOpen, useTrips } from "@/components/personal-data";
import { TripsBlock } from "@/components/trips-block";
import { TripView } from "@/components/trip-view";
import { cn } from "@/lib/utils";

type Block = {
  id: string;
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  render: (itemId: string | null) => ReactNode;
};

export const BLOCKS: Block[] = [
  { id: "calendar", label: "Календарь", icon: CalendarIcon, render: () => <CalendarBlock /> },
  { id: "trips", label: "Поездки", icon: TripIcon, render: (itemId) => (itemId ? <TripView key={itemId} tripId={itemId} /> : <TripsBlock />) },
];

export function parseRoute(subPath: string): { block: Block; itemId: string | null } {
  const [head, item] = subPath.split("/");
  const block = BLOCKS.find((entry) => entry.id === head) ?? BLOCKS[0]!;
  return { block, itemId: item ? decodeURIComponent(item) : null };
}

function Row({ active, onClick, className, children }: { active: boolean; onClick: () => void; className?: string; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-current={active ? "page" : undefined}
      onClick={onClick}
      className={cn(
        "flex h-[var(--bb-sidebar-row-height)] w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 text-left text-sm text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring max-md:pointer-coarse:h-[var(--bb-sidebar-row-height-coarse)]",
        active && "bg-sidebar-accent",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function PersonalSidebar({ subPath }: { subPath: string }) {
  const open = useOpen();
  const { block, itemId } = parseRoute(subPath);
  const { trips } = useTrips();
  // Trips marked as having taken place live only on the Trips page; it is highlighted while one of them is open.
  const upcoming = (trips ?? []).filter((trip) => !trip.done);
  const listed = itemId === null || trips === null || upcoming.some((trip) => trip.id === itemId);
  return (
    <nav aria-label="Personal" className="h-full overflow-y-auto px-2 pb-2.5">
      {BLOCKS.map((entry) => (
        <div key={entry.id} className="mt-1 space-y-0.5">
          <Row active={entry.id === block.id && (itemId === null || !listed)} onClick={() => open(entry.id)} className="font-semibold">
            <entry.icon className="size-4 shrink-0" />
            <span className="truncate">{entry.label}</span>
          </Row>
          {entry.id === "trips" &&
            upcoming.map((trip) => (
              <Row key={trip.id} active={itemId === trip.id} onClick={() => open(`trips/${encodeURIComponent(trip.id)}`)} className="pl-8">
                <span className="truncate">{trip.title}</span>
              </Row>
            ))}
        </div>
      ))}
    </nav>
  );
}

export function PersonalTitle({ subPath }: { subPath: string }) {
  const { block } = parseRoute(subPath);
  return (
    <span className="flex min-w-0 items-center gap-2 text-sm font-medium">
      <PersonalIcon className="size-4 shrink-0" />
      <span className="truncate">Personal / {block.label}</span>
    </span>
  );
}

export function PersonalPage({ subPath }: { subPath: string }) {
  const { block, itemId } = parseRoute(subPath);
  return <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">{block.render(itemId)}</div>;
}
