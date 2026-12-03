import { renderAnimationToGif } from "./gifExport";
import {
  Create,
  evalEase,
  FadeIn,
  FadeOut,
  Indicate,
  ManimAnim,
  ManimTimeline,
  MoveTo,
  Rotate,
  Scale,
  Shift,
} from "./manim";
import { CM, Point2D, renderTikzIntoGroup, SVG_NS, SvgDefsManager } from "./tikzParser";
import { PlotOptions, TikzPlot } from "./tikzPlot";

export class TikzObject {
  readonly el: SVGGElement;
  private contentEl: SVGGElement;
  private defsManager: SvgDefsManager;
  private sourceCode: string;

  private _x = 0;
  private _y = 0;
  private _rotRad = 0;
  private _sx = 1;
  private _sy = 1;

  constructor(code: string, defsManager: SvgDefsManager) {
    this.defsManager = defsManager;
    this.sourceCode = code;
    this.el = document.createElementNS(SVG_NS, "g");
    this.contentEl = document.createElementNS(SVG_NS, "g");
    this.el.appendChild(this.contentEl);
    if (code.trim().length > 0) {
      renderTikzIntoGroup(code, this.contentEl, defsManager);
    }
  }

  private applyTransform(): void {
    const parts: string[] = [];
    if (this._x !== 0 || this._y !== 0) {
      parts.push(`translate(${(this._x * CM).toFixed(3)},${(this._y * CM).toFixed(3)})`);
    }
    if (this._rotRad !== 0) {
      const deg = (this._rotRad * 180) / Math.PI;
      parts.push(`rotate(${deg.toFixed(3)})`);
    }
    if (this._sx !== 1 || this._sy !== 1) {
      parts.push(`scale(${this._sx.toFixed(4)},${this._sy.toFixed(4)})`);
    }
    if (parts.length > 0) {
      this.el.setAttribute("transform", parts.join(" "));
    } else {
      this.el.removeAttribute("transform");
    }
  }

  getState(): { x: number; y: number; rotRad: number; sx: number; sy: number } {
    return {
      x: this._x,
      y: this._y,
      rotRad: this._rotRad,
      sx: this._sx,
      sy: this._sy,
    };
  }

  at(x: number | Point2D, y?: number): this {
    if (typeof x === "object" && x !== null) {
      this._x = x.x;
      this._y = x.y;
    } else {
      this._x = x;
      this._y = y ?? 0;
    }
    this.applyTransform();
    return this;
  }

  pos(x: number | Point2D, y?: number): this {
    return this.at(x, y);
  }

  rotate(rad: number): this {
    this._rotRad = rad;
    this.applyTransform();
    return this;
  }

  rotateDeg(deg: number): this {
    return this.rotate((deg * Math.PI) / 180);
  }

  scale(sx: number, sy?: number): this {
    this._sx = sx;
    this._sy = sy ?? sx;
    this.applyTransform();
    return this;
  }

  opacity(val: number): this {
    this.el.setAttribute("opacity", String(val));
    return this;
  }

  visible(flag: boolean): this {
    this.el.style.display = flag ? "" : "none";
    return this;
  }

  set(codeOrObj: string | TikzObject): this {
    const nextCode = codeOrObj instanceof TikzObject ? codeOrObj.sourceCode : String(codeOrObj);
    if (nextCode !== this.sourceCode) {
      this.sourceCode = nextCode;
      renderTikzIntoGroup(nextCode, this.contentEl, this.defsManager);
    }
    return this;
  }

  add(...children: TikzObject[]): this {
    for (const c of children) {
      if (c instanceof TikzObject) {
        this.el.appendChild(c.el);
      }
    }
    return this;
  }

  clone(): TikzObject {
    const copy = new TikzObject(this.sourceCode, this.defsManager);
    copy._x = this._x;
    copy._y = this._y;
    copy._rotRad = this._rotRad;
    copy._sx = this._sx;
    copy._sy = this._sy;
    copy.applyTransform();
    return copy;
  }
}

export function circleIntersect(
  p1: Point2D | [number, number],
  r1: number,
  p2: Point2D | [number, number],
  r2: number,
  sign = 1
): Point2D {
  const x1 = Array.isArray(p1) ? p1[0] : p1.x;
  const y1 = Array.isArray(p1) ? p1[1] : p1.y;
  const x2 = Array.isArray(p2) ? p2[0] : p2.x;
  const y2 = Array.isArray(p2) ? p2[1] : p2.y;

  const dx = x2 - x1;
  const dy = y2 - y1;
  const d = Math.hypot(dx, dy);
  if (d < 1e-9) return { x: x1 + r1, y: y1 };
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, r1 * r1 - a * a));
  const xm = x1 + (a * dx) / d;
  const ym = y1 + (a * dy) / d;
  return {
    x: xm - (sign * h * dy) / d,
    y: ym + (sign * h * dx) / d,
  };
}

export interface MountOptions {
  isLivePreview?: boolean;
  title?: string;
  onExportSvg?: (svgMarkup: string) => void;
  onExportGif?: (gifBytes: Uint8Array) => Promise<void> | void;
}

export class TikzJsRunner {
  private container: HTMLElement;
  private stageEl: HTMLElement;
  private svg: SVGSVGElement;
  private defs: SVGDefsElement;
  private gridLayer: SVGGElement;
  private contentLayer: SVGGElement;
  private controlsEl: HTMLElement;
  private toolbarEl: HTMLElement;
  private errorEl: HTMLPreElement;

  private rafId: number | null = null;
  private playing = true;
  private elapsed = 0;
  private lastTs: number | null = null;
  private frameCb: ((t: number, dt: number) => void) | null = null;
  private dragCb: ((x: number, y: number, phase: "start" | "move" | "end") => void) | null = null;
  private destroyed = false;
  private dragging = false;
  private viewBounds: [number, number, number, number] = [-2.5, -1.5, 6.5, 4.5];
  private onExportSvg?: (svgMarkup: string) => void;
  private onExportGif?: (gifBytes: Uint8Array) => Promise<void> | void;

  constructor(parent: HTMLElement, options: MountOptions = {}) {
    this.onExportSvg = options.onExportSvg;
    this.onExportGif = options.onExportGif;
    this.container = parent.createDiv({
      cls: `tikz-js-container${options.isLivePreview ? " is-live-preview" : ""}`,
    });

    const header = this.container.createDiv({ cls: "tikz-js-header" });
    header.createSpan({
      cls: "tikz-js-badge",
      text: options.title ?? (options.isLivePreview ? "TikZ-JS Live Preview" : "TikZ-JS"),
    });
    this.toolbarEl = header.createDiv({ cls: "tikz-js-toolbar" });

    this.stageEl = this.container.createDiv({ cls: "tikz-js-stage" });
    this.svg = document.createElementNS(SVG_NS, "svg");
    this.svg.setAttribute("class", "tikz-js-svg");
    this.svg.setAttribute("xmlns", SVG_NS);
    this.stageEl.appendChild(this.svg);

    this.defs = document.createElementNS(SVG_NS, "defs");
    this.svg.appendChild(this.defs);

    const world = document.createElementNS(SVG_NS, "g");
    world.setAttribute("transform", "scale(1, -1)");
    this.svg.appendChild(world);

    this.gridLayer = document.createElementNS(SVG_NS, "g");
    this.gridLayer.setAttribute("stroke", "#e8ecf2");
    this.gridLayer.setAttribute("stroke-width", "0.32");
    world.appendChild(this.gridLayer);

    this.contentLayer = document.createElementNS(SVG_NS, "g");
    world.appendChild(this.contentLayer);

    this.controlsEl = this.container.createDiv({ cls: "tikz-js-controls" });
    this.errorEl = this.container.createEl("pre", { cls: "tikz-js-error" });
    this.errorEl.style.display = "none";

    this.setupPointerEvents(world);
    this.applyViewBox(-2.5, -1.5, 6.5, 4.5);
  }

  private setupPointerEvents(world: SVGGElement): void {
    const toWorldCm = (evt: PointerEvent): Point2D => {
      const pt = this.svg.createSVGPoint();
      pt.x = evt.clientX;
      pt.y = evt.clientY;
      const ctm = world.getScreenCTM();
      if (!ctm) return { x: 0, y: 0 };
      const w = pt.matrixTransform(ctm.inverse());
      return { x: w.x / CM, y: w.y / CM };
    };

    this.svg.addEventListener("pointerdown", (e) => {
      if (!this.dragCb) return;
      this.dragging = true;
      this.svg.classList.add("is-dragging");
      try {
        this.svg.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      const p = toWorldCm(e);
      try {
        this.dragCb(p.x, p.y, "start");
      } catch (err) {
        this.showError(err);
      }
    });

    this.svg.addEventListener("pointermove", (e) => {
      if (!this.dragging || !this.dragCb) return;
      const p = toWorldCm(e);
      try {
        this.dragCb(p.x, p.y, "move");
      } catch (err) {
        this.showError(err);
      }
    });

    const endDrag = (e: PointerEvent) => {
      if (!this.dragging) return;
      this.dragging = false;
      this.svg.classList.remove("is-dragging");
      try {
        this.svg.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      if (this.dragCb) {
        const p = toWorldCm(e);
        try {
          this.dragCb(p.x, p.y, "end");
        } catch (err) {
          this.showError(err);
        }
      }
    };

    this.svg.addEventListener("pointerup", endDrag);
    this.svg.addEventListener("pointercancel", endDrag);
  }

  private applyViewBox(minX: number, minY: number, maxX: number, maxY: number): void {
    this.viewBounds = [minX, minY, maxX, maxY];
    // Inside #world, Y is flipped via scale(1, -1), so world +maxY maps to SVG -maxY.
    const vx = minX * CM;
    const vy = -maxY * CM;
    const vw = (maxX - minX) * CM;
    const vh = (maxY - minY) * CM;
    this.svg.setAttribute("viewBox", `${vx.toFixed(2)} ${vy.toFixed(2)} ${vw.toFixed(2)} ${vh.toFixed(2)}`);
  }

  private renderGrid(enabled: boolean): void {
    while (this.gridLayer.firstChild) this.gridLayer.removeChild(this.gridLayer.firstChild);
    if (!enabled) return;
    const [minX, minY, maxX, maxY] = this.viewBounds;
    const x0 = Math.ceil(minX);
    const x1 = Math.floor(maxX);
    const y0 = Math.ceil(minY);
    const y1 = Math.floor(maxY);
    for (let x = x0; x <= x1; x++) {
      const line = document.createElementNS(SVG_NS, "line");
      line.setAttribute("x1", (x * CM).toFixed(2));
      line.setAttribute("y1", (minY * CM).toFixed(2));
      line.setAttribute("x2", (x * CM).toFixed(2));
      line.setAttribute("y2", (maxY * CM).toFixed(2));
      this.gridLayer.appendChild(line);
    }
    for (let y = y0; y <= y1; y++) {
      const line = document.createElementNS(SVG_NS, "line");
      line.setAttribute("x1", (minX * CM).toFixed(2));
      line.setAttribute("y1", (y * CM).toFixed(2));
      line.setAttribute("x2", (maxX * CM).toFixed(2));
      line.setAttribute("y2", (y * CM).toFixed(2));
      this.gridLayer.appendChild(line);
    }
  }

  private showError(err: unknown): void {
    const msg = err instanceof Error ? err.message : String(err);
    this.errorEl.textContent = `Error: ${msg}`;
    this.errorEl.style.display = "block";
  }

  private clearError(): void {
    this.errorEl.textContent = "";
    this.errorEl.style.display = "none";
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.lastTs = null;
  }

  private exportSvgString(): string {
    const clone = this.svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute("xmlns", SVG_NS);
    clone.setAttribute("xmlns:xlink", "http://www.w3.org/1999/xlink");
    const [minX, minY, maxX, maxY] = this.viewBounds;
    const w = ((maxX - minX) * CM).toFixed(2);
    const h = ((maxY - minY) * CM).toFixed(2);
    clone.setAttribute("width", `${w}pt`);
    clone.setAttribute("height", `${h}pt`);
    const bg = document.createElementNS(SVG_NS, "rect");
    bg.setAttribute("x", (minX * CM).toFixed(2));
    bg.setAttribute("y", (-maxY * CM).toFixed(2));
    bg.setAttribute("width", w);
    bg.setAttribute("height", h);
    bg.setAttribute("fill", "#ffffff");
    clone.insertBefore(bg, clone.firstChild);
    return `<?xml version="1.0" encoding="UTF-8"?>\n` + new XMLSerializer().serializeToString(clone);
  }

  private addExportButtons(activeFrameCb: ((t: number, dt: number) => void) | null): void {
    if (this.onExportSvg) {
      const btn = this.toolbarEl.createEl("button", {
        cls: "tikz-js-btn",
        text: "SVG保存",
      });
      btn.addEventListener("click", () => {
        this.onExportSvg?.(this.exportSvgString());
      });
    }
    if (this.onExportGif && activeFrameCb) {
      const gifBtn = this.toolbarEl.createEl("button", {
        cls: "tikz-js-btn",
        text: "GIF保存",
      });
      gifBtn.addEventListener("click", async () => {
        if (gifBtn.disabled) return;
        const wasPlaying = this.playing;
        this.playing = false;
        gifBtn.disabled = true;
        gifBtn.textContent = "GIF録画中 0%";
        try {
          let recT = this.elapsed;
          const bytes = await renderAnimationToGif(
            this.svg,
            this.viewBounds,
            (dt) => {
              recT += dt;
              activeFrameCb(recT, dt);
            },
            {
              fps: 20,
              durationSec: 3.0,
              width: 640,
              onProgress: (pct) => {
                gifBtn.textContent = `GIF録画中 ${pct}%`;
              },
            }
          );
          await this.onExportGif?.(bytes);
        } catch (err) {
          this.showError(err);
        } finally {
          gifBtn.disabled = false;
          gifBtn.textContent = "GIF保存";
          this.playing = wasPlaying;
        }
      });
    }
  }

  run(code: string): void {
    if (this.destroyed) return;
    this.stopLoop();
    this.clearError();

    // Reset scene & controls
    while (this.contentLayer.firstChild) this.contentLayer.removeChild(this.contentLayer.firstChild);
    while (this.defs.firstChild) this.defs.removeChild(this.defs.firstChild);
    this.controlsEl.empty();
    this.toolbarEl.empty();
    this.frameCb = null;
    this.dragCb = null;
    this.svg.classList.remove("is-draggable");
    this.elapsed = 0;
    this.playing = true;

    let gridEnabled = true;
    this.stageEl.style.background = "#ffffff";
    this.gridLayer.setAttribute("stroke", "#e8ecf2");
    this.applyViewBox(-2.5, -1.5, 6.5, 4.5);
    this.renderGrid(true);

    const defsManager = new SvgDefsManager(this.defs);
    const timeline = new ManimTimeline();
    const addedTikzObjs: TikzObject[] = [];

    // Tagged template literal `tikz` using raw strings so \draw, \node, \theta need only a single backslash!
    const tikz = (
      strings: TemplateStringsArray | string,
      ...values: unknown[]
    ): TikzObject => {
      if (typeof strings === "string") {
        return new TikzObject(strings, defsManager);
      }
      const raw = strings.raw;
      let out = raw[0] ?? "";
      for (let i = 0; i < values.length; i++) {
        out += String(values[i]) + (raw[i + 1] ?? "");
      }
      return new TikzObject(out, defsManager);
    };

    const plot = (opts: PlotOptions = {}): TikzPlot => {
      return new TikzPlot(opts, defsManager);
    };

    const scene = {
      viewBox: (minX: number, minY: number, maxX: number, maxY: number) => {
        this.applyViewBox(minX, minY, maxX, maxY);
        this.renderGrid(gridEnabled);
      },
      theme: (mode: "light" | "dark" = "light") => {
        if (mode === "dark") {
          this.stageEl.style.background = "#141414";
          this.gridLayer.setAttribute("stroke", "#2a2d36");
        } else {
          this.stageEl.style.background = "#ffffff";
          this.gridLayer.setAttribute("stroke", "#e8ecf2");
        }
      },
      grid: (enabled = true) => {
        gridEnabled = enabled;
        this.renderGrid(enabled);
      },
      add: (...objs: Array<TikzObject | TikzPlot>) => {
        for (const o of objs) {
          if (o && o.el instanceof SVGElement) {
            this.contentLayer.appendChild(o.el);
            if (o instanceof TikzObject) {
              addedTikzObjs.push(o);
            }
          }
        }
      },
      clear: () => {
        while (this.contentLayer.firstChild) {
          this.contentLayer.removeChild(this.contentLayer.firstChild);
        }
      },
      onDrag: (cb: (x: number, y: number, phase: "start" | "move" | "end") => void) => {
        this.dragCb = cb;
        this.svg.classList.add("is-draggable");
      },
    };

    const ui = {
      slider: (
        label: string,
        min: number,
        max: number,
        initial: number,
        step = (max - min) / 100
      ) => {
        const wrap = this.controlsEl.createDiv({ cls: "tikz-js-slider" });
        wrap.createSpan({ text: label });
        const input = wrap.createEl("input", {
          type: "range",
          attr: { min: String(min), max: String(max), step: String(step), value: String(initial) },
        });
        const valSpan = wrap.createSpan({ cls: "tikz-js-slider-val", text: initial.toFixed(2) });
        const state = { value: initial };
        input.addEventListener("input", () => {
          state.value = parseFloat(input.value);
          valSpan.textContent = state.value.toFixed(2);
          if (!this.playing && this.frameCb) {
            try {
              this.frameCb(this.elapsed, 0);
            } catch (err) {
              this.showError(err);
            }
          }
        });
        return state;
      },
      toggle: (label: string, initial = true) => {
        const wrap = this.controlsEl.createEl("label", { cls: "tikz-js-toggle" });
        const input = wrap.createEl("input", { type: "checkbox" });
        input.checked = initial;
        wrap.createSpan({ text: label });
        const state = { value: initial };
        input.addEventListener("change", () => {
          state.value = input.checked;
          if (!this.playing && this.frameCb) {
            try {
              this.frameCb(this.elapsed, 0);
            } catch (err) {
              this.showError(err);
            }
          }
        });
        return state;
      },
      readout: (label: string) => {
        const wrap = this.controlsEl.createDiv({ cls: "tikz-js-readout" });
        wrap.createSpan({ text: `${label}:` });
        const valSpan = wrap.createSpan({ cls: "tikz-js-readout-val", text: "--" });
        return {
          set: (text: string | number) => {
            valSpan.textContent = String(text);
          },
        };
      },
    };

    const onFrame = (cb: (t: number, dt: number) => void) => {
      this.frameCb = cb;
    };

    const play = (...anims: ManimAnim[]) => {
      timeline.play(...anims);
    };
    const wait = (sec = 0.5) => {
      timeline.wait(sec);
    };

    try {
      const fn = new Function(
        "tikz",
        "plot",
        "scene",
        "onFrame",
        "ui",
        "circleIntersect",
        "CM",
        "play",
        "wait",
        "Create",
        "FadeIn",
        "FadeOut",
        "MoveTo",
        "Shift",
        "Rotate",
        "Scale",
        "Indicate",
        "ease",
        code
      );
      fn(
        tikz,
        plot,
        scene,
        onFrame,
        ui,
        circleIntersect,
        CM,
        play,
        wait,
        Create,
        FadeIn,
        FadeOut,
        MoveTo,
        Shift,
        Rotate,
        Scale,
        Indicate,
        evalEase
      );
    } catch (err) {
      this.showError(err);
      return;
    }

    const userFrameCb = this.frameCb as ((t: number, dt: number) => void) | null;
    if (timeline.hasSteps()) {
      timeline.track(addedTikzObjs);
    }
    const activeFrameCb: ((t: number, dt: number) => void) | null =
      userFrameCb || timeline.hasSteps()
        ? (t: number, dt: number) => {
            if (timeline.hasSteps()) {
              if (t === 0 && dt === 0) {
                timeline.reset();
                timeline.step(0);
              } else {
                timeline.step(dt);
              }
            }
            if (userFrameCb) {
              userFrameCb(t, dt);
            }
          }
        : null;
    if (activeFrameCb) {
      const playBtn = this.toolbarEl.createEl("button", {
        cls: "tikz-js-btn",
        text: "一時停止",
      });
      playBtn.addEventListener("click", () => {
        this.playing = !this.playing;
        playBtn.textContent = this.playing ? "一時停止" : "再生";
      });

      const resetBtn = this.toolbarEl.createEl("button", {
        cls: "tikz-js-btn",
        text: "リセット",
      });
      resetBtn.addEventListener("click", () => {
        this.elapsed = 0;
        try {
          activeFrameCb(0, 0);
        } catch (err) {
          this.showError(err);
        }
      });

      // Render initial frame synchronously
      try {
        activeFrameCb(0, 0);
      } catch (err) {
        this.showError(err);
        return;
      }

      const tick = (ts: number) => {
        if (this.destroyed) {
          this.stopLoop();
          return;
        }
        if (!this.container.isConnected) {
          this.lastTs = null;
          this.rafId = requestAnimationFrame(tick);
          return;
        }
        if (this.lastTs !== null && this.playing && !this.dragging) {
          const dt = Math.min(0.05, (ts - this.lastTs) / 1000);
          this.elapsed += dt;
          try {
            activeFrameCb(this.elapsed, dt);
          } catch (err) {
            this.showError(err);
            this.stopLoop();
            return;
          }
        }
        this.lastTs = ts;
        this.rafId = requestAnimationFrame(tick);
      };
      this.rafId = requestAnimationFrame(tick);
    }

    this.addExportButtons(activeFrameCb);
  }

  destroy(): void {
    this.destroyed = true;
    this.stopLoop();
  }
}
