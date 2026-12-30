//! The Choreo app for the Mac and the iPhone: a window around the page that Choreo's server serves on the tailnet.
//! The page is the web app's own, so a change to it needs no new app. `shell/` is what shows until the server answers.
//!
//! The page gets nothing native but the dragging of the Mac's window. What agents posted never opens in this window.

mod links;

#[cfg(target_vendor = "apple")]
mod app;
#[cfg(all(target_os = "macos", feature = "check"))]
mod check;
#[cfg(target_os = "ios")]
mod ios;
#[cfg(target_os = "macos")]
mod macos;

#[cfg(target_vendor = "apple")]
pub use app::run;
