import { App, Component, loadMathJax, TFile } from "obsidian";
import { TikzJsRunner } from "./runtime";

export interface EmbedContext {
  app: App;
  containerEl: HTMLElement;
  sourcePath: string;
  linktext: string;
}

export type EmbedCreator = (
  ctx: EmbedContext,
  file: TFile,
  subpath: string
) => TikzEmbedComponent;

export interface EmbedRegistry {
  registerExtensions?(exts: string[], creator: EmbedCreator): void;
  unregisterExtensions?(exts: string[]): void;
  registerExtension?(ext: string, creator: EmbedCreator): void;
  unregisterExtension?(ext: string): void;
  embedByExtension?: Record<string, EmbedCreator>;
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
  private initialized = false;

  constructor(ctx: EmbedContext, file: TFile) {
    super();
    this.app = ctx.app;
    this.containerEl = ctx.containerEl;
    this.file = file;
  }

  onload(): void {
    if (!this.initialized) {
      void this.loadFile();
    }
  }

  async loadFile(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;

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
      if (!this.runner) return;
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
    this.initialized = false;
    if (this.runner) {
      this.runner.destroy();
      this.runner = null;
    }
  }
}

export function registerTikzEmbed(app: App): () => void {
  const registry = (app as unknown as { embedRegistry?: EmbedRegistry }).embedRegistry;
  if (!registry) return () => {};

  const creator: EmbedCreator = (ctx, file) => new TikzEmbedComponent(ctx, file);

  if (typeof registry.registerExtensions === "function") {
    registry.registerExtensions(["tikzjs"], creator);
    return () => {
      if (typeof registry.unregisterExtensions === "function") {
        registry.unregisterExtensions(["tikzjs"]);
      } else if (registry.embedByExtension) {
        delete registry.embedByExtension["tikzjs"];
      }
    };
  }

  if (typeof registry.registerExtension === "function") {
    registry.registerExtension("tikzjs", creator);
    return () => {
      registry.unregisterExtension?.("tikzjs");
    };
  }

  if (registry.embedByExtension) {
    registry.embedByExtension["tikzjs"] = creator;
    return () => {
      if (registry.embedByExtension) {
        delete registry.embedByExtension["tikzjs"];
      }
    };
  }

  return () => {};
}
