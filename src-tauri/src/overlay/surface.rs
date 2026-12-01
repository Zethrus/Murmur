//! Native policy for the floating overlay, applied before its first show.
use anyhow::Result;

pub fn prepare(window: &tauri::WebviewWindow) -> Result<()> {
    #[cfg(target_os = "linux")]
    {
        use gtk::prelude::*;
        // A utility is still managed and movable in Mutter. Notification windows
        // are not. GNOME's rounded-window extensions also leave utilities alone,
        // rather than painting a shadow around the transparent webview bounds.
        window
            .gtk_window()?
            .set_type_hint(gtk::gdk::WindowTypeHint::Utility);
    }
    #[cfg(not(target_os = "linux"))]
    let _ = window;
    Ok(())
}
