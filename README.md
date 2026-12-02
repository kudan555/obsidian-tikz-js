# TikZ-JS Live (Obsidian Plugin)

Write **TikZ-like syntax directly inside JavaScript objects** (`tikz\`...\``) to create real-time 60fps interactive physics & mechanism diagrams in Obsidian, and embed them anywhere with `![[diagram.tikzjs]]`.

## Features
- **Dedicated `.tikzjs` split-pane editor**: Code on the left (never collapses on blur), real-time 60fps preview on the right.
- **Native `![[*.tikzjs]]` embedding**: Embed interactive diagrams in any Markdown note (Reading View & Live Preview), with live auto-reload when the source file changes.
- **TikZ-like syntax inside JS**: Supports `\draw`, `\fill`, `\filldraw`, `\node`, `\coordinate`, `--`, `rectangle`, `circle`, `ellipse`, `arc`, `controls`, `decorate, decoration={coil|zigzag, ...}`, `pattern=north east lines`, xcolor mixing (`blue!70!black`), arrows (`->`), and Obsidian's built-in MathJax for `$...$` LaTeX labels.
- **Export**: 1-click **SVG** and **GIF** export directly into your Vault.
- **Mobile compatible**: Pure JS + SVG (`isDesktopOnly: false`), no external TeX installation required.

## Install via BRAT
1. Install the **BRAT** community plugin in Obsidian.
2. Open BRAT settings → **Add Beta plugin**.
3. Enter this repository URL and click **Add Plugin**.
4. Enable **TikZ-JS Live** in Community Plugins.
