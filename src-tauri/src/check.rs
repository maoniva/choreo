//! Builds with the `check` feature only: opens the window on the display named to it, without taking the keyboard,
//! photographs it, and ends. `tools/app check-mac` runs it on the display that the Mac's owner leaves to agents.
//!
//! CHOREO_CHECK_REGION is `x,y,width,height` from the main display's top left corner, and CHOREO_CHECK_FOLDER is where
//! the pictures go. CHOREO_CHECK_WIDTH is the window's. CHOREO_CHECK_SCRIPT is run in the page between the two pictures.

use std::{env, ffi::c_void, ptr::NonNull, time::Duration};

use objc2::{AllocAnyThread, MainThreadMarker, MainThreadOnly, rc::Retained};
use objc2_app_kit::{NSApplication, NSBitmapImageFileType, NSBitmapImageRep, NSScreen, NSWindow, NSWindowButton};
use objc2_foundation::{NSDictionary, NSPoint, NSRect, NSSize, NSString};
use tauri::{Manager, WebviewWindow, async_runtime};

#[link(name = "CoreGraphics", kind = "framework")]
unsafe extern "C" {
    static CGRectNull: NSRect;
    fn CGWindowListCreateImage(bounds: NSRect, option: u32, window: u32, image: u32) -> *mut c_void;
}
const ONLY_THIS_WINDOW: u32 = 1 << 3;

pub fn photograph(window: &WebviewWindow, ns_window: Retained<NSWindow>) {
    let region: Vec<f64> =
        env::var("CHOREO_CHECK_REGION").expect("CHOREO_CHECK_REGION").split(',').map(|part| part.parse().expect("a number")).collect();
    let [x, y, width, height] = region[..] else { panic!("CHOREO_CHECK_REGION is x,y,width,height") };
    let main = MainThreadMarker::new().expect("the main thread");
    let screen_height = NSScreen::screens(main).firstObject().expect("a display").frame().size.height;
    let wanted = env::var("CHOREO_CHECK_WIDTH").ok().and_then(|width| width.parse().ok()).unwrap_or(1240.0_f64);
    let size = NSSize::new(wanted.min(width - 40.0), 760.0_f64.min(height - 60.0));
    let corner = NSPoint::new(x + 20.0, screen_height - y - height + 20.0);
    ns_window.setFrame_display(NSRect::new(corner, size), true);
    ns_window.orderFrontRegardless();
    let (window, folder) = (window.clone(), env::var("CHOREO_CHECK_FOLDER").expect("CHOREO_CHECK_FOLDER"));
    async_runtime::spawn(async move {
        for name in ["first", "second"] {
            tokio::time::sleep(Duration::from_secs(4)).await;
            let path = format!("{folder}/{name}.png");
            let shown = window.clone();
            let _ = window.run_on_main_thread(move || take(&shown, &path));
            if name == "first" && let Ok(script) = env::var("CHOREO_CHECK_SCRIPT") {
                tokio::time::sleep(Duration::from_secs(1)).await;
                let _ = window.eval(script);
            }
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
        window.app_handle().exit(0);
    });
}

fn take(window: &WebviewWindow, path: &str) {
    // SAFETY: Tauri's own window, on the main thread; the picture is ours to keep, as the function's name says.
    unsafe {
        let ns_window = &*(window.ns_window().expect("a window") as *const NSWindow);
        for (name, button) in [("close", NSWindowButton::CloseButton), ("zoom", NSWindowButton::ZoomButton)] {
            let button = ns_window.standardWindowButton(button).expect("a button");
            let at = button.convertRect_toView(button.bounds(), None);
            let from_top = ns_window.frame().size.height - at.origin.y - at.size.height;
            println!("{name}: {} from the left, {from_top} from the top, {} by {}", at.origin.x, at.size.width, at.size.height);
        }
        for depth in [10.0, 26.0, 50.0] {
            let content = ns_window.contentView().expect("a view").superview().expect("a frame");
            let hit = content.hitTest(NSPoint::new(600.0, ns_window.frame().size.height - depth));
            println!("a press {depth} down goes to {}", hit.map_or("nothing".into(), |view| view.class().name().to_string_lossy().into_owned()));
        }
        println!("address: {}", window.url().map_or("none".into(), |url| url.path().to_owned()));
        let active = NSApplication::sharedApplication(ns_window.mtm()).isActive();
        println!("has the keyboard: {active}");
        if active {
            std::process::exit(1);
        }
        let image = NonNull::new(CGWindowListCreateImage(CGRectNull, ONLY_THIS_WINDOW, ns_window.windowNumber() as u32, 0)).expect("a picture");
        let picture: Retained<NSBitmapImageRep> = objc2::msg_send![NSBitmapImageRep::alloc(), initWithCGImage: image.as_ptr() as *const objc2::runtime::AnyObject];
        let png = picture.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new()).expect("a file");
        assert!(png.writeToFile_atomically(&NSString::from_str(path), true));
    }
}
