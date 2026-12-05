#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_SCRIPT="$SCRIPT_DIR/md_viewer.py"
ICON_PATH="$SCRIPT_DIR/static/icon.png"
APP_ID="io.github.azmykn.MarkHarbor"

chmod +x "$APP_SCRIPT"

# 1. Install CLI symlinks (~/.local/bin/markharbor and ~/.local/bin/mdview)
mkdir -p "$HOME/.local/bin"
ln -sf "$APP_SCRIPT" "$HOME/.local/bin/markharbor"
ln -sf "$APP_SCRIPT" "$HOME/.local/bin/mdview"

# 2. Install icon into user icon theme so GNOME dock/taskbar displays it reliably
ICON_DIR="$HOME/.local/share/icons/hicolor/512x512/apps"
mkdir -p "$ICON_DIR"
rm -f "$HOME/.local/share/icons/hicolor/scalable/apps/markharbor.svg"
cp "$ICON_PATH" "$ICON_DIR/markharbor.png"
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
    gtk-update-icon-cache -f -t "$HOME/.local/share/icons/hicolor" 2>/dev/null || true
fi

# 3. Install Desktop Entry matching GTK Application ID for Wayland taskbar icon matching
mkdir -p "$HOME/.local/share/applications"
rm -f "$HOME/.local/share/applications/md-viewer.desktop"
rm -f "$HOME/.local/share/applications/markharbor.desktop"
cat > "$HOME/.local/share/applications/${APP_ID}.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=MarkHarbor
GenericName=Markdown Viewer
Comment=Standalone offline Markdown viewer with automatic Arabic/English BiDi direction
Exec=/usr/bin/python3 "$APP_SCRIPT" %f
Icon=markharbor
Terminal=false
Categories=Office;Utility;TextTools;
MimeType=text/markdown;text/x-markdown;
StartupNotify=true
StartupWMClass=${APP_ID}
EOF

if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database "$HOME/.local/share/applications" || true
fi

# 4. Set as default handler for Markdown files
if command -v xdg-mime >/dev/null 2>&1; then
    xdg-mime default "${APP_ID}.desktop" text/markdown || true
    xdg-mime default "${APP_ID}.desktop" text/x-markdown || true
fi

echo "MarkHarbor installed successfully!"
echo "  CLI:     markharbor <file.md>  (or: mdview <file.md>)"
echo "  Desktop: MarkHarbor (${APP_ID}.desktop — native GTK + WebKitGTK app)"
