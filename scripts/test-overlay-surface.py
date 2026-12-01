#!/usr/bin/env python3
"""Render the shared overlay in real WebKitGTK. Run with xvfb-run -a /usr/bin/python3.

Uses installed GTK/WebKit introspection and the project's existing frontend build tools.
The IPC fixture contains synthetic data; no Murmur profile or speech engine is used.
"""
import argparse
import json
import math
from pathlib import Path
import subprocess

import gi

gi.require_version('Gtk', '3.0')
gi.require_version('Gdk', '3.0')
gi.require_version('WebKit2', '4.1')
from gi.repository import Gdk, GLib, Gtk, WebKit2  # noqa: E402


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--evidence', type=Path)
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    html = subprocess.check_output(['node', 'scripts/tests/overlay-surface.mjs'], cwd=root, text=True)
    window = Gtk.Window(title='Murmur overlay rendering test')
    window.set_type_hint(Gdk.WindowTypeHint.UTILITY)
    window.set_decorated(False)
    window.set_resizable(False)
    window.set_default_size(608, 160)
    messages = WebKit2.UserContentManager()
    webview = WebKit2.WebView(user_content_manager=messages)
    webview.set_background_color(Gdk.RGBA(0, 0, 0, 0))
    window.add(webview)
    result = {'error': 'Native rendering test timed out'}

    def resize(_manager, message):
        size = json.loads(message.get_js_value().to_string())
        width, height = (max(40, math.ceil(size[key])) for key in ('width', 'height'))
        window.set_default_size(width, height)
        window.set_size_request(width, height)
        window.resize(width, height)

    def finish(_manager, message):
        nonlocal result
        result = json.loads(message.get_js_value().to_string())
        Gtk.main_quit()

    for name, callback in [('resize', resize), ('result', finish)]:
        messages.register_script_message_handler(name)
        messages.connect('script-message-received::' + name, callback)
    webview.load_html(html, root.as_uri() + '/')
    window.show_all()
    timeout = GLib.timeout_add_seconds(90, lambda: (Gtk.main_quit(), False)[1])
    Gtk.main()
    GLib.source_remove(timeout)
    window.destroy()
    if args.evidence:
        args.evidence.parent.mkdir(parents=True, exist_ok=True)
        args.evidence.write_text(json.dumps(result, indent=2) + '\n')
    if 'error' in result:
        raise AssertionError(result)
    print(f"PASS: {len(result['passed'])} native WebKit state/theme/scale checks, transparent panels, styled buttons and measured sizing")


if __name__ == '__main__':
    main()
