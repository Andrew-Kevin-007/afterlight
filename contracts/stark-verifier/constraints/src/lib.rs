//! Contract A: the AIR constraints at the out-of-domain point.
//!
//! The STARK is sound only if the constraints, folded with the challenge `alpha`, equal the
//! quotient times the vanishing polynomial at the point `zeta` that the transcript drew. This
//! contract holds the constraints and nothing else, so it keeps no state and trusts no
//! caller: every argument is validated and the answer depends on the arguments alone.
#![no_std]
extern crate alloc;

use ed25519_pokos_air::{PUBLIC_VALUE_COUNT, SeedChainConstraints, TRACE_COLS, TRACE_ROWS};
use p3_air::{Air, RowWindow};
use p3_commit::PolynomialSpace;
use p3_field::coset::TwoAdicMultiplicativeCoset;
use p3_field::{Field, PrimeCharacteristicRing};
use p3_matrix::dense::RowMajorMatrixView;
use p3_matrix::stack::VerticalPair;
use p3_uni_stark::VerifierConstraintFolder;
use pokos_common::Error;
use pokos_common::config::{Challenge, Config, Val};
use pokos_common::field::{decode_challenge, decode_challenges, decode_vals};
use soroban_sdk::{Bytes, BytesN, Env, contract, contractimpl};

/// Number of periodic columns of the AIR.
const PERIODIC_COLS: usize = ed25519_pokos_air::PERIODIC_COLS;

#[contract]
pub struct Constraints;

#[contractimpl]
impl Constraints {
    /// See [`pokos_common::interface::ConstraintChecker::check`].
    pub fn check(
        _env: Env,
        opened: Bytes,
        periodic: Bytes,
        public_values: Bytes,
        zeta: BytesN<16>,
        alpha: BytesN<16>,
        quotient: BytesN<16>,
    ) -> Result<(), Error> {
        let point =
            |value: &BytesN<16>| decode_challenge(&value.to_array()).ok_or(Error::MalformedInput);
        check_constraints(
            &opened.to_alloc_vec(),
            &periodic.to_alloc_vec(),
            &public_values.to_alloc_vec(),
            point(&zeta)?,
            point(&alpha)?,
            point(&quotient)?,
        )
    }
}

/// `folded_constraints(zeta, alpha) * inv_vanishing(zeta) == quotient`, over the byte forms of
/// [`pokos_common::field`].
pub fn check_constraints(
    opened: &[u8],
    periodic: &[u8],
    public_values: &[u8],
    zeta: Challenge,
    alpha: Challenge,
    quotient: Challenge,
) -> Result<(), Error> {
    let malformed = || Error::MalformedInput;
    let opened = decode_challenges(opened).ok_or_else(malformed)?;
    let periodic = decode_challenges(periodic).ok_or_else(malformed)?;
    let public_values = decode_vals(public_values).ok_or_else(malformed)?;
    if opened.len() != 2 * TRACE_COLS
        || periodic.len() != PERIODIC_COLS
        || public_values.len() != PUBLIC_VALUE_COUNT
    {
        return Err(malformed());
    }
    let (local, next) = opened.split_at(TRACE_COLS);

    // The trace domain is the AIR's own: `TRACE_ROWS` rows over the subgroup, no shift.
    let domain = TwoAdicMultiplicativeCoset::<Val>::new(Val::ONE, TRACE_ROWS.ilog2() as usize)
        .ok_or_else(malformed)?;
    // The inverse of the vanishing polynomial is undefined on the domain itself.
    if domain.vanishing_poly_at_point(zeta).is_zero() {
        return Err(Error::PointInDomain);
    }
    let selectors = domain.selectors_at_point(zeta);

    let main = VerticalPair::new(
        RowMajorMatrixView::new_row(local),
        RowMajorMatrixView::new_row(next),
    );
    // The AIR has no preprocessed columns.
    let empty = || RowMajorMatrixView::new(&[], 0);
    let mut folder = VerifierConstraintFolder::<Config> {
        main,
        preprocessed: VerticalPair::new(empty(), empty()),
        preprocessed_window: RowWindow::from_two_rows(&[], &[]),
        periodic_values: &periodic,
        public_values: &public_values,
        is_first_row: selectors.is_first_row,
        is_last_row: selectors.is_last_row,
        is_transition: selectors.is_transition,
        alpha,
        accumulator: Challenge::ZERO,
    };
    SeedChainConstraints.eval(&mut folder);

    if folder.accumulator * selectors.inv_vanishing == quotient {
        Ok(())
    } else {
        Err(Error::ConstraintsViolated)
    }
}
