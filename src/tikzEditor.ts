import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  Completion,
  CompletionContext,
  CompletionResult,
  completionKeymap,
} from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, indentUnit } from "@codemirror/language";
import { EditorState, RangeSetBuilder } from "@codemirror/state";
import {
  Decoration,
  DecorationSet,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  ViewPlugin,
  ViewUpdate,
} from "@codemirror/view";

const JS_KEYWORDS = new Set([
  "const",
  "let",
  "var",
  "function",
  "return",
  "if",
  "else",
  "for",
  "while",
  "of",
  "in",
  "new",
  "true",
  "false",
  "null",
  "undefined",
  "break",
  "continue",
  "switch",
  "case",
  "default",
  "try",
  "catch",
]);

const TIKZJS_BUILTINS = new Set([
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
  "Math",
]);

const TIKZ_KEYWORDS = new Set([
  "rectangle",
  "circle",
  "ellipse",
  "arc",
  "cycle",
  "controls",
  "and",
  "at",
  "node",
]);

interface TokenSpan {
  from: number;
  to: number;
  cls: string;
}

/**
 * Custom lightweight tokenizer for JS with embedded tikz`...` template blocks.
 */
function tokenizeTikzJs(src: string): TokenSpan[] {
  const spans: TokenSpan[] = [];
  const n = src.length;
  let i = 0;

  const push = (from: number, to: number, cls: string) => {
    if (to > from) spans.push({ from, to, cls });
  };

  // Scan inside tikz`...` template content until closing unescaped `
  const scanTikzTemplate = () => {
    // Opening `
    push(i, i + 1, "tjs-tikz-delim");
    i++;
    while (i < n) {
      const ch = src[i];
      if (ch === "`") {
        push(i, i + 1, "tjs-tikz-delim");
        i++;
        return;
      }
      // JS interpolation ${...}
      if (ch === "$" && src[i + 1] === "{") {
        const start = i;
        i += 2;
        let depth = 1;
        while (i < n && depth > 0) {
          if (src[i] === "{") depth++;
          else if (src[i] === "}") depth--;
          i++;
        }
        push(start, i, "tjs-interp");
        continue;
      }
      // TikZ % comment
      if (ch === "%") {
        const start = i;
        while (i < n && src[i] !== "\n" && src[i] !== "`") i++;
        push(start, i, "tjs-comment");
        continue;
      }
      // LaTeX math $...$
      if (ch === "$") {
        const start = i;
        i++;
        while (i < n && src[i] !== "$" && src[i] !== "`" && src[i] !== "\n") {
          if (src[i] === "\\" && i + 1 < n) i += 2;
          else i++;
        }
        if (i < n && src[i] === "$") i++;
        push(start, i, "tjs-math");
        continue;
      }
      // TikZ command \draw, \fill, \node, \coordinate, \path
      if (ch === "\\") {
        const start = i;
        i++;
        while (i < n && /[a-zA-Z]/.test(src[i])) i++;
        push(start, i, "tjs-tikz-cmd");
        continue;
      }
      // TikZ option block [...]
      if (ch === "[") {
        const start = i;
        let depth = 0;
        while (i < n && src[i] !== "`") {
          if (src[i] === "[") depth++;
          else if (src[i] === "]") {
            depth--;
            i++;
            if (depth === 0) break;
            continue;
          }
          i++;
        }
        push(start, i, "tjs-tikz-opt");
        continue;
      }
      // TikZ path keywords
      if (/[a-zA-Z]/.test(ch)) {
        const start = i;
        while (i < n && /[a-zA-Z]/.test(src[i])) i++;
        const word = src.slice(start, i);
        if (TIKZ_KEYWORDS.has(word)) {
          push(start, i, "tjs-tikz-kw");
        }
        continue;
      }
      // Numbers inside coordinates
      if (/[0-9]/.test(ch) || (ch === "-" && /[0-9]/.test(src[i + 1] ?? "") && src[i - 1] !== "-")) {
        const start = i;
        if (ch === "-") i++;
        while (i < n && /[0-9.]/.test(src[i])) i++;
        push(start, i, "tjs-number");
        continue;
      }
      i++;
    }
  };

  while (i < n) {
    const ch = src[i];

    // Line comment //
    if (ch === "/" && src[i + 1] === "/") {
      const start = i;
      while (i < n && src[i] !== "\n") i++;
      push(start, i, "tjs-comment");
      continue;
    }

    // Block comment /* ... */
    if (ch === "/" && src[i + 1] === "*") {
      const start = i;
      i += 2;
      while (i < n && !(src[i] === "*" && src[i + 1] === "/")) i++;
      if (i < n) i += 2;
      push(start, i, "tjs-comment");
      continue;
    }

    // Single / double quoted strings
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = i;
      i++;
      while (i < n && src[i] !== quote && src[i] !== "\n") {
        if (src[i] === "\\") i += 2;
        else i++;
      }
      if (i < n && src[i] === quote) i++;
      push(start, i, "tjs-string");
      continue;
    }

    // Plain backtick template literal (not prefixed with tikz)
    if (ch === "`") {
      const start = i;
      i++;
      while (i < n && src[i] !== "`") {
        if (src[i] === "\\") i += 2;
        else i++;
      }
      if (i < n) i++;
      push(start, i, "tjs-string");
      continue;
    }

    // Identifiers, keywords, builtins, and tikz`...`
    if (/[a-zA-Z_$]/.test(ch)) {
      const start = i;
      while (i < n && /[a-zA-Z0-9_$]/.test(src[i])) i++;
      const word = src.slice(start, i);

      if (word === "tikz" && src[i] === "`") {
        push(start, i, "tjs-builtin");
        scanTikzTemplate();
        continue;
      }

      if (JS_KEYWORDS.has(word)) {
        push(start, i, "tjs-keyword");
      } else if (TIKZJS_BUILTINS.has(word)) {
        push(start, i, "tjs-builtin");
      } else if (src[start - 1] === ".") {
        push(start, i, "tjs-prop");
      }
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch)) {
      const start = i;
      while (i < n && /[0-9.eE]/.test(src[i])) i++;
      push(start, i, "tjs-number");
      continue;
    }

    i++;
  }

  return spans;
}

function buildHighlightDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const src = view.state.doc.toString();
  const spans = tokenizeTikzJs(src);
  for (const s of spans) {
    builder.add(s.from, s.to, Decoration.mark({ class: s.cls }));
  }
  return builder.finish();
}

const tikzHighlightPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildHighlightDecorations(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged) {
        this.decorations = buildHighlightDecorations(update.view);
      }
    }
  },
  {
    decorations: (v) => v.decorations,
  }
);

const JS_COMPLETIONS: Completion[] = [
  { label: "tikz", type: "function", detail: "TikZ 部品オブジェクト", apply: "tikz`\n  \\draw[thick] (0,0) -- (1,0);\n`" },
  { label: "scene.viewBox", type: "method", detail: "(minX, minY, maxX, maxY)", apply: "scene.viewBox(-2, -1.5, 6, 4);" },
  { label: "scene.theme", type: "method", detail: '"light" | "dark"', apply: 'scene.theme("dark");' },
  { label: "scene.grid", type: "method", detail: "(true | false)", apply: "scene.grid(true);" },
  { label: "scene.add", type: "method", detail: "(...objs)", apply: "scene.add();" },
  { label: "scene.onDrag", type: "method", detail: "((x, y, phase) => ...)", apply: "scene.onDrag((x, y) => {\n  \n});" },
  { label: "plot", type: "function", detail: "リアルタイムグラフ", apply: 'plot({\n  at: [5.5, -0.8],\n  size: [4.0, 2.5],\n  xRange: [0, 6],\n  yRange: [-2, 2],\n  xlabel: "$t$",\n  ylabel: "$y$",\n  scroll: true,\n})' },
  { label: "onFrame", type: "function", detail: "((t, dt) => ...)", apply: "onFrame((t, dt) => {\n  \n});" },
  { label: "ui.slider", type: "method", detail: "(label, min, max, init, step)", apply: 'ui.slider("k", 1, 10, 4, 0.5)' },
  { label: "ui.toggle", type: "method", detail: "(label, init)", apply: 'ui.toggle("軌跡", true)' },
  { label: "ui.readout", type: "method", detail: "(label)", apply: 'ui.readout("θ")' },
  { label: "play", type: "function", detail: "Manim風アニメ再生", apply: "play(Create(obj, { duration: 0.8 }));" },
  { label: "wait", type: "function", detail: "(sec)", apply: "wait(0.5);" },
  { label: "Create", type: "function", detail: "線を描く演出", apply: "Create(obj, { duration: 0.8 })" },
  { label: "FadeIn", type: "function", detail: "フェードイン", apply: "FadeIn(obj, { duration: 0.6 })" },
  { label: "FadeOut", type: "function", detail: "フェードアウト", apply: "FadeOut(obj, { duration: 0.6 })" },
  { label: "MoveTo", type: "function", detail: "(obj, [x, y])", apply: "MoveTo(obj, [2, 1], { duration: 0.8 })" },
  { label: "Shift", type: "function", detail: "(obj, [dx, dy])", apply: "Shift(obj, [1, 0], { duration: 0.8 })" },
  { label: "Rotate", type: "function", detail: "(obj, rad)", apply: "Rotate(obj, Math.PI, { duration: 1.0 })" },
  { label: "Scale", type: "function", detail: "(obj, factor)", apply: "Scale(obj, 1.2, { duration: 0.6 })" },
  { label: "Indicate", type: "function", detail: "強調演出", apply: "Indicate(obj, { duration: 0.7, scale: 1.12 })" },
  { label: "circleIntersect", type: "function", detail: "(p1, r1, p2, r2, sign)", apply: "circleIntersect(A, L2, O2, L3, 1)" },
];

const TIKZ_COMPLETIONS: Completion[] = [
  { label: "\\draw", type: "keyword", detail: "線・パスを描画", apply: "\\draw[thick] (0,0) -- (1,0);" },
  { label: "\\fill", type: "keyword", detail: "塗りつぶし", apply: "\\fill[blue!20] (0,0) circle (0.2);" },
  { label: "\\filldraw", type: "keyword", detail: "塗り＋枠線", apply: "\\filldraw[fill=white, draw=black] (0,0) circle (0.1);" },
  { label: "\\node", type: "keyword", detail: "LaTeX数式・ラベル", apply: "\\node[above] at (0,0) {$\\theta$};" },
  { label: "\\coordinate", type: "keyword", detail: "名前付き座標", apply: "\\coordinate (A) at (1,0);" },
  { label: "decorate", type: "property", detail: "ばね (coil)", apply: "decorate, decoration={coil, amplitude=0.18cm, coils=9}" },
  { label: "pattern", type: "property", detail: "斜線ハッチング", apply: "pattern=north east lines, pattern color=black!55" },
];

function isInsideTikzTemplate(doc: string, pos: number): boolean {
  let inside = false;
  for (let i = 0; i < pos; i++) {
    if (!inside && doc.slice(i, i + 5) === "tikz`") {
      inside = true;
      i += 4;
    } else if (inside && doc[i] === "`") {
      inside = false;
    }
  }
  return inside;
}

function tikzJsCompletions(context: CompletionContext): CompletionResult | null {
  const doc = context.state.doc.toString();
  const inTikz = isInsideTikzTemplate(doc, context.pos);

  if (inTikz) {
    const word = context.matchBefore(/\\[a-zA-Z]*|[a-zA-Z]+/);
    if (!word || (word.from === word.to && !context.explicit)) return null;
    return {
      from: word.from,
      options: TIKZ_COMPLETIONS,
    };
  }

  const word = context.matchBefore(/[a-zA-Z_][a-zA-Z0-9_.]*/);
  if (!word || (word.from === word.to && !context.explicit)) return null;
  return {
    from: word.from,
    options: JS_COMPLETIONS,
  };
}

export class TikzCodeEditor {
  private view: EditorView;
  private suppressChange = false;

  constructor(parent: HTMLElement, initialDoc: string, onChange: (doc: string) => void) {
    const state = EditorState.create({
      doc: initialDoc,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        bracketMatching(),
        closeBrackets(),
        indentUnit.of("  "),
        autocompletion({ override: [tikzJsCompletions] }),
        tikzHighlightPlugin,
        keymap.of([
          ...closeBracketsKeymap,
          ...completionKeymap,
          ...defaultKeymap,
          ...historyKeymap,
          indentWithTab,
        ]),
        EditorView.lineWrapping,
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !this.suppressChange) {
            onChange(update.state.doc.toString());
          }
        }),
      ],
    });

    this.view = new EditorView({
      state,
      parent,
    });
  }

  getValue(): string {
    return this.view.state.doc.toString();
  }

  setValue(next: string): void {
    const cur = this.getValue();
    if (cur === next) return;
    this.suppressChange = true;
    this.view.dispatch({
      changes: { from: 0, to: cur.length, insert: next },
    });
    this.suppressChange = false;
  }

  destroy(): void {
    this.view.destroy();
  }
}
