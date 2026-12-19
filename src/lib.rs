use std::path::PathBuf;

use zed_extension_api as zed;

/// The bundled language server. It is embedded in the extension binary because
/// Zed's WASI sandbox only gives extensions access to their own working
/// directory, not to the directory the extension itself is installed in.
const SERVER_SOURCE: &str = include_str!("../server/out/server.js");

/// Directory (inside the extension working directory) that holds the extracted
/// language server.
const SERVER_DIR: &str = "fleur-language-server";
const SERVER_FILE: &str = "server.js";

struct FleurExtension;

impl FleurExtension {
    /// Writes the bundled server into the extension working directory, if it is
    /// missing or out of date, and returns the path Node should execute.
    fn prepare_server(&self) -> zed::Result<PathBuf> {
        let relative_path = format!("{SERVER_DIR}/{SERVER_FILE}");
        let up_to_date = std::fs::read(&relative_path)
            .map(|contents| contents == SERVER_SOURCE.as_bytes())
            .unwrap_or(false);

        if !up_to_date {
            std::fs::create_dir_all(SERVER_DIR)
                .map_err(|error| format!("failed to create {SERVER_DIR}: {error}"))?;
            std::fs::write(&relative_path, SERVER_SOURCE)
                .map_err(|error| format!("failed to write {relative_path}: {error}"))?;
        }

        Ok(working_directory().join(SERVER_DIR).join(SERVER_FILE))
    }
}

/// Returns the extension's working directory, which Zed exposes both as the
/// process's current directory and as the `PWD` environment variable.
fn working_directory() -> PathBuf {
    std::env::var("PWD")
        .ok()
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .or_else(|| std::env::current_dir().ok())
        .unwrap_or_else(|| PathBuf::from("."))
}

/// WASI reports Windows paths with a leading slash (`/C:/Users/...`). Node needs
/// the real host path (`C:/Users/...`), so drop that slash when it is present.
fn host_path(path: PathBuf) -> String {
    let path = path.to_string_lossy().replace('\\', "/");

    match path.strip_prefix('/') {
        Some(rest) if rest.as_bytes().get(1) == Some(&b':') => rest.to_string(),
        _ => path,
    }
}

impl zed::Extension for FleurExtension {
    fn new() -> Self {
        Self
    }

    fn language_server_command(
        &mut self,
        _language_server_id: &zed::LanguageServerId,
        worktree: &zed::Worktree,
    ) -> zed::Result<zed::Command> {
        let server_path = host_path(self.prepare_server()?);

        let node = zed::node_binary_path().or_else(|_| {
            worktree
                .which("node")
                .ok_or_else(|| "neither Zed's Node binary nor `node` on PATH is available".to_string())
        })?;

        Ok(zed::Command {
            command: node,
            args: vec![server_path, "--stdio".to_string()],
            env: Default::default(),
        })
    }
}

zed::register_extension!(FleurExtension);
