fn main() {
    #[cfg(feature = "desktop")]
    {
        if std::env::var("TARGET").unwrap().ends_with("windows-gnu") {
            // Recent MinGW adds its own manifest. Keep Tauri's Common Controls v6
            // dependency (TaskDialogIndirect) and omit only the fallback object.
            let output = std::process::Command::new("gcc")
                .arg("-dumpspecs")
                .output()
                .expect("MinGW GCC");
            let spec = String::from_utf8_lossy(&output.stdout);
            let mut lines = spec.lines();
            if lines.any(|l| l.trim() == "*endfile:")
                && let Some(end) = lines.next()
                && end.contains("%:if-exists(default-manifest.o%s)")
            {
                let out = std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap())
                    .join("vortex.specs");
                std::fs::write(
                    &out,
                    format!(
                        "*endfile:\n{}\n\n",
                        end.replace("%:if-exists(default-manifest.o%s)", "")
                    ),
                )
                .unwrap();
                println!("cargo:rustc-link-arg=-specs={}", out.display());
            }
        }
        tauri_build::build()
    }
}
