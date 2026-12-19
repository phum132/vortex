#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod desktop;
mod media;
mod recycle;
fn main() {
    desktop::run()
}
