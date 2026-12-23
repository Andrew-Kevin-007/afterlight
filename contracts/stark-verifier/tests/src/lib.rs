//! The three contracts of the checker, compiled natively, in a test ledger of their own.
use pokos_common::Error;
use pokos_constraints::Constraints;
use pokos_periodic::Periodic;
use pokos_verifier::{Verifier, VerifierClient};
use soroban_sdk::testutils::EnvTestConfig;
use soroban_sdk::{Address, Bytes, BytesN, Env};

/// A ledger that writes no snapshot files.
pub fn ledger() -> Env {
    Env::new_with_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
        ..Default::default()
    })
}

pub struct Checker {
    env: Env,
    id: Address,
}

impl Default for Checker {
    fn default() -> Self {
        Self::with_constraints(|env| env.register(Constraints, ()))
    }
}

impl Checker {
    /// The real checker with another contract in the place that checks the constraints.
    pub fn with_constraints(register: impl FnOnce(&Env) -> Address) -> Self {
        let env = ledger();
        env.cost_estimate().disable_resource_limits();
        let periodic = env.register(Periodic, ());
        let constraints = register(&env);
        let id = env.register(Verifier, (periodic, constraints));
        Self { env, id }
    }

    /// `Err(None)` is a refusal without an error code: the contract trapped.
    pub fn verify(
        &self,
        envelope: &[u8],
        public_key: &[u8; 32],
        context: &[u8; 32],
    ) -> Result<(), Option<Error>> {
        // Native code costs more than the Wasm that is deployed; `release.rs` measures that one.
        self.env.cost_estimate().budget().reset_unlimited();
        match VerifierClient::new(&self.env, &self.id).try_verify(
            &Bytes::from_slice(&self.env, envelope),
            &BytesN::from_array(&self.env, public_key),
            &BytesN::from_array(&self.env, context),
        ) {
            Ok(Ok(())) => Ok(()),
            Err(Ok(error)) => Err(Some(error)),
            Ok(Err(_)) | Err(Err(_)) => Err(None),
        }
    }
}
