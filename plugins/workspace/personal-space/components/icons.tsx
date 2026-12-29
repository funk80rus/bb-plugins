/**
<module id="ui.icons" domain="dom.platform" layer="layer.ui" tech="tech.react">
  <purpose>Give the Personal section and its blocks their own small line icons that match bb's icon weight.</purpose>
  <map>
    <entry name="PersonalIcon" kind="func">Section icon: a person in a rounded frame.</entry>
    <entry name="CalendarIcon" kind="func">Calendar block icon.</entry>
    <entry name="TripIcon" kind="func">Trips block icon: a suitcase.</entry>
    <entry name="CheckIcon" kind="func">Mark of a trip that took place.</entry>
    <entry name="ChatBubbleIcon" kind="func">Mini chat icon.</entry>
  </map>
</module>
*/
import type { SVGProps } from "react";

function Base(props: SVGProps<SVGSVGElement>) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden {...props} />;
}

export function PersonalIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Base {...props}>
      <rect x="3.5" y="3.5" width="17" height="17" rx="5" />
      <circle cx="12" cy="10" r="2.8" />
      <path d="M7.5 17.2c1-2.1 2.6-3.2 4.5-3.2s3.5 1.1 4.5 3.2" />
    </Base>
  );
}

export function CalendarIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Base {...props}>
      <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
      <path d="M3.5 9.5h17M8 3v4M16 3v4" />
      <path d="M8 13.5h.01M12 13.5h.01M16 13.5h.01M8 17h.01M12 17h.01" strokeWidth={2.4} />
    </Base>
  );
}

export function TripIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Base {...props}>
      <rect x="4" y="7" width="16" height="12.5" rx="3" />
      <path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M9 11v4.5M15 11v4.5" />
    </Base>
  );
}

export function ChatBubbleIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Base {...props}>
      <path d="M5 18.5 4 21l3.4-1.4A8.5 8.5 0 1 0 5 18.5Z" />
    </Base>
  );
}

export function CheckIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Base {...props}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </Base>
  );
}
