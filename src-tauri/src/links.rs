//! Where a link goes. Only Choreo's own page, and what shows before it, may open in the app's window.
#![cfg_attr(not(target_vendor = "apple"), allow(dead_code))]

use url::Url;

/// What the page links to when it offers an update of the Mac app.
const UPDATE: &str = "choreo:update";
/// And, with the picture's id after it, to save one on the iPhone.
const SAVE: &str = "choreo:save/";

#[derive(Debug, PartialEq, Eq)]
pub enum Goes {
    /// It opens in the app's window, or in a frame of the page.
    Here,
    /// A file that Choreo serves, such as one an agent posted: to a browser, which has its own idea of safe.
    ToFile,
    /// To the system, which opens a browser or the app the link is for.
    Out,
    /// The Mac app installs its newest version and starts again.
    ToUpdate,
    /// The iPhone app saves this picture, one that Choreo serves, to Photos.
    ToPhotos(Url),
    Nowhere,
}

fn is_id(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|each| each.is_ascii_hexdigit())
}

/// What the page shows in a frame of its own, for which the app is asked too. The server sends it to nothing but a frame.
fn is_framed(url: &Url) -> bool {
    url.query() == Some("framed") && url.path().strip_prefix("/media/").is_some_and(is_id)
}

pub fn goes(url: &Url, server: &Url) -> Goes {
    if url.as_str() == UPDATE {
        return Goes::ToUpdate;
    }
    if let Some(id) = url.as_str().strip_prefix(SAVE) {
        return server.join(&format!("/media/{id}")).ok().filter(|_| is_id(id)).map_or(Goes::Nowhere, Goes::ToPhotos);
    }
    match url.scheme() {
        "tauri" if url.host_str() == Some("localhost") => Goes::Here,
        "https" if url.origin() == server.origin() => {
            if url.path() == "/" || is_framed(url) { Goes::Here } else { Goes::ToFile }
        }
        "https" | "http" | "mailto" | "t3code" | "itms-services" => Goes::Out,
        _ => Goes::Nowhere,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn to(url: &str) -> Goes {
        goes(&Url::parse(url).unwrap(), &Url::parse("https://machine.tail.ts.net:4747/").unwrap())
    }

    #[test]
    fn only_choreos_own_page_opens_in_the_window() {
        assert_eq!(to("tauri://localhost/index.html#https://machine.tail.ts.net:4747/"), Goes::Here);
        assert_eq!(to("https://machine.tail.ts.net:4747/"), Goes::Here);
        assert_eq!(to("https://machine.tail.ts.net:4747/#/feed"), Goes::Here);
        assert_eq!(to("https://machine.tail.ts.net:4747/?x#/feed"), Goes::Here);
    }

    #[test]
    fn what_agents_posted_opens_outside_it() {
        assert_eq!(to("https://machine.tail.ts.net:4747/media/0123456789abcdef0123456789abcdef"), Goes::ToFile);
    }

    #[test]
    fn what_the_page_frames_stays_in_it() {
        let media = "https://machine.tail.ts.net:4747/media/0123456789abcdef0123456789abcdef";
        assert_eq!(to(&format!("{media}?framed")), Goes::Here);
        for url in [format!("{media}?other"), format!("{media}0?framed"), "https://machine.tail.ts.net:4747/api/state?framed".into(), "https://machine.tail.ts.net:4747/media/../app/a?framed".into()] {
            assert_eq!(to(&url), Goes::ToFile, "{url}");
        }
    }

    #[test]
    fn only_a_picture_that_choreo_serves_is_saved() {
        let picture = "https://machine.tail.ts.net:4747/media/0123456789abcdef0123456789abcdef";
        assert_eq!(to("choreo:save/0123456789abcdef0123456789abcdef"), Goes::ToPhotos(Url::parse(picture).unwrap()));
        for url in ["choreo:save/", "choreo:save/https://example.com/a.png", "choreo:save/../api/state"] {
            assert_eq!(to(url), Goes::Nowhere, "{url}");
        }
    }

    #[test]
    fn another_port_host_or_scheme_is_not_choreo() {
        for url in ["https://machine.tail.ts.net/", "https://machine.tail.ts.net:4748/", "http://machine.tail.ts.net:4747/", "https://machine.tail.ts.net.example.com:4747/", "https://github.com/a/b"] {
            assert_eq!(to(url), Goes::Out, "{url}");
        }
    }

    #[test]
    fn links_to_apps_go_to_the_system_and_unknown_ones_nowhere() {
        assert_eq!(to("t3code://threads/env/thread"), Goes::Out);
        assert_eq!(to("itms-services://?action=download-manifest&url=https%3A%2F%2Fa"), Goes::Out);
        assert_eq!(to("choreo:update"), Goes::ToUpdate);
        for url in ["choreo:other", "file:///etc/passwd", "javascript:alert(1)", "data:text/html,x", "about:blank", "tauri://elsewhere/", "shortcuts://run"] {
            assert_eq!(to(url), Goes::Nowhere, "{url}");
        }
    }
}
