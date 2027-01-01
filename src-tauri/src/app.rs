use tauri::{
    AppHandle, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, webview::NewWindowResponse,
};

use crate::links::{Goes, goes};
#[cfg(target_os = "ios")]
use crate::ios as system;
#[cfg(target_os = "macos")]
use crate::macos as system;

const WINDOW: &str = "main";

// On a phone, a development build shows an error in place of the app.
const _: () = assert!(!tauri::is_dev(), "Tauri needs its feature `custom-protocol`");

/// Choreo's address on the tailnet, which tools/app builds in.
pub fn server() -> Url {
    env!("CHOREO_SERVER").parse().expect("CHOREO_SERVER is an address")
}

/// The number of this build: the last part of its version, which grows with each one.
fn build_number(app: &AppHandle) -> u64 {
    app.package_info().version.patch
}

/// What shows until the server answers, and then goes on to `page`.
fn waiting_for(page: &Url) -> String {
    format!("index.html#{page}")
}

fn open(app: &AppHandle, url: &Url) -> bool {
    match goes(url, &server()) {
        Goes::Here => return true,
        Goes::ToFile => system::open_file(app, url),
        Goes::Out => system::open_outside(url),
        #[cfg(target_os = "macos")]
        Goes::ToUpdate => system::update_now(app),
        #[cfg(target_os = "ios")]
        Goes::ToUpdate => {}
        #[cfg(target_os = "ios")]
        Goes::ToPhotos(picture) => system::save_to_photos(app, &picture),
        #[cfg(target_os = "macos")]
        Goes::ToPhotos(_) => {}
        Goes::Nowhere => {}
    }
    false
}

pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    // This and the policy below keep a window that is only photographed from taking the keyboard from whoever is at the Mac.
    #[cfg(all(target_os = "macos", feature = "check"))]
    let builder = builder.activate_ignoring_other_apps(false);
    builder
        // The system ends a page's process when memory is short, which leaves the window empty.
        .on_web_content_process_terminate(|webview| {
            let page = webview.url().ok().filter(|url| url.origin() == server().origin()).unwrap_or_else(server);
            let _ = webview.navigate(format!("tauri://localhost/{}", waiting_for(&page)).parse().expect("an address"));
        })
        .setup(|app| {
            #[cfg(all(target_os = "macos", feature = "check"))]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            #[cfg(target_os = "macos")]
            system::let_the_page_drag_the_window(app.handle(), WINDOW, &server())?;
            let window = open_window(app.handle())?;
            system::prepare(&window)?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Choreo could not start");
}

fn open_window(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let server = server();
    let (for_links, for_windows) = (app.clone(), app.clone());
    let builder = WebviewWindowBuilder::new(app, WINDOW, WebviewUrl::App(waiting_for(&server).into()))
        // How the page knows that it is in the app, and in which build.
        .initialization_script(format!(
            "window.choreoApp = {{ platform: '{}', build: {}, frames: true }}",
            std::env::consts::OS,
            build_number(app)
        ))
        .on_navigation(move |url| open(&for_links, url))
        .on_new_window(move |url, _| {
            // Nothing opens in this window by asking for another one.
            if goes(&url, &crate::app::server()) != Goes::Here {
                open(&for_windows, &url);
            }
            NewWindowResponse::Deny
        });
    system::shape(builder).build()
}
