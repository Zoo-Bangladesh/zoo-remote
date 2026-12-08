fn main() {
    #[cfg(windows)]
    {
        use std::io::Write;
        // Zoo Remote: the single-file launcher is the file people download, so its file properties
        // carry Zoo Remote's release version (ZOO_REMOTE_VERSION, set by the release workflow), not
        // RustDesk's crate version. Without it (local builds) winres keeps CARGO_PKG_VERSION.
        println!("cargo:rerun-if-env-changed=ZOO_REMOTE_VERSION");
        println!("cargo:rerun-if-changed=build.rs");
        println!("cargo:rerun-if-changed=../../res/icon.ico");
        println!("cargo:rerun-if-changed=../../res/manifest.xml");
        let mut res = winres::WindowsResource::new();
        res.set_icon("../../res/icon.ico")
            .set_language(winapi::um::winnt::MAKELANGID(
                winapi::um::winnt::LANG_ENGLISH,
                winapi::um::winnt::SUBLANG_ENGLISH_US,
            ))
            .set_manifest_file("../../res/manifest.xml");
        let zoo = std::env::var("ZOO_REMOTE_VERSION").unwrap_or_default();
        if !zoo.is_empty() {
            // "1.0.0-rc.1" -> strings "1.0.0-rc.1", numeric 1.0.0.0
            let base = zoo.split('-').next().unwrap_or("0.0.0");
            let mut n = base.split('.').map(|p| p.parse::<u64>().unwrap_or(0));
            let (a, b, c) = (
                n.next().unwrap_or(0),
                n.next().unwrap_or(0),
                n.next().unwrap_or(0),
            );
            let packed = (a << 48) | (b << 32) | (c << 16);
            res.set("ProductVersion", &zoo)
                .set("FileVersion", base)
                .set_version_info(winres::VersionInfo::PRODUCTVERSION, packed)
                .set_version_info(winres::VersionInfo::FILEVERSION, packed);
        }
        match res.compile() {
            Err(e) => {
                write!(std::io::stderr(), "{}", e).unwrap();
                std::process::exit(1);
            }
            Ok(_) => {}
        }
    }
}
