use objc2::{MainThreadMarker, class, msg_send, rc::Retained, runtime::AnyObject};
use objc2_foundation::{NSDictionary, NSString, NSURL};
use objc2_ui_kit::{UIApplication, UIScrollView, UIViewController};
use tauri::{AppHandle, Manager, Url, WebviewWindow, WebviewWindowBuilder, Wry};

#[link(name = "SafariServices", kind = "framework")]
unsafe extern "C" {}

pub fn shape<'a>(builder: WebviewWindowBuilder<'a, Wry, AppHandle>) -> WebviewWindowBuilder<'a, Wry, AppHandle> {
    builder
}

/// What Safari gives the page and a web view does not by itself: the back gesture, which closes the page's sheets, and
/// the bounce at either end.
pub fn prepare(window: &WebviewWindow) -> tauri::Result<()> {
    window.with_webview(|webview| unsafe {
        let view = webview.inner() as *mut AnyObject;
        let _: () = msg_send![view, setAllowsBackForwardNavigationGestures: true];
        let scroll: Retained<UIScrollView> = msg_send![view, scrollView];
        scroll.setBounces(true);
    })
}

fn ns_url(url: &Url) -> Option<Retained<NSURL>> {
    NSURL::URLWithString(&NSString::from_str(url.as_str()))
}

pub fn open_outside(url: &Url) {
    let (Some(url), Some(main)) = (ns_url(url), MainThreadMarker::new()) else { return };
    unsafe {
        UIApplication::sharedApplication(main).openURL_options_completionHandler(&url, &NSDictionary::new(), None);
    }
}

/// Shows it over the app in Safari's own view, which runs apart from the app and has a button to come back.
pub fn open_file(app: &AppHandle, url: &Url) {
    let Some(url) = ns_url(url) else { return };
    let Some(window) = app.webview_windows().into_values().next() else { return };
    let _ = window.with_webview(move |webview| unsafe {
        let shown: Retained<UIViewController> = {
            let new: objc2::rc::Allocated<UIViewController> = msg_send![class!(SFSafariViewController), alloc];
            msg_send![new, initWithURL: &*url]
        };
        let over = &*(webview.view_controller() as *const UIViewController);
        over.presentViewController_animated_completion(&shown, true, None);
    });
}

/// Tauri's bridge to plugins written in Swift, which only a Mac can build. This app has no such plugin, so Tauri only
/// calls the one that tells them of the page. The others answer a plugin's command, and the page may give none:
/// Tauri refuses it before it gets here. `Cargo.lock` holds Tauri at the version these belong to.
mod swift_plugins {
    #[unsafe(no_mangle)]
    extern "C" fn on_webview_created() {}

    macro_rules! never_called {
        ($($name:ident)*) => { $(#[unsafe(no_mangle)] extern "C" fn $name() { std::process::abort() })* };
    }
    never_called!(run_plugin_command run_plugin_command_with_context string_from_bytes retain_object release_object);
}
