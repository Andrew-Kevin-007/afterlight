//! What the contracts expose to one another, and the errors they return.
use soroban_sdk::{Bytes, BytesN, Env, contractclient, contracterror};

/// Why a contract refused.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    /// The proof bytes are not an envelope of the expected size, magic and length.
    MalformedEnvelope = 1,
    /// The envelope was made for another public key than the one the caller passed.
    PublicKeyMismatch = 2,
    /// The envelope was made for another context than the one the caller passed.
    ContextMismatch = 3,
    /// The proof does not decode: wrong shape, trailing bytes or a non-canonical value.
    MalformedProof = 4,
    /// The proof decodes but the STARK verifier rejected it.
    ProofRejected = 5,
    /// An argument is not the canonical bytes of the field elements it stands for.
    MalformedInput = 6,
    /// The out-of-domain point lies on the trace domain, where the evaluation is undefined.
    PointInDomain = 7,
    /// The constraints do not hold at the out-of-domain point.
    ConstraintsViolated = 8,
}

/// Evaluates the periodic (public, per-row) columns of the AIR at a point outside its trace domain.
#[contractclient(name = "PeriodicClient")]
pub trait PeriodicEvaluator {
    /// The value of every periodic column at `zeta`, each as the canonical bytes of an
    /// extension-field element, in column order.
    fn evaluate(env: Env, zeta: BytesN<16>) -> Result<Bytes, Error>;
}

/// Checks that the AIR's folded constraints agree with the quotient at the out-of-domain point.
#[contractclient(name = "ConstraintsClient")]
pub trait ConstraintChecker {
    /// `opened` is the current-row then the next-row openings of the main trace, `periodic`
    /// the output of [`PeriodicEvaluator::evaluate`] at `zeta`, `public_values` the AIR's
    /// public values as canonical little-endian `u32`s. Succeeds only if
    /// `folded_constraints(zeta, alpha) / vanishing(zeta) == quotient`.
    fn check(
        env: Env,
        opened: Bytes,
        periodic: Bytes,
        public_values: Bytes,
        zeta: BytesN<16>,
        alpha: BytesN<16>,
        quotient: BytesN<16>,
    ) -> Result<(), Error>;
}
