import { finishRenderMath, renderMath } from "obsidian";

export const SVG_NS = "http://www.w3.org/2000/svg";
export const CM = 72.27 / 2.54; // 28.452756 SVG units per TikZ cm

export interface Point2D {
  x: number;
  y: number;
}

const NAMED_COLORS: Record<string, [number, number, number]> = {
  black: [0, 0, 0],
  white: [255, 255, 255],
  red: [220, 38, 38],
  blue: [29, 78, 216],
  green: [22, 163, 74],
  teal: [13, 148, 136],
  orange: [234, 88, 12],
  purple: [147, 51, 234],
  violet: [124, 58, 237],
  cyan: [8, 145, 178],
  magenta: [219, 39, 119],
  yellow: [234, 179, 8],
  brown: [146, 64, 14],
  olive: [101, 163, 13],
  pink: [244, 114, 182],
  lime: [132, 204, 22],
  gray: [128, 128, 128],
  darkgray: [64, 64, 64],
  lightgray: [192, 192, 192],
};

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    "#" +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("")
  );
}

function hexToRgb(hex: string): [number, number, number] | null {
  const m = hex.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  const h = m[1];
  if (h.length === 3) {
    return [
      parseInt(h[0] + h[0], 16),
      parseInt(h[1] + h[1], 16),
      parseInt(h[2] + h[2], 16),
    ];
  }
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

/**
 * Parse TikZ / xcolor color expressions such as:
 *   "blue", "blue!70!black", "blue!15", "#ff0000"
 */
export function parseTikzColor(expr: string): string | null {
  const raw = expr.trim();
  if (!raw || raw === "none") return null;
  if (raw.startsWith("#") || raw.startsWith("rgb")) return raw;

  const parts = raw.split("!").map((s) => s.trim());
  const first = NAMED_COLORS[parts[0].toLowerCase()] ?? hexToRgb(parts[0]);
  if (!first) return null;

  let current: [number, number, number] = [...first];
  let i = 1;
  while (i < parts.length) {
    const pct = parseFloat(parts[i]);
    if (Number.isNaN(pct)) break;
    const t = Math.max(0, Math.min(100, pct)) / 100;
    const nextName = parts[i + 1];
    const target =
      nextName !== undefined
        ? NAMED_COLORS[nextName.toLowerCase()] ?? hexToRgb(nextName) ?? [255, 255, 255]
        : [255, 255, 255];
    current = [
      current[0] * t + target[0] * (1 - t),
      current[1] * t + target[1] * (1 - t),
      current[2] * t + target[2] * (1 - t),
    ];
    i += 2;
  }
  return rgbToHex(current[0], current[1], current[2]);
}

function parseLengthPt(val: string): number {
  const v = val.trim();
  const num = parseFloat(v);
  if (Number.isNaN(num)) return 0.8;
  if (v.endsWith("cm")) return num * CM;
  if (v.endsWith("mm")) return (num * CM) / 10;
  if (v.endsWith("px")) return num * 0.75;
  return num; // pt
}

function parseLengthCm(val: string): number {
  const v = val.trim();
  const num = parseFloat(v);
  if (Number.isNaN(num)) return 0;
  if (v.endsWith("mm")) return num / 10;
  if (v.endsWith("pt")) return num / CM;
  if (v.endsWith("px")) return (num * 0.75) / CM;
  return num; // default cm
}

interface ParsedStyle {
  draw?: string | null;
  fill?: string | null;
  text?: string | null;
  lineWidth: number;
  dashArray?: string;
  lineCap?: string;
  lineJoin?: string;
  opacity?: number;
  fillOpacity?: number;
  drawOpacity?: number;
  arrowStart: boolean;
  arrowEnd: boolean;
  pattern?: string;
  patternColor?: string;
  anchorPos?: string;
  scale: number;
  fontScale: number;
  decorate: boolean;
  decorationType?: "coil" | "zigzag" | "helix";
  decAmp: number;
  decAspect: number;
  decSegLen?: number;
  decCoils?: number;
  decPreLen?: number;
  decPostLen?: number;
  pos?: number;
}

function splitTopLevel(str: string, sep: string): string[] {
  const out: string[] = [];
  let depthBrace = 0;
  let depthBracket = 0;
  let depthParen = 0;
  let cur = "";
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === "{") depthBrace++;
    else if (ch === "}") depthBrace = Math.max(0, depthBrace - 1);
    else if (ch === "[") depthBracket++;
    else if (ch === "]") depthBracket = Math.max(0, depthBracket - 1);
    else if (ch === "(") depthParen++;
    else if (ch === ")") depthParen = Math.max(0, depthParen - 1);

    if (ch === sep && depthBrace === 0 && depthBracket === 0 && depthParen === 0) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim().length > 0) out.push(cur);
  return out;
}

function parseStyle(optStr: string | undefined, cmd: string): ParsedStyle {
  const style: ParsedStyle = {
    draw: cmd === "draw" || cmd === "filldraw" ? "#1f2430" : null,
    fill: cmd === "fill" || cmd === "filldraw" ? "#1f2430" : null,
    text: "#1f2430",
    lineWidth: 0.45, // Authentic TikZ default (thin = 0.4pt)
    arrowStart: false,
    arrowEnd: false,
    scale: 1,
    fontScale: 1,
    decorate: false,
    decAmp: 0.16,
    decAspect: 0.45,
  };
  if (!optStr) return style;

  const items = splitTopLevel(optStr, ",");
  for (const rawItem of items) {
    const item = rawItem.trim();
    if (!item) continue;

    if (item === "->") {
      style.arrowEnd = true;
      continue;
    }
    if (item === "<-") {
      style.arrowStart = true;
      continue;
    }
    if (item === "<->") {
      style.arrowStart = true;
      style.arrowEnd = true;
      continue;
    }

    // Line width presets (authentic TikZ/PGF widths)
    if (item === "ultra thin") { style.lineWidth = 0.15; continue; }
    if (item === "very thin") { style.lineWidth = 0.25; continue; }
    if (item === "thin") { style.lineWidth = 0.42; continue; }
    if (item === "semithick") { style.lineWidth = 0.6; continue; }
    if (item === "thick") { style.lineWidth = 0.85; continue; }
    if (item === "very thick") { style.lineWidth = 1.2; continue; }
    if (item === "ultra thick") { style.lineWidth = 1.65; continue; }

    // Dash presets (authentic TikZ crisp spacing)
    if (item === "dashed") { style.dashArray = "3.0,2.2"; continue; }
    if (item === "densely dashed") { style.dashArray = "2.2,1.2"; continue; }
    if (item === "loosely dashed") { style.dashArray = "3.0,4.5"; continue; }
    if (item === "dotted") { style.dashArray = "0.7,1.8"; style.lineCap = "round"; continue; }
    if (item === "densely dotted") { style.dashArray = "0.7,1.1"; style.lineCap = "round"; continue; }

    // Decoration flags (standard TikZ: decorate, decoration={coil, ...})
    if (item === "decorate") {
      style.decorate = true;
      continue;
    }
    if (item === "coil" || item === "spring") {
      style.decorate = true;
      style.decorationType = "coil";
      continue;
    }
    if (item === "zigzag") {
      style.decorate = true;
      style.decorationType = "zigzag";
      continue;
    }

    // Node positioning
    if (
      [
        "above",
        "below",
        "left",
        "right",
        "above left",
        "above right",
        "below left",
        "below right",
        "center",
      ].includes(item)
    ) {
      style.anchorPos = item;
      continue;
    }
    if (item === "midway") {
      style.pos = 0.5;
      continue;
    }

    const eqIdx = item.indexOf("=");
    if (eqIdx !== -1) {
      const k = item.slice(0, eqIdx).trim();
      const v = item.slice(eqIdx + 1).trim();
      if (k === "draw") {
        style.draw = v === "none" ? null : parseTikzColor(v) ?? style.draw;
      } else if (k === "fill") {
        style.fill = v === "none" ? null : parseTikzColor(v) ?? style.fill;
      } else if (k === "text") {
        style.text = parseTikzColor(v) ?? style.text;
      } else if (k === "line width") {
        style.lineWidth = parseLengthPt(v);
      } else if (k === "line cap") {
        style.lineCap = v;
      } else if (k === "line join") {
        style.lineJoin = v;
      } else if (k === "opacity") {
        style.opacity = parseFloat(v);
      } else if (k === "fill opacity") {
        style.fillOpacity = parseFloat(v);
      } else if (k === "draw opacity") {
        style.drawOpacity = parseFloat(v);
      } else if (k === "pattern") {
        style.pattern = v;
      } else if (k === "pattern color") {
        style.patternColor = parseTikzColor(v) ?? "#666666";
      } else if (k === "scale") {
        style.scale = parseFloat(v) || 1;
      } else if (k === "pos") {
        style.pos = parseFloat(v);
      } else if (k === "decoration") {
        style.decorate = true;
        const inner = v.startsWith("{") && v.endsWith("}") ? v.slice(1, -1) : v;
        for (const rawSub of splitTopLevel(inner, ",")) {
          const sub = rawSub.trim();
          if (!sub) continue;
          if (sub === "coil") { style.decorationType = "coil"; continue; }
          if (sub === "zigzag") { style.decorationType = "zigzag"; continue; }
          if (sub === "helix") { style.decorationType = "helix"; continue; }
          const sEq = sub.indexOf("=");
          if (sEq !== -1) {
            const sk = sub.slice(0, sEq).trim();
            const sv = sub.slice(sEq + 1).trim();
            if (sk === "amplitude") style.decAmp = parseLengthCm(sv);
            else if (sk === "aspect") style.decAspect = parseFloat(sv) || 0.45;
            else if (sk === "segment length") style.decSegLen = parseLengthCm(sv);
            else if (sk === "coils" || sk === "segments") style.decCoils = Math.max(2, Math.round(parseFloat(sv) || 8));
            else if (sk === "pre length") style.decPreLen = parseLengthCm(sv);
            else if (sk === "post length") style.decPostLen = parseLengthCm(sv);
          }
        }
      } else if (k === "coil amp" || k === "amplitude") {
        style.decorate = true;
        if (!style.decorationType) style.decorationType = "coil";
        style.decAmp = parseLengthCm(v);
      } else if (k === "coil seg" || k === "coils" || k === "segments") {
        style.decorate = true;
        if (!style.decorationType) style.decorationType = "coil";
        style.decCoils = Math.max(2, Math.round(parseFloat(v) || 9));
      } else if (k === "font") {
        if (v.includes("tiny")) style.fontScale = 0.7;
        else if (v.includes("footnotesize") || v.includes("scriptsize")) style.fontScale = 0.8;
        else if (v.includes("small")) style.fontScale = 0.9;
        else if (v.includes("large")) style.fontScale = 1.2;
        else if (v.includes("Large")) style.fontScale = 1.4;
      }
      continue;
    }

    // Bare color name (e.g. [blue!70!black])
    const c = parseTikzColor(item);
    if (c) {
      if (cmd === "draw" || cmd === "filldraw") style.draw = c;
      if (cmd === "fill") style.fill = c;
      if (cmd === "node") style.text = c;
    }
  }

  return style;
}

/**
 * Shared SVG <defs> manager for markers and hatch patterns
 */
export class SvgDefsManager {
  private defs: SVGDefsElement;
  private created = new Set<string>();

  constructor(defs: SVGDefsElement) {
    this.defs = defs;
  }

  ensureArrowMarker(color: string): string {
    const safe = color.replace(/[^a-zA-Z0-9]/g, "");
    const id = `tikz-arr-${safe}`;
    if (this.created.has(id)) return id;
    this.created.add(id);

    const marker = document.createElementNS(SVG_NS, "marker");
    marker.setAttribute("id", id);
    marker.setAttribute("viewBox", "0 0 10 10");
    marker.setAttribute("refX", "8.6");
    marker.setAttribute("refY", "5");
    marker.setAttribute("markerWidth", "5.2");
    marker.setAttribute("markerHeight", "5.2");
    marker.setAttribute("orient", "auto-start-reverse");

    // Crisp TikZ Stealth arrowhead
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", "M 0 2.0 L 9.4 5 L 0 8.0 L 2.4 5 Z");
    path.setAttribute("fill", color);
    marker.appendChild(path);
    this.defs.appendChild(marker);
    return id;
  }

  ensureHatchPattern(patternName: string, color: string): string {
    const safeName = patternName.replace(/[^a-zA-Z0-9]/g, "");
    const safeColor = color.replace(/[^a-zA-Z0-9]/g, "");
    const id = `tikz-pat-${safeName}-${safeColor}`;
    if (this.created.has(id)) return id;
    this.created.add(id);

    const pat = document.createElementNS(SVG_NS, "pattern");
    pat.setAttribute("id", id);
    pat.setAttribute("patternUnits", "userSpaceOnUse");
    pat.setAttribute("width", "3.2");
    pat.setAttribute("height", "3.2");

    const addLine = (d: string) => {
      const p = document.createElementNS(SVG_NS, "path");
      p.setAttribute("d", d);
      p.setAttribute("stroke", color);
      p.setAttribute("stroke-width", "0.35");
      p.setAttribute("fill", "none");
      pat.appendChild(p);
    };

    if (patternName.includes("north west")) {
      addLine("M 0 3.2 L 3.2 0");
    } else if (patternName.includes("horizontal")) {
      addLine("M 0 1.6 L 3.2 1.6");
    } else if (patternName.includes("vertical")) {
      addLine("M 1.6 0 L 1.6 3.2");
    } else if (patternName.includes("crosshatch")) {
      addLine("M 0 0 L 3.2 3.2");
      addLine("M 0 3.2 L 3.2 0");
    } else {
      addLine("M 0 0 L 3.2 3.2");
    }

    this.defs.appendChild(pat);
    return id;
  }
}

/**
 * Global MathJax cache (supports both SVG and Obsidian's default CHTML output)
 */
const mathSvgCache = new Map<string, { svg: SVGSVGElement; widthPx: number; heightPx: number }>();
const mathHtmlCache = new Map<string, HTMLElement>();

function getMathHtml(tex: string): HTMLElement | null {
  const cached = mathHtmlCache.get(tex);
  if (cached) {
    return cached.cloneNode(true) as HTMLElement;
  }
  try {
    const el = renderMath(tex, false);
    void finishRenderMath();
    if (el && (el.childNodes.length > 0 || el.textContent)) {
      mathHtmlCache.set(tex, el.cloneNode(true) as HTMLElement);
      return el;
    }
    return null;
  } catch {
    return null;
  }
}

function getMathSvg(tex: string): { svg: SVGSVGElement; widthPx: number; heightPx: number } | null {
  const cached = mathSvgCache.get(tex);
  if (cached) {
    return {
      svg: cached.svg.cloneNode(true) as SVGSVGElement,
      widthPx: cached.widthPx,
      heightPx: cached.heightPx,
    };
  }
  try {
    let mjxSvg: SVGSVGElement | null = null;
    const mjx = (window as unknown as { MathJax?: { tex2svg?: (t: string, opts?: Record<string, unknown>) => HTMLElement } }).MathJax;
    if (mjx && typeof mjx.tex2svg === "function") {
      const container = mjx.tex2svg(tex, { display: false });
      mjxSvg = container.querySelector("svg");
    }
    if (!mjxSvg) {
      const el = renderMath(tex, false);
      mjxSvg = el.querySelector("svg");
      void finishRenderMath();
    }
    if (!mjxSvg) return null;

    // Parse MathJax ex dimensions into crisp TikZ-like pt scale
    const exToPt = 4.2;
    const wAttr = mjxSvg.getAttribute("width") || "2ex";
    const hAttr = mjxSvg.getAttribute("height") || "2ex";
    const wEx = parseFloat(wAttr) || 2;
    const hEx = parseFloat(hAttr) || 2;
    const widthPx = wEx * exToPt;
    const heightPx = hEx * exToPt;

    const clean = mjxSvg.cloneNode(true) as SVGSVGElement;
    clean.removeAttribute("style");
    clean.setAttribute("width", widthPx.toFixed(2));
    clean.setAttribute("height", heightPx.toFixed(2));
    clean.setAttribute("overflow", "visible");

    mathSvgCache.set(tex, { svg: clean, widthPx, heightPx });
    return {
      svg: clean.cloneNode(true) as SVGSVGElement,
      widthPx,
      heightPx,
    };
  } catch {
    return null;
  }
}

function buildDecoratedPath(p1: Point2D, p2: Point2D, style: ParsedStyle): string {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return `L ${(p2.x * CM).toFixed(2)} ${(p2.y * CM).toFixed(2)}`;

  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;

  const preLen = style.decPreLen ?? Math.min(0.22, len * 0.12);
  const postLen = style.decPostLen ?? Math.min(0.22, len * 0.12);
  const bodyLen = Math.max(0.01, len - preLen - postLen);
  const amp = style.decAmp;
  const segLen = style.decSegLen ?? 0.24;
  const coils = style.decCoils ?? Math.max(2, Math.round(bodyLen / Math.max(0.05, segLen)));

  const pts: string[] = [];
  const emit = (x: number, y: number) => {
    pts.push(`L ${(x * CM).toFixed(2)} ${(y * CM).toFixed(2)}`);
  };

  // Lead-in straight segment
  emit(p1.x + ux * preLen, p1.y + uy * preLen);

  if (style.decorationType === "helix") {
    // Helical coil (smooth trochoid loops)
    const aspect = style.decAspect;
    const samplesPerCoil = 18;
    const totalSamples = coils * samplesPerCoil;
    for (let i = 1; i <= totalSamples; i++) {
      const t = i / totalSamples;
      const phi = t * coils * Math.PI * 2;
      const along = preLen + t * bodyLen - aspect * amp * (1 - Math.cos(phi));
      const side = amp * Math.sin(phi);
      emit(p1.x + ux * along + nx * side, p1.y + uy * along + ny * side);
    }
  } else {
    // Crisp physics-textbook zigzag spring:
    // Half-pitch at both ends so every diagonal segment has identical slope.
    const steps = coils * 2;
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps;
      const along = preLen + t * bodyLen;
      const side = i % 2 === 0 ? amp : -amp;
      emit(p1.x + ux * along + nx * side, p1.y + uy * along + ny * side);
    }
  }

  // Lead-out straight segment
  emit(p2.x - ux * postLen, p2.y - uy * postLen);
  emit(p2.x, p2.y);
  return pts.join(" ");
}

function parseCoordToken(
  token: string,
  coords: Map<string, Point2D>,
  cur: Point2D,
  relative: boolean
): Point2D | null {
  const inner = token.trim();
  if (!inner) return null;

  // Polar: (angle:radius)
  const colonIdx = inner.indexOf(":");
  if (colonIdx !== -1) {
    const deg = parseFloat(inner.slice(0, colonIdx));
    const r = parseLengthCm(inner.slice(colonIdx + 1));
    if (!Number.isNaN(deg) && !Number.isNaN(r)) {
      const rad = (deg * Math.PI) / 180;
      const dx = r * Math.cos(rad);
      const dy = r * Math.sin(rad);
      return relative ? { x: cur.x + dx, y: cur.y + dy } : { x: dx, y: dy };
    }
  }

  // Cartesian: (x, y)
  const commaIdx = inner.indexOf(",");
  if (commaIdx !== -1) {
    const x = parseLengthCm(inner.slice(0, commaIdx));
    const y = parseLengthCm(inner.slice(commaIdx + 1));
    if (!Number.isNaN(x) && !Number.isNaN(y)) {
      return relative ? { x: cur.x + x, y: cur.y + y } : { x, y };
    }
  }

  // Named coordinate: (A)
  const named = coords.get(inner);
  if (named) return { ...named };
  return null;
}

function createNodeElement(
  pos: Point2D,
  content: string,
  style: ParsedStyle
): SVGGElement {
  const g = document.createElementNS(SVG_NS, "g");
  const color = style.text || "#1f2430";
  const sc = style.scale * style.fontScale;

  // Anchor offset in pt (in Y-up coords) so labels never touch lines/arrowheads
  let dx = 0;
  let dy = 0;
  const pad = 6.5;
  const ap = style.anchorPos || "center";
  if (ap.includes("above")) dy += pad;
  if (ap.includes("below")) dy -= pad;
  if (ap.includes("right")) dx += pad;
  if (ap.includes("left")) dx -= pad;

  const tx = pos.x * CM + dx;
  const ty = pos.y * CM + dy;

  // Un-flip Y so text/math renders upright inside Y-up world
  g.setAttribute("transform", `translate(${tx.toFixed(2)},${ty.toFixed(2)}) scale(${sc},-${sc})`);

  const trimmed = content.trim();
  const mathMatch = trimmed.match(/^\$(.+)\$$/);
  if (mathMatch) {
    const tex = mathMatch[1];
    // 1. Try SVG output if MathJax is configured for SVG
    const m = getMathSvg(tex);
    if (m) {
      let ox = -m.widthPx / 2;
      let oy = -m.heightPx / 2;
      if (ap.includes("right")) ox = 0;
      else if (ap.includes("left")) ox = -m.widthPx;
      if (ap.includes("above")) oy = -m.heightPx;
      else if (ap.includes("below")) oy = 0;

      m.svg.setAttribute("x", ox.toFixed(2));
      m.svg.setAttribute("y", oy.toFixed(2));
      m.svg.setAttribute("color", color);
      m.svg.style.color = color;
      g.appendChild(m.svg);
      return g;
    }

    // 2. Obsidian default: MathJax CHTML rendered inside <foreignObject>
    const htmlEl = getMathHtml(tex);
    if (htmlEl) {
      const fo = document.createElementNS(SVG_NS, "foreignObject");
      fo.setAttribute("x", "0");
      fo.setAttribute("y", "0");
      // Wide virtual box prevents MathJax from line-breaking at '=' or '+'
      fo.setAttribute("width", "400");
      fo.setAttribute("height", "80");
      fo.setAttribute("overflow", "visible");

      const wrap = document.createElementNS("http://www.w3.org/1999/xhtml", "div") as HTMLDivElement;
      const txPct = ap.includes("right") ? "0%" : ap.includes("left") ? "-100%" : "-50%";
      const tyPct = ap.includes("above") ? "-100%" : ap.includes("below") ? "0%" : "-50%";
      wrap.style.display = "inline-flex";
      wrap.style.alignItems = "center";
      wrap.style.width = "max-content";
      wrap.style.whiteSpace = "nowrap";
      wrap.style.fontSize = "8.2px";
      wrap.style.lineHeight = "1";
      wrap.style.color = color;
      wrap.style.pointerEvents = "none";
      wrap.style.transform = `translate(${txPct}, ${tyPct})`;
      htmlEl.style.margin = "0";
      htmlEl.style.padding = "0";
      wrap.appendChild(htmlEl);
      fo.appendChild(wrap);
      g.appendChild(fo);
      return g;
    }
  }

  // Plain text fallback
  const text = document.createElementNS(SVG_NS, "text");
  text.textContent = trimmed.replace(/^\$|\$$/g, "");
  text.setAttribute("fill", color);
  text.setAttribute("font-size", "8.2");
  text.setAttribute("font-family", "KaTeX_Main, 'Times New Roman', serif");
  text.setAttribute(
    "text-anchor",
    ap.includes("right") ? "start" : ap.includes("left") ? "end" : "middle"
  );
  text.setAttribute(
    "dominant-baseline",
    ap.includes("above") ? "auto" : ap.includes("below") ? "hanging" : "central"
  );
  g.appendChild(text);
  return g;
}

/**
 * Strip % comments and split into TikZ statements ending with ';'
 */
function splitStatements(src: string): string[] {
  const noComments = src
    .split(/\r?\n/)
    .map((line) => {
      const idx = line.indexOf("%");
      return idx === -1 ? line : line.slice(0, idx);
    })
    .join("\n");

  const stmts: string[] = [];
  let depthBrace = 0;
  let depthBracket = 0;
  let cur = "";
  for (let i = 0; i < noComments.length; i++) {
    const ch = noComments[i];
    if (ch === "{") depthBrace++;
    else if (ch === "}") depthBrace = Math.max(0, depthBrace - 1);
    else if (ch === "[") depthBracket++;
    else if (ch === "]") depthBracket = Math.max(0, depthBracket - 1);

    if (ch === ";" && depthBrace === 0 && depthBracket === 0) {
      if (cur.trim()) stmts.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) stmts.push(cur.trim());
  return stmts;
}

/**
 * Render a TikZ-like snippet into an SVG <g> element.
 */
export function renderTikzIntoGroup(
  code: string,
  targetGroup: SVGGElement,
  defsManager: SvgDefsManager,
  sharedCoords?: Map<string, Point2D>
): void {
  while (targetGroup.firstChild) targetGroup.removeChild(targetGroup.firstChild);

  const coords = sharedCoords ?? new Map<string, Point2D>();
  const statements = splitStatements(code);

  for (const stmt of statements) {
    const cmdMatch = stmt.match(/^\\(draw|filldraw|fill|path|node|coordinate)\b\s*([\s\S]*)$/);
    if (!cmdMatch) continue;
    const cmd = cmdMatch[1];
    let rest = cmdMatch[2].trim();

    // Optional [options]
    let optStr: string | undefined;
    if (rest.startsWith("[")) {
      let depth = 0;
      let endIdx = -1;
      for (let i = 0; i < rest.length; i++) {
        if (rest[i] === "[") depth++;
        else if (rest[i] === "]") {
          depth--;
          if (depth === 0) {
            endIdx = i;
            break;
          }
        }
      }
      if (endIdx !== -1) {
        optStr = rest.slice(1, endIdx);
        rest = rest.slice(endIdx + 1).trim();
      }
    }

    // \coordinate (A) at (x,y);
    if (cmd === "coordinate") {
      const m = rest.match(/^\(([^)]+)\)\s+at\s+\(([^)]+)\)/);
      if (m) {
        const pt = parseCoordToken(m[2], coords, { x: 0, y: 0 }, false);
        if (pt) coords.set(m[1].trim(), pt);
      }
      continue;
    }

    // \node[opts] (name)? at (x,y) {content};
    if (cmd === "node") {
      const style = parseStyle(optStr, "node");
      const m = rest.match(/^(?:\(([^)]+)\)\s*)?(?:at\s*\(([^)]+)\)\s*)?\{([\s\S]*)\}$/);
      if (m) {
        const name = m[1]?.trim();
        const pt = m[2]
          ? parseCoordToken(m[2], coords, { x: 0, y: 0 }, false) ?? { x: 0, y: 0 }
          : { x: 0, y: 0 };
        if (name) coords.set(name, pt);
        targetGroup.appendChild(createNodeElement(pt, m[3], style));
      }
      continue;
    }

    // Path commands: \draw, \fill, \filldraw, \path
    const style = parseStyle(optStr, cmd);
    const dParts: string[] = [];
    const inlineNodes: SVGGElement[] = [];

    let cur: Point2D = { x: 0, y: 0 };
    let prev: Point2D = { x: 0, y: 0 };
    let hasStart = false;
    let i = 0;

    const skipWs = () => {
      while (i < rest.length && /\s/.test(rest[i])) i++;
    };
    const readParen = (): string | null => {
      skipWs();
      if (rest[i] !== "(") return null;
      let depth = 0;
      const start = i + 1;
      for (; i < rest.length; i++) {
        if (rest[i] === "(") depth++;
        else if (rest[i] === ")") {
          depth--;
          if (depth === 0) {
            const inner = rest.slice(start, i);
            i++;
            return inner;
          }
        }
      }
      return null;
    };
    const readBracket = (): string | null => {
      skipWs();
      if (rest[i] !== "[") return null;
      let depth = 0;
      const start = i + 1;
      for (; i < rest.length; i++) {
        if (rest[i] === "[") depth++;
        else if (rest[i] === "]") {
          depth--;
          if (depth === 0) {
            const inner = rest.slice(start, i);
            i++;
            return inner;
          }
        }
      }
      return null;
    };
    const readBrace = (): string | null => {
      skipWs();
      if (rest[i] !== "{") return null;
      let depth = 0;
      const start = i + 1;
      for (; i < rest.length; i++) {
        if (rest[i] === "{") depth++;
        else if (rest[i] === "}") {
          depth--;
          if (depth === 0) {
            const inner = rest.slice(start, i);
            i++;
            return inner;
          }
        }
      }
      return null;
    };
    const readCoord = (): { pt: Point2D; updateCur: boolean } | null => {
      skipWs();
      let rel = false;
      let updateCur = true;
      if (rest.slice(i, i + 2) === "++") {
        rel = true;
        i += 2;
      } else if (rest[i] === "+") {
        rel = true;
        updateCur = false;
        i += 1;
      }
      const tok = readParen();
      if (tok === null) return null;
      const pt = parseCoordToken(tok, coords, cur, rel);
      if (!pt) return null;
      return { pt, updateCur };
    };

    while (i < rest.length) {
      skipWs();
      if (i >= rest.length) break;

      // '--' line segment
      if (rest.slice(i, i + 2) === "--") {
        i += 2;
        skipWs();
        if (rest.slice(i, i + 5) === "cycle") {
          i += 5;
          dParts.push("Z");
          continue;
        }
        const next = readCoord();
        if (next) {
          prev = { ...cur };
          if (style.decorate && style.decorationType) {
            dParts.push(buildDecoratedPath(cur, next.pt, style));
          } else {
            dParts.push(`L ${(next.pt.x * CM).toFixed(2)} ${(next.pt.y * CM).toFixed(2)}`);
          }
          if (next.updateCur) cur = next.pt;
        }
        continue;
      }

      // '.. controls ... .. (end)' bezier curve
      if (rest.slice(i, i + 2) === "..") {
        i += 2;
        skipWs();
        if (rest.slice(i, i + 8) === "controls") {
          i += 8;
          const c1 = readCoord();
          skipWs();
          let c2 = c1;
          if (rest.slice(i, i + 3) === "and") {
            i += 3;
            c2 = readCoord() ?? c1;
          }
          skipWs();
          if (rest.slice(i, i + 2) === "..") i += 2;
          const end = readCoord();
          if (c1 && c2 && end) {
            prev = { ...cur };
            dParts.push(
              `C ${(c1.pt.x * CM).toFixed(2)} ${(c1.pt.y * CM).toFixed(2)} ${(c2.pt.x * CM).toFixed(2)} ${(c2.pt.y * CM).toFixed(2)} ${(end.pt.x * CM).toFixed(2)} ${(end.pt.y * CM).toFixed(2)}`
            );
            if (end.updateCur) cur = end.pt;
          }
        }
        continue;
      }

      // Keywords
      if (rest.slice(i).startsWith("rectangle")) {
        i += 9;
        const p2 = readCoord();
        if (p2) {
          const x1 = (cur.x * CM).toFixed(2);
          const y1 = (cur.y * CM).toFixed(2);
          const x2 = (p2.pt.x * CM).toFixed(2);
          const y2 = (p2.pt.y * CM).toFixed(2);
          dParts.push(`M ${x1} ${y1} L ${x2} ${y1} L ${x2} ${y2} L ${x1} ${y2} Z`);
          if (p2.updateCur) cur = p2.pt;
        }
        continue;
      }

      if (rest.slice(i).startsWith("circle")) {
        i += 6;
        skipWs();
        let rCm = 0.1;
        if (rest[i] === "(") {
          const tok = readParen();
          if (tok) rCm = parseLengthCm(tok);
        } else if (rest[i] === "[") {
          const br = readBracket();
          const rm = br?.match(/radius\s*=\s*([^,\]]+)/);
          if (rm) rCm = parseLengthCm(rm[1]);
        }
        const cx = cur.x * CM;
        const cy = cur.y * CM;
        const r = rCm * CM;
        dParts.push(
          `M ${(cx + r).toFixed(2)} ${cy.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(cx - r).toFixed(2)} ${cy.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(cx + r).toFixed(2)} ${cy.toFixed(2)} Z`
        );
        continue;
      }

      if (rest.slice(i).startsWith("ellipse")) {
        i += 7;
        skipWs();
        const tok = readParen();
        if (tok) {
          const parts = tok.split(/\band\b/);
          const rx = parseLengthCm(parts[0]) * CM;
          const ry = parseLengthCm(parts[1] ?? parts[0]) * CM;
          const cx = cur.x * CM;
          const cy = cur.y * CM;
          dParts.push(
            `M ${(cx + rx).toFixed(2)} ${cy.toFixed(2)} A ${rx.toFixed(2)} ${ry.toFixed(2)} 0 1 0 ${(cx - rx).toFixed(2)} ${cy.toFixed(2)} A ${rx.toFixed(2)} ${ry.toFixed(2)} 0 1 0 ${(cx + rx).toFixed(2)} ${cy.toFixed(2)} Z`
          );
        }
        continue;
      }

      if (rest.slice(i).startsWith("arc")) {
        i += 3;
        skipWs();
        let startDeg = 0;
        let endDeg = 90;
        let rCm = 1;
        if (rest[i] === "(") {
          const tok = readParen();
          if (tok) {
            const ps = tok.split(":");
            startDeg = parseFloat(ps[0]) || 0;
            endDeg = parseFloat(ps[1]) || 0;
            rCm = parseLengthCm(ps[2] || "1");
          }
        } else if (rest[i] === "[") {
          const br = readBracket();
          if (br) {
            const sm = br.match(/start angle\s*=\s*([^,\]]+)/);
            const em = br.match(/end angle\s*=\s*([^,\]]+)/);
            const rm = br.match(/radius\s*=\s*([^,\]]+)/);
            if (sm) startDeg = parseFloat(sm[1]) || 0;
            if (em) endDeg = parseFloat(em[1]) || 0;
            if (rm) rCm = parseLengthCm(rm[1]);
          }
        }
        const sRad = (startDeg * Math.PI) / 180;
        const eRad = (endDeg * Math.PI) / 180;
        const cx = cur.x - rCm * Math.cos(sRad);
        const cy = cur.y - rCm * Math.sin(sRad);
        const endPt = { x: cx + rCm * Math.cos(eRad), y: cy + rCm * Math.sin(eRad) };
        const delta = eRad - sRad;
        const largeArc = Math.abs(delta) > Math.PI ? 1 : 0;
        const sweep = delta >= 0 ? 1 : 0;
        const r = rCm * CM;
        dParts.push(
          `A ${r.toFixed(2)} ${r.toFixed(2)} 0 ${largeArc} ${sweep} ${(endPt.x * CM).toFixed(2)} ${(endPt.y * CM).toFixed(2)}`
        );
        prev = { ...cur };
        cur = endPt;
        continue;
      }

      if (rest.slice(i).startsWith("cycle")) {
        i += 5;
        dParts.push("Z");
        continue;
      }

      if (rest.slice(i).startsWith("node")) {
        i += 4;
        const nOpt = readBracket() ?? undefined;
        const nStyle = parseStyle(nOpt, "node");
        if (!nOpt?.includes("text=") && style.draw && nStyle.text === "#1f2430") {
          nStyle.text = style.draw;
        }
        const content = readBrace();
        if (content !== null) {
          const p = nStyle.pos ?? 1;
          const nPos =
            p === 1
              ? cur
              : {
                  x: prev.x + (cur.x - prev.x) * p,
                  y: prev.y + (cur.y - prev.y) * p,
                };
          inlineNodes.push(createNodeElement(nPos, content, nStyle));
        }
        continue;
      }

      // Move-to coordinate
      if (rest[i] === "(" || rest[i] === "+") {
        const ptInfo = readCoord();
        if (ptInfo) {
          prev = hasStart ? { ...cur } : { ...ptInfo.pt };
          if (ptInfo.updateCur) cur = ptInfo.pt;
          hasStart = true;
          dParts.push(`M ${(ptInfo.pt.x * CM).toFixed(2)} ${(ptInfo.pt.y * CM).toFixed(2)}`);
          continue;
        }
      }

      // Skip unknown char to avoid infinite loop
      i++;
    }

    if (dParts.length > 0 && cmd !== "path") {
      const pathEl = document.createElementNS(SVG_NS, "path");
      pathEl.setAttribute("d", dParts.join(" "));

      // Fill
      if (style.pattern) {
        const patId = defsManager.ensureHatchPattern(
          style.pattern,
          style.patternColor || "#666666"
        );
        pathEl.setAttribute("fill", `url(#${patId})`);
      } else {
        pathEl.setAttribute("fill", style.fill ?? "none");
      }

      // Stroke
      if (style.draw) {
        pathEl.setAttribute("stroke", style.draw);
        pathEl.setAttribute("stroke-width", style.lineWidth.toFixed(2));
        if (style.dashArray) pathEl.setAttribute("stroke-dasharray", style.dashArray);
        const cap = style.lineCap ?? (style.decorate ? "round" : undefined);
        const join = style.lineJoin ?? (style.decorate ? "round" : undefined);
        if (cap) pathEl.setAttribute("stroke-linecap", cap);
        if (join) pathEl.setAttribute("stroke-linejoin", join);
        if (style.arrowEnd) {
          const id = defsManager.ensureArrowMarker(style.draw);
          pathEl.setAttribute("marker-end", `url(#${id})`);
        }
        if (style.arrowStart) {
          const id = defsManager.ensureArrowMarker(style.draw);
          pathEl.setAttribute("marker-start", `url(#${id})`);
        }
      } else {
        pathEl.setAttribute("stroke", "none");
      }

      if (style.opacity !== undefined) pathEl.setAttribute("opacity", String(style.opacity));
      if (style.fillOpacity !== undefined)
        pathEl.setAttribute("fill-opacity", String(style.fillOpacity));
      if (style.drawOpacity !== undefined)
        pathEl.setAttribute("stroke-opacity", String(style.drawOpacity));

      targetGroup.appendChild(pathEl);
    }

    for (const n of inlineNodes) {
      targetGroup.appendChild(n);
    }
  }
}
