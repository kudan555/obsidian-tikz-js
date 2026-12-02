import { loadMathJax, Notice, TextFileView, WorkspaceLeaf } from "obsidian";
import { TikzJsRunner } from "./runtime";
import { TikzCodeEditor } from "./tikzEditor";

export const VIEW_TYPE_TIKZ_JS_FILE = "tikz-js-file-view";

export class TikzJsFileView extends TextFileView {
  private editor: TikzCodeEditor | null = null;
  private previewHostEl: HTMLElement | null = null;
  private runner: TikzJsRunner | null = null;
  private debounceTimer: number | null = null;

  constructor(leaf: WorkspaceLeaf) {
    super(leaf);
  }

  getViewType(): string {
    return VIEW_TYPE_TIKZ_JS_FILE;
  }

  getDisplayText(): string {
    return this.file ? this.file.basename : "TikZ-JS";
  }

  getIcon(): string {
    return "play-circle";
  }

  async onOpen(): Promise<void> {
    await loadMathJax();
    const root = this.contentEl;
    root.empty();
    root.addClass("tikz-js-file-view");

    const split = root.createDiv({ cls: "tikz-js-split" });

    // Left: CodeMirror 6 TikZ-JS syntax-highlighted editor
    const editorPane = split.createDiv({ cls: "tikz-js-editor-pane" });
    const editorBar = editorPane.createDiv({ cls: "tikz-js-editor-bar" });
    editorBar.createSpan({ text: "TikZ-JS Editor (.tikzjs)" });
    editorBar.createSpan({ cls: "tikz-js-editor-hint", text: "Ctrl+Space: 補完" });

    const editorHost = editorPane.createDiv({ cls: "tikz-js-cm-host" });
    this.editor = new TikzCodeEditor(editorHost, this.data || "", (nextDoc) => {
      this.data = nextDoc;
      this.requestSave();
      this.scheduleRun(nextDoc, false);
    });

    // Right: Live Preview pane
    const previewPane = split.createDiv({ cls: "tikz-js-preview-pane" });
    this.previewHostEl = previewPane.createDiv({ cls: "tikz-js-preview-host" });
    this.runner = new TikzJsRunner(this.previewHostEl, {
      isLivePreview: true,
      title: "Live Preview",
      onExportSvg: (svgMarkup) => {
        void this.exportSvgToVault(svgMarkup);
      },
      onExportGif: (gifBytes) => this.exportGifToVault(gifBytes),
    });

    if (this.data) {
      this.scheduleRun(this.data, true);
    }
  }

  private async exportSvgToVault(svgMarkup: string): Promise<void> {
    if (!this.file) return;
    const folder = this.file.parent ? this.file.parent.path : "";
    const outPath = folder
      ? `${folder}/${this.file.basename}.svg`
      : `${this.file.basename}.svg`;
    const existing = this.app.vault.getAbstractFileByPath(outPath);
    if (existing && "stat" in existing) {
      await this.app.vault.modify(existing as import("obsidian").TFile, svgMarkup);
    } else {
      await this.app.vault.create(outPath, svgMarkup);
    }
    new Notice(`SVG を保存しました: ${outPath}`);
  }

  private async exportGifToVault(gifBytes: Uint8Array): Promise<void> {
    if (!this.file) return;
    const folder = this.file.parent ? this.file.parent.path : "";
    const outPath = folder
      ? `${folder}/${this.file.basename}.gif`
      : `${this.file.basename}.gif`;
    const buf = gifBytes.buffer.slice(
      gifBytes.byteOffset,
      gifBytes.byteOffset + gifBytes.byteLength
    ) as ArrayBuffer;
    const existing = this.app.vault.getAbstractFileByPath(outPath);
    if (existing && "stat" in existing) {
      await this.app.vault.modifyBinary(existing as import("obsidian").TFile, buf);
    } else {
      await this.app.vault.createBinary(outPath, buf);
    }
    new Notice(`GIF を保存しました: ${outPath}`);
  }

  private scheduleRun(code: string, immediate: boolean): void {
    if (this.debounceTimer !== null) {
      window.clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    const exec = () => {
      if (!this.runner) return;
      this.runner.run(code);
    };
    if (immediate) {
      exec();
    } else {
      this.debounceTimer = window.setTimeout(() => {
        this.debounceTimer = null;
        exec();
      }, 180);
    }
  }

  getViewData(): string {
    return this.editor ? this.editor.getValue() : this.data;
  }

  setViewData(data: string, clear: boolean): void {
    this.data = data;
    if (this.editor) {
      this.editor.setValue(data);
    }
    this.scheduleRun(data, clear);
  }

  clear(): void {
    this.data = "";
    if (this.editor) this.editor.setValue("");
  }

  async onClose(): Promise<void> {
    if (this.debounceTimer !== null) {
      window.clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.editor) {
      this.editor.destroy();
      this.editor = null;
    }
    if (this.runner) {
      this.runner.destroy();
      this.runner = null;
    }
  }
}
