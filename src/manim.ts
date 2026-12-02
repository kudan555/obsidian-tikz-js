import { TikzObject } from "./runtime";

export type EaseName =
  | "smooth"
  | "linear"
  | "easeIn"
  | "easeOut"
  | "thereAndBack"
  | "rushInto"
  | "rushFrom";

export function evalEase(t: number, name: EaseName = "smooth"): number {
  const x = Math.max(0, Math.min(1, t));
  switch (name) {
    case "linear":
      return x;
    case "easeIn":
    case "rushInto":
      return x * x * x;
    case "easeOut":
    case "rushFrom": {
      const u = 1 - x;
      return 1 - u * u * u;
    }
    case "thereAndBack":
      return x < 0.5 ? evalEase(x * 2, "smooth") : evalEase((1 - x) * 2, "smooth");
    case "smooth":
    default:
      // Manim-like smooth quintic Hermite curve
      return x * x * x * (x * (x * 6 - 15) + 10);
  }
}

export interface AnimOptions {
  duration?: number;
  ease?: EaseName;
  shift?: [number, number];
  scale?: number;
}

export interface ManimAnim {
  duration: number;
  prepare(): void;
  update(alpha: number): void;
  finish(): void;
}

export function Create(obj: TikzObject, opts: AnimOptions = {}): ManimAnim {
  const duration = opts.duration ?? 1.0;
  const ease = opts.ease ?? "smooth";
  let paths: Array<{ el: SVGPathElement; len: number; origDash: string | null }> = [];
  let nonPaths: SVGElement[] = [];

  return {
    duration,
    prepare() {
      obj.visible(true).opacity(1);
      paths = [];
      nonPaths = [];
      obj.el.querySelectorAll("path").forEach((p) => {
        try {
          const len = p.getTotalLength();
          if (len > 0) {
            const origDash = p.getAttribute("stroke-dasharray");
            paths.push({ el: p, len, origDash });
            p.setAttribute("stroke-dasharray", `${len.toFixed(2)}`);
            p.setAttribute("stroke-dashoffset", `${len.toFixed(2)}`);
          }
        } catch {
          // ignore non-rendered paths
        }
      });
      obj.el.querySelectorAll("foreignObject, text").forEach((el) => {
        const s = el as SVGElement;
        nonPaths.push(s);
        s.setAttribute("opacity", "0");
      });
    },
    update(t) {
      const a = evalEase(t, ease);
      for (const item of paths) {
        item.el.setAttribute("stroke-dashoffset", (item.len * (1 - a)).toFixed(2));
      }
      const textAlpha = Math.max(0, Math.min(1, (a - 0.35) / 0.65));
      for (const np of nonPaths) {
        np.setAttribute("opacity", textAlpha.toFixed(3));
      }
    },
    finish() {
      for (const item of paths) {
        if (item.origDash !== null) {
          item.el.setAttribute("stroke-dasharray", item.origDash);
        } else {
          item.el.removeAttribute("stroke-dasharray");
        }
        item.el.removeAttribute("stroke-dashoffset");
      }
      for (const np of nonPaths) {
        np.setAttribute("opacity", "1");
      }
    },
  };
}

export function FadeIn(obj: TikzObject, opts: AnimOptions = {}): ManimAnim {
  const duration = opts.duration ?? 0.6;
  const ease = opts.ease ?? "smooth";
  const [sx, sy] = opts.shift ?? [0, 0];
  let endX = 0;
  let endY = 0;

  return {
    duration,
    prepare() {
      const p = obj.getState();
      endX = p.x;
      endY = p.y;
      obj.visible(true).opacity(0).at(endX - sx, endY - sy);
    },
    update(t) {
      const a = evalEase(t, ease);
      obj.opacity(a);
      if (sx !== 0 || sy !== 0) {
        obj.at(endX - sx * (1 - a), endY - sy * (1 - a));
      }
    },
    finish() {
      obj.opacity(1).at(endX, endY);
    },
  };
}

export function FadeOut(obj: TikzObject, opts: AnimOptions = {}): ManimAnim {
  const duration = opts.duration ?? 0.6;
  const ease = opts.ease ?? "smooth";
  const [sx, sy] = opts.shift ?? [0, 0];
  let startX = 0;
  let startY = 0;

  return {
    duration,
    prepare() {
      const p = obj.getState();
      startX = p.x;
      startY = p.y;
    },
    update(t) {
      const a = evalEase(t, ease);
      obj.opacity(1 - a);
      if (sx !== 0 || sy !== 0) {
        obj.at(startX + sx * a, startY + sy * a);
      }
    },
    finish() {
      obj.opacity(0).at(startX, startY);
    },
  };
}

export function MoveTo(
  obj: TikzObject,
  target: [number, number] | { x: number; y: number },
  opts: AnimOptions = {}
): ManimAnim {
  const duration = opts.duration ?? 0.9;
  const ease = opts.ease ?? "smooth";
  const tx = Array.isArray(target) ? target[0] : target.x;
  const ty = Array.isArray(target) ? target[1] : target.y;
  let sx = 0;
  let sy = 0;

  return {
    duration,
    prepare() {
      const p = obj.getState();
      sx = p.x;
      sy = p.y;
    },
    update(t) {
      const a = evalEase(t, ease);
      obj.at(sx + (tx - sx) * a, sy + (ty - sy) * a);
    },
    finish() {
      obj.at(tx, ty);
    },
  };
}

export function Shift(
  obj: TikzObject,
  delta: [number, number],
  opts: AnimOptions = {}
): ManimAnim {
  const duration = opts.duration ?? 0.8;
  const ease = opts.ease ?? "smooth";
  let sx = 0;
  let sy = 0;

  return {
    duration,
    prepare() {
      const p = obj.getState();
      sx = p.x;
      sy = p.y;
    },
    update(t) {
      const a = evalEase(t, ease);
      obj.at(sx + delta[0] * a, sy + delta[1] * a);
    },
    finish() {
      obj.at(sx + delta[0], sy + delta[1]);
    },
  };
}

export function Rotate(
  obj: TikzObject,
  angleRad: number,
  opts: AnimOptions = {}
): ManimAnim {
  const duration = opts.duration ?? 1.0;
  const ease = opts.ease ?? "smooth";
  let startRot = 0;

  return {
    duration,
    prepare() {
      startRot = obj.getState().rotRad;
    },
    update(t) {
      const a = evalEase(t, ease);
      obj.rotate(startRot + angleRad * a);
    },
    finish() {
      obj.rotate(startRot + angleRad);
    },
  };
}

export function Scale(
  obj: TikzObject,
  factor: number,
  opts: AnimOptions = {}
): ManimAnim {
  const duration = opts.duration ?? 0.7;
  const ease = opts.ease ?? "smooth";
  let sx = 1;
  let sy = 1;

  return {
    duration,
    prepare() {
      const p = obj.getState();
      sx = p.sx;
      sy = p.sy;
    },
    update(t) {
      const a = evalEase(t, ease);
      const curX = sx + (sx * factor - sx) * a;
      const curY = sy + (sy * factor - sy) * a;
      obj.scale(curX, curY);
    },
    finish() {
      obj.scale(sx * factor, sy * factor);
    },
  };
}

export function Indicate(obj: TikzObject, opts: AnimOptions = {}): ManimAnim {
  const duration = opts.duration ?? 0.8;
  const peak = opts.scale ?? 1.18;
  let sx = 1;
  let sy = 1;

  return {
    duration,
    prepare() {
      const p = obj.getState();
      sx = p.sx;
      sy = p.sy;
    },
    update(t) {
      const a = evalEase(t, "thereAndBack");
      const f = 1 + (peak - 1) * a;
      obj.scale(sx * f, sy * f);
    },
    finish() {
      obj.scale(sx, sy);
    },
  };
}

export interface TimelineStep {
  anims: ManimAnim[];
  duration: number;
}

export class ManimTimeline {
  private steps: TimelineStep[] = [];
  private currentStepIdx = -1;
  private stepElapsed = 0;
  private loop = true;
  private initialSnapshots: Array<{ obj: TikzObject; x: number; y: number; rotRad: number; sx: number; sy: number; opacity: string; display: string }> = [];
  private trackedObjs = new Set<TikzObject>();

  track(objs: TikzObject[]): void {
    for (const o of objs) {
      if (!this.trackedObjs.has(o)) {
        this.trackedObjs.add(o);
        const s = o.getState();
        this.initialSnapshots.push({
          obj: o,
          ...s,
          opacity: o.el.getAttribute("opacity") ?? "1",
          display: o.el.style.display ?? "",
        });
      }
    }
  }

  play(...anims: ManimAnim[]): void {
    const valid = anims.filter(Boolean);
    if (valid.length === 0) return;
    const dur = Math.max(...valid.map((a) => a.duration));
    this.steps.push({ anims: valid, duration: dur });
  }

  wait(duration = 0.5): void {
    this.steps.push({ anims: [], duration: Math.max(0.01, duration) });
  }

  hasSteps(): boolean {
    return this.steps.length > 0;
  }

  reset(): void {
    for (const snap of this.initialSnapshots) {
      snap.obj.at(snap.x, snap.y).rotate(snap.rotRad).scale(snap.sx, snap.sy);
      snap.obj.el.setAttribute("opacity", snap.opacity);
      snap.obj.el.style.display = snap.display;
    }
    this.currentStepIdx = -1;
    this.stepElapsed = 0;
  }

  step(dt: number): void {
    if (this.steps.length === 0) return;
    if (this.currentStepIdx === -1) {
      this.currentStepIdx = 0;
      this.stepElapsed = 0;
      for (const a of this.steps[0].anims) a.prepare();
    }

    this.stepElapsed += dt;
    while (this.currentStepIdx < this.steps.length) {
      const cur = this.steps[this.currentStepIdx];
      const t = cur.duration > 0 ? Math.min(1, this.stepElapsed / cur.duration) : 1;
      for (const a of cur.anims) a.update(t);

      if (this.stepElapsed >= cur.duration) {
        for (const a of cur.anims) a.finish();
        this.stepElapsed -= cur.duration;
        this.currentStepIdx++;
        if (this.currentStepIdx < this.steps.length) {
          for (const a of this.steps[this.currentStepIdx].anims) a.prepare();
        } else if (this.loop) {
          this.reset();
          this.currentStepIdx = 0;
          this.stepElapsed = 0;
          for (const a of this.steps[0].anims) a.prepare();
          break;
        }
      } else {
        break;
      }
    }
  }
}
