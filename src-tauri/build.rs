fn main() {
    println!("cargo:rerun-if-env-changed=CHOREO_SERVER");
    // Linux only tests what needs no window.
    if std::env::var("CARGO_CFG_TARGET_VENDOR").as_deref() == Ok("apple") {
        tauri_build::build();
    }
}
