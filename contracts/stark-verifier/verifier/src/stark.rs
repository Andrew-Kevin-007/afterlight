//! The STARK verifier, minus the two evaluations that other contracts perform.
//!
//! This follows `p3_uni_stark::verify_with_preprocessed` at the pinned version step by step:
//! shape checks, transcript replay, the opening argument, recomposing the quotient. It differs
//! in exactly three places, each sound for this AIR and these settings alone:
//!
//! 1. The trace height is the AIR's. The proof's claimed height is checked against it instead
//!    of being trusted, because the periodic columns and the constraint selectors that the
//!    other contracts evaluate are those of that domain.
//! 2. The number of quotient chunks is a constant. Upstream derives it by expanding every
//!    constraint symbolically, which is the AIR's degree and costs 9 G CPU. It is fixed by the
//!    AIR and the settings, never by the proof; `quotient_chunk_count_is_the_airs_degree`
//!    recomputes it natively and fails if it ever drifts.
//! 3. The periodic columns and the constraints are not evaluated here. `ood` gets everything
//!    those two evaluations need, after the opening argument has accepted.
use alloc::vec;
use alloc::vec::Vec;

use ed25519_pokos_air::{PUBLIC_VALUE_COUNT, SeedChainConstraints, TRACE_COLS, TRACE_ROWS};
use p3_commit::{Pcs, PolynomialSpace, UnivariateStarkPcs};
use p3_field::{BasedVectorSpace, Field, PrimeCharacteristicRing};
use p3_uni_stark::{
    Domain, StarkGenericConfig, StarkShape, StarkVerifierTranscript,
    recompose_quotient_from_chunks, validate_degree_bits,
};
use p3_util::{checked_log_size_sum, zip_eq::zip_eq};
use pokos_common::Error;
use pokos_common::config::{Challenge, Config, StarkProof, Val};

/// `log2` of the number of chunks the quotient is cut into, before zero-knowledge doubles it.
///
/// This is `get_log_num_quotient_chunks_for_domain` for the seed-chain AIR: its constraints
/// have degree at most 4, so the quotient has degree below `3 * |H|` and needs `2^2` chunks of
/// the trace's size.
pub const LOG_NUM_QUOTIENT_CHUNKS: usize = 2;

type ConfigPcs = <Config as StarkGenericConfig>::Pcs;
const ZK: bool =
    <ConfigPcs as UnivariateStarkPcs<Challenge, <Config as StarkGenericConfig>::Challenger>>::ZK;
type ConfigChallenger = <Config as StarkGenericConfig>::Challenger;

// The PCS traits are generic over the challenger, so a method call cannot infer it.
fn min_height(pcs: &ConfigPcs) -> usize {
    UnivariateStarkPcs::<Challenge, ConfigChallenger>::log_min_trace_height(pcs)
}
fn max_height(pcs: &ConfigPcs) -> usize {
    UnivariateStarkPcs::<Challenge, ConfigChallenger>::log_max_trace_height(pcs)
}
fn domain_for(pcs: &ConfigPcs, degree: usize) -> Domain<Config> {
    Pcs::<Challenge, ConfigChallenger>::natural_domain_for_degree(pcs, degree)
}

/// What the out-of-domain check needs, all of it bound to the proof by the transcript.
pub struct OodOpening<'a> {
    pub trace_local: &'a [Challenge],
    pub trace_next: &'a [Challenge],
    pub zeta: Challenge,
    pub alpha: Challenge,
    pub quotient: Challenge,
}

/// Verifies `proof` against `public_values` under `config`, then hands the out-of-domain
/// opening to `ood`, which must check the periodic columns and the constraints there.
pub fn verify(
    config: &Config,
    proof: &StarkProof,
    public_values: &[Val],
    ood: impl FnOnce(OodOpening<'_>) -> Result<(), Error>,
) -> Result<(), Error> {
    let rejected = |_| Error::ProofRejected;
    let malformed = || Error::MalformedProof;
    let air = SeedChainConstraints;
    let is_zk = config.is_zk();
    let pcs = config.pcs();

    let StarkProof {
        commitments,
        opened_values,
        opening_proof,
        degree_bits,
        ood_pow_witness,
    } = proof;
    let degree_bits = *degree_bits;

    // (1) The AIR's height, plus one bit for zero-knowledge.
    if degree_bits != TRACE_ROWS.ilog2() as usize + is_zk {
        return Err(malformed());
    }
    let (base_degree_bits, degree) =
        validate_degree_bits(None, degree_bits, is_zk, min_height(pcs), max_height(pcs))
            .map_err(|_| malformed())?;
    let trace_domain = domain_for(pcs, degree);
    let init_trace_domain = domain_for(pcs, degree >> is_zk);

    // (2) The quotient's chunks, as upstream lays them out.
    let (_, num_quotient_chunks) =
        checked_log_size_sum(LOG_NUM_QUOTIENT_CHUNKS, is_zk).ok_or_else(malformed)?;
    let (quotient_domain_log_size, quotient_domain_size) =
        checked_log_size_sum(degree_bits, LOG_NUM_QUOTIENT_CHUNKS).ok_or_else(malformed)?;
    let quotient_domain = trace_domain
        .try_create_disjoint_domain(quotient_domain_size)
        .filter(|_| quotient_domain_log_size <= max_height(pcs))
        .ok_or_else(malformed)?;
    let quotient_chunks_domains = quotient_domain.split_domains(num_quotient_chunks);
    let randomized_quotient_chunks_domains: Vec<_> = quotient_chunks_domains
        .iter()
        .map(|domain| domain_for(pcs, domain.size() << is_zk))
        .collect();

    // Shapes: every opened vector has the length the AIR and the settings fix.
    if opened_values.random.is_some() != ZK
        || commitments.random.is_some() != ZK
        || opened_values.preprocessed.is_some()
        || public_values.len() != PUBLIC_VALUE_COUNT
    {
        return Err(malformed());
    }
    let trace_next = opened_values.trace_next.as_deref().ok_or_else(malformed)?;
    let dimension = <Challenge as BasedVectorSpace<Val>>::DIMENSION;
    if opened_values.trace_local.len() != TRACE_COLS
        || trace_next.len() != TRACE_COLS
        || opened_values.quotient_chunks.len() != num_quotient_chunks
        || opened_values
            .quotient_chunks
            .iter()
            .any(|chunk| chunk.len() != dimension)
        || opened_values
            .random
            .as_ref()
            .is_none_or(|random| random.len() != dimension)
    {
        return Err(malformed());
    }
    // With no grinding at this site the witness is unread, so its value is pinned here.
    if config.ood_proof_of_work_bits() == 0 && *ood_pow_witness != Val::ZERO {
        return Err(malformed());
    }

    // Replay the transcript: both commitments and the public values, then alpha and zeta.
    let mut challenger = config.initialise_challenger();
    let mut transcript = StarkVerifierTranscript::<_, Val, Challenge>::new(
        &mut challenger,
        StarkShape::new::<Val, _>(
            &air,
            0,
            degree_bits,
            base_degree_bits,
            num_quotient_chunks,
            ZK,
            config.ood_proof_of_work_bits(),
        ),
    );
    let alpha = transcript
        .constraint_phase(commitments.trace.clone(), None, public_values)
        .map_err(rejected)?;
    let zeta = transcript
        .ood_phase(
            commitments.quotient_chunks.clone(),
            commitments.random.clone(),
            *ood_pow_witness,
        )
        .map_err(rejected)?;

    // From here to `finish` no early return may cross the live transcript: dropping it
    // half-replayed panics. The claims are built as a `Result` and returned afterwards.
    let claims = claims(
        &trace_domain,
        &init_trace_domain,
        &randomized_quotient_chunks_domains,
        zeta,
        proof,
    );
    let opened = transcript.delegate(|challenger| {
        pcs.verify_with_preprocessing(claims?, opening_proof, challenger, None)
            .map_err(|_| Error::ProofRejected)
    });
    transcript.finish();
    opened?;

    let quotient = recompose_quotient_from_chunks::<Config>(
        &quotient_chunks_domains,
        &opened_values.quotient_chunks,
        zeta,
    )
    .map_err(|_| malformed())?;

    ood(OodOpening {
        trace_local: &opened_values.trace_local,
        trace_next,
        zeta,
        alpha,
        quotient,
    })
}

type Claim =
    p3_commit::CommitmentWithOpeningPoints<Challenge, p3_uni_stark::Com<Config>, Domain<Config>>;

/// The openings the PCS has to answer at `zeta`, one entry per commitment.
fn claims(
    trace_domain: &Domain<Config>,
    init_trace_domain: &Domain<Config>,
    randomized_quotient_chunks_domains: &[Domain<Config>],
    zeta: Challenge,
    proof: &StarkProof,
) -> Result<Vec<Claim>, Error> {
    let (malformed, rejected) = (|| Error::MalformedProof, || Error::ProofRejected);
    let StarkProof {
        commitments,
        opened_values,
        ..
    } = proof;

    // The opening divides by the vanishing polynomial of the trace domain at `zeta`.
    if init_trace_domain.vanishing_poly_at_point(zeta).is_zero() {
        return Err(rejected());
    }
    let zeta_next = init_trace_domain.next_point(zeta).ok_or_else(rejected)?;

    let random_commit = commitments.random.clone().ok_or_else(malformed)?;
    let random_values = opened_values.random.clone().ok_or_else(malformed)?;
    let trace_next = opened_values.trace_next.clone().ok_or_else(malformed)?;
    let quotient_matrices = zip_eq(
        randomized_quotient_chunks_domains.iter(),
        &opened_values.quotient_chunks,
        malformed(),
    )?
    .map(|(domain, values)| (*domain, vec![(zeta, values.clone())]))
    .collect();

    Ok(vec![
        (
            random_commit,
            vec![(*trace_domain, vec![(zeta, random_values)])],
        )
            .into(),
        (
            commitments.trace.clone(),
            vec![(
                *trace_domain,
                vec![
                    (zeta, opened_values.trace_local.clone()),
                    (zeta_next, trace_next),
                ],
            )],
        )
            .into(),
        (commitments.quotient_chunks.clone(), quotient_matrices).into(),
    ])
}
