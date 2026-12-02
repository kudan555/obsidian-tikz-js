import esbuild from "esbuild";
import fs from "fs";
import path from "path";
import process from "process";

const prod = process.argv[2] === "production";
const vaultPluginDir = path.resolve(
  "C:/Users/kutus/Documents/Obsidian/Personal/.obsidian/plugins/tikz-js"
);

function syncToVault() {
  if (process.env.CI || process.platform !== "win32") return;
  if (!fs.existsSync(path.dirname(vaultPluginDir))) return;
  fs.mkdirSync(vaultPluginDir, { recursive: true });
  for (const file of ["main.js", "manifest.json", "styles.css"]) {
    if (fs.existsSync(file)) {
      fs.copyFileSync(file, path.join(vaultPluginDir, file));
    }
  }
  console.log(`[tikz-js] Synced to ${vaultPluginDir}`);
}

const context = await esbuild.context({
  entryPoints: ["src/main.ts"],
  bundle: true,
  external: [
    "obsidian",
    "electron",
    "@codemirror/autocomplete",
    "@codemirror/collab",
    "@codemirror/commands",
    "@codemirror/language",
    "@codemirror/lint",
    "@codemirror/search",
    "@codemirror/state",
    "@codemirror/view",
    "@lezer/common",
    "@lezer/highlight",
    "@lezer/lr",
  ],
  format: "cjs",
  target: "es2020",
  logLevel: "info",
  sourcemap: prod ? false : "inline",
  treeShaking: true,
  outfile: "main.js",
  plugins: [
    {
      name: "sync-vault",
      setup(build) {
        build.onEnd((result) => {
          if (result.errors.length === 0) {
            syncToVault();
          }
        });
      },
    },
  ],
});

if (prod) {
  await context.rebuild();
  process.exit(0);
} else {
  await context.watch();
}
