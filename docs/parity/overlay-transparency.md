# Overlay transparency

Validated on December 1, 2026, on Ubuntu 24.04 / GNOME 46 / X11.
Linux defines the appearance: every surrounding overlay surface is transparent,
including listening, transcript, rewrite and held-text panels. Individual action
buttons retain their fills, borders, hover and focus styling. Windows uses the
same renderer and CSS.

## Cause and implementation

The reported idle rectangle was outside the rendered content. XComposite readback
of the installed 0.5.0 overlay found transparent client pixels everywhere except
the waveform, despite a visible rounded rectangle around the native window.
Rounded Window Corners Reborn v13 was active. A controlled GNOME reproduction
showed its frame on a normal transparent window and no frame on an otherwise
identical utility window.

`overlay/surface.rs` sets GTK's utility hint before the overlay's first show.
It remains a managed, movable window with the existing no-focus, always-on-top
and skip-taskbar policies. This avoids the earlier notification-window workaround,
which prevented dragging in Mutter. See the [GTK window hints](https://docs.gtk.org/gdk3/enum.WindowTypeHint.html)
and [Mutter 46 window policy](https://github.com/GNOME/mutter/blob/46.0/src/core/window.c).
Tauri's [shadow setting](https://v2.tauri.app/reference/config/#shadow) is unsupported
on Linux; the application already disabled it where supported.

Shared CSS removes the surrounding panel backgrounds, borders, shadows and
backdrop filters, including transcript subpanels and scrollbar tracks. Scrollbar
thumbs and button rules are unchanged. Unused surface tokens are removed.

The sizing reporter now retries failed IPC requests twice, ignores superseded
responses and cancels retries on teardown. A persistent failure is logged and
does not prevent later measurements from recovering. Rust restores the previous
cached size if applying the new geometry returns an error. Every retry advances
the revision because failed revisions are still consumed; this contract is
documented beside the bridge command. Idle collapse also
measures explicitly. The failed-request caching bug was reproduced by a regression
test; it was not proven to be the cause of the original installation's oversized
native window.

## Results

Local logs, screenshots and synthetic profiles are under the ignored directory
`.omx/evidence/overlay-bubble/`.

| Check | Observed result |
| --- | --- |
| UI suite | 71 passed, including resize retries, supersession and teardown |
| Frontend build | TypeScript, token check, protocol check and Vite passed |
| Token validator self-tests | 20 passed |
| Rust overlay tests, default features | 37 passed |
| Full Rust application suite, default features | 308 passed, 3 ignored after the CI fixture correction below |
| Full Rust application suite, without default features | 308 passed, 2 ignored after the CI fixture correction |
| Native WebKitGTK renderer | 60 state/theme/scale cases passed at device pixel ratio 1, and again at 2 |
| Packaged executable, idle pill | 20 drags, held pause, focus, deferred resize, hide/show, restart and preset passed |
| Packaged executable, idle icon at 90%, rounded-corners extension active | No visible surrounding frame; utility type, movement, no-focus and 20 drags verified; resize/hide/show passed; existing restart offset reproduced |
| Installed Ubuntu package, before scrollbar follow-up | Replaced 0.5.0 locally, restarted and verified the matching executable hash, a compact 47 × 40 idle window, utility type, move permission and no-focus policy |
| Windows GNU cross-check, without default features | Passed; native Windows runtime not exercised |
| Formatting and syntax | Rust formatting, Python/JS syntax and diff checks passed |

The renderer test uses the real TypeScript/CSS with synthetic IPC in WebKitGTK,
resizes an actual GTK window and checks viewport convergence and panel geometry.
It covers light/dark themes, overlay scales 90%/100%/150%, idle waveform,
listening preview, transcribing, done, error, rewrite actions, held transcript
actions and return to idle. Overflowing rewrite/held transcripts additionally
prove that scrolling works and both standard and WebKit scrollbar tracks stay
transparent. The overflow test reproduced an opaque track before the review fix.
All cases verify surrounding surfaces and the fills/borders of visible buttons.

The native package test runs the executable extracted from
`src-tauri/target/release/bundle/deb/Murmur_0.5.1_amd64.deb`, not a development server.
After isolated testing, the initial fix replaced the local 0.5.0 installation and
Murmur was restarted. Live window properties and a screenshot confirmed the
compact waveform without the surrounding frame. The installed executable hash
was `ef01b28023602027fed9cbc88d8c06ead73aaaefe9024d2106a56bf60854af09`.
The scrollbar follow-up was subsequently rebuilt and tested; its hashes below
identify that final package, not the earlier installed build. No release was
published.

Package SHA-256:
`483eefcf027cef14f8821f5da055f0b06d17b687e2d445290a62dab9eef08604`

Executable SHA-256:
`9c7da809dd0ce144c688f5df3710958532ae6d789b3bda03b3080c1464f05e11`

## Reproduce

The native scripts need system Python with PyGObject, GTK 3 and WebKitGTK 4.1,
plus Xvfb. The drag test additionally needs GNOME Shell, xauth, dbus-run-session,
xdotool and xprop. ImageMagick's `import` enables screenshot capture.
They use synthetic data and isolated displays/profiles.

```sh
npm run test:ui
npm run build
npm run test:tokens
xvfb-run -a cargo test --manifest-path src-tauri/Cargo.toml --release \
  --bin murmur --features custom-protocol
xvfb-run -a cargo test --manifest-path src-tauri/Cargo.toml --release \
  --bin murmur --no-default-features --features custom-protocol

LIBGL_ALWAYS_SOFTWARE=1 xvfb-run -a /usr/bin/python3 scripts/test-overlay-surface.py
GDK_SCALE=2 LIBGL_ALWAYS_SOFTWARE=1 xvfb-run -a \
  -s '-screen 0 1920x1200x24' /usr/bin/python3 scripts/test-overlay-surface.py

npm run tauri build -- --bundles deb
dpkg-deb -x src-tauri/target/release/bundle/deb/Murmur_0.5.1_amd64.deb \
  .omx/evidence/overlay-bubble/deb-root
/usr/bin/python3 scripts/test-overlay-drag.py \
  .omx/evidence/overlay-bubble/deb-root/usr/bin/murmur
/usr/bin/python3 scripts/test-overlay-drag.py \
  .omx/evidence/overlay-bubble/deb-root/usr/bin/murmur \
  --idle-view icon --scale 0.9 \
  --rounded-extension "$HOME/.local/share/gnome-shell/extensions/rounded-window-corners@fxgn"

cargo check --manifest-path src-tauri/Cargo.toml --target x86_64-pc-windows-gnu \
  --release --no-default-features
```

## Known limits and CI follow-up

- The icon drag test detects a pre-existing restart placement error near the
  right screen edge after changing scale from 90% to 120%. Both the installed
  0.5.0 binary and this package restore `(1107, 702)` instead of `(1158, 702)`,
  with the same `63 × 49` size and saved placement fractions. It occurs with and
  without the extension. The test intentionally remains failing for that case;
  this change does not claim to fix it. Baseline and changed-build evidence:
  `installed-icon-restart/`, `deb-icon-plain/`, `deb-icon-rounded-debug/`.
- The initial full suite and Linux CI failed in
  `components::catalog::tests::older_certificate_cannot_undo_a_subkey_revocation`:
  its manifest signing time was fixed at November 6, 2026, but a subkey was
  generated at the current time minus 20 days (November 11 on this run). The
  catalog certificate fixtures now derive their creation and rollback-scenario
  update timestamps from the same fixed clock as the manifest. The targeted
  regression passes, including its existing online/offline revocation and
  certificate-rollback assertions. The correction changes test setup only.
- Windows compilation checks exclude the default Enhance backend. A Windows
  desktop/package test is still required to establish visual and interaction
  parity in WebView2. Linux results and compilation do not prove that parity.
- Wayland, physical mixed-DPI/multiple-monitor setups and actual speech/text
  delivery were not exercised by these transparency tests.
