use std::{
    ptr::NonNull,
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};

use block2::RcBlock;
use objc2::{MainThreadOnly, rc::Retained};
use objc2_app_kit::{
    NSTitlebarSeparatorStyle, NSToolbar, NSWindow, NSWindowDidExitFullScreenNotification,
    NSWindowToolbarStyle, NSWindowWillEnterFullScreenNotification, NSWorkspace,
};
use objc2_foundation::{NSNotification, NSNotificationCenter, NSString, NSURL};
use tauri::{
    AppHandle, Manager, TitleBarStyle, Url, WebviewWindow, WebviewWindowBuilder, Wry, async_runtime, ipc::CapabilityBuilder,
};
use tauri_plugin_updater::UpdaterExt;

const LOOK_FOR_UPDATES_EVERY: Duration = Duration::from_secs(30 * 60);

pub fn shape<'a>(builder: WebviewWindowBuilder<'a, Wry, AppHandle>) -> WebviewWindowBuilder<'a, Wry, AppHandle> {
    let builder = builder
        .title("Choreo")
        .inner_size(1240.0, 820.0)
        .min_inner_size(380.0, 480.0)
        .title_bar_style(TitleBarStyle::Overlay)
        .hidden_title(true)
        // So that an inactive window can be dragged, as one with a title bar can.
        .accept_first_mouse(true);
    #[cfg(feature = "check")]
    let builder = builder.visible(false).focused(false);
    builder
}

/// All that the page may ask of the app itself: an element marked with `data-tauri-drag-region` moves the window.
pub fn let_the_page_drag_the_window(app: &AppHandle, window: &str, server: &Url) -> tauri::Result<()> {
    app.add_capability(
        CapabilityBuilder::new("drag-the-window")
            .window(window)
            .remote(format!("{}/*", server.origin().ascii_serialization()))
            .permission("core:window:allow-start-dragging")
            .permission("core:window:allow-internal-toggle-maximize"),
    )
}

pub fn prepare(window: &WebviewWindow) -> tauri::Result<()> {
    let page = window.clone();
    let ns_window = window.ns_window()? as *mut NSWindow;
    // SAFETY: Tauri gives its own window, on the main thread, where `setup` runs.
    let ns_window = unsafe { Retained::retain(ns_window) }.expect("a window");
    give_large_corners(&ns_window);
    in_full_screen(&ns_window, move |full| {
        let _ = page.eval(format!("document.documentElement.toggleAttribute('data-full-screen', {full})"));
    });
    keep_up_to_date(window.app_handle().clone());
    #[cfg(not(feature = "check"))]
    ns_window.setFrameAutosaveName(&NSString::from_str("main"));
    #[cfg(feature = "check")]
    crate::check::photograph(window, ns_window);
    Ok(())
}

/// AppKit draws the largest corners on a window with a toolbar, so this one has an empty one. It also moves the
/// window's buttons in, to 19 points from the left and the top, which the page's header makes room for.
fn give_large_corners(window: &NSWindow) {
    let toolbar = NSToolbar::new(window.mtm());
    toolbar.setAllowsUserCustomization(false);
    window.setTitlebarSeparatorStyle(NSTitlebarSeparatorStyle::None);
    window.setToolbarStyle(NSWindowToolbarStyle::Unified);
    window.setToolbar(Some(&toolbar));
}

/// In full screen there are no buttons, and the toolbar would show as an empty strip, so it goes meanwhile. It comes
/// back only once the window is out: before that, AppKit lays the title bar out as if there were none.
fn in_full_screen(window: &Retained<NSWindow>, changed: impl Fn(bool) + Clone + 'static) {
    let center = NSNotificationCenter::defaultCenter();
    let names = unsafe {
        [
            (NSWindowWillEnterFullScreenNotification, true),
            (NSWindowDidExitFullScreenNotification, false),
        ]
    };
    for (name, full) in names {
        let (window_too, changed) = (window.clone(), changed.clone());
        let heard = RcBlock::new(move |_: NonNull<NSNotification>| {
            if full { window_too.setToolbar(None) } else { give_large_corners(&window_too) }
            changed(full);
        });
        // The window lasts as long as the app does, and so do these.
        std::mem::forget(unsafe { center.addObserverForName_object_queue_usingBlock(Some(name), Some(window), None, &heard) });
    }
}

pub fn open_outside(url: &Url) {
    if let Some(url) = NSURL::URLWithString(&NSString::from_str(url.as_str())) {
        NSWorkspace::sharedWorkspace().openURL(&url);
    }
}

pub fn open_file(_: &AppHandle, url: &Url) {
    open_outside(url);
}

/// Whether a newer app is in this one's place already, and shows once it starts again.
static INSTALLED: AtomicBool = AtomicBool::new(false);
static INSTALLING: async_runtime::Mutex<()> = async_runtime::Mutex::const_new(());

/// Puts the newest app from Choreo's server in this one's place. The updater takes only one signed with our key.
async fn install_newest(app: &AppHandle) -> tauri_plugin_updater::Result<()> {
    let _one_at_a_time = INSTALLING.lock().await;
    if INSTALLED.load(Ordering::Relaxed) {
        return Ok(());
    }
    let from = crate::app::server().join("/app/mac.json").expect("an address");
    if let Some(update) = app.updater_builder().endpoints(vec![from])?.build()?.check().await? {
        update.download_and_install(|_, _| {}, || {}).await?;
        INSTALLED.store(true, Ordering::Relaxed);
    }
    Ok(())
}

/// Never starts the app again by itself, which would bring its window to the front.
fn keep_up_to_date(app: AppHandle) {
    async_runtime::spawn(async move {
        loop {
            if let Err(problem) = install_newest(&app).await {
                eprintln!("No update: {problem}");
            }
            tokio::time::sleep(LOOK_FOR_UPDATES_EVERY).await;
        }
    });
}

pub fn update_now(app: &AppHandle) {
    let app = app.clone();
    async_runtime::spawn(async move {
        match install_newest(&app).await {
            Ok(()) if INSTALLED.load(Ordering::Relaxed) => app.restart(),
            Ok(()) => {}
            Err(problem) => eprintln!("No update: {problem}"),
        }
    });
}
