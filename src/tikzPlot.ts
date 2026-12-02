import { CM, parseTikzColor, renderTikzIntoGroup, SVG_NS, SvgDefsManager } from "./tikzParser";

export interface PlotOptions {
  at?: [number, number];
  size?: [number, number];
  xRange?: [number, number];
  yRange?: [number, number];
  xlabel?: string;
  ylabel?: string;
  grid?: boolean;
  scroll?: boolean;
  maxPoints?: number;
  xTicks?: number;
  yTicks?: number;
}

export interface SeriesOptions {
  color?: string;
  lineWidth?: number;
  dashed?: boolean;
  dot?: boolean;
}

interface SeriesState {
  pathEl: SVGPathElement;
  dotEl: SVGCircleElement | null;
  points: Array<{ x: number; y: number }>;
  color: string;
}

export class TikzPlot {
  readonly el: SVGGElement;
  private defsManager: SvgDefsManager;
  private ax = 0;
  private ay = 0;
  private widthCm: number;
  private heightCm: number;
  private xMin: number;
  private xMax: number;
  private yMin: number;
  private yMax: number;
  private scroll: boolean;
  private maxPoints: number;
  private xSpan: number;

  private seriesLayer: SVGGElement;
  private seriesMap = new Map<string, SeriesState>();

  constructor(opts: PlotOptions, defsManager: SvgDefsManager) {
    this.defsManager = defsManager;
    this.el = document.createElementNS(SVG_NS, "g");

    const [atX, atY] = opts.at ?? [0, 0];
    this.ax = atX;
    this.ay = atY;
    this.widthCm = opts.size?.[0] ?? 4.0;
    this.heightCm = opts.size?.[1] ?? 2.6;
    this.xMin = opts.xRange?.[0] ?? 0;
    this.xMax = opts.xRange?.[1] ?? 6;
    this.xSpan = Math.max(1e-6, this.xMax - this.xMin);
    this.yMin = opts.yRange?.[0] ?? -1.5;
    this.yMax = opts.yRange?.[1] ?? 1.5;
    this.scroll = opts.scroll ?? true;
    this.maxPoints = opts.maxPoints ?? 240;

    this.applyPos();

    // Background frame & axes via TikZ syntax for unified look
    const frameLayer = document.createElementNS(SVG_NS, "g");
    this.el.appendChild(frameLayer);

    const w = this.widthCm;
    const h = this.heightCm;
    const xTicks = opts.xTicks ?? 4;
    const yTicks = opts.yTicks ?? 4;

    const tikzLines: string[] = [];
    // Subtle white plot box
    tikzLines.push(`\\fill[white, fill opacity=0.9] (0,0) rectangle (${w},${h});`);

    // Optional internal grid
    if (opts.grid !== false) {
      for (let i = 1; i < xTicks; i++) {
        const gx = ((w * i) / xTicks).toFixed(3);
        tikzLines.push(`\\draw[very thin, gray!35] (${gx},0) -- (${gx},${h});`);
      }
      for (let j = 1; j < yTicks; j++) {
        const gy = ((h * j) / yTicks).toFixed(3);
        tikzLines.push(`\\draw[very thin, gray!35] (0,${gy}) -- (${w},${gy});`);
      }
    }

    // Zero reference lines if 0 is inside range
    if (this.yMin < 0 && this.yMax > 0) {
      const zy = this.mapY(0).toFixed(3);
      tikzLines.push(`\\draw[thin, dashed, gray!65] (0,${zy}) -- (${w},${zy});`);
    }
    if (this.xMin < 0 && this.xMax > 0) {
      const zx = this.mapX(0).toFixed(3);
      tikzLines.push(`\\draw[thin, dashed, gray!65] (${zx},0) -- (${zx},${h});`);
    }

    // Axes with Stealth arrows
    tikzLines.push(`\\draw[semithick, black!80, ->] (0,0) -- (${(w + 0.25).toFixed(3)},0);`);
    tikzLines.push(`\\draw[semithick, black!80, ->] (0,0) -- (0,${(h + 0.25).toFixed(3)});`);

    // Y-axis tick labels (min, 0 if inside, max)
    const fmt = (v: number) => (Math.abs(v) < 1e-6 ? "0" : Number(v.toFixed(1)).toString());
    tikzLines.push(`\\draw[thin, black!70] (-0.07,0) -- (0,0);`);
    tikzLines.push(`\\node[left, black!70, font=\\footnotesize] at (-0.12,0) {${fmt(this.yMin)}};`);
    tikzLines.push(`\\draw[thin, black!70] (-0.07,${h}) -- (0,${h});`);
    tikzLines.push(`\\node[left, black!70, font=\\footnotesize] at (-0.12,${h}) {${fmt(this.yMax)}};`);
    if (this.yMin < 0 && this.yMax > 0) {
      const zy = this.mapY(0).toFixed(3);
      tikzLines.push(`\\draw[thin, black!70] (-0.07,${zy}) -- (0,${zy});`);
      tikzLines.push(`\\node[left, black!70, font=\\footnotesize] at (-0.12,${zy}) {0};`);
    }

    // Axis LaTeX labels (kept clearly separated from arrowheads)
    if (opts.xlabel) {
      tikzLines.push(`\\node[right, black!85] at (${(w + 0.34).toFixed(3)},0) {${opts.xlabel}};`);
    }
    if (opts.ylabel) {
      tikzLines.push(`\\node[above, black!85] at (0,${(h + 0.34).toFixed(3)}) {${opts.ylabel}};`);
    }

    renderTikzIntoGroup(tikzLines.join("\n"), frameLayer, this.defsManager);

    // Clipped layer for curves
    const clipId = `tikz-plot-clip-${Math.random().toString(36).slice(2, 9)}`;
    const clipPath = document.createElementNS(SVG_NS, "clipPath");
    clipPath.setAttribute("id", clipId);
    const clipRect = document.createElementNS(SVG_NS, "rect");
    clipRect.setAttribute("x", "-2");
    clipRect.setAttribute("y", "-2");
    clipRect.setAttribute("width", (w * CM + 4).toFixed(2));
    clipRect.setAttribute("height", (h * CM + 4).toFixed(2));
    clipPath.appendChild(clipRect);
    this.el.appendChild(clipPath);

    this.seriesLayer = document.createElementNS(SVG_NS, "g");
    this.seriesLayer.setAttribute("clip-path", `url(#${clipId})`);
    this.el.appendChild(this.seriesLayer);
  }

  private applyPos(): void {
    this.el.setAttribute(
      "transform",
      `translate(${(this.ax * CM).toFixed(3)},${(this.ay * CM).toFixed(3)})`
    );
  }

  at(x: number, y: number): this {
    this.ax = x;
    this.ay = y;
    this.applyPos();
    return this;
  }

  private mapX(x: number): number {
    return ((x - this.xMin) / this.xSpan) * this.widthCm;
  }

  private mapY(y: number): number {
    const span = Math.max(1e-6, this.yMax - this.yMin);
    return ((y - this.yMin) / span) * this.heightCm;
  }

  private ensureSeries(name: string, opts: SeriesOptions = {}): SeriesState {
    let s = this.seriesMap.get(name);
    if (s) return s;

    const color = parseTikzColor(opts.color ?? "blue!70!black") ?? "#1d4ed8";
    const pathEl = document.createElementNS(SVG_NS, "path");
    pathEl.setAttribute("fill", "none");
    pathEl.setAttribute("stroke", color);
    pathEl.setAttribute("stroke-width", String(opts.lineWidth ?? 0.9));
    pathEl.setAttribute("stroke-linejoin", "round");
    pathEl.setAttribute("stroke-linecap", "round");
    if (opts.dashed) {
      pathEl.setAttribute("stroke-dasharray", "2.6,1.8");
    }
    this.seriesLayer.appendChild(pathEl);

    let dotEl: SVGCircleElement | null = null;
    if (opts.dot !== false) {
      dotEl = document.createElementNS(SVG_NS, "circle");
      dotEl.setAttribute("r", "1.8");
      dotEl.setAttribute("fill", color);
      dotEl.setAttribute("stroke", "#ffffff");
      dotEl.setAttribute("stroke-width", "0.6");
      this.seriesLayer.appendChild(dotEl);
    }

    s = { pathEl, dotEl, points: [], color };
    this.seriesMap.set(name, s);
    return s;
  }

  private redrawSeries(s: SeriesState): void {
    if (s.points.length === 0) {
      s.pathEl.setAttribute("d", "");
      if (s.dotEl) s.dotEl.style.display = "none";
      return;
    }
    const parts: string[] = [];
    for (let i = 0; i < s.points.length; i++) {
      const px = this.mapX(s.points[i].x) * CM;
      const py = this.mapY(s.points[i].y) * CM;
      parts.push(`${i === 0 ? "M" : "L"}${px.toFixed(2)} ${py.toFixed(2)}`);
    }
    s.pathEl.setAttribute("d", parts.join(" "));

    if (s.dotEl) {
      const last = s.points[s.points.length - 1];
      s.dotEl.style.display = "";
      s.dotEl.setAttribute("cx", (this.mapX(last.x) * CM).toFixed(2));
      s.dotEl.setAttribute("cy", (this.mapY(last.y) * CM).toFixed(2));
    }
  }

  /**
   * Append a live data point (t, y) to a named series (auto-scrolls if scroll=true).
   */
  push(name: string, x: number, y: number, opts?: SeriesOptions): this {
    const s = this.ensureSeries(name, opts);
    // If time was reset (x went backward), clear series
    if (s.points.length > 0 && x < s.points[s.points.length - 1].x - 1e-6) {
      s.points.length = 0;
      if (this.scroll) {
        this.xMin = x;
        this.xMax = x + this.xSpan;
      }
    }

    s.points.push({ x, y });
    if (s.points.length > this.maxPoints) {
      s.points.shift();
    }

    if (this.scroll && x > this.xMax) {
      this.xMax = x;
      this.xMin = x - this.xSpan;
      // Drop points well behind the visible window
      while (s.points.length > 2 && s.points[1].x < this.xMin) {
        s.points.shift();
      }
      // Redraw all series to stay synchronized with scrolling window
      for (const other of this.seriesMap.values()) {
        this.redrawSeries(other);
      }
      return this;
    }

    this.redrawSeries(s);
    return this;
  }

  /**
   * Plot a static or dynamic function y = f(x) across the current xRange.
   */
  fn(name: string, f: (x: number) => number, opts?: SeriesOptions & { samples?: number }): this {
    const s = this.ensureSeries(name, { ...opts, dot: opts?.dot ?? false });
    const n = opts?.samples ?? 120;
    s.points = [];
    for (let i = 0; i <= n; i++) {
      const x = this.xMin + (this.xSpan * i) / n;
      const y = f(x);
      if (Number.isFinite(y)) {
        s.points.push({ x, y });
      }
    }
    this.redrawSeries(s);
    return this;
  }

  /**
   * Clear one or all series.
   */
  clear(name?: string): this {
    if (name) {
      const s = this.seriesMap.get(name);
      if (s) {
        s.points.length = 0;
        this.redrawSeries(s);
      }
    } else {
      for (const s of this.seriesMap.values()) {
        s.points.length = 0;
        this.redrawSeries(s);
      }
    }
    return this;
  }
}
