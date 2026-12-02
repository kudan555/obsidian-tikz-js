import { EditorState, Extension, RangeSetBuilder, StateField } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, WidgetType } from "@codemirror/view";
import { App, editorInfoField, loadMathJax, MarkdownRenderChild, TFile } from "obsidian";
import { TikzJsRunner } from "./runtime";

export class TikzEmbedRenderChild extends MarkdownRenderChild {
  private app: App;
  private file: TFile;
  private runner: TikzJsRunner | null = null;

  constructor(containerEl: HTMLElement, app: App, file: TFile) {
    super(containerEl);
    this.app = app;
    this.file = file;
  }

  onload(): void {
    this.containerEl.empty();
    this.containerEl.addClass("tikz-js-embed-wrapper");
    this.runner = new TikzJsRunner(this.containerEl, {
      isLivePreview: false,
      title: this.file.basename,
    });

    const loadAndRun = async () => {
      await loadMathJax();
      if (!this.runner) return;
      const code = await this.app.vault.read(this.file);
      this.runner.run(code);
    };
    void loadAndRun();

    // Auto-update embedded diagram whenever the source .tikzjs file is edited
    this.registerEvent(
      this.app.vault.on("modify", (modifiedFile) => {
        if (modifiedFile.path === this.file.path) {
          void loadAndRun();
        }
      })
    );
  }

  onunload(): void {
    if (this.runner) {
      this.runner.destroy();
      this.runner = null;
    }
  }
}

interface LiveEmbedEntry {
  runner: TikzJsRunner;
  file: TFile | null;
  unsub: (() => void) | null;
}

const liveEmbedMap = new WeakMap<HTMLElement, LiveEmbedEntry>();

class TikzLiveEmbedWidget extends WidgetType {
  constructor(
    readonly app: App,
    readonly linkpath: string,
    readonly sourcePath: string
  ) {
    super();
  }

  eq(other: TikzLiveEmbedWidget): boolean {
    return this.linkpath === other.linkpath && this.sourcePath === other.sourcePath;
  }

  toDOM(): HTMLElement {
    const host = document.createElement("div");
    host.className = "tikz-js-embed-wrapper";

    const file = this.app.metadataCache.getFirstLinkpathDest(this.linkpath, this.sourcePath);
    if (!file) {
      const err = document.createElement("div");
      err.className = "tikz-js-error";
      err.textContent = `TikZ-JS file not found: ${this.linkpath}`;
      host.appendChild(err);
      return host;
    }

    const runner = new TikzJsRunner(host, {
      isLivePreview: false,
      title: file.basename,
    });

    const loadAndRun = async () => {
      await loadMathJax();
      const code = await this.app.vault.read(file);
      runner.run(code);
    };
    void loadAndRun();

    const ref = this.app.vault.on("modify", (modifiedFile) => {
      if (modifiedFile.path === file.path) {
        void loadAndRun();
      }
    });

    liveEmbedMap.set(host, {
      runner,
      file,
      unsub: () => this.app.vault.offref(ref),
    });
    return host;
  }

  destroy(dom: HTMLElement): void {
    const entry = liveEmbedMap.get(dom);
    if (entry) {
      entry.unsub?.();
      entry.runner.destroy();
      liveEmbedMap.delete(dom);
    }
  }

  ignoreEvent(): boolean {
    return true;
  }
}

const EMBED_RE = /!\[\[([^\[\]|#]+\.tikzjs)(?:[^\]]*)\]\]/gi;

function buildEmbedDecorations(state: EditorState, app: App): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const sel = state.selection.main;
  const info = state.field(editorInfoField, false);
  const sourcePath = info?.file?.path ?? "";

  for (let ln = 1; ln <= state.doc.lines; ln++) {
    const line = state.doc.line(ln);
    // Keep raw ![[...]] syntax while cursor is on this line
    if (sel.from <= line.to && sel.to >= line.from) continue;

    EMBED_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = EMBED_RE.exec(line.text)) !== null) {
      const from = line.from + m.index;
      const to = from + m[0].length;
      const linkpath = m[1].trim();
      const isWholeLine = m[0].trim() === line.text.trim();
      builder.add(
        from,
        to,
        Decoration.replace({
          widget: new TikzLiveEmbedWidget(app, linkpath, sourcePath),
          block: isWholeLine,
        })
      );
    }
  }
  return builder.finish();
}

export function createTikzEmbedExtension(app: App): Extension {
  return StateField.define<DecorationSet>({
    create(state) {
      return buildEmbedDecorations(state, app);
    },
    update(decos, tr) {
      if (tr.docChanged || tr.selection) {
        return buildEmbedDecorations(tr.state, app);
      }
      return decos;
    },
    provide(field) {
      return EditorView.decorations.from(field);
    },
  });
}
