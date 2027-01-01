# The Mac and iPhone apps

`src-tauri/` is a [Tauri](https://tauri.app) app: one window that opens Choreo's page from the server on the tailnet. The
page is the web app itself, so most changes need no new app. Develop and test in a browser, as `README.md` says.

## What differs inside the app

- `window.choreoApp`, which the app sets before the page loads, says which app it is and its build. `web/src/lib/app.ts`
  reads it, and `<html data-app>` is there for styles. In a browser neither exists.
- The page takes a newer build of itself when nobody is looking: when the window loses the focus or is opened again.
- On the Mac the page runs under the window's own buttons. The header and the top of the sidebar leave room for them
  (`style.css`) and move the window, by `data-tauri-drag-region`.
- On the iPhone only what is below the header scrolls and bounces, and the page goes on behind the keyboard. What scrolls is
  isolated, so that iOS draws its scrollbar over the top part and the bands of stages that stick in it. The app
  (`src-tauri/src/ios.rs`) takes the keyboard from the web view and sends the page a `keyboard` event with its height and how
  long it takes, and `totop` for a tap on the clock. It has no back gesture, which would get in the way of the page's own swipe.
  `window.choreoApp.keyboard` says that a build does this; in one without it the page stays as in Safari.
- On the iPhone a picture can be saved to Photos. The page links to `choreo:save/` and the picture's id, and the app answers
  with a `saved` event. `window.choreoApp.photos` says that a build does this.
- The page shows web pages in frames, and on the Mac PDFs too, at `/framed/<id>`, for which the app is asked as for a link.
  By itself a frame can ask for any address below `/framed/`, and for nothing else, and the app opens only `/framed/<id>` of these. Else a
  web page could open a browser by itself. On a touch screen a PDF has a button that opens it.
  `window.choreoApp.frames` says that a build allows them. In one without it the page has no frames, and a button opens the file.
- Until the server answers, the app shows `src-tauri/shell/`.

## What the page may do

`src-tauri/src/links.rs` decides where every link goes, and has the tests. Of Choreo's own addresses only three open: the page in the window,
`/framed/<id>` in a frame of it, and `/media/<id>`, a file that Choreo serves, such as one an agent posted, in the browser, or on the
iPhone in Safari's own view over the app, which runs apart from it. The rest go nowhere. The
page may ask Tauri for nothing but moving the Mac's window, and by a link for an update or to save a picture that Choreo
serves. The server's checks of `Host` and `Origin` are the same for the
app, because the page comes from the server.

## New versions

    node tools/app.ts share          # both, or `share mac`, `share ios`

It builds, signs and puts the apps in `~/.local/share/choreo/app`, from which the server gives them out under `/app/`, to
the tailnet alone. The build number is the minutes since 1970.

- **Mac**: the app looks every half hour, checks the signature against the key in `tauri.conf.json`, and puts the new app in
  its own place. It shows at the next start, or at once from "Update the app" at the foot of the sidebar.
- **iPhone**: "Update the app" appears at the foot of the sidebar, and iOS asks before it installs. On a phone without the
  app, Choreo in Safari has "Get the app" there.

The first time on a Mac: `node tools/app.ts install-mac`, over `ssh`, to the host named in
`~/.config/choreo-app/mac-host`.

## Building on Linux

Neither app needs a Mac to build. It takes Rust with the targets `aarch64-apple-darwin` and `aarch64-apple-ios`, `clang`,
`llvm-ar`, `rcodesign`, `zip` and `livetree`, and these, which stay out of git:

- Apple's SDKs, copied from Xcode on a Mac: `sdks/MacOSX.sdk` and `sdks/iPhoneOS.sdk` in `CHOREO_APPLE_FOLDER`.
- The signing certificate and its key as `signing.p12`, its password in `p12-password`, and the team's iPhone profile,
  `*.mobileprovision`, in `CHOREO_SIGNING_FOLDER`. A profile lasts a year, and the installed iPhone app stops with it.
- The updater's key, `~/.config/choreo-app/update-key.pem`, made on first use. Without it the installed Mac app takes no
  more updates, and has to be installed again with a new key.

`tools/app.ts` has the defaults. Tauri builds iPhone apps only with Xcode, for the sake of plugins written in Swift. This app
has none, so `src/ios.rs` stands in for the bridge to them. After an update of Tauri, a missing symbol at the end of the
build means that the bridge has changed.

`cargo test --manifest-path src-tauri/Cargo.toml` runs on Linux with no Apple files. The icon is `src-tauri/icon/AppIcon.icon`;
`node tools/app.ts icon` has a Mac compile it into `icon/mac` and `icon/ios`.

## The Mac window

AppKit has no way to set a window's corners. A window with an empty toolbar in the unified style gets the largest ones, and
its buttons move in. Full screen takes the toolbar away, or it would show as a strip (`src/macos.rs`).

`node tools/app.ts check-mac <folder>` photographs the window on the display that the Mac's owner leaves to agents, without
taking the keyboard, and says where the buttons are and what a press in the header reaches. That copy also takes the published Mac app
as its update, which tries the updater.
