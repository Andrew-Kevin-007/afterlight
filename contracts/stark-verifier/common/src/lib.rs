//! Shared by the three contracts of the ed25519-pokos verifier.
//!
//! The proof system is fixed by the AIR and by `ed25519_pokos_air::settings`; nothing about it
//! is read from the proof. Verification is split over three contracts that one transaction
//! calls: the orchestrator `verifier` (B), which replays the transcript and checks FRI and the
//! Merkle openings, `periodic` (C), which evaluates the AIR's public columns at the
//! out-of-domain point, and `constraints` (A), which checks the AIR constraints there.
#![no_std]
extern crate alloc;

pub mod config;
pub mod field;
pub mod interface;

pub use interface::Error;
