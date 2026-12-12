//! Zoo Remote: the build's own configuration, applied in every process (UI, --server, --cm,
//! --service) by `crate::common::load_custom_client()`.
//!
//! It uses RustDesk's custom-client settings, which upstream reads from a `custom.txt` signed with
//! RustDesk's key. Zoo Remote compiles its configuration in instead and ignores `custom.txt`, so the
//! server and the attended-support policy below cannot be swapped by a file next to the app.
//!
//! Server, server key and version are set at build time (`ZOO_REMOTE_SERVER`, `ZOO_REMOTE_KEY`,
//! `ZOO_REMOTE_VERSION`). The key is not in the repository: release builds get it from the
//! GitHub secret `ZOO_REMOTE_KEY` (see zoo/docs/client.md). A build without it cannot connect,
//! because the server refuses clients without its key.

use serde_json::{json, Map, Value};

/// The app name everywhere RustDesk uses its own (windows, tray, config and service names).
pub const APP_NAME: &str = "Zoo Remote";

/// ID/relay server host (both run there: hbbs on 21115/21116, hbbr on 21117).
pub const SERVER: &str = match option_env!("ZOO_REMOTE_SERVER") {
    Some(s) if !s.is_empty() => s,
    _ => "core-01.infra.zooever.com",
};

/// Zoo Remote's account API (Zoo IAM sign-in, device list, address book, audit; `zoo/api`).
/// Empty until that service is deployed: the account features are then left out of the build,
/// so the app never shows a sign-in that cannot work.
pub const API: &str = match option_env!("ZOO_REMOTE_API") {
    Some(s) => s,
    None => "",
};

/// The server's public key (`zoo/server/zr-server key`). The server refuses clients without it,
/// and it is kept out of the repository so that only Zoo Remote's own builds can use the server.
pub const KEY: &str = match option_env!("ZOO_REMOTE_KEY") {
    Some(s) => s,
    None => "",
};

/// Zoo Remote's own release version, shown in the app. The RustDesk version (`crate::VERSION`) is
/// unchanged, because peers compare it to decide which protocol features to use.
pub const VERSION: &str = match option_env!("ZOO_REMOTE_VERSION") {
    Some(s) if !s.is_empty() => s,
    _ => "0.0.0-dev",
};

/// The version shown in About: "1.0.0 (RustDesk 1.5.3)" (built as one string by build.rs).
pub const DISPLAY_VERSION: &str = env!("ZOO_REMOTE_DISPLAY_VERSION");

/// The same string kept whole in the binary's read-only data. On x86_64 the compiler may build a
/// short constant from immediate stores, so the text would not appear as one piece; the release
/// launch checks (and anyone inspecting a binary) look for it. `#[used]` keeps it through LTO and
/// dead stripping.
#[used]
static DISPLAY_VERSION_MARK: &str = DISPLAY_VERSION;

pub fn display_version() -> String {
    DISPLAY_VERSION.to_owned()
}

/// Settings that are fixed in this build (RustDesk "override settings": the app reads these before
/// anything a user, the command line or a remote peer sets, and the UI shows them as locked).
fn override_settings() -> Map<String, Value> {
    let fixed = [
        // Server: always the Zoo Remote server, with its key.
        ("custom-rendezvous-server", SERVER),
        ("relay-server", SERVER),
        ("key", KEY),
        // Attended support only: every session is accepted by a click on this computer.
        // In "click" mode the host never checks a password (src/server/connection.rs), so
        // permanent passwords, recent-session shortcuts and logon-screen passwords cannot open a
        // session without that click.
        ("approve-mode", "click"),
        ("verification-method", "use-temporary-password"),
        ("allow-only-conn-window-open", "Y"),
        // Paths outside the attended V1 scope.
        ("direct-server", "N"),
        ("enable-lan-discovery", "N"),
        ("allow-remote-config-modification", "N"),
        ("enable-remote-restart", "N"),
        ("enable-tunnel", "N"),
        ("enable-terminal", "N"),
        ("enable-trusted-devices", "N"),
        ("allow-websocket", "N"),
        // No RustDesk update checks: they would offer RustDesk's own builds.
        ("enable-check-update", "N"),
        ("allow-auto-update", "N"),
        // Built-in UI settings.
        ("disable-change-permanent-password", "Y"),
        ("allow-logon-screen-password", "N"),
        ("allow-deep-link-password", "N"),
        ("allow-deep-link-server-settings", "N"),
        ("hide-server-settings", "Y"),
        ("hide-websocket-settings", "Y"),
    ];
    let mut map: Map<String, Value> = fixed
        .into_iter()
        .map(|(k, v)| (k.to_owned(), Value::String(v.to_owned())))
        .collect();
    if !API.is_empty() {
        map.insert("api-server".to_owned(), Value::String(API.to_owned()));
    }
    map
}

/// The configuration in the format of RustDesk's custom-client file. Top-level keys other than
/// app-name / default-settings / override-settings become "hard" settings.
pub fn config() -> Value {
    let mut config = json!({
        "app-name": APP_NAME,
        "override-settings": Value::Object(override_settings()),
    });
    // Without the account API there is nothing to sign in to and no shared address book.
    if API.is_empty() {
        config["disable-account"] = json!("Y");
        config["disable-ab"] = json!("Y");
    }
    config
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn config_fixes_server_and_attended_policy() {
        let c = config();
        let o = c["override-settings"].as_object().unwrap();
        assert_eq!(c["app-name"], APP_NAME);
        assert_eq!(o["custom-rendezvous-server"], SERVER);
        assert_eq!(o["relay-server"], SERVER);
        assert_eq!(o["key"], KEY);
        assert_eq!(o["approve-mode"], "click");
        assert_eq!(o["verification-method"], "use-temporary-password");
        assert_eq!(o["allow-logon-screen-password"], "N");
        // Installation (tray, startup, background service) is allowed; accepting stays a click.
        assert!(c.get("disable-installation").is_none());
        assert_eq!(c.get("disable-account").is_some(), API.is_empty());
        assert!(display_version().starts_with(VERSION));
        assert!(display_version().ends_with(&format!("(RustDesk {})", crate::VERSION)));
    }
}
