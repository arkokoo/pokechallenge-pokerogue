/**
 * Renders PokéRogue texture atlas sprites (Pokémon & Trainers) cleanly onto a pixel-art <canvas>.
 * Properly handles ALL PokéRogue atlas JSON formats:
 *   1. TexturePacker MultiAtlas: { textures: [{ frames: [...] }] }
 *   2. Aseprite JSON Array:      { frames: [...] } (e.g. #700 Sylveon/Nymphali!)
 *   3. Aseprite JSON Hash:       { frames: { "0001.png": { ... } } }
 */

interface AtlasFrameInfo {
  filename: string;
  frame: { x: number; y: number; w: number; h: number };
  spriteSourceSize?: { x: number; y: number; w: number; h: number };
  sourceSize?: { w: number; h: number };
}

interface ParsedAtlas {
  img: HTMLImageElement;
  frames: AtlasFrameInfo[];
}

const atlasCache = new Map<string, Promise<ParsedAtlas>>();

function extractFrames(data: any): AtlasFrameInfo[] {
  let rawList: any[] = [];
  if (Array.isArray(data?.textures?.[0]?.frames)) {
    rawList = data.textures[0].frames;
  } else if (Array.isArray(data?.frames)) {
    rawList = data.frames;
  } else if (data?.frames && typeof data.frames === "object") {
    rawList = Object.entries(data.frames).map(([filename, val]) => ({
      filename,
      ...(val as Record<string, unknown>),
    }));
  }

  return rawList
    .filter((f) => f && f.frame && typeof f.frame.w === "number" && typeof f.frame.h === "number")
    .map((f) => ({
      filename: String(f.filename ?? ""),
      frame: f.frame,
      spriteSourceSize: f.spriteSourceSize,
      sourceSize: f.sourceSize,
    }))
    .sort((a, b) => a.filename.localeCompare(b.filename));
}

function loadAtlas(pngUrl: string, jsonUrl: string): Promise<ParsedAtlas> {
  const key = `${pngUrl}|${jsonUrl}`;
  const cached = atlasCache.get(key);
  if (cached) return cached;

  const normalizedPng = pngUrl.startsWith("/") ? `.${pngUrl}` : pngUrl;
  const normalizedJson = jsonUrl.startsWith("/") ? `.${jsonUrl}` : jsonUrl;

  const promise = (async () => {
    const [jsonRes, img] = await Promise.all([
      fetch(normalizedJson).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.src = normalizedPng;
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error(`Failed to load ${normalizedPng}`));
      }),
    ]);

    let frames = jsonRes ? extractFrames(jsonRes) : [];
    if (frames.length === 0) {
      frames = [
        {
          filename: "0001.png",
          frame: { x: 0, y: 0, w: img.width, h: img.height },
          sourceSize: { w: img.width, h: img.height },
        },
      ];
    }
    return { img, frames };
  })();

  atlasCache.set(key, promise);
  return promise;
}

/**
 * Renders a crisp PokéRogue sprite onto a canvas. When animate=true and the atlas has multiple frames,
 * plays the authentic PokéRogue idle animation smoothly (auto-stopping when removed from DOM).
 */
export function createAtlasPreviewCanvas(
  pngUrl: string,
  jsonUrl: string,
  maxSize = 96,
  animate = true
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = maxSize;
  canvas.height = maxSize;
  canvas.className = "bd-sprite-canvas";

  void loadAtlas(pngUrl, jsonUrl)
    .then(({ img, frames }) => {
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const drawFrame = (f: AtlasFrameInfo) => {
        const srcW = f.sourceSize?.w ?? f.frame.w;
        const srcH = f.sourceSize?.h ?? f.frame.h;
        const offX = f.spriteSourceSize?.x ?? 0;
        const offY = f.spriteSourceSize?.y ?? 0;

        const scale = Math.min(maxSize / srcW, maxSize / srcH);
        const crispScale = scale >= 1 ? Math.max(1, Math.floor(scale * 2) / 2) : scale;

        const fullW = Math.round(srcW * crispScale);
        const fullH = Math.round(srcH * crispScale);
        const baseX = Math.round((maxSize - fullW) / 2);
        const baseY = Math.round((maxSize - fullH) / 2);

        const dx = baseX + Math.round(offX * crispScale);
        const dy = baseY + Math.round(offY * crispScale);
        const dw = Math.round(f.frame.w * crispScale);
        const dh = Math.round(f.frame.h * crispScale);

        ctx.imageSmoothingEnabled = false;
        ctx.clearRect(0, 0, maxSize, maxSize);
        ctx.drawImage(img, f.frame.x, f.frame.y, f.frame.w, f.frame.h, dx, dy, dw, dh);
      };

      let frameIdx = 0;
      drawFrame(frames[0]);

      if (animate && frames.length > 1) {
        const timer = window.setInterval(() => {
          if (!canvas.isConnected) {
            window.clearInterval(timer);
            return;
          }
          frameIdx = (frameIdx + 1) % frames.length;
          drawFrame(frames[frameIdx]);
        }, 95);
      }
    })
    .catch(() => {
      // ignore failed sprite
    });

  return canvas;
}
