import { useEffect, useState } from "react";

export function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener("change", update);
    return () => list.removeEventListener("change", update);
  }, [query]);
  return matches;
}

/**
 * The current pathname, kept in sync with React Router's in-app navigations
 * (which use history.pushState) as well as browser back/forward (popstate).
 */
export function usePathname(): string {
  const [pathname, setPathname] = useState(() => window.location.pathname);

  useEffect(() => {
    const history = window.history;
    const rawPush = history.pushState;
    const rawReplace = history.replaceState;
    const update = () => setPathname(window.location.pathname);

    const push: typeof rawPush = (data, unused, url) => {
      rawPush.call(history, data, unused, url);
      update();
    };
    const replace: typeof rawReplace = (data, unused, url) => {
      rawReplace.call(history, data, unused, url);
      update();
    };

    history.pushState = push;
    history.replaceState = replace;
    window.addEventListener("popstate", update);
    update();

    return () => {
      if (history.pushState === push) history.pushState = rawPush;
      if (history.replaceState === replace) history.replaceState = rawReplace;
      window.removeEventListener("popstate", update);
    };
  }, []);

  return pathname;
}
