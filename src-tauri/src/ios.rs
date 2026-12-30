use std::ptr::NonNull;

use block2::RcBlock;
use objc2::{
    MainThreadMarker, MainThreadOnly, class, ffi::class_replaceMethod, msg_send, rc::Retained, runtime::{AnyObject, Bool, Imp, Sel}, sel,
};
use objc2_foundation::{NSData, NSDictionary, NSError, NSNotification, NSNotificationCenter, NSNumber, NSPoint, NSRect, NSSize, NSString, NSURL, NSValue};
use objc2_ui_kit::{
    UIApplication, UIKeyboardAnimationDurationUserInfoKey, UIKeyboardDidChangeFrameNotification, UIKeyboardDidShowNotification,
    UIKeyboardFrameEndUserInfoKey, UIKeyboardWillChangeFrameNotification, UIKeyboardWillHideNotification, UIKeyboardWillShowNotification,
    UIScrollView, UIView, UIViewController,
};
use tauri::{AppHandle, Manager, Url, WebviewWindow, WebviewWindowBuilder, Wry};

#[link(name = "SafariServices", kind = "framework")]
unsafe extern "C" {}
#[link(name = "Photos", kind = "framework")]
unsafe extern "C" {}

pub fn shape<'a>(builder: WebviewWindowBuilder<'a, Wry, AppHandle>) -> WebviewWindowBuilder<'a, Wry, AppHandle> {
    builder
        .initialization_script("window.choreoApp.keyboard = window.choreoApp.photos = true")
        // Without the bar of arrows and a check mark that a web view puts on the keyboard.
        .with_input_accessory_view_builder(|_| None)
}

/// The page looks after what a web view does roughly: it bounces and goes back by itself, and moves for the keyboard.
pub fn prepare(window: &WebviewWindow) -> tauri::Result<()> {
    let page = window.clone();
    window.with_webview(move |webview| unsafe {
        let view = &*(webview.inner() as *const UIView);
        to_top_on_a_tap_of_the_clock(view);
        tell_of_the_keyboard(view, page);
    })
}

/// Takes the keyboard from the web view, which would shrink and scroll the page for it, and tells the page of it instead.
unsafe fn tell_of_the_keyboard(view: &UIView, page: WebviewWindow) {
    let center = NSNotificationCenter::defaultCenter();
    unsafe {
        let its_own = [
            UIKeyboardWillShowNotification, UIKeyboardDidShowNotification, UIKeyboardWillHideNotification,
            UIKeyboardWillChangeFrameNotification, UIKeyboardDidChangeFrameNotification,
        ];
        for name in its_own {
            center.removeObserver_name_object(view, Some(name), None);
        }
        let shown: Retained<UIView> = Retained::retain(std::ptr::from_ref(view).cast_mut()).expect("a view");
        let heard = RcBlock::new(move |notification: NonNull<NSNotification>| {
            let Some(info) = notification.as_ref().userInfo() else { return };
            let end: Option<Retained<NSValue>> = msg_send![&info, objectForKey: UIKeyboardFrameEndUserInfoKey];
            let lasts: Option<Retained<NSNumber>> = msg_send![&info, objectForKey: UIKeyboardAnimationDurationUserInfoKey];
            let Some(end) = end else { return };
            let end: NSRect = msg_send![&end, CGRectValue];
            let end = shown.convertRect_fromView(end, None);
            let height = (shown.bounds().size.height - end.origin.y).max(0.0);
            let ms = lasts.map_or(0.0, |lasts| lasts.doubleValue() * 1000.0);
            let _ = page.eval(format!("dispatchEvent(new CustomEvent('keyboard', {{ detail: {{ height: {height}, ms: {ms} }} }}))"));
        });
        // The window lasts as long as the app does, and so does this.
        std::mem::forget(center.addObserverForName_object_queue_usingBlock(Some(UIKeyboardWillChangeFrameNotification), None, None, &heard));
    }
}

/// iOS asks nothing of a scroller that is at its top, as the web view's own always is, since a part of the page scrolls.
/// So an empty one behind it, a little way down, is there to be asked.
unsafe fn to_top_on_a_tap_of_the_clock(view: &UIView) {
    unsafe extern "C-unwind" fn asked(view: &AnyObject, _: Sel, _: *mut AnyObject) -> Bool {
        let script = NSString::from_str("dispatchEvent(new Event('totop'))");
        let _: () = unsafe { msg_send![view, evaluateJavaScript: &*script, completionHandler: std::ptr::null_mut::<AnyObject>()] };
        Bool::NO
    }
    type Asked = unsafe extern "C-unwind" fn(&AnyObject, Sel, *mut AnyObject) -> Bool;
    unsafe {
        let asked = std::mem::transmute::<Asked, Imp>(asked);
        // The class is Tauri's own, a subclass of WKWebView, so no other web view changes.
        let class = std::ptr::from_ref(view.class()).cast_mut();
        class_replaceMethod(class, sel!(scrollViewShouldScrollToTop:), asked, c"B@:@".as_ptr());
        let own: Retained<UIScrollView> = msg_send![view, scrollView];
        own.setScrollsToTop(false);
        let Some(around) = view.superview() else { return };
        let size = view.bounds().size;
        let asked = UIScrollView::initWithFrame(UIScrollView::alloc(view.mtm()), view.bounds());
        asked.setContentSize(NSSize::new(size.width, size.height * 2.0));
        asked.setContentOffset(NSPoint::new(0.0, 1.0));
        let _: () = msg_send![&asked, setDelegate: view];
        around.insertSubview_atIndex(&asked, 0);
    }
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

/// Saves the picture as it is, not drawn anew, and tells the page how that went. iOS asks the owner the first time.
pub fn save_to_photos(app: &AppHandle, picture: &Url) {
    const ONLY_TO_ADD: isize = 1; // PHAccessLevelAddOnly
    const ALLOWED: isize = 3; // PHAuthorizationStatusAuthorized
    const PHOTO: isize = 1; // PHAssetResourceTypePhoto
    let (app, picture) = (app.clone(), picture.clone());
    let tell = move |how: &str| {
        if let Some(window) = app.webview_windows().into_values().next() {
            let _ = window.eval(format!("dispatchEvent(new CustomEvent('saved', {{ detail: '{how}' }}))"));
        }
    };
    std::thread::spawn(move || {
        let Some(data) = ns_url(&picture).and_then(|url| NSData::dataWithContentsOfURL(&url)) else { return tell("failed") };
        let asked = RcBlock::new(move |status: isize| {
            if status != ALLOWED {
                return tell("denied");
            }
            let (data, tell) = (data.clone(), tell.clone());
            let add = RcBlock::new(move || unsafe {
                let request: Retained<AnyObject> = msg_send![class!(PHAssetCreationRequest), creationRequestForAsset];
                let _: () = msg_send![&request, addResourceWithType: PHOTO, data: &*data, options: std::ptr::null_mut::<AnyObject>()];
            });
            let added = RcBlock::new(move |well: Bool, _: *mut NSError| tell(if well.as_bool() { "saved" } else { "failed" }));
            unsafe {
                let library: Retained<AnyObject> = msg_send![class!(PHPhotoLibrary), sharedPhotoLibrary];
                let _: () = msg_send![&library, performChanges: &*add, completionHandler: &*added];
            }
        });
        let _: () = unsafe { msg_send![class!(PHPhotoLibrary), requestAuthorizationForAccessLevel: ONLY_TO_ADD, handler: &*asked] };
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
