#!/usr/bin/python3
"""
MarkHarbor — Standalone native GTK + WebKitGTK offline BiDi Markdown viewer for Linux.

Features:
- 100% standalone native desktop window (GTK3 + WebKit2GTK, no Chrome/browser required)
- Smart RTL/LTR BiDi handling for Arabic, English, and mixed documents
- Live auto-reload when the file changes on disk
- Relative image serving and relative .md link navigation
- Native file chooser dialog + drag-and-drop support
- Native Print / Save to PDF support
- Clean lifecycle: embedded local server shuts down automatically when the window closes
"""

import argparse
import json
import mimetypes
import os
import shutil
import subprocess
import sys
import threading
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

APP_NAME = "MarkHarbor"
APP_ID = "io.github.azmykn.MarkHarbor"
APP_VERSION = "1.3.0"
GITHUB_REPO = "azmykn/MarkHarbor"
RELEASES_API_URL = f"https://api.github.com/repos/{GITHUB_REPO}/releases/latest"
RELEASES_PAGE_URL = f"https://github.com/{GITHUB_REPO}/releases/latest"
DEFAULT_HOST = "127.0.0.1"

IS_WINDOWS = sys.platform.startswith("win")
IS_FROZEN = bool(getattr(sys, "frozen", False))

BASE_DIR = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))
REPO_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
CONFIG_DIR = (
    Path(os.environ.get("APPDATA", str(Path.home()))) / "MarkHarbor"
    if IS_WINDOWS
    else Path.home() / ".config" / "markharbor"
)
RECENT_FILE = CONFIG_DIR / "recent.json"
MAX_RECENT = 20

MD_EXTENSIONS = {".md", ".markdown", ".mdown", ".mkd", ".mkdn", ".txt"}


def load_recent() -> list[str]:
    """Load recent file paths that still exist on disk."""
    try:
        if RECENT_FILE.exists():
            data = json.loads(RECENT_FILE.read_text(encoding="utf-8"))
            if isinstance(data, list):
                return [p for p in data if isinstance(p, str) and os.path.isfile(p)][:MAX_RECENT]
    except Exception:
        pass
    return []


def add_recent(file_path: str) -> None:
    """Record a file path at the top of the recent files list."""
    try:
        abs_path = os.path.abspath(file_path)
        if not os.path.isfile(abs_path):
            return
        recent = [p for p in load_recent() if p != abs_path]
        recent.insert(0, abs_path)
        CONFIG_DIR.mkdir(parents=True, exist_ok=True)
        RECENT_FILE.write_text(json.dumps(recent[:MAX_RECENT], indent=2), encoding="utf-8")
    except Exception:
        pass


def get_sibling_md_files(dir_path: str) -> list[dict]:
    """List Markdown files in the same directory for quick switching."""
    siblings = []
    try:
        entries = sorted(os.scandir(dir_path), key=lambda e: e.name.lower())
        for entry in entries:
            if entry.is_file() and Path(entry.name).suffix.lower() in MD_EXTENSIONS:
                siblings.append({"name": entry.name, "path": entry.path})
            if len(siblings) >= 100:
                break
    except Exception:
        pass
    return siblings


def parse_version(version_str: str) -> tuple[int, ...]:
    """Parse a semantic version string like 'v1.2.0' into a comparable int tuple."""
    cleaned = (version_str or "").strip().lstrip("vV").split("-", 1)[0]
    parts = []
    for seg in cleaned.split("."):
        try:
            parts.append(int(seg))
        except ValueError:
            parts.append(0)
    return tuple(parts) or (0,)


def is_git_install() -> bool:
    """Return True if MarkHarbor is running from a git checkout."""
    if IS_FROZEN:
        return False
    return (REPO_DIR / ".git").exists() and shutil.which("git") is not None


def check_for_updates(timeout: float = 4.0) -> dict:
    """Check GitHub Releases for a newer version (fails gracefully when offline)."""
    result = {
        "current": APP_VERSION,
        "latest": APP_VERSION,
        "has_update": False,
        "release_url": RELEASES_PAGE_URL,
        "deb_url": None,
        "win_exe_url": None,
        "platform": "windows" if IS_WINDOWS else "linux",
        "notes": "",
        "is_git_repo": is_git_install(),
        "offline": False,
    }
    req = urllib.request.Request(
        RELEASES_API_URL,
        headers={
            "Accept": "application/vnd.github+json",
            "User-Agent": f"MarkHarbor/{APP_VERSION}",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        tag = str(data.get("tag_name") or "").strip()
        latest = tag.lstrip("vV") or APP_VERSION
        result["latest"] = latest
        result["release_url"] = data.get("html_url") or RELEASES_PAGE_URL
        result["notes"] = (data.get("body") or "")[:1500]
        result["has_update"] = parse_version(latest) > parse_version(APP_VERSION)
        for asset in data.get("assets") or []:
            name = str(asset.get("name") or "").lower()
            url = asset.get("browser_download_url")
            if name.endswith(".deb"):
                result["deb_url"] = url
            elif name.endswith(".exe"):
                result["win_exe_url"] = url
    except urllib.error.HTTPError as exc:
        if exc.code == 404:
            result["no_releases"] = True
        else:
            result["offline"] = True
    except Exception:
        result["offline"] = True
    return result


def apply_git_update() -> dict:
    """Update a git-based installation using fast-forward pull + install.sh."""
    if not is_git_install():
        return {
            "ok": False,
            "error": "Not a git installation. Download the latest release from GitHub.",
            "release_url": RELEASES_PAGE_URL,
        }
    try:
        pull = subprocess.run(
            ["git", "-C", str(REPO_DIR), "pull", "--ff-only"],
            capture_output=True,
            text=True,
            check=False,
        )
        if pull.returncode != 0:
            return {"ok": False, "error": (pull.stderr or pull.stdout).strip() or "git pull failed"}
        install_script = REPO_DIR / "install.sh"
        if not IS_WINDOWS and install_script.is_file():
            subprocess.run(["bash", str(install_script)], capture_output=True, text=True, check=False)
        return {"ok": True, "output": (pull.stdout or "Updated successfully").strip()}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def read_text_safely(file_path: str) -> str:
    """Read a text file with UTF-8 fallback to Windows-1256 (Arabic) / latin-1."""
    for encoding in ("utf-8-sig", "utf-8", "cp1256", "latin-1"):
        try:
            with open(file_path, "r", encoding=encoding) as f:
                return f.read()
        except UnicodeDecodeError:
            continue
    with open(file_path, "r", encoding="utf-8", errors="replace") as f:
        return f.read()


# Active GUI application references (used for clean in-app restart & file dialogs)
_ACTIVE_GTK_APP = None
_ACTIVE_WEBVIEW_WINDOW = None


class MDViewerHandler(BaseHTTPRequestHandler):
    """Embedded HTTP request handler for MarkHarbor UI and local file APIs."""

    def log_message(self, format: str, *args) -> None:
        if os.environ.get("MARKHARBOR_DEBUG"):
            super().log_message(format, *args)

    def _send_json(self, payload: dict, status: int = 200) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _send_bytes(self, data: bytes, content_type: str, status: int = 200) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        if path == "/api/ping":
            self._send_json({"app": "markharbor", "version": APP_VERSION})
            return

        if path == "/api/check-update":
            self._send_json(check_for_updates())
            return

        if path == "/api/recent":
            items = [
                {"path": p, "name": os.path.basename(p), "dir": os.path.dirname(p)}
                for p in load_recent()
            ]
            self._send_json({"recent": items})
            return

        if path == "/api/file":
            raw_path = qs.get("path", [""])[0]
            if not raw_path:
                self._send_json({"error": "Missing 'path' parameter"}, status=400)
                return
            abs_path = os.path.abspath(os.path.expanduser(raw_path))
            if not os.path.isfile(abs_path):
                self._send_json({"error": f"File not found: {abs_path}"}, status=404)
                return
            try:
                stat = os.stat(abs_path)
                content = read_text_safely(abs_path)
                add_recent(abs_path)
                dir_path = os.path.dirname(abs_path)
                self._send_json(
                    {
                        "path": abs_path,
                        "name": os.path.basename(abs_path),
                        "dir": dir_path,
                        "content": content,
                        "mtime": stat.st_mtime,
                        "size": stat.st_size,
                        "siblings": get_sibling_md_files(dir_path),
                    }
                )
            except Exception as exc:
                self._send_json({"error": str(exc)}, status=500)
            return

        if path == "/api/mtime":
            raw_path = qs.get("path", [""])[0]
            if not raw_path or not os.path.isfile(raw_path):
                self._send_json({"exists": False})
                return
            try:
                stat = os.stat(raw_path)
                self._send_json({"exists": True, "mtime": stat.st_mtime, "size": stat.st_size})
            except Exception:
                self._send_json({"exists": False})
            return

        if path == "/api/asset":
            base_dir = qs.get("base", [""])[0]
            rel_path = qs.get("rel", [""])[0]
            if not base_dir or not rel_path:
                self._send_json({"error": "Missing asset parameters"}, status=400)
                return
            target = os.path.abspath(os.path.join(base_dir, urllib.parse.unquote(rel_path)))
            if not os.path.isfile(target):
                self._send_json({"error": "Asset not found"}, status=404)
                return
            ctype, _ = mimetypes.guess_type(target)
            try:
                with open(target, "rb") as f:
                    data = f.read()
                self._send_bytes(data, ctype or "application/octet-stream")
            except Exception as exc:
                self._send_json({"error": str(exc)}, status=500)
            return

        if path == "/" or path == "/index.html":
            file_path = STATIC_DIR / "index.html"
        elif path.startswith("/static/"):
            rel = path[len("/static/"):]
            file_path = (STATIC_DIR / rel).resolve()
            if not str(file_path).startswith(str(STATIC_DIR.resolve())):
                self._send_json({"error": "Forbidden"}, status=403)
                return
        else:
            self._send_json({"error": "Not found"}, status=404)
            return

        if not file_path.is_file():
            self._send_json({"error": "Static file not found"}, status=404)
            return

        ctype, _ = mimetypes.guess_type(str(file_path))
        if file_path.suffix == ".js":
            ctype = "application/javascript; charset=utf-8"
        elif file_path.suffix == ".css":
            ctype = "text/css; charset=utf-8"
        elif file_path.suffix == ".html":
            ctype = "text/html; charset=utf-8"
        elif file_path.suffix == ".svg":
            ctype = "image/svg+xml"
        elif file_path.suffix == ".png":
            ctype = "image/png"

        self._send_bytes(file_path.read_bytes(), ctype or "application/octet-stream")

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/pick":
            content_len = int(self.headers.get("Content-Length", "0") or "0")
            body = self.rfile.read(content_len) if content_len > 0 else b"{}"
            try:
                payload = json.loads(body.decode("utf-8")) if body else {}
            except Exception:
                payload = {}
            start_dir = payload.get("dir", "")
            picked = open_native_file_dialog(start_dir)
            if picked:
                self._send_json({"path": picked})
            else:
                self._send_json({"path": None, "cancelled": True})
            return

        if parsed.path == "/api/open-editor":
            content_len = int(self.headers.get("Content-Length", "0") or "0")
            body = self.rfile.read(content_len) if content_len > 0 else b"{}"
            try:
                payload = json.loads(body.decode("utf-8")) if body else {}
            except Exception:
                payload = {}
            target = payload.get("path", "")
            if not target or not os.path.isfile(target):
                self._send_json({"error": "File not found"}, status=404)
                return
            editor = open_in_editor(target)
            if editor:
                self._send_json({"ok": True, "editor": editor})
            else:
                self._send_json({"error": "No editor found on system"}, status=500)
            return

        if parsed.path == "/api/apply-update":
            res = apply_git_update()
            self._send_json(res, status=200 if res.get("ok") else 400)
            return

        if parsed.path == "/api/restart":
            content_len = int(self.headers.get("Content-Length", "0") or "0")
            body = self.rfile.read(content_len) if content_len > 0 else b"{}"
            try:
                payload = json.loads(body.decode("utf-8")) if body else {}
            except Exception:
                payload = {}
            target_file = payload.get("file") or ""
            cmd = [sys.executable] if IS_FROZEN else [sys.executable, str(Path(__file__).resolve())]
            if target_file and os.path.isfile(target_file):
                cmd.append(target_file)
            popen_kwargs = {"stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL}
            if not IS_WINDOWS:
                popen_kwargs["start_new_session"] = True
            subprocess.Popen(cmd, **popen_kwargs)
            self._send_json({"ok": True})
            if _ACTIVE_GTK_APP is not None:
                try:
                    from gi.repository import GLib
                    GLib.timeout_add(150, _ACTIVE_GTK_APP.quit)
                except Exception:
                    pass
            elif _ACTIVE_WEBVIEW_WINDOW is not None:
                threading.Timer(0.15, _ACTIVE_WEBVIEW_WINDOW.destroy).start()
            return

        self._send_json({"error": "Not found"}, status=404)


def open_in_editor(file_path: str) -> str | None:
    """Open the given file in a code/text editor without looping back into MarkHarbor."""
    candidates: list[str] = []
    for env_var in ("VISUAL", "EDITOR"):
        val = (os.environ.get(env_var) or "").strip()
        if val:
            candidates.append(val.split()[0])
    if IS_WINDOWS:
        candidates.extend(["cursor", "code", "notepad++", "notepad"])
    else:
        candidates.extend([
            "cursor",
            "code",
            "codium",
            "gnome-text-editor",
            "gedit",
            "kate",
            "mousepad",
            "xed",
            "subl",
        ])
    seen = set()
    for name in candidates:
        if name in seen or name in ("markharbor", "mdview", "md_viewer.py"):
            continue
        seen.add(name)
        exe = shutil.which(name)
        if exe:
            popen_kwargs = {"stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL}
            if not IS_WINDOWS:
                popen_kwargs["start_new_session"] = True
            subprocess.Popen([exe, file_path], **popen_kwargs)
            return os.path.basename(exe)
    return None


def open_native_file_dialog(start_dir: str = "") -> str | None:
    """Open a native file chooser dialog (WebView2/Tkinter on Windows, zenity/kdialog on Linux)."""
    if IS_WINDOWS:
        if _ACTIVE_WEBVIEW_WINDOW is not None:
            try:
                import webview
                directory = start_dir if (start_dir and os.path.isdir(start_dir)) else str(Path.home())
                picked = _ACTIVE_WEBVIEW_WINDOW.create_file_dialog(
                    webview.OPEN_DIALOG,
                    directory=directory,
                    allow_multiple=False,
                    file_types=("Markdown files (*.md;*.markdown;*.mkd;*.txt)", "All files (*.*)"),
                )
                if picked and len(picked) > 0:
                    return str(picked[0])
                return None
            except Exception:
                pass
        try:
            import tkinter as tk
            from tkinter import filedialog
            root = tk.Tk()
            root.withdraw()
            root.attributes("-topmost", True)
            picked = filedialog.askopenfilename(
                title="Open Markdown File — MarkHarbor",
                initialdir=start_dir if (start_dir and os.path.isdir(start_dir)) else str(Path.home()),
                filetypes=[("Markdown files", "*.md *.markdown *.mkd *.txt"), ("All files", "*.*")],
            )
            root.destroy()
            return picked or None
        except Exception:
            return None

    zenity = shutil.which("zenity")
    if zenity:
        cmd = [
            zenity,
            "--file-selection",
            "--title=Open Markdown File — MarkHarbor",
            "--file-filter=Markdown files (*.md, *.markdown, *.txt) | *.md *.MD *.markdown *.mkd *.txt",
            "--file-filter=All files | *",
        ]
        if start_dir and os.path.isdir(start_dir):
            cmd.append(f"--filename={start_dir.rstrip('/')}/")
        try:
            res = subprocess.run(cmd, capture_output=True, text=True, check=False)
            if res.returncode == 0 and res.stdout.strip():
                return res.stdout.strip()
        except Exception:
            pass
        return None

    kdialog = shutil.which("kdialog")
    if kdialog:
        start = start_dir if (start_dir and os.path.isdir(start_dir)) else str(Path.home())
        try:
            res = subprocess.run(
                [kdialog, "--getopenfilename", start, "*.md *.markdown *.txt | Markdown Files"],
                capture_output=True,
                text=True,
                check=False,
            )
            if res.returncode == 0 and res.stdout.strip():
                return res.stdout.strip()
        except Exception:
            pass
    return None


def start_embedded_server(host: str = DEFAULT_HOST, port: int = 0) -> tuple[ThreadingHTTPServer, int]:
    """Start an embedded localhost HTTP server on a background daemon thread."""
    ThreadingHTTPServer.allow_reuse_address = True
    server = ThreadingHTTPServer((host, port), MDViewerHandler)
    actual_port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, actual_port


def open_external_url(url: str) -> None:
    """Open external http/https/mailto links in the system default handler."""
    if IS_WINDOWS:
        try:
            os.startfile(url)
            return
        except Exception:
            webbrowser.open(url)
            return
    xdg = shutil.which("xdg-open")
    if xdg:
        subprocess.Popen([xdg, url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)


def run_windows_window(url: str) -> int:
    """Run MarkHarbor inside a standalone native Windows Edge WebView2 window."""
    global _ACTIVE_WEBVIEW_WINDOW
    import webview

    storage_dir = CONFIG_DIR / "webview2"
    storage_dir.mkdir(parents=True, exist_ok=True)
    window = webview.create_window(
        APP_NAME,
        url,
        width=1180,
        height=820,
        min_size=(640, 480),
        text_select=True,
    )
    _ACTIVE_WEBVIEW_WINDOW = window
    webview.start(
        gui="edgechromium",
        private_mode=False,
        storage_path=str(storage_dir),
        debug=bool(os.environ.get("MARKHARBOR_DEBUG")),
    )
    return 0


def run_native_window(url: str) -> int:
    """Run MarkHarbor inside a standalone native window (WebView2 on Windows, GTK3+WebKit2GTK on Linux)."""
    if IS_WINDOWS:
        return run_windows_window(url)
    import gi

    gi.require_version("Gtk", "3.0")
    gi.require_version("WebKit2", "4.1")
    from gi.repository import Gio, GLib, Gtk, WebKit2

    GLib.set_application_name(APP_NAME)
    GLib.set_prgname(APP_ID)

    class MarkHarborApp(Gtk.Application):
        def __init__(self, start_url: str):
            super().__init__(
                application_id=APP_ID,
                flags=Gio.ApplicationFlags.NON_UNIQUE,
            )
            self.start_url = start_url
            self.window = None

        def do_activate(self):
            if self.window is not None:
                self.window.present()
                return

            win = Gtk.ApplicationWindow(application=self, title=APP_NAME)
            win.set_default_size(1180, 820)
            win.set_position(Gtk.WindowPosition.CENTER)

            icon_png = STATIC_DIR / "icon.png"
            if icon_png.is_file():
                try:
                    win.set_icon_from_file(str(icon_png))
                except Exception:
                    pass

            # Persistent WebKit data directory (localStorage for theme, dir mode, font size)
            data_dir = CONFIG_DIR / "webkit-data"
            cache_dir = CONFIG_DIR / "webkit-cache"
            data_dir.mkdir(parents=True, exist_ok=True)
            cache_dir.mkdir(parents=True, exist_ok=True)

            data_mgr = WebKit2.WebsiteDataManager(
                base_data_directory=str(data_dir),
                base_cache_directory=str(cache_dir),
            )
            context = WebKit2.WebContext.new_with_website_data_manager(data_mgr)
            webview = WebKit2.WebView.new_with_context(context)

            settings = webview.get_settings()
            settings.set_enable_javascript(True)
            settings.set_javascript_can_access_clipboard(True)
            settings.set_enable_smooth_scrolling(True)
            settings.set_enable_developer_extras(bool(os.environ.get("MARKHARBOR_DEBUG")))

            # Sync native window title with document title
            def on_title_changed(view, _param):
                title = view.get_title()
                if title:
                    win.set_title(title)

            webview.connect("notify::title", on_title_changed)

            # Open external links in default browser instead of navigating away
            def on_decide_policy(view, decision, decision_type):
                if decision_type in (
                    WebKit2.PolicyDecisionType.NAVIGATION_ACTION,
                    WebKit2.PolicyDecisionType.NEW_WINDOW_ACTION,
                ):
                    nav = decision.get_navigation_action()
                    req = nav.get_request()
                    uri = req.get_uri() or ""
                    if uri.startswith(("http://127.0.0.1:", "http://localhost:")):
                        return False
                    if uri.startswith(("http://", "https://", "mailto:")):
                        open_external_url(uri)
                        decision.ignore()
                        return True
                return False

            webview.connect("decide-policy", on_decide_policy)

            # Support window.print() with native GTK Print / Save PDF dialog
            def on_print(view, print_operation):
                print_operation.run_dialog(win)
                return True

            webview.connect("print", on_print)

            webview.load_uri(self.start_url)
            win.add(webview)
            win.show_all()
            self.window = win

    global _ACTIVE_GTK_APP
    app = MarkHarborApp(url)
    _ACTIVE_GTK_APP = app
    return app.run(None)


def main() -> int:
    parser = argparse.ArgumentParser(description="MarkHarbor — Offline BiDi Markdown viewer.")
    parser.add_argument("file", nargs="?", help="Path to a Markdown file to open.")
    parser.add_argument("--port", type=int, default=0, help="Local server port (default: auto ephemeral port).")
    parser.add_argument("--serve-only", action="store_true", help="Run HTTP server only without opening a native window.")
    parser.add_argument("--version", action="store_true", help="Print MarkHarbor version and exit.")
    parser.add_argument("--check-update", action="store_true", help="Check GitHub Releases for a newer version.")
    parser.add_argument("--update", action="store_true", help="Update MarkHarbor if a newer release is available.")
    args = parser.parse_args()

    if args.version:
        print(f"MarkHarbor v{APP_VERSION}")
        return 0

    if args.check_update:
        info = check_for_updates()
        if info.get("no_releases"):
            print(f"MarkHarbor v{info['current']} (no GitHub Releases published yet)")
            return 0
        if info["offline"]:
            print(f"MarkHarbor v{info['current']} (could not reach GitHub Releases)")
            return 1
        if info["has_update"]:
            print(f"Update available: v{info['current']} -> v{info['latest']}")
            print(f"Release: {info['release_url']}")
            if info["deb_url"]:
                print(f"Package: {info['deb_url']}")
            return 0
        print(f"MarkHarbor v{info['current']} is up to date.")
        return 0

    if args.update:
        info = check_for_updates()
        if not info["offline"] and not info["has_update"]:
            print(f"MarkHarbor v{info['current']} is already up to date.")
            return 0
        if info["is_git_repo"]:
            res = apply_git_update()
            if res["ok"]:
                print(res["output"])
                return 0
            print(f"Update failed: {res['error']}", file=sys.stderr)
            return 1
        print(f"Download the latest release from: {info['release_url']}")
        if info["deb_url"]:
            print(f"Debian package: {info['deb_url']}")
        return 0

    file_param = ""
    if args.file:
        abs_file = os.path.abspath(os.path.expanduser(args.file))
        file_param = f"?file={urllib.parse.quote(abs_file)}"

    if args.serve_only:
        port = args.port or 18765
        ThreadingHTTPServer.allow_reuse_address = True
        server = ThreadingHTTPServer((DEFAULT_HOST, port), MDViewerHandler)
        print(f"MarkHarbor server running at http://{DEFAULT_HOST}:{port}/{file_param}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            server.server_close()
        return 0

    server, port = start_embedded_server(DEFAULT_HOST, args.port)
    url = f"http://{DEFAULT_HOST}:{port}/{file_param}"
    try:
        return run_native_window(url)
    finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    raise SystemExit(main())
