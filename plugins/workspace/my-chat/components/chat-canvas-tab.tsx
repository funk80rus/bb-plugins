// The infinite canvas (Chat section tab, proxying live to image-canvas):
// - Desktop/trackpad: scroll pans, pinch / ⌘+wheel zooms, drag empty space for
//   marquee select, drag images to move, drag dot to link.
// - iPhone/touch: 1-finger drag pans (including across unselected images so
//   scrolling never wrecks layout), 2-finger pinch zooms & pans smoothly around
//   fingers, tap selects, drag selected image moves it, double-tap opens full
//   screen (or fits canvas on empty space), tap-to-link & edge unlink pills +
//   multi-select toggle work without a keyboard.
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  experimental_ImageLightbox as ImageLightbox,
  useBbNavigate,
  useRealtime,
  useRpc,
} from "@get-bb/plugin-sdk/app";
import type { CanvasNodeDto as NodeDto, rpcContract } from "../server";
import {
  CanvasIcon,
  ImagePlusIcon,
  LinkIcon,
  MultiSelectIcon,
  UnlinkIcon,
} from "@/components/icons";
import { sessionId } from "@/components/chat-page";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import {
  bounds,
  clampZoom,
  edgePath,
  fitView,
  intersects,
  isVisible,
  toWorld,
  zoomAt,
  type Rect,
  type View,
} from "@/lib/geometry";

interface Edge {
  from: number;
  to: number;
}
interface CanvasState {
  nodes: NodeDto[];
  edges: Edge[];
  selection: number[];
}

type Interaction =
  | {
      kind: "pan";
      pointerId: number;
      sx: number;
      sy: number;
      start: View;
      moved: boolean;
      isTouch: boolean;
    }
  | {
      kind: "pinch";
      startView: View;
      startDist: number;
      worldMid: { x: number; y: number };
    }
  | {
      kind: "touch-node";
      pointerId: number;
      id: number;
      sx: number;
      sy: number;
      start: View;
      panning: boolean;
    }
  | {
      kind: "marquee";
      pointerId: number;
      sx: number;
      sy: number;
      additive: boolean;
      base: number[];
    }
  | {
      kind: "move";
      pointerId: number;
      ids: number[];
      wx: number;
      wy: number;
      sx: number;
      sy: number;
      moved: boolean;
      clicked: number;
      collapse: boolean;
      isTouch: boolean;
    }
  | { kind: "link"; pointerId: number; from: number }
  | { kind: "resize"; pointerId: number; id: number; w: number; wx: number };

const VIEW_KEY = "image-canvas:view";
const CAPTION = 22;
const DOUBLE_TAP_MS = 320;
const TOUCH_DRAG_PX = 10;
const MOUSE_DRAG_PX = 3;

/** Each canvas remembers where it was looked at. */
const viewKey = (canvas: string) => `${VIEW_KEY}:${canvas}`;

function loadView(canvas: string): View | null {
  try {
    const value = JSON.parse(localStorage.getItem(viewKey(canvas)) ?? "null");
    return value && [value.x, value.y, value.zoom].every(Number.isFinite)
      ? value
      : null;
  } catch {
    return null;
  }
}

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function detectCoarsePointer(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(pointer: coarse)").matches ||
    "ontouchstart" in window ||
    navigator.maxTouchPoints > 0
  );
}

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

function useCanvas(canvas: string) {
  const rpc = useRpc<typeof rpcContract>();
  const [state, setState] = useState<CanvasState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refetch = useCallback(() => {
    rpc.call("canvasState", { canvas }).then(
      (next) => {
        setState(next);
        setError(null);
      },
      (cause) => setError(errorText(cause)),
    );
  }, [rpc, canvas]);
  useEffect(refetch, [refetch]);
  useRealtime("canvas-changed", (payload) => {
    const changed = (payload as { canvas?: unknown } | null)?.canvas;
    if (typeof changed !== "string" || changed === canvas) refetch();
  });
  return { rpc, state, setState, error, setError, refetch };
}

/** The open Chat session's canvas; "draft" before a session exists. */
export function ChatCanvasTab({ subPath }: { subPath: string }) {
  const threadId = sessionId(subPath);
  return <ChatCanvas key={threadId ?? "draft"} canvas={threadId ?? "draft"} />;
}

function ChatCanvas({ canvas }: { canvas: string }) {
  const { rpc, state, setState, error, setError, refetch } = useCanvas(canvas);
  const navigate = useBbNavigate();
  const root = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setViewState] = useState<View>(() => loadView(canvas) ?? { x: 0, y: 0, zoom: 1 });
  const viewRef = useRef(view);
  const setView = useCallback((next: View) => {
    viewRef.current = next;
    setViewState(next);
  }, []);
  const [offset, setOffset] = useState<{ ids: number[]; dx: number; dy: number } | null>(
    null,
  );
  const [widths, setWidths] = useState<Record<number, number>>({});
  const [marquee, setMarquee] = useState<Rect | null>(null);
  const [linkEnd, setLinkEnd] = useState<{ from: number; x: number; y: number } | null>(
    null,
  );
  const [linkingFrom, setLinkingFrom] = useState<number | null>(null);
  const [multiSelect, setMultiSelect] = useState(false);
  const [edge, setEdge] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [lightbox, setLightbox] = useState<number | null>(null);
  const [space, setSpace] = useState(false);
  const [isTouch, setIsTouch] = useState(detectCoarsePointer);

  const interaction = useRef<Interaction | null>(null);
  const activeTouches = useRef<Map<number, { sx: number; sy: number }>>(new Map());
  const lastTap = useRef<{
    time: number;
    sx: number;
    sy: number;
    nodeId: number | null;
  } | null>(null);

  const nodes = state?.nodes ?? [];
  const selection = state?.selection ?? [];
  const selected = useMemo(() => new Set(selection), [selection]);

  // Where each node is drawn right now, with a drag or resize in progress.
  const boxes = useMemo(() => {
    const map = new Map<number, Rect>();
    for (const node of nodes) {
      const moving = offset?.ids.includes(node.id);
      const w = widths[node.id] ?? node.w;
      map.set(node.id, {
        x: node.x + (moving ? offset!.dx : 0),
        y: node.y + (moving ? offset!.dy : 0),
        w,
        h: (node.h * w) / node.w,
      });
    }
    return map;
  }, [nodes, offset, widths]);

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry)
        setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const mq = window.matchMedia?.("(pointer: coarse)");
    if (!mq) return;
    const onChange = () => setIsTouch(detectCoarsePointer());
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => localStorage.setItem(viewKey(canvas), JSON.stringify(view)), 300);
    return () => clearTimeout(timer);
  }, [view, canvas]);

  // First load without a saved view: show everything. Later, bring images that
  // just appeared into view.
  const seen = useRef<Set<number> | null>(null);
  useEffect(() => {
    if (!state || size.width === 0) return;
    const ids = new Set(state.nodes.map((node) => node.id));
    if (seen.current === null) {
      seen.current = ids;
      const all = bounds(state.nodes);
      if (all && !loadView(canvas)) setView(fitView(all, size.width, size.height));
      return;
    }
    const fresh = state.nodes.filter((node) => !seen.current!.has(node.id));
    seen.current = ids;
    const area = bounds(fresh);
    if (area && !isVisible(viewRef.current, area, size.width, size.height)) {
      setView(fitView(area, size.width, size.height, viewRef.current.zoom));
    }
  }, [state, size, setView]);

  const select = useCallback(
    (ids: number[]) => {
      setState((current) => (current ? { ...current, selection: ids } : current));
      setEdge(null);
      rpc.call("canvasSelect", { canvas, ids }).catch((cause) => setError(errorText(cause)));
    },
    [rpc, setState, setError],
  );

  const unlinkEdge = useCallback(
    (edgeKey: string) => {
      const [from, to] = edgeKey.split("-").map(Number);
      setEdge(null);
      setState((current) =>
        current
          ? {
              ...current,
              edges: current.edges.filter((e) => !(e.from === from && e.to === to)),
            }
          : current,
      );
      rpc
        .call("canvasUnlink", { canvas, from: from!, to: to! })
        .catch((cause) => {
          setError(errorText(cause));
          refetch();
        });
    },
    [rpc, setState, setError, refetch],
  );

  const linkNodes = useCallback(
    (from: number, to: number) => {
      if (from === to) return;
      setLinkingFrom(null);
      rpc.call("canvasLink", { canvas, from, to }).catch((cause) => setError(errorText(cause)));
    },
    [rpc, setError],
  );

  const point = (event: { clientX: number; clientY: number }) => {
    const rect = root.current!.getBoundingClientRect();
    return { sx: event.clientX - rect.left, sy: event.clientY - rect.top };
  };
  const nodeAt = (wx: number, wy: number) =>
    [...nodes].reverse().find((node) => {
      const box = boxes.get(node.id)!;
      return wx >= box.x && wx <= box.x + box.w && wy >= box.y && wy <= box.y + box.h + CAPTION;
    });

  // Trackpad scroll pans, pinch (ctrlKey) and ⌘/Ctrl + wheel zoom.
  // Also block iOS Safari's native gesturestart/gesturechange page zoom.
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      if ((event.target as HTMLElement).closest("[data-overlay]")) return;
      event.preventDefault();
      const current = viewRef.current;
      if (event.ctrlKey || event.metaKey) {
        const rect = element.getBoundingClientRect();
        const factor = Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.002));
        setView(
          zoomAt(
            current,
            event.clientX - rect.left,
            event.clientY - rect.top,
            current.zoom * factor,
          ),
        );
      } else {
        setView({ ...current, x: current.x - event.deltaX, y: current.y - event.deltaY });
      }
    };
    const preventSafariGesture = (event: Event) => {
      if ((event.target as HTMLElement | null)?.closest("[data-overlay]")) return;
      event.preventDefault();
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    element.addEventListener("gesturestart", preventSafariGesture, { passive: false });
    element.addEventListener("gesturechange", preventSafariGesture, { passive: false });
    return () => {
      element.removeEventListener("wheel", onWheel);
      element.removeEventListener("gesturestart", preventSafariGesture);
      element.removeEventListener("gesturechange", preventSafariGesture);
    };
  }, [setView]);

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.code === "Space" && !(event.target as HTMLElement).closest("input, textarea"))
        setSpace(true);
    };
    const up = (event: KeyboardEvent) => {
      if (event.code === "Space") setSpace(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  function fitAll() {
    const area = bounds(nodes);
    if (area) setView(fitView(area, size.width, size.height));
    else setView({ x: size.width / 2, y: size.height / 2, zoom: 1 });
  }
  function zoomBy(factor: number) {
    setView(zoomAt(view, size.width / 2, size.height / 2, view.zoom * factor));
  }

  function handleTouchTapNode(id: number, sx: number, sy: number) {
    if (linkingFrom !== null) {
      if (id !== linkingFrom) {
        linkNodes(linkingFrom, id);
        select([id]);
      } else {
        setLinkingFrom(null);
      }
      lastTap.current = null;
      return;
    }

    if (multiSelect) {
      const next = selected.has(id)
        ? selection.filter((s) => s !== id)
        : [...selection, id];
      select(next);
      lastTap.current = null;
      return;
    }

    const now = Date.now();
    const prev = lastTap.current;
    if (
      prev &&
      prev.nodeId === id &&
      now - prev.time < DOUBLE_TAP_MS &&
      Math.hypot(sx - prev.sx, sy - prev.sy) < 30
    ) {
      lastTap.current = null;
      setLightbox(id);
      return;
    }

    lastTap.current = { time: now, sx, sy, nodeId: id };
    if (selection.length !== 1 || selection[0] !== id) {
      select([id]);
    }
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    if (target.closest("[data-overlay]")) return;
    const touch = event.pointerType === "touch";
    if (touch) setIsTouch(true);
    if (!touch) root.current?.focus({ preventScroll: true });

    const { sx, sy } = point(event);
    const world = toWorld(viewRef.current, sx, sy);
    const capture = () => {
      try {
        root.current?.setPointerCapture(event.pointerId);
      } catch {
        // Ignore capture failure on synthetic pointers.
      }
    };

    // Multi-touch pinch-to-zoom + simultaneous 2-finger pan.
    if (touch) {
      activeTouches.current.set(event.pointerId, { sx, sy });
      if (activeTouches.current.size === 2) {
        setOffset(null);
        setMarquee(null);
        setWidths({});
        setLinkEnd(null);
        const [a, b] = [...activeTouches.current.values()];
        const mx = (a!.sx + b!.sx) / 2;
        const my = (a!.sy + b!.sy) / 2;
        const startDist = Math.max(Math.hypot(b!.sx - a!.sx, b!.sy - a!.sy), 1);
        interaction.current = {
          kind: "pinch",
          startView: viewRef.current,
          startDist,
          worldMid: toWorld(viewRef.current, mx, my),
        };
        lastTap.current = null;
        capture();
        return;
      }
      if (activeTouches.current.size > 2) {
        capture();
        return;
      }
    }

    if (event.button === 1 || (event.button === 0 && space)) {
      interaction.current = {
        kind: "pan",
        pointerId: event.pointerId,
        sx,
        sy,
        start: viewRef.current,
        moved: false,
        isTouch: touch,
      };
      capture();
      return;
    }
    if (!touch && event.button !== 0) return;

    const handle = target.closest<HTMLElement>("[data-link-from]");
    if (handle) {
      const from = Number(handle.dataset.linkFrom);
      setLinkingFrom(null);
      interaction.current = { kind: "link", pointerId: event.pointerId, from };
      setLinkEnd({ from, x: world.x, y: world.y });
      capture();
      return;
    }
    const resize = target.closest<HTMLElement>("[data-resize]");
    if (resize) {
      const id = Number(resize.dataset.resize);
      interaction.current = {
        kind: "resize",
        pointerId: event.pointerId,
        id,
        w: boxes.get(id)!.w,
        wx: world.x,
      };
      capture();
      return;
    }
    const edgeHit = target.closest<SVGElement>("[data-edge]");
    if (edgeHit) {
      setLinkingFrom(null);
      setEdge(edgeHit.dataset.edge ?? null);
      return;
    }
    const nodeElement = target.closest<HTMLElement>("[data-node]");
    if (nodeElement) {
      const id = Number(nodeElement.dataset.node);

      // Tap-to-link mode (works on both touch and desktop).
      if (linkingFrom !== null) {
        if (id !== linkingFrom) {
          linkNodes(linkingFrom, id);
          select([id]);
        } else {
          setLinkingFrom(null);
        }
        return;
      }

      if (touch) {
        // On touch: dragging an already-selected node moves it (unless multi-select mode
        // is active); dragging an unselected node pans the canvas so scrolling never
        // accidentally scrambles images, while a tap selects/toggles/double-taps it.
        if (selected.has(id) && !multiSelect) {
          interaction.current = {
            kind: "move",
            pointerId: event.pointerId,
            ids: selection,
            wx: world.x,
            wy: world.y,
            sx,
            sy,
            moved: false,
            clicked: id,
            collapse: selection.length > 1,
            isTouch: true,
          };
        } else {
          interaction.current = {
            kind: "touch-node",
            pointerId: event.pointerId,
            id,
            sx,
            sy,
            start: viewRef.current,
            panning: false,
          };
        }
        capture();
        return;
      }

      // Mouse interaction (preserved 100%).
      const toggle = event.shiftKey || event.metaKey || event.ctrlKey || multiSelect;
      let ids = selection;
      if (toggle) {
        ids = selected.has(id) ? selection.filter((s) => s !== id) : [...selection, id];
        select(ids);
      } else if (!selected.has(id)) {
        ids = [id];
        select(ids);
      }
      interaction.current = {
        kind: "move",
        pointerId: event.pointerId,
        ids: ids.includes(id) ? ids : [],
        wx: world.x,
        wy: world.y,
        sx,
        sy,
        moved: false,
        clicked: id,
        collapse: !toggle && selected.has(id) && selection.length > 1,
        isTouch: false,
      };
      capture();
      return;
    }

    // Empty canvas: 1-finger touch pans smoothly; mouse drags marquee box.
    if (touch) {
      interaction.current = {
        kind: "pan",
        pointerId: event.pointerId,
        sx,
        sy,
        start: viewRef.current,
        moved: false,
        isTouch: true,
      };
      capture();
      return;
    }

    if (linkingFrom !== null) {
      setLinkingFrom(null);
      return;
    }

    interaction.current = {
      kind: "marquee",
      pointerId: event.pointerId,
      sx,
      sy,
      additive: event.shiftKey || event.metaKey,
      base: event.shiftKey || event.metaKey ? selection : [],
    };
    capture();
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const { sx, sy } = point(event);
    if (event.pointerType === "touch" && activeTouches.current.has(event.pointerId)) {
      activeTouches.current.set(event.pointerId, { sx, sy });
    }

    const current = interaction.current;
    if (!current) return;

    if (current.kind === "pinch") {
      if (activeTouches.current.size < 2) return;
      const [a, b] = [...activeTouches.current.values()];
      const mx = (a!.sx + b!.sx) / 2;
      const my = (a!.sy + b!.sy) / 2;
      const dist = Math.max(Math.hypot(b!.sx - a!.sx, b!.sy - a!.sy), 1);
      const nextZoom = clampZoom(current.startView.zoom * (dist / current.startDist));
      setView({
        zoom: nextZoom,
        x: mx - current.worldMid.x * nextZoom,
        y: my - current.worldMid.y * nextZoom,
      });
      return;
    }

    if (current.pointerId !== event.pointerId) return;
    const world = toWorld(viewRef.current, sx, sy);

    switch (current.kind) {
      case "pan": {
        const threshold = current.isTouch ? TOUCH_DRAG_PX : MOUSE_DRAG_PX;
        if (!current.moved && Math.hypot(sx - current.sx, sy - current.sy) < threshold) {
          return;
        }
        current.moved = true;
        setView({
          ...current.start,
          x: current.start.x + sx - current.sx,
          y: current.start.y + sy - current.sy,
        });
        break;
      }
      case "touch-node": {
        if (!current.panning && Math.hypot(sx - current.sx, sy - current.sy) < TOUCH_DRAG_PX) {
          return;
        }
        current.panning = true;
        setView({
          ...current.start,
          x: current.start.x + sx - current.sx,
          y: current.start.y + sy - current.sy,
        });
        break;
      }
      case "marquee": {
        const rect = {
          x: Math.min(sx, current.sx),
          y: Math.min(sy, current.sy),
          w: Math.abs(sx - current.sx),
          h: Math.abs(sy - current.sy),
        };
        setMarquee(rect);
        const a = toWorld(viewRef.current, rect.x, rect.y);
        const area = { ...a, w: rect.w / viewRef.current.zoom, h: rect.h / viewRef.current.zoom };
        const hit = nodes.filter((node) => intersects(area, boxes.get(node.id)!)).map((n) => n.id);
        setState((state) =>
          state ? { ...state, selection: [...new Set([...current.base, ...hit])] } : state,
        );
        break;
      }
      case "move": {
        const threshold = current.isTouch ? TOUCH_DRAG_PX : MOUSE_DRAG_PX;
        if (!current.moved && Math.hypot(sx - current.sx, sy - current.sy) < threshold) {
          return;
        }
        current.moved = true;
        const dx = world.x - current.wx;
        const dy = world.y - current.wy;
        setOffset({ ids: current.ids, dx, dy });
        break;
      }
      case "link":
        setLinkEnd({ from: current.from, x: world.x, y: world.y });
        break;
      case "resize":
        setWidths({ [current.id]: Math.max(64, current.w + world.x - current.wx) });
        break;
    }
  }

  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    const isCancel = event.type === "pointercancel";
    if (event.pointerType === "touch") {
      activeTouches.current.delete(event.pointerId);
    }

    const current = interaction.current;
    if (!current) return;

    if (current.kind === "pinch") {
      if (activeTouches.current.size === 1) {
        const [[remId, rem]] = [...activeTouches.current.entries()];
        interaction.current = {
          kind: "pan",
          pointerId: remId!,
          sx: rem!.sx,
          sy: rem!.sy,
          start: viewRef.current,
          moved: true,
          isTouch: true,
        };
      } else if (activeTouches.current.size === 0) {
        interaction.current = null;
      }
      return;
    }

    if (current.pointerId !== event.pointerId) return;
    interaction.current = null;

    const { sx, sy } = point(event);
    const world = toWorld(viewRef.current, sx, sy);

    switch (current.kind) {
      case "pan": {
        if (!current.isTouch || current.moved || isCancel) break;
        if (linkingFrom !== null) {
          setLinkingFrom(null);
          break;
        }
        const now = Date.now();
        const prev = lastTap.current;
        if (
          prev &&
          prev.nodeId === null &&
          now - prev.time < DOUBLE_TAP_MS &&
          Math.hypot(sx - prev.sx, sy - prev.sy) < 32
        ) {
          lastTap.current = null;
          fitAll();
          break;
        }
        lastTap.current = { time: now, sx, sy, nodeId: null };
        if (selection.length > 0) select([]);
        if (edge) setEdge(null);
        break;
      }
      case "touch-node": {
        if (current.panning || isCancel) break;
        handleTouchTapNode(current.id, sx, sy);
        break;
      }
      case "marquee": {
        setMarquee(null);
        if (isCancel) break;
        const moved = Math.hypot(sx - current.sx, sy - current.sy) > MOUSE_DRAG_PX;
        if (!moved) select(current.base);
        else select(state?.selection ?? []);
        break;
      }
      case "move": {
        if (!current.moved || isCancel) {
          setOffset(null);
          if (isCancel) break;
          if (current.isTouch) {
            handleTouchTapNode(current.clicked, sx, sy);
          } else if (current.collapse) {
            select([current.clicked]);
          }
          break;
        }
        const moves = current.ids.map((id) => {
          const box = boxes.get(id)!;
          return { id, x: Math.round(box.x), y: Math.round(box.y) };
        });
        setState((state) =>
          state
            ? {
                ...state,
                nodes: state.nodes.map((node) => {
                  const move = moves.find((m) => m.id === node.id);
                  return move ? { ...node, x: move.x, y: move.y } : node;
                }),
              }
            : state,
        );
        setOffset(null);
        rpc.call("canvasMove", { canvas, moves }).catch((cause) => {
          setError(errorText(cause));
          refetch();
        });
        break;
      }
      case "link": {
        setLinkEnd(null);
        if (isCancel) break;
        const target = nodeAt(world.x, world.y);
        if (target && target.id !== current.from) {
          linkNodes(current.from, target.id);
        }
        break;
      }
      case "resize": {
        if (isCancel) {
          setWidths({});
          break;
        }
        const w = Math.round(widths[current.id] ?? current.w);
        setState((state) =>
          state
            ? {
                ...state,
                nodes: state.nodes.map((node) =>
                  node.id === current.id ? { ...node, w, h: (node.h * w) / node.w } : node,
                ),
              }
            : state,
        );
        setWidths({});
        rpc.call("canvasResize", { canvas, id: current.id, w }).catch((cause) => setError(errorText(cause)));
        break;
      }
    }
  }

  const removeSelected = useCallback(() => {
    const ids = selection;
    setConfirmRemove(false);
    setLinkingFrom(null);
    setState((state) =>
      state
        ? {
            ...state,
            nodes: state.nodes.filter((node) => !ids.includes(node.id)),
            edges: state.edges.filter((e) => !ids.includes(e.from) && !ids.includes(e.to)),
            selection: [],
          }
        : state,
    );
    rpc.call("canvasRemove", { canvas, ids }).catch((cause) => setError(errorText(cause)));
  }, [rpc, selection, setState, setError]);

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("input, textarea")) return;
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      if (edge) {
        unlinkEdge(edge);
      } else if (selection.length) setConfirmRemove(true);
    } else if (event.key === "Escape") {
      if (confirmRemove || linkingFrom !== null || selection.length || edge) {
        event.preventDefault();
        event.stopPropagation();
        setConfirmRemove(false);
        setLinkingFrom(null);
        if (selection.length) select([]);
        setEdge(null);
      }
    } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "a") {
      event.preventDefault();
      select(nodes.map((node) => node.id));
    } else if (event.key === "f" || event.key === "F") {
      fitAll();
    }
  }

  async function upload(files: File[], at?: { sx: number; sy: number }) {
    const images = files.filter((file) => file.type.startsWith("image/"));
    if (images.length === 0) return;
    const origin = toWorld(
      viewRef.current,
      at?.sx ?? size.width / 2 - 128 * viewRef.current.zoom,
      at?.sy ?? size.height / 2 - 128 * viewRef.current.zoom,
    );
    const added: number[] = [];
    for (const [index, file] of images.entries()) {
      try {
        const { id } = await rpc.call("canvasUpload", {
          canvas,
          name: file.name,
          data: await readAsBase64(file),
          x: Math.round(origin.x + index * 288),
          y: Math.round(origin.y),
        });
        added.push(id);
      } catch (cause) {
        setError(`${file.name}: ${errorText(cause)}`);
      }
    }
    if (added.length) select(added);
  }

  const lightboxNode = nodes.find((node) => node.id === lightbox) ?? null;
  const lightboxIndex = lightboxNode ? nodes.indexOf(lightboxNode) : -1;
  const single = selection.length === 1 ? nodes.find((n) => n.id === selection[0]) : null;
  const visualHandle = (isTouch ? 14 : 12) / view.zoom;
  const hitHandle = (isTouch ? 44 : 18) / view.zoom;
  const edgeHitWidth = (isTouch ? 28 : 12) / view.zoom;
  const parsedEdge = edge ? edge.split("-").map(Number) : null;

  return (
    <div
      ref={root}
      tabIndex={0}
      data-no-sidebar-swipe=""
      className={cn(
        "relative h-full w-full touch-none select-none overflow-hidden bg-background outline-none",
        space && "cursor-grab",
        linkingFrom !== null && "cursor-crosshair",
      )}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
      onDoubleClick={(event) => {
        if (isTouch) return;
        const node = (event.target as HTMLElement).closest<HTMLElement>("[data-node]");
        if (node) setLightbox(Number(node.dataset.node));
      }}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes("Files")) event.preventDefault();
      }}
      onDrop={(event) => {
        event.preventDefault();
        void upload(Array.from(event.dataTransfer.files), point(event));
      }}
      onPaste={(event) => {
        const files = Array.from(event.clipboardData.files);
        if (files.length) {
          event.preventDefault();
          void upload(files);
        }
      }}
    >
      {/* Dot grid that pans and zooms with the canvas. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 text-muted-foreground"
        style={{
          backgroundImage:
            "radial-gradient(circle, color-mix(in oklab, currentColor 28%, transparent) 1px, transparent 1.2px)",
          backgroundSize: `${24 * view.zoom}px ${24 * view.zoom}px`,
          backgroundPosition: `${view.x}px ${view.y}px`,
          opacity: view.zoom < 0.3 ? 0 : 1,
        }}
      />

      <div
        className="absolute left-0 top-0"
        style={{
          transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`,
          transformOrigin: "0 0",
        }}
      >
        <svg
          className="pointer-events-none absolute left-0 top-0 overflow-visible text-muted-foreground"
          width={1}
          height={1}
        >
          {state?.edges.map((link) => {
            const from = boxes.get(link.from);
            const to = boxes.get(link.to);
            if (!from || !to) return null;
            const key = `${link.from}-${link.to}`;
            const d = edgePath(from, to);
            const active =
              edge === key || selected.has(link.from) || selected.has(link.to);
            return (
              <g key={key}>
                <path
                  d={d}
                  fill="none"
                  stroke="currentColor"
                  strokeOpacity={edge === key ? 1 : active ? 0.8 : 0.45}
                  strokeWidth={(edge === key ? 2.5 : 1.5) / view.zoom}
                  className={edge === key ? "text-primary" : undefined}
                />
                <circle
                  cx={to.x}
                  cy={to.y + to.h / 2}
                  r={3 / view.zoom}
                  fill="currentColor"
                  fillOpacity={active ? 0.8 : 0.45}
                />
                <path
                  d={d}
                  data-edge={key}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={edgeHitWidth}
                  style={{ pointerEvents: "stroke", cursor: "pointer" }}
                />
              </g>
            );
          })}
          {linkEnd && boxes.get(linkEnd.from) ? (
            <path
              d={edgePath(boxes.get(linkEnd.from)!, { x: linkEnd.x, y: linkEnd.y, w: 0, h: 0 })}
              fill="none"
              stroke="currentColor"
              strokeDasharray={`${6 / view.zoom} ${4 / view.zoom}`}
              strokeWidth={1.5 / view.zoom}
              className="text-primary"
            />
          ) : null}
        </svg>

        {nodes.map((node) => {
          const box = boxes.get(node.id)!;
          const isSelected = selected.has(node.id);
          const isLinkSource = linkingFrom === node.id;
          const label = node.title ?? node.prompt;
          return (
            <div
              key={node.id}
              data-node={node.id}
              className="group absolute"
              style={{ left: box.x, top: box.y, width: box.w }}
            >
              <div
                className={cn(
                  "overflow-hidden rounded-md bg-muted shadow-sm outline-solid",
                  isSelected || isLinkSource ? "outline-primary" : "outline-border",
                )}
                style={{
                  height: box.h,
                  outlineWidth: (isSelected || isLinkSource ? 2 : 1) / view.zoom,
                  outlineOffset: isSelected || isLinkSource ? 2 / view.zoom : 0,
                }}
              >
                <img
                  src={node.src}
                  alt={label ?? `Image ${node.id}`}
                  draggable={false}
                  loading="lazy"
                  decoding="async"
                  className="pointer-events-none h-full w-full object-cover"
                />
              </div>
              <div
                className="truncate pt-1 text-muted-foreground"
                style={{ fontSize: 11, lineHeight: "16px", height: CAPTION }}
                title={label ?? undefined}
              >
                <span className="font-medium text-foreground/70">#{node.id}</span>
                {label ? <span> · {label}</span> : null}
              </div>

              {/* Link handle with large touch-friendly hit area (44px on touch) */}
              <div
                data-link-from={node.id}
                title="Drag onto another image to link them"
                className={cn(
                  "absolute flex items-center justify-center opacity-0 transition-opacity group-hover:opacity-100",
                  isSelected && "opacity-100",
                )}
                style={{
                  width: hitHandle,
                  height: hitHandle,
                  left: box.w - hitHandle / 2,
                  top: box.h / 2 - hitHandle / 2,
                  cursor: "crosshair",
                }}
              >
                <span
                  className="pointer-events-none block rounded-full border-2 border-background bg-primary shadow-xs"
                  style={{ width: visualHandle, height: visualHandle }}
                />
              </div>

              {/* Resize handle with large touch-friendly hit area (44px on touch) */}
              {single?.id === node.id ? (
                <div
                  data-resize={node.id}
                  title="Drag to resize"
                  className="absolute flex items-center justify-center"
                  style={{
                    width: hitHandle,
                    height: hitHandle,
                    left: box.w - hitHandle / 2,
                    top: box.h - hitHandle / 2,
                    cursor: "nwse-resize",
                  }}
                >
                  <span
                    className="pointer-events-none block rounded-sm border-2 border-background bg-primary shadow-xs"
                    style={{ width: visualHandle, height: visualHandle }}
                  />
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      {marquee ? (
        <div
          className="pointer-events-none absolute rounded-sm border border-primary bg-primary/10"
          style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }}
        />
      ) : null}

      {state && nodes.length === 0 ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-8">
          <div className="max-w-sm text-center text-sm text-muted-foreground">
            <CanvasIcon className="mx-auto mb-3 size-8 opacity-50" />
            <p className="font-medium text-foreground">The canvas is empty</p>
            <p className="mt-1">
              Images generated in your threads appear here. Add your own images, then
              select them and ask the agent in chat.
            </p>
          </div>
        </div>
      ) : null}

      {/* Tap-to-link banner */}
      {linkingFrom !== null ? (
        <div
          data-overlay
          className="absolute left-1/2 top-2 z-20 flex max-w-[calc(100%-1rem)] -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-xl border border-primary/40 bg-popover/95 px-3 py-2 text-xs text-popover-foreground shadow-lg backdrop-blur sm:text-sm"
        >
          <LinkIcon className="size-4 shrink-0 text-primary" />
          <span className="truncate">Нажмите цель от #{linkingFrom}</span>
          <button
            type="button"
            className="shrink-0 rounded-md bg-accent px-2.5 py-1 text-xs font-medium text-accent-foreground"
            onClick={() => setLinkingFrom(null)}
          >
            Отмена
          </button>
        </div>
      ) : parsedEdge ? (
        /* Edge action pill: lets mobile users delete links without a Delete key */
        <div
          data-overlay
          className="absolute left-1/2 top-2 z-20 flex max-w-[calc(100%-1rem)] -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-xl border border-border bg-popover/95 px-3 py-1.5 text-xs text-popover-foreground shadow-lg backdrop-blur sm:text-sm"
        >
          <UnlinkIcon className="size-4 shrink-0 text-muted-foreground" />
          <span className="shrink-0 font-medium tabular-nums">
            #{parsedEdge[0]} → #{parsedEdge[1]}
          </span>
          <button
            type="button"
            className="shrink-0 rounded-md bg-destructive px-2.5 py-1 text-xs font-medium text-white"
            onClick={() => edge && unlinkEdge(edge)}
          >
            Удалить связь
          </button>
          <button
            type="button"
            aria-label="Закрыть"
            className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground"
            onClick={() => setEdge(null)}
          >
            <Icon name="X" className="size-4" />
          </button>
        </div>
      ) : selection.length > 0 ? (
        <Inspector
          node={single ?? null}
          count={selection.length}
          onOpen={() => single && setLightbox(single.id)}
          onStartLink={() => single && setLinkingFrom(single.id)}
          onThread={(threadId) => navigate.toThread(threadId)}
          onRename={(title) =>
            single &&
            rpc.call("canvasRename", { canvas, id: single.id, title }).catch((c) => setError(errorText(c)))
          }
          onRemove={() => setConfirmRemove(true)}
          onClear={() => {
            select([]);
            setMultiSelect(false);
          }}
        />
      ) : null}

      {confirmRemove ? (
        <div
          data-overlay
          className="absolute left-1/2 top-3 z-30 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-2.5 rounded-lg border border-border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-lg"
        >
          <span>
            Удалить {selection.length === 1 ? "изображение" : `${selection.length} изображ.`} с
            холста?
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className="rounded-md bg-destructive px-3 py-1.5 text-xs font-medium text-white"
              onClick={removeSelected}
            >
              Удалить
            </button>
            <button
              type="button"
              className="rounded-md bg-accent/60 px-3 py-1.5 text-xs text-foreground"
              onClick={() => setConfirmRemove(false)}
            >
              Отмена
            </button>
          </div>
        </div>
      ) : null}

      {error ? (
        <div
          data-overlay
          role="alert"
          className="absolute bottom-16 left-1/2 z-20 max-w-[calc(100%-1.5rem)] -translate-x-1/2 rounded-md border border-destructive/40 bg-popover px-3 py-2 text-xs text-destructive shadow md:bottom-14 md:left-3 md:translate-x-0"
          onClick={() => setError(null)}
        >
          {error}
        </div>
      ) : null}

      {/* Bottom controls: centered thumb-friendly pill on iPhone, compact bottom-left on desktop */}
      <div
        data-overlay
        className="absolute bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 z-10 flex max-w-[calc(100%-1rem)] -translate-x-1/2 items-center gap-0.5 rounded-xl border border-border bg-popover/95 p-1 text-popover-foreground shadow-md backdrop-blur md:bottom-3 md:left-3 md:translate-x-0 md:rounded-lg md:shadow-sm"
      >
        <ToolButton label="Уменьшить" icon="Minus" onClick={() => zoomBy(1 / 1.25)} />
        <button
          type="button"
          className="min-w-11 rounded-md px-1.5 py-1.5 text-xs tabular-nums text-muted-foreground hover:bg-accent hover:text-accent-foreground md:min-w-12 md:py-1"
          title="Сбросить масштаб к 100%"
          onClick={() => zoomBy(1 / view.zoom)}
        >
          {Math.round(view.zoom * 100)}%
        </button>
        <ToolButton label="Увеличить" icon="Plus" onClick={() => zoomBy(1.25)} />
        <ToolButton label="Показать всё (F)" icon="Maximize2" onClick={fitAll} />
        <div className="mx-0.5 h-5 w-px bg-border md:mx-1 md:h-4" />
        <ToolButton
          label={multiSelect ? "Выключить выбор нескольких" : "Выбрать несколько"}
          active={multiSelect}
          icon={<MultiSelectIcon className="size-4" />}
          onClick={() => setMultiSelect((v) => !v)}
        />
        <ToolButton
          label="Добавить фото"
          icon={<ImagePlusIcon className="size-4" />}
          onClick={() => fileInput.current?.click()}
        />
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(event) => {
            void upload(Array.from(event.target.files ?? []));
            event.target.value = "";
          }}
        />
      </div>

      <ImageLightbox
        isOpen={lightboxNode !== null}
        imageSrc={lightboxNode?.src ?? null}
        imageAlt={lightboxNode?.title ?? lightboxNode?.prompt ?? "Image"}
        title={lightboxNode ? `#${lightboxNode.id}${lightboxNode.title ? ` · ${lightboxNode.title}` : ""}` : ""}
        hasMultipleImages={nodes.length > 1}
        previousDisabled={lightboxIndex <= 0}
        nextDisabled={lightboxIndex < 0 || lightboxIndex >= nodes.length - 1}
        onPrevious={() => setLightbox(nodes[lightboxIndex - 1]?.id ?? lightbox)}
        onNext={() => setLightbox(nodes[lightboxIndex + 1]?.id ?? lightbox)}
        onClose={() => setLightbox(null)}
      />
    </div>
  );
}

function ToolButton({
  label,
  icon,
  active = false,
  onClick,
}: {
  label: string;
  icon: string | ReactNode;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active || undefined}
      title={label}
      onClick={onClick}
      className={cn(
        "flex size-9 cursor-pointer items-center justify-center rounded-lg transition-colors md:size-7 md:rounded-md",
        active
          ? "bg-primary text-primary-foreground"
          : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
      )}
    >
      {typeof icon === "string" ? <Icon name={icon} className="size-4" /> : icon}
    </button>
  );
}

const ORIGIN_LABEL: Record<NodeDto["origin"], string> = {
  generated: "Generated",
  agent: "Added by an agent",
  user: "Added by you",
};

function Inspector({
  node,
  count,
  onOpen,
  onStartLink,
  onThread,
  onRename,
  onRemove,
  onClear,
}: {
  node: NodeDto | null;
  count: number;
  onOpen: () => void;
  onStartLink: () => void;
  onThread: (threadId: string) => void;
  onRename: (title: string) => void;
  onRemove: () => void;
  onClear: () => void;
}) {
  const [title, setTitle] = useState(node?.title ?? "");
  useEffect(() => setTitle(node?.title ?? ""), [node?.id, node?.title]);

  const hint = `The agent in chat sees the selection: ask it to use ${count === 1 ? "this image" : "these images"}.`;

  // Compact top bar with mobile-safe 16px input (prevents iOS Safari auto-zoom)
  // and thumb-friendly 36px buttons on narrow screens.
  return (
    <div
      data-overlay
      className="absolute inset-x-2 top-2 z-10 rounded-xl border border-border bg-popover/95 px-2 py-1.5 text-sm text-popover-foreground shadow-sm backdrop-blur md:rounded-lg"
    >
      <div className="flex items-center gap-1">
        {node ? (
          <>
            <span className="shrink-0 pl-1 font-medium tabular-nums" title={hint}>
              #{node.id}
            </span>
            <input
              value={title}
              placeholder="Подпись..."
              aria-label="Caption"
              onChange={(event) => setTitle(event.target.value)}
              onBlur={() => title !== (node.title ?? "") && onRename(title)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === "Escape")
                  (event.target as HTMLInputElement).blur();
                event.stopPropagation();
              }}
              className="min-w-0 flex-1 rounded-md bg-transparent px-1.5 py-0.5 text-base outline-none placeholder:text-muted-foreground/70 hover:bg-accent/50 focus:bg-background md:text-sm"
            />
            <IconButton icon="Maximize2" label="На весь экран" onClick={onOpen} />
            <IconButton
              icon={<LinkIcon className="size-4" />}
              label="Связать с другим изображением"
              onClick={onStartLink}
            />
            {node.threadId ? (
              <IconButton
                icon="MessageSquare"
                label="Перейти к чату"
                onClick={() => onThread(node.threadId!)}
              />
            ) : null}
          </>
        ) : (
          <span className="min-w-0 flex-1 truncate px-1 font-medium" title={hint}>
            Выбрано: {count}
          </span>
        )}
        <IconButton icon="Trash2" label="Удалить с холста" onClick={onRemove} />
        <IconButton icon="X" label="Снять выделение" onClick={onClear} />
      </div>
      {node ? (
        <p
          className="line-clamp-2 px-1 pt-0.5 text-xs text-muted-foreground"
          title={node.prompt ?? undefined}
        >
          {[
            ORIGIN_LABEL[node.origin],
            node.width && node.height ? `${node.width}×${node.height}` : null,
            node.prompt,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      ) : null}
    </div>
  );
}

function IconButton({
  icon,
  label,
  onClick,
}: {
  icon: string | ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-accent-foreground md:size-7 md:rounded-md"
    >
      {typeof icon === "string" ? <Icon name={icon} className="size-4" /> : icon}
    </button>
  );
}
