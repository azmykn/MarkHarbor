#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_ID="io.github.azmykn.MarkHarbor"

# Read version from md_viewer.py (or accept override as $1)
VERSION="${1:-$(grep -oP 'APP_VERSION\s*=\s*"\K[^"]+' "$SCRIPT_DIR/md_viewer.py")}"
VERSION="${VERSION#v}"

DIST_DIR="$SCRIPT_DIR/dist"
PKG_NAME="markharbor"
STAGE_DIR="$(mktemp -d)"
trap 'rm -rf "$STAGE_DIR"' EXIT

PKG_ROOT="$STAGE_DIR/${PKG_NAME}_${VERSION}_all"
mkdir -p \
    "$PKG_ROOT/DEBIAN" \
    "$PKG_ROOT/usr/share/markharbor/static" \
    "$PKG_ROOT/usr/bin" \
    "$PKG_ROOT/usr/share/applications" \
    "$PKG_ROOT/usr/share/icons/hicolor/512x512/apps"

# Copy app files
cp "$SCRIPT_DIR/md_viewer.py" "$PKG_ROOT/usr/share/markharbor/md_viewer.py"
chmod 0755 "$PKG_ROOT/usr/share/markharbor/md_viewer.py"
cp -r "$SCRIPT_DIR/static/"* "$PKG_ROOT/usr/share/markharbor/static/"

# CLI symlinks
ln -s /usr/share/markharbor/md_viewer.py "$PKG_ROOT/usr/bin/markharbor"
ln -s /usr/share/markharbor/md_viewer.py "$PKG_ROOT/usr/bin/mdview"

# Icon
cp "$SCRIPT_DIR/static/icon.png" "$PKG_ROOT/usr/share/icons/hicolor/512x512/apps/markharbor.png"

# Desktop entry
cat > "$PKG_ROOT/usr/share/applications/${APP_ID}.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=MarkHarbor
GenericName=Markdown Viewer
Comment=Standalone offline Markdown viewer with automatic Arabic/English BiDi direction
Exec=/usr/bin/python3 /usr/share/markharbor/md_viewer.py %f
Icon=markharbor
Terminal=false
Categories=Office;Utility;TextTools;
MimeType=text/markdown;text/x-markdown;
StartupNotify=true
StartupWMClass=${APP_ID}
EOF

# Debian control metadata
cat > "$PKG_ROOT/DEBIAN/control" <<EOF
Package: ${PKG_NAME}
Version: ${VERSION}
Section: text
Priority: optional
Architecture: all
Maintainer: Azmy <mask.azmy@gmail.com>
Homepage: https://github.com/azmykn/MarkHarbor
Depends: python3, python3-gi, gir1.2-gtk-3.0, gir1.2-webkit2-4.1
Recommends: zenity
Description: Offline BiDi-aware Markdown viewer for Linux
 MarkHarbor is a standalone native GTK3 + WebKit2GTK Markdown viewer
 with automatic Arabic/English RTL/LTR direction preservation, live reload,
 offline syntax highlighting, in-document search, and PDF printing.
EOF

# Post-install script to refresh icon/desktop caches
cat > "$PKG_ROOT/DEBIAN/postinst" <<'EOF'
#!/bin/sh
set -e
if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database /usr/share/applications >/dev/null 2>&1 || true
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
    gtk-update-icon-cache -f -t /usr/share/icons/hicolor >/dev/null 2>&1 || true
fi
EOF
chmod 0755 "$PKG_ROOT/DEBIAN/postinst"

mkdir -p "$DIST_DIR"
OUT_DEB="$DIST_DIR/${PKG_NAME}_${VERSION}_all.deb"
dpkg-deb --build --root-owner-group "$PKG_ROOT" "$OUT_DEB"
echo "Built package: $OUT_DEB"
