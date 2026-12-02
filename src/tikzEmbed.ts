import { App, Component, loadMathJax, TFile } from "obsidian";
import { TikzJsRunner } from "./runtime";

export interface EmbedContext {
  app: App;
  containerEl: HTMLElement;
  sourcePath: string;
  linktext: string;
}

export interface EmbedRegistry {
  registerExtension(
    ext: string,
    creator: (ctx: EmbedContext, file: TFile, subpath: string) => TikzEmbedComponent
  ): void;
  unregisterExtension(ext: string): void;
}

/**
 * Native Obsidian embed component registered via app.embedRegistry.
 * Works seamlessly across Live Preview, Reading View, Hover Popover, and Canvas.
 */
export class TikzEmbedComponent extends Component {
  private app: App;
  private containerEl: HTMLElement;
  private file: TFile;
  private runner: TikzJsRunner | null = null;

  constructor(ctx: EmbedContext, file: TFile) {
    super();
    this.app = ctx.app;
    this.containerEl = ctx.containerEl;
    this.file = file;
  }

  async loadFile(): Promise<void> {
    this.containerEl.empty();
    this.containerEl.addClass("tikz-js-embed-wrapper");

    this.runner = new TikzJsRunner(this.containerEl, {
      isLivePreview: false,
      title: this.file.basename,
    });

    const render = async () => {
      await loadMathJax();
      if (!this.runner) return;
      const code = await this.app.vault.read(this.file);
      this.runner.run(code);
    };

    await render();

    // Live-update whenever the embedded .tikzjs file is edited
    this.registerEvent(
      this.app.vault.on("modify", (modified) => {
        if (modified.path === this.file.path) {
          void render();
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
