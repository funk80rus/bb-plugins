import { useState } from "react";
import { useSettings } from "@get-bb/plugin-sdk/app";

/** "{}" is where ", <name>" goes. */
function phrases(hour: number): string[] {
  const daytime =
    hour < 5
      ? "Still up{}?"
      : hour < 12
        ? "Good morning{}"
        : hour < 18
          ? "Good afternoon{}"
          : "Good evening{}";
  return [
    daytime,
    daytime,
    "Hello{}",
    "What's up{}?",
    "What's next{}?",
    "Welcome back{}",
    "Ready when you are{}",
    "What are we working on today{}?",
  ];
}

/** One phrase per visit; nothing when the greeting is switched off. */
export function Greeting() {
  const { values } = useSettings();
  const [phrase] = useState(() => {
    const all = phrases(new Date().getHours());
    return all[Math.floor(Math.random() * all.length)]!;
  });
  if (values?.greeting !== true) return null;
  const name = String(values.name ?? "").trim();
  return (
    <h1 className="text-balance pb-6 text-center text-3xl font-medium tracking-tight text-foreground">
      {phrase.replace("{}", name === "" ? "" : `, ${name}`)}
    </h1>
  );
}

// bb draws homepage sections under the input with a title; ours goes above it
// with none. A plugin's stylesheet can't reach bb's elements, so it is inline.
const MINE = 'section[id^="plugin-homepage:my-chat:"]';
const CSS = `
[data-testid="plugin-homepage-sections"] { display: contents; }
section[id^="plugin-homepage:"] { margin-top: 1.5rem; }
${MINE} { order: -1; margin-top: 0; }
${MINE} > h2 { display: none; }
`;

export function HomeGreeting() {
  return (
    <>
      <style>{CSS}</style>
      <Greeting />
    </>
  );
}
