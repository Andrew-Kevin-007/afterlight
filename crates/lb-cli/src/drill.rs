//! Starts the Node drill. A fresh clone first gets the pinned packages it needs.
use std::io::ErrorKind;
use std::path::Path;
use std::process::Command;

const RUNNER: &str = "drill/run.mjs";
/// npm writes this last, so an interrupted install runs again.
const PACKAGES: &str = "drill/node_modules/.package-lock.json";
const NPM: &str = if cfg!(windows) { "npm.cmd" } else { "npm" };

fn finish(
    command: &mut Command,
    missing: &'static str,
    failed: &'static str,
) -> Result<(), &'static str> {
    match command.status() {
        Ok(status) if status.success() => Ok(()),
        Err(error) if error.kind() == ErrorKind::NotFound => Err(missing),
        _ => Err(failed),
    }
}

pub fn run() -> Result<(), &'static str> {
    if !Path::new(RUNNER).is_file() {
        return Err("Run the drill from the repository root.");
    }
    if !Path::new(PACKAGES).is_file() {
        println!("Installing the drill's pinned packages (first run only).");
        finish(
            Command::new(NPM).args([
                "ci",
                "--prefix",
                "drill",
                "--ignore-scripts",
                "--no-audit",
                "--no-fund",
            ]),
            "Install Node.js 26 with npm, then run the drill again.",
            "npm could not install the drill packages. Check the network and try again.",
        )?;
    }
    let this = std::env::current_exe().map_err(|_| "The drill cannot find its own executable.")?;
    finish(
        Command::new("node").arg(RUNNER).env("AFTERLIGHT_BIN", this),
        "Install Node.js 26, then run the drill again.",
        "The drill stopped early. The reason is printed above.",
    )
}
