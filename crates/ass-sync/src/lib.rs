//! Portable self-hosted sync, Spaces/Profiles, and Import/Export core for ass.
//!
//! Designed to embed directly into the native Chromium + Rust browser process
//! and run standalone as `ass_sync_server` on any self-hosted machine.

pub mod client;
pub mod crypto;
pub mod server;
pub mod spaces;
pub mod state;
pub mod transfer;
pub mod vault;
