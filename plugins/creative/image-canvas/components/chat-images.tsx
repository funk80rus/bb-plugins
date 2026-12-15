// Inline generated images attached directly to agent replies in chat.
// Mounted via experimental_messageMetadata and portaled cleanly inside the
// assistant message column (below the reply text, above the action row), with
// graceful in-place fallback if BB's message DOM structure ever changes.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  experimental_ImageLightbox as ImageLightbox,
  experimental_copyToClipboard as copyToClipboard,
  experimental_useActiveComposer as useActiveComposer,
  experimental_useAppPanel as useAppPanel,
  experimental_usePanelTabs as usePanelTabs,
  useComposers,
  useRealtime,
  useRealtimeConnectionState,
  useRpc,
  useSettings,
  type ComposerAttachment,
  type ExperimentalMessageMetadataProps,
  type PluginRpcClient,
} from "@get-bb/plugin-sdk/app";
import type { ThreadImageDto, rpcContract } from "../server";
import {
  CanvasIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  GridIcon,
  PaperclipIcon,
  SliderIcon,
} from "@/components/icons";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

const THREAD_CANVAS_TAB = {
  id: "canvas",
  context: { kind: "thread" as const },
  availability: "action" as const,
};

interface ThreadCacheEntry {
  images: ThreadImageDto[];
  loaded: boolean;
  inFlight: Promise<void> | null;
  pendingRefetch: boolean;
  listeners: Set<() => void>;
  seenMessageIds: Set<string>;
}

const threadCache = new Map<string, ThreadCacheEntry>();

function getOrCreateEntry(threadId: string): ThreadCacheEntry {
  let entry = threadCache.get(threadId);
  if (!entry) {
    entry = {
      images: [],
      loaded: false,
      inFlight: null,
      pendingRefetch: false,
      listeners: new Set(),
      seenMessageIds: new Set(),
    };
    threadCache.set(threadId, entry);
  }
  return entry;
}

function notifyEntry(entry: ThreadCacheEntry) {
  for (const listener of entry.listeners) listener();
}

function fetchThreadImages(
  rpc: PluginRpcClient<typeof rpcContract>,
  threadId: string,
  force = false,
) {
  const entry = getOrCreateEntry(threadId);
  if (entry.inFlight) {
    if (force) entry.pendingRefetch = true;
    return;
  }
  if (entry.loaded && !force) return;

  const run = async () => {
    try {
      const res = await rpc.call("threadImages", { threadId });
      entry.images = res.images;
      entry.loaded = true;
      notifyEntry(entry);
    } catch {
      // Keep last known images on transient error.
    } finally {
      entry.inFlight = null;
      if (entry.pendingRefetch && entry.listeners.size > 0) {
        entry.pendingRefetch = false;
        fetchThreadImages(rpc, threadId, true);
      } else {
        entry.pendingRefetch = false;
      }
    }
  };
  entry.inFlight = run();
}

function useThreadImages(
  threadId: string,
  messageId: string,
  turnId: string | null,
  enabled: boolean,
): ThreadImageDto[] {
  const rpc = useRpc<typeof rpcContract>();
  const connectionState = useRealtimeConnectionState();
  const prevConnRef = useRef(connectionState);
  const [, bump] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    const entry = getOrCreateEntry(threadId);
    const onChange = () => bump((n) => n + 1);
    entry.listeners.add(onChange);

    // When a brand-new assistant reply mounts in an already-open thread (live
    // streaming/completion) or its turn has unresolved images, force a fresh
    // fetch so targetMessageId binds immediately without needing a reload.
    const isNewMessage = !entry.seenMessageIds.has(messageId);
    if (isNewMessage) entry.seenMessageIds.add(messageId);
    const hasUnresolvedForTurn =
      turnId !== null &&
      entry.images.some((img) => img.turnId === turnId && img.targetMessageId === null);
    const shouldForce = (isNewMessage && entry.loaded) || hasUnresolvedForTurn;

    fetchThreadImages(rpc, threadId, shouldForce);
    return () => {
      entry.listeners.delete(onChange);
      if (entry.listeners.size === 0 && entry.images.length === 0) {
        threadCache.delete(threadId);
      }
    };
  }, [rpc, threadId, messageId, turnId, enabled]);

  const refresh = useCallback(() => {
    if (!enabled) return;
    fetchThreadImages(rpc, threadId, true);
  }, [rpc, threadId, enabled]);

  useRealtime("canvas-changed", refresh);
  useRealtime("thread-images-changed", (payload) => {
    if (!enabled) return;
    const changedThreadId =
      payload && typeof payload === "object" && "threadId" in payload
        ? (payload as { threadId?: unknown }).threadId
        : null;
    if (!changedThreadId || changedThreadId === threadId) {
      fetchThreadImages(rpc, threadId, true);
    }
  });

  useEffect(() => {
    const prev = prevConnRef.current;
    prevConnRef.current = connectionState;
    if (enabled && prev !== "connected" && connectionState === "connected") {
      fetchThreadImages(rpc, threadId, true);
    }
  }, [connectionState, enabled, rpc, threadId]);

  if (!enabled) return [];
  return threadCache.get(threadId)?.images ?? [];
}

function matchesMessage(
  img: ThreadImageDto,
  message: ExperimentalMessageMetadataProps["message"],
): boolean {
  if (message.role !== "assistant") return false;

  if (img.targetMessageId) {
    return (
      message.id === img.targetMessageId ||
      message.id.endsWith(`:${img.targetMessageId}`) ||
      message.id.endsWith(`/${img.targetMessageId}`)
    );
  }

  // Fallback while the final assistant reply is streaming before targetMessageId is resolved.
  // Compare Unix timestamps (not messageSeq vs event seq, which are different sequences).
  if (img.turnId && message.turnId === img.turnId) {
    return message.createdAt >= img.createdAt - 15_000;
  }

  return false;
}

function findAssistantColumnSibling(metaRow: Element | null): HTMLElement | null {
  let sib = metaRow?.nextElementSibling ?? null;
  while (sib instanceof HTMLElement) {
    if (sib.dataset.messageColumn === "assistant") return sib;
    if (
      sib.dataset.messageColumn === "user" ||
      sib.getAttribute("aria-label") === "Message metadata"
    ) {
      return null;
    }
    sib = sib.nextElementSibling;
  }
  return null;
}

function findAssistantActionRow(msgCol: HTMLElement): HTMLElement | null {
  const actionBtn = msgCol.querySelector(
    'button[aria-label="Message actions"], [data-message-action-metadata]',
  );
  if (!actionBtn) return null;
  let cur: HTMLElement | null = actionBtn.parentElement;
  while (cur && cur.parentElement !== msgCol) {
    cur = cur.parentElement;
  }
  return cur && cur.parentElement === msgCol ? cur : null;
}

function imageCountLabel(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} изображение`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `${count} изображения`;
  }
  return `${count} изображений`;
}

export function ChatMessageImages({ message }: ExperimentalMessageMetadataProps) {
  const { values } = useSettings();
  const enabled = values?.showInChat === true && message.role === "assistant";
  const allImages = useThreadImages(
    message.threadId,
    message.id,
    message.turnId,
    enabled,
  );

  const matched = useMemo(
    () => (enabled ? allImages.filter((img) => matchesMessage(img, message)) : []),
    [enabled, allImages, message],
  );
  const matchedKey = matched.map((img) => img.id).join(",");

  const anchorRef = useRef<HTMLSpanElement>(null);
  const [portalHost, setPortalHost] = useState<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!enabled || matched.length === 0) {
      setPortalHost(null);
      return;
    }

    const metaRow = anchorRef.current?.closest('[aria-label="Message metadata"]');
    const msgCol = findAssistantColumnSibling(metaRow ?? null);

    if (!msgCol) {
      setPortalHost(null);
      return;
    }

    const host = document.createElement("div");
    host.dataset.imageCanvasChatImages = "1";
    host.dataset.bbPlugin = "image-canvas";
    const actionRow = findAssistantActionRow(msgCol);
    if (actionRow) {
      msgCol.insertBefore(host, actionRow);
    } else {
      msgCol.appendChild(host);
    }
    setPortalHost(host);

    return () => {
      host.remove();
      setPortalHost(null);
    };
  }, [enabled, matchedKey, message.id]);

  if (!enabled || matched.length === 0) return null;

  const gallery = (
    <InlineImageGallery threadId={message.threadId} images={matched} />
  );

  return (
    <>
      <span ref={anchorRef} className="hidden" aria-hidden />
      {portalHost ? createPortal(gallery, portalHost) : gallery}
    </>
  );
}

function InlineImageGallery({
  threadId,
  images,
}: {
  threadId: string;
  images: ThreadImageDto[];
}) {
  const rpc = useRpc<typeof rpcContract>();
  const panel = useAppPanel();
  const panelTabs = usePanelTabs();
  const composers = useComposers();
  const activeComposer = useActiveComposer();
  const composer = useMemo(
    () =>
      composers.find(
        (c) => c.scope.kind === "thread" && c.scope.threadId === threadId,
      ) ?? activeComposer,
    [activeComposer, composers, threadId],
  );

  const multiple = images.length > 1;
  // 4+ images default to the switchable slider + thumbnail filmstrip; 2-3 images default to compact grid.
  const [viewMode, setViewMode] = useState<"slider" | "grid">(() =>
    images.length >= 4 ? "slider" : "grid",
  );
  const prevCountRef = useRef(images.length);
  useEffect(() => {
    if (prevCountRef.current < 4 && images.length >= 4) {
      setViewMode("slider");
    }
    prevCountRef.current = images.length;
  }, [images.length]);

  const [activeIndex, setActiveIndex] = useState(0);
  const safeIndex = Math.min(activeIndex, Math.max(0, images.length - 1));
  useEffect(() => {
    if (activeIndex !== safeIndex) setActiveIndex(safeIndex);
  }, [activeIndex, safeIndex]);

  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [attachingId, setAttachingId] = useState<number | null>(null);
  const [attachedId, setAttachedId] = useState<number | null>(null);

  const lightboxImage = lightboxIndex !== null ? images[lightboxIndex] ?? null : null;

  const handleCopy = useCallback(async (img: ThreadImageDto) => {
    const ok = await copyToClipboard({ text: "", imageUrl: img.src });
    if (ok) {
      setCopiedId(img.id);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === img.id ? null : cur));
      }, 1500);
    }
  }, []);

  const handleDownload = useCallback((img: ThreadImageDto) => {
    const link = document.createElement("a");
    link.href = img.src;
    link.download = img.fileName;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
  }, []);

  const handleOpenCanvas = useCallback(
    async (img: ThreadImageDto) => {
      try {
        await rpc.call("select", { canvas: threadId, ids: [img.id] });
      } catch {
        // Still try to open Canvas even if selection failed.
      }
      if (panel.openTab({ tab: THREAD_CANVAS_TAB })) return;
      const existingCanvas = panelTabs.tabs.find(
        (tab) => tab.title.toLowerCase() === "canvas" || tab.key.includes("canvas"),
      );
      if (existingCanvas) {
        panel.selectTab(existingCanvas.key);
        return;
      }
      window.dispatchEvent(
        new CustomEvent("bb:my-chat:open-canvas", { detail: { nodeId: img.id } }),
      );
    },
    [panel, panelTabs.tabs, rpc, threadId],
  );

  const handleAttachToReply = useCallback(
    async (img: ThreadImageDto) => {
      if (!composer || attachingId === img.id) return;
      setAttachingId(img.id);
      try {
        const prepared = await rpc.call("prepareAttachment", {
          nodeId: img.id,
          threadId,
        });
        const attachment: ComposerAttachment = {
          type: prepared.type,
          path: prepared.path,
          name: prepared.name,
          ...(prepared.mimeType ? { mimeType: prepared.mimeType } : {}),
          ...(prepared.sizeBytes > 0 ? { sizeBytes: prepared.sizeBytes } : {}),
          ...(prepared.sourceProjectId
            ? { sourceProjectId: prepared.sourceProjectId }
            : {}),
        };
        composer.replace((draft) => {
          const exists = draft.attachments.some((item) => item.path === attachment.path);
          return {
            text: draft.text,
            mentions: draft.mentions,
            attachments: exists ? draft.attachments : [...draft.attachments, attachment],
          };
        });
        composer.focus();
        void rpc.call("select", { canvas: threadId, ids: [img.id] }).catch(() => undefined);
        setAttachedId(img.id);
        window.setTimeout(() => {
          setAttachedId((cur) => (cur === img.id ? null : cur));
        }, 1500);
      } catch {
        // Ignore transient attachment upload failures.
      } finally {
        setAttachingId((cur) => (cur === img.id ? null : cur));
      }
    },
    [attachingId, composer, rpc, threadId],
  );

  const actionBtnClass =
    "inline-flex size-6 cursor-pointer items-center justify-center rounded-md text-white/90 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/60 disabled:opacity-50";

  const renderActions = (img: ThreadImageDto) => {
    const isCopied = copiedId === img.id;
    const isAttached = attachedId === img.id;
    const isAttaching = attachingId === img.id;

    return (
      <div
        className={cn(
          "pointer-events-auto absolute right-1.5 top-1.5 z-10 flex items-center gap-0.5 rounded-lg border border-white/15 bg-black/65 p-0.5 backdrop-blur-md shadow-sm transition-opacity duration-150",
          "opacity-0 group-hover/img:opacity-100 group-focus-within/img:opacity-100 max-md:opacity-95",
        )}
      >
        {composer && (
          <button
            type="button"
            disabled={isAttaching}
            title={isAttached ? "Прикреплено к сообщению" : "Прикрепить к сообщению"}
            aria-label="Прикрепить к сообщению"
            onClick={(e) => {
              e.stopPropagation();
              void handleAttachToReply(img);
            }}
            className={actionBtnClass}
          >
            {isAttached ? (
              <Icon name="Check" className="size-3.5 text-emerald-400" />
            ) : (
              <PaperclipIcon className="size-3.5" />
            )}
          </button>
        )}

        <button
          type="button"
          title={isCopied ? "Скопировано" : "Копировать изображение"}
          aria-label="Копировать изображение"
          onClick={(e) => {
            e.stopPropagation();
            void handleCopy(img);
          }}
          className={actionBtnClass}
        >
          <Icon
            name={isCopied ? "Check" : "Copy"}
            className={cn("size-3.5", isCopied && "text-emerald-400")}
          />
        </button>

        <button
          type="button"
          title="Скачать изображение"
          aria-label="Скачать изображение"
          onClick={(e) => {
            e.stopPropagation();
            handleDownload(img);
          }}
          className={actionBtnClass}
        >
          <Icon name="Download" className="size-3.5" />
        </button>

        <button
          type="button"
          title="Показать на холсте"
          aria-label="Показать на холсте"
          onClick={(e) => {
            e.stopPropagation();
            void handleOpenCanvas(img);
          }}
          className={actionBtnClass}
        >
          <CanvasIcon className="size-3.5" />
        </button>
      </div>
    );
  };

  // Single image: compact preview card (click for full-screen Lightbox).
  if (!multiple) {
    const img = images[0]!;
    const label = img.title || img.prompt || `Image #${img.id}`;
    return (
      <div
        className="mt-2 mb-1 flex flex-col items-start"
        data-testid="image-canvas-inline-gallery"
      >
        <figure className="group/img relative w-fit max-w-[min(100%,240px)] overflow-hidden rounded-xl border border-border/80 bg-surface-recessed shadow-xs transition-colors hover:border-border">
          <button
            type="button"
            onClick={() => setLightboxIndex(0)}
            aria-label={`Открыть изображение на весь экран: ${label}`}
            className="block w-full cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <img
              src={img.src}
              alt={label}
              loading="lazy"
              decoding="async"
              className="block max-h-[200px] w-auto max-w-full bg-surface-recessed object-contain"
            />
          </button>
          {renderActions(img)}
        </figure>

        <ImageLightbox
          isOpen={lightboxImage !== null}
          imageSrc={lightboxImage?.src ?? null}
          imageAlt={lightboxImage?.title || lightboxImage?.prompt || "Generated image"}
          title={lightboxImage ? lightboxImage.title || `Image #${lightboxImage.id}` : ""}
          onClose={() => setLightboxIndex(null)}
        />
      </div>
    );
  }

  // Multiple images: compact header with Slider / Grid toggle.
  const activeImg = images[safeIndex]!;
  const activeLabel = activeImg.title || activeImg.prompt || `Image #${activeImg.id}`;
  const gridColsClass =
    images.length === 2 || images.length === 4
      ? "grid-cols-2 max-w-[332px]"
      : "grid-cols-2 sm:grid-cols-3 max-w-[440px]";

  return (
    <div
      className="mt-2 mb-1 flex flex-col items-start gap-2"
      data-testid="image-canvas-inline-gallery"
      data-gallery-mode={viewMode}
    >
      {/* Subtle compact header bar */}
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span>
          {imageCountLabel(images.length)}
          {viewMode === "slider" ? ` · ${safeIndex + 1} / ${images.length}` : ""}
        </span>
        <div
          role="group"
          aria-label="Вид галереи"
          className="inline-flex items-center rounded-md border border-border/80 bg-surface-recessed p-0.5"
        >
          <button
            type="button"
            aria-pressed={viewMode === "slider"}
            title="Слайдер с переключением"
            aria-label="Слайдер"
            onClick={() => setViewMode("slider")}
            className={cn(
              "inline-flex size-5 cursor-pointer items-center justify-center rounded-sm transition-colors",
              viewMode === "slider"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <SliderIcon className="size-3" />
          </button>
          <button
            type="button"
            aria-pressed={viewMode === "grid"}
            title="Сетка миниатюр"
            aria-label="Сетка"
            onClick={() => setViewMode("grid")}
            className={cn(
              "inline-flex size-5 cursor-pointer items-center justify-center rounded-sm transition-colors",
              viewMode === "grid"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <GridIcon className="size-3" />
          </button>
        </div>
      </div>

      {viewMode === "slider" ? (
        <div className="flex max-w-full flex-col items-start gap-2">
          {/* Active preview with inline prev/next switchers */}
          <figure className="group/img relative w-fit max-w-[min(100%,280px)] overflow-hidden rounded-xl border border-border/80 bg-surface-recessed shadow-xs transition-colors hover:border-border">
            <button
              type="button"
              onClick={() => setLightboxIndex(safeIndex)}
              aria-label={`Открыть изображение ${safeIndex + 1} из ${images.length} на весь экран`}
              className="block w-full cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <img
                src={activeImg.src}
                alt={activeLabel}
                loading="lazy"
                decoding="async"
                className="block max-h-[210px] w-auto max-w-full bg-surface-recessed object-contain"
              />
            </button>

            {renderActions(activeImg)}

            <button
              type="button"
              aria-label="Предыдущее изображение"
              title="Предыдущее"
              onClick={(e) => {
                e.stopPropagation();
                setActiveIndex((i) => (i > 0 ? i - 1 : images.length - 1));
              }}
              className="absolute left-1.5 top-1/2 z-10 inline-flex size-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-black/60 text-white/95 backdrop-blur-md shadow-sm transition-all hover:bg-black/80 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/70"
            >
              <ChevronLeftIcon className="size-4" />
            </button>

            <button
              type="button"
              aria-label="Следующее изображение"
              title="Следующее"
              onClick={(e) => {
                e.stopPropagation();
                setActiveIndex((i) => (i < images.length - 1 ? i + 1 : 0));
              }}
              className="absolute right-1.5 top-1/2 z-10 inline-flex size-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-black/60 text-white/95 backdrop-blur-md shadow-sm transition-all hover:bg-black/80 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/70"
            >
              <ChevronRightIcon className="size-4" />
            </button>
          </figure>

          {/* Clickable filmstrip thumbnails */}
          <div
            role="tablist"
            aria-label="Миниатюры изображений"
            className="flex max-w-[min(100%,440px)] flex-wrap items-center gap-1.5"
          >
            {images.map((img, index) => {
              const isSelected = index === safeIndex;
              return (
                <button
                  key={img.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  aria-label={`Изображение ${index + 1} из ${images.length}`}
                  onClick={() => setActiveIndex(index)}
                  className={cn(
                    "relative size-11 shrink-0 cursor-pointer overflow-hidden rounded-lg border bg-surface-recessed transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isSelected
                      ? "border-foreground ring-1 ring-foreground/40 opacity-100"
                      : "border-border/70 opacity-65 hover:opacity-100",
                  )}
                >
                  <img
                    src={img.src}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="size-full object-cover"
                  />
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className={cn("grid w-full gap-2", gridColsClass)}>
          {images.map((img, index) => {
            const label = img.title || img.prompt || `Image #${img.id}`;
            return (
              <figure
                key={img.id}
                className="group/img relative overflow-hidden rounded-xl border border-border/80 bg-surface-recessed shadow-xs transition-colors hover:border-border"
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveIndex(index);
                    setLightboxIndex(index);
                  }}
                  aria-label={`Открыть изображение ${index + 1} из ${images.length} на весь экран: ${label}`}
                  className="block w-full cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <img
                    src={img.src}
                    alt={label}
                    loading="lazy"
                    decoding="async"
                    className="block aspect-square w-full bg-surface-recessed object-cover"
                  />
                </button>

                {renderActions(img)}

                <span className="pointer-events-none absolute bottom-1.5 left-1.5 rounded-md border border-white/15 bg-black/55 px-1.5 py-0.5 text-[10px] font-medium text-white/90 backdrop-blur-md opacity-0 transition-opacity duration-150 group-hover/img:opacity-100">
                  {index + 1} / {images.length}
                </span>
              </figure>
            );
          })}
        </div>
      )}

      <ImageLightbox
        isOpen={lightboxImage !== null}
        imageSrc={lightboxImage?.src ?? null}
        imageAlt={lightboxImage?.title || lightboxImage?.prompt || "Generated image"}
        title={
          lightboxImage
            ? lightboxImage.title || `Image #${lightboxImage.id}`
            : ""
        }
        hasMultipleImages={multiple}
        previousDisabled={lightboxIndex === null || lightboxIndex <= 0}
        nextDisabled={lightboxIndex === null || lightboxIndex >= images.length - 1}
        navigationStatus={
          multiple && lightboxIndex !== null
            ? `${lightboxIndex + 1} / ${images.length}`
            : undefined
        }
        onPrevious={() =>
          setLightboxIndex((i) => {
            const next = i !== null && i > 0 ? i - 1 : i;
            if (next !== null) setActiveIndex(next);
            return next;
          })
        }
        onNext={() =>
          setLightboxIndex((i) => {
            const next = i !== null && i < images.length - 1 ? i + 1 : i;
            if (next !== null) setActiveIndex(next);
            return next;
          })
        }
        onClose={() => setLightboxIndex(null)}
      />
    </div>
  );
}
