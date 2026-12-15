import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

const MAX_DATA_URL_LENGTH = 131_072;
const MAX_ICON_EDGE = 64;

export function ProjectIcon({
  iconUrl,
  open = false,
  className,
  imageClassName,
}: {
  iconUrl?: string | null;
  open?: boolean;
  className?: string;
  imageClassName?: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [iconUrl]);

  if (iconUrl && !failed) {
    return (
      <img
        src={iconUrl}
        alt=""
        aria-hidden
        onError={() => setFailed(true)}
        className={cn(
          "shrink-0 rounded-[2px] object-contain",
          imageClassName ?? className,
        )}
        style={{ imageRendering: "pixelated" }}
      />
    );
  }

  return (
    <Icon
      name={open ? "FolderOpen" : "Folder"}
      aria-hidden
      className={className}
    />
  );
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Could not read image file"));
    };
    reader.onerror = () => reject(reader.error ?? new Error("Could not read image file"));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Unsupported image format"));
    img.src = src;
  });
}

/**
 * Converts a chosen image file to a compact base64 data URL suitable for
 * persisting in sidebar state. Small PNG/GIF/WebP/SVG icons keep their exact
 * pixels; larger images are resized to fit within 64x64.
 */
export async function imageFileToDataUrl(file: File): Promise<string> {
  const rawUrl = await readFileAsDataUrl(file);
  const directSupported =
    /^data:image\/(?:png|jpeg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(
      rawUrl,
    );

  const img = await loadImage(rawUrl);
  const w = img.naturalWidth || MAX_ICON_EDGE;
  const h = img.naturalHeight || MAX_ICON_EDGE;

  if (
    directSupported &&
    rawUrl.length <= MAX_DATA_URL_LENGTH &&
    w <= MAX_ICON_EDGE &&
    h <= MAX_ICON_EDGE
  ) {
    return rawUrl;
  }

  const scale = Math.min(1, MAX_ICON_EDGE / Math.max(w, h));
  const outW = Math.max(1, Math.round(w * scale));
  const outH = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not prepare image canvas");
  ctx.drawImage(img, 0, 0, outW, outH);
  const pngUrl = canvas.toDataURL("image/png");
  if (pngUrl.length > MAX_DATA_URL_LENGTH) {
    throw new Error("Image is too large for a project icon");
  }
  return pngUrl;
}
