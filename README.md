<p align="center">
  <img src="static/icon.png" alt="MarkHarbor" width="96" height="96" />
</p>

# MarkHarbor

> **Every Markdown document, cleanly anchored — Arabic & English BiDi preserved.**

عارض ملفات Markdown بسيط وسريع يعمل بدون إنترنت مع حفظ تلقائي لاتجاه الكتابة (عربي RTL / إنجليزي LTR).

A standalone, 100% offline native Markdown viewer for **Linux (GTK3 + WebKit2GTK)** and **Windows (Edge WebView2)** with automatic BiDi (RTL / LTR) direction preservation — no Chrome, no Electron, no browser dependency.

## Features

- **Smart BiDi (Auto RTL / LTR)**: Detects direction per heading, paragraph, list, blockquote, and table — Arabic blocks flow right-to-left while English blocks flow left-to-right in the same document.
- **Code Blocks Protected**: Fenced code blocks (`<pre>`) and inline code (`code`) are always LTR and isolated so paths, commands, and flags never scramble inside Arabic sentences.
- **Manual Override**: One-click switch between **Auto**, **RTL**, and **LTR** in the top toolbar.
- **Standalone Native App**: Built with Python stdlib + GTK3 + WebKit2GTK — zero Chrome or Electron dependency, low memory footprint, and clean shutdown when you close the window.
- **Live Auto-Reload**: Automatically refreshes when the file is saved on disk, preserving scroll position.
- **Navigation**: Clickable Table of Contents (TOC) with active section highlighting, in-document Find (`Ctrl+F`), sibling `.md` files in the same folder, recent files, native file dialog (`Ctrl+O`), Open in Editor button, and drag-and-drop.
- **Offline Syntax Highlighting & Security**: Zero-dependency code highlighting (Python, JS/TS, Bash, JSON, SQL, XML/HTML, YAML, CSS) and built-in HTML/XSS sanitization.
- **Themes, Zoom & Print**: Light / Dark / Sepia themes, font size controls (`A-` / `A+` or `Ctrl+`/`Ctrl-`/`Ctrl+0`), and clean Print / Export to PDF (`Ctrl+P`).

## Install

### Windows (Standalone `.exe`)

1. Download `MarkHarbor-<version>-win64.exe` from [GitHub Releases](https://github.com/azmykn/MarkHarbor/releases/latest).
2. Double-click to run — no Python or installation required (uses Windows' built-in Edge WebView2).
3. Right-click any `.md` file → **Open with → Choose another app → MarkHarbor.exe** (and check *"Always use this app"*).

### Linux — Debian / Ubuntu `.deb` Package (Recommended)

Download the latest `.deb` from [GitHub Releases](https://github.com/azmykn/MarkHarbor/releases/latest) and install:

```bash
sudo apt install ./markharbor_*.deb
```

### Option 2 — From Source

```bash
git clone https://github.com/azmykn/MarkHarbor.git
cd MarkHarbor
bash install.sh
```

This installs:
- CLI commands: `markharbor` and `mdview`
- Desktop launcher (`MarkHarbor`) and sets it as the default handler for `.md` files.

## Updates & Releases

MarkHarbor checks GitHub Releases quietly in the background (when online) and shows an `↑ vX.Y.Z` badge in the toolbar whenever a new release is available.

From the terminal:

```bash
markharbor --version
markharbor --check-update
markharbor --update
```

To publish a new release (for maintainers):

```bash
# Update APP_VERSION in md_viewer.py, commit, then tag & push:
git tag v1.3.0
git push origin v1.3.0
```

GitHub Actions automatically builds `markharbor_<version>_all.deb`, `markharbor-<version>.tar.gz`, and `SHA256SUMS.txt` and publishes the GitHub Release.

## Usage

```bash
# Open a specific file
markharbor path/to/file.md
# or
mdview path/to/file.md

# Open empty window (then click Open or Drag & Drop)
markharbor
```

Or double-click any `.md` file from your file manager.

## License

MIT
