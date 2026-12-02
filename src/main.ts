import { loadMathJax, MarkdownRenderChild, Notice, Plugin, TFile } from "obsidian";
import { TikzJsRunner } from "./runtime";
import { createTikzEmbedExtension, TikzEmbedRenderChild } from "./tikzEmbed";
import { TikzJsFileView, VIEW_TYPE_TIKZ_JS_FILE } from "./tikzFileView";

const DEFAULT_TIKZJS_TEMPLATE = `scene.viewBox(-2.2, -1.5, 5.8, 3.8);
scene.grid(true);

const L1 = 1.5, L2 = 4.0, L3 = 2.8, D = 3.8;
const omega = ui.slider("ω", -3, 3, 1.2, 0.1);

const ground = tikz\`
  \\fill[pattern=north east lines, pattern color=black!55] (-0.48,-0.52) rectangle (0.48,-0.74);
  \\draw[semithick, black!80] (-0.48,-0.52) -- (0.48,-0.52);
  \\draw[semithick, fill=white, draw=black!80] (-0.3,-0.52) -- (0,0) -- (0.3,-0.52) -- cycle;
\`;

const crank = tikz\`
  \\draw[line width=5pt, blue!15, line cap=round] (0,0) -- (\${L1},0);
  \\draw[thick, blue!70!black, line cap=round]    (0,0) -- (\${L1},0);
\`;

const coupler = tikz\`
  \\draw[line width=5pt, black!10, line cap=round] (0,0) -- (\${L2},0);
  \\draw[thick, black!85, line cap=round]          (0,0) -- (\${L2},0);
\`;

const rocker = tikz\`
  \\draw[line width=5pt, teal!15, line cap=round] (0,0) -- (\${L3},0);
  \\draw[thick, teal!70!black, line cap=round]    (0,0) -- (\${L3},0);
\`;

const pin = tikz\`
  \\draw[semithick, fill=white, draw=black!85] (0,0) circle (0.1);
  \\fill[black!85] (0,0) circle (0.025);
\`;

const lblTh1 = tikz\`\\node[blue!70!black] at (0,0) {$\\theta_1$};\`;
const arcObj = tikz\`\`;

const pinA = pin.clone();
const pinB = pin.clone();

scene.add(
  arcObj,
  ground.clone().at(0, 0),
  ground.clone().at(D, 0),
  crank, rocker, coupler,
  pin.clone().at(0, 0), pin.clone().at(D, 0), pinA, pinB,
  lblTh1
);

let th1 = Math.PI / 4;

scene.onDrag((x, y) => {
  th1 = Math.atan2(y, x);
  updatePose();
});

function updatePose() {
  const A = { x: L1 * Math.cos(th1), y: L1 * Math.sin(th1) };
  const B = circleIntersect(A, L2, { x: D, y: 0 }, L3, 1);
  const th2 = Math.atan2(B.y - A.y, B.x - A.x);
  const th3 = Math.atan2(B.y, B.x - D);
  const deg1 = (((th1 * 180) / Math.PI) % 360 + 360) % 360;

  crank.at(0, 0).rotate(th1);
  coupler.at(A).rotate(th2);
  rocker.at(D, 0).rotate(th3);
  pinA.at(A);
  pinB.at(B);

  const mid = (deg1 * Math.PI) / 360;
  lblTh1.at(0.88 * Math.cos(mid), 0.88 * Math.sin(mid));
  arcObj.set(tikz\`
    \\fill[blue!70!black, fill opacity=0.1] (0,0) -- (0.6,0) arc (0:\${deg1}:0.6) -- cycle;
    \\draw[blue!70!black] (0.6,0) arc (0:\${deg1}:0.6);
  \`);
}

onFrame((t, dt) => {
  th1 += omega.value * dt;
  updatePose();
});
`;

class TikzJsCodeBlockChild extends MarkdownRenderChild {
  private runner: TikzJsRunner | null = null;
  private source: string;

  constructor(containerEl: HTMLElement, source: string) {
    super(containerEl);
    this.source = source;
  }

  onload(): void {
    this.runner = new TikzJsRunner(this.containerEl, {
      isLivePreview: false,
      title: "TikZ-JS",
    });
    void loadMathJax().then(() => {
      this.runner?.run(this.source);
    });
  }

  onunload(): void {
    if (this.runner) {
      this.runner.destroy();
      this.runner = null;
    }
  }
}

export default class TikzJsPlugin extends Plugin {
  async onload(): Promise<void> {
    await loadMathJax();

    // 1. Register dedicated .tikzjs split-pane editor view
    this.registerView(VIEW_TYPE_TIKZ_JS_FILE, (leaf) => new TikzJsFileView(leaf));
    this.registerExtensions(["tikzjs"], VIEW_TYPE_TIKZ_JS_FILE);

    // Ribbon & command to create a new .tikzjs diagram file
    this.addRibbonIcon("play-circle", "新規 TikZ-JS 図解 (.tikzjs) を作成", () => {
      void this.createNewTikzJsFile();
    });

    this.addCommand({
      id: "create-new-tikzjs-file",
      name: "新規 TikZ-JS 図解 (.tikzjs) を作成",
      callback: () => {
        void this.createNewTikzJsFile();
      },
    });

    // 2. Render ![[*.tikzjs]] embeds in Reading View
    this.registerMarkdownPostProcessor((el, ctx) => {
      const embeds = el.querySelectorAll<HTMLElement>(".internal-embed");
      embeds.forEach((embed) => {
        const src = embed.getAttribute("src") ?? "";
        const cleanSrc = src.split("#")[0].trim();
        if (!cleanSrc.toLowerCase().endsWith(".tikzjs")) return;

        const targetFile = this.app.metadataCache.getFirstLinkpathDest(cleanSrc, ctx.sourcePath);
        if (targetFile instanceof TFile) {
          ctx.addChild(new TikzEmbedRenderChild(embed, this.app, targetFile));
        }
      });
    });

    // 3. Render ![[*.tikzjs]] embeds in Live Preview
    this.registerEditorExtension(createTikzEmbedExtension(this.app));

    // 4. Keep ```tikz-js fenced code blocks working as well
    this.registerMarkdownCodeBlockProcessor("tikz-js", (source, el, ctx) => {
      ctx.addChild(new TikzJsCodeBlockChild(el, source));
    });
  }

  private async createNewTikzJsFile(): Promise<void> {
    const activeFile = this.app.workspace.getActiveFile();
    const folder = activeFile?.parent?.path ?? "";
    let idx = 1;
    let filePath = "";
    while (true) {
      const name = idx === 1 ? "新規図解.tikzjs" : `新規図解 ${idx}.tikzjs`;
      filePath = folder ? `${folder}/${name}` : name;
      if (!this.app.vault.getAbstractFileByPath(filePath)) break;
      idx++;
    }
    const file = await this.app.vault.create(filePath, DEFAULT_TIKZJS_TEMPLATE);
    const leaf = this.app.workspace.getLeaf(false);
    await leaf.openFile(file);
    new Notice(`作成しました: ${file.path}`);
  }
}
