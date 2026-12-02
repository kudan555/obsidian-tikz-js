import { applyPalette, GIFEncoder, quantize } from "gifenc";
import { CM, SVG_NS } from "./tikzParser";

function collectMathJaxCss(): string {
  const styles: string[] = [];
  document.querySelectorAll("style").forEach((s) => {
    const id = s.id || "";
    const txt = s.textContent || "";
    if (id.includes("MJX") || txt.includes("mjx-container")) {
      styles.push(txt);
    }
  });
  return styles.join("\n");
}

function serializeSvgForCanvas(
  svg: SVGSVGElement,
  viewBounds: [number, number, number, number],
  pxWidth: number,
  pxHeight: number,
  mathCss: string
): string {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("xmlns", SVG_NS);
  clone.setAttribute("xmlns:xlink", "http://www.w3.org/1999/xlink");
  clone.setAttribute("width", String(pxWidth));
  clone.setAttribute("height", String(pxHeight));

  const [minX, minY, maxX, maxY] = viewBounds;
  const vw = ((maxX - minX) * CM).toFixed(2);
  const vh = ((maxY - minY) * CM).toFixed(2);

  // White background
  const bg = document.createElementNS(SVG_NS, "rect");
  bg.setAttribute("x", (minX * CM).toFixed(2));
  bg.setAttribute("y", (-maxY * CM).toFixed(2));
  bg.setAttribute("width", vw);
  bg.setAttribute("height", vh);
  bg.setAttribute("fill", "#ffffff");
  clone.insertBefore(bg, clone.firstChild);

  if (mathCss) {
    const styleEl = document.createElementNS(SVG_NS, "style");
    styleEl.textContent = mathCss;
    clone.insertBefore(styleEl, clone.firstChild);
  }

  return new XMLSerializer().serializeToString(clone);
}

function svgToImage(svgStr: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svgStr);
  });
}

export interface GifExportOptions {
  fps?: number;
  durationSec?: number;
  width?: number;
  onProgress?: (pct: number) => void;
}

export async function renderAnimationToGif(
  svg: SVGSVGElement,
  viewBounds: [number, number, number, number],
  stepFrame: (dt: number) => void,
  opts: GifExportOptions = {}
): Promise<Uint8Array> {
  const fps = opts.fps ?? 20;
  const durationSec = opts.durationSec ?? 3.0;
  const totalFrames = Math.max(1, Math.round(fps * durationSec));
  const dt = 1 / fps;
  const delayMs = Math.round(1000 / fps);

  const [minX, minY, maxX, maxY] = viewBounds;
  const aspect = Math.max(0.2, (maxY - minY) / Math.max(0.1, maxX - minX));
  const width = opts.width ?? 640;
  const height = Math.max(64, Math.round(width * aspect));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Failed to initialize 2D canvas context");

  const mathCss = collectMathJaxCss();
  const gif = GIFEncoder();

  for (let i = 0; i < totalFrames; i++) {
    stepFrame(i === 0 ? 0 : dt);
    const svgStr = serializeSvgForCanvas(svg, viewBounds, width, height, mathCss);
    const img = await svgToImage(svgStr);

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const { data } = ctx.getImageData(0, 0, width, height);
    const palette = quantize(data, 128);
    const index = applyPalette(data, palette);
    gif.writeFrame(index, width, height, {
      palette,
      delay: delayMs,
      repeat: 0,
    });

    if (opts.onProgress) {
      opts.onProgress(Math.round(((i + 1) / totalFrames) * 100));
    }
    // Yield to UI thread so progress button stays responsive
    if (i % 4 === 0) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  gif.finish();
  return gif.bytes();
}
