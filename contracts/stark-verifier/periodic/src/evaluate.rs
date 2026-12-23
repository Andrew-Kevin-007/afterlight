//! Sparse barycentric evaluation of the periodic columns.
//!
//! Every periodic column has one value per row of the trace domain `H = <g>`, `|H| = 1024`,
//! and is the polynomial of degree below `|H|` through those values. For a point `z` outside
//! `H` the barycentric form gives, for a column with values `v_r` on the points `x_r = g^r`,
//!
//! ```text
//! p(z) = (z^|H| - 1) / |H| * sum_r v_r * x_r / (z - x_r)
//! ```
//!
//! which is what Plonky3's `evaluate_periodic_columns_at` computes, with `shift = 1` and
//! `period = |H|`. The sum is exact, not an approximation: only terms with `v_r = 0` are
//! skipped, and those contribute nothing. The weights `x_r / (z - x_r)` are shared by every
//! column, so each column costs one multiply-add per non-zero value.
use alloc::vec;
use alloc::vec::Vec;

use ed25519_pokos_air::scalar_mul::{
    FIRST_ROW, NIBBLES, PERIODIC_TABLE_P_BASE, PERIODIC_TABLE_Q_BASE, PERIODIC_WIDTH, PHASE_T,
    PHASE_X_IN, PHASE_Y_IN, STEP_ROWS, TABLE_ENTRIES,
};
use ed25519_pokos_air::{TRACE_ROWS, WINDOW_COUNT};
use p3_field::{
    BasedVectorSpace, Field, PrimeCharacteristicRing, PrimeField32, TwoAdicField,
    batch_multiplicative_inverse,
};
use p3_koala_bear::KoalaBear;
use pokos_common::config::Challenge;

/// `ed25519_pokos::export_periodic_columns()` at the pinned revision.
pub const EXPORT: &[u8] = include_bytes!("periodic.bin");

/// Bytes of one sparse entry: `u16` column, `u16` row, `u32` value, little-endian.
const SPARSE_ENTRY_BYTES: usize = 8;
/// Bytes of one table point: `x`, `y` and `d*x*y`, 32 bytes of nibbles each.
const TABLE_POINT_BYTES: usize = 96;
/// Added to a balanced digit to make it a nibble; the AIR's column holds `nibble - 7`.
const BALANCED_OFFSET: u64 = 7;

const LOG_ROWS: usize = TRACE_ROWS.ilog2() as usize;
const SPARSE_COUNT: usize =
    u32::from_le_bytes([EXPORT[0], EXPORT[1], EXPORT[2], EXPORT[3]]) as usize;
const _: () = {
    assert!(TRACE_ROWS.is_power_of_two());
    assert!(
        EXPORT.len()
            == 4 + SPARSE_COUNT * SPARSE_ENTRY_BYTES
                + WINDOW_COUNT * TABLE_ENTRIES * TABLE_POINT_BYTES,
        "periodic.bin does not have the layout of export_periodic_columns"
    );
    assert!(TRACE_ROWS <= u16::MAX as usize + 1);
    // Every sparse entry lies before the table and inside the trace, so no lookup below fails.
    let mut at = 4;
    while at < 4 + SPARSE_COUNT * SPARSE_ENTRY_BYTES {
        let col = u16::from_le_bytes([EXPORT[at], EXPORT[at + 1]]) as usize;
        let row = u16::from_le_bytes([EXPORT[at + 2], EXPORT[at + 3]]) as usize;
        assert!(col < PERIODIC_TABLE_P_BASE && row < TRACE_ROWS);
        at += SPARSE_ENTRY_BYTES;
    }
};

/// The table of base-point multiples: one 96-byte record per window and multiple.
fn table() -> &'static [[u8; TABLE_POINT_BYTES]] {
    EXPORT[4 + SPARSE_COUNT * SPARSE_ENTRY_BYTES..]
        .as_chunks()
        .0
}

/// The sparse entries as `(column, row, value)`.
fn sparse() -> impl Iterator<Item = (usize, usize, u32)> {
    let entries = EXPORT[4..4 + SPARSE_COUNT * SPARSE_ENTRY_BYTES]
        .as_chunks::<SPARSE_ENTRY_BYTES>()
        .0;
    entries.iter().map(|e| {
        (
            usize::from(u16::from_le_bytes([e[0], e[1]])),
            usize::from(u16::from_le_bytes([e[2], e[3]])),
            u32::from_le_bytes([e[4], e[5], e[6], e[7]]),
        )
    })
}

/// The four coefficients of `value`, canonical.
fn lanes(value: &Challenge) -> [u32; 4] {
    let c: &[KoalaBear] = value.as_basis_coefficients_slice();
    [0, 1, 2, 3].map(|i| c[i].as_canonical_u32())
}

/// An extension element from lane sums that have not been reduced.
fn from_sums(sums: [u64; 4]) -> Challenge {
    let coefficients = sums.map(KoalaBear::from_u64);
    Challenge::from_basis_coefficients_slice(&coefficients).unwrap_or(Challenge::ZERO)
}

/// The value of every periodic column at `zeta`, in column order, or `None` if `zeta` lies
/// on the trace domain.
pub fn periodic_at(zeta: Challenge) -> Option<Vec<Challenge>> {
    // `z^|H| = 1` exactly on the domain, where a denominator below is zero.
    let z_pow = zeta.exp_power_of_2(LOG_ROWS);
    if z_pow == Challenge::ONE {
        return None;
    }

    // weight[r] = x_r / (z - x_r), with x_r = g^r.
    let generator = KoalaBear::two_adic_generator(LOG_ROWS);
    let points: Vec<KoalaBear> = generator.powers().take(TRACE_ROWS).collect();
    let differences: Vec<Challenge> = points.iter().map(|&x| zeta - x).collect();
    let weights: Vec<Challenge> = batch_multiplicative_inverse(&differences)
        .into_iter()
        .zip(&points)
        .map(|(inverse, &x)| inverse * x)
        .collect();
    let scaling = (z_pow - Challenge::ONE) * KoalaBear::from_usize(TRACE_ROWS).inverse();

    let mut out = vec![Challenge::ZERO; PERIODIC_WIDTH];

    // Columns before the table: a few thousand entries, each with an arbitrary value.
    for (col, row, value) in sparse() {
        out[col] += weights[row] * KoalaBear::from_u32(value);
    }

    // Table columns. For step `s` the AIR places, at the rows of three phases, one nibble of
    // each table point: `D` on `PHASE_T`, `Y` on `PHASE_X_IN` and `X` on `PHASE_Y_IN` in the
    // first slot, and `X` on `PHASE_X_IN` and `Y` on `PHASE_Y_IN` in the second. `X` and `D`
    // are balanced digits, stored as `nibble + 7`. The weights are canonical, below 2^31, so
    // a sum of at most 3 * 64 products of a weight and a nibble stays below 2^44: it is summed
    // as `u64` and reduced once, which is exact.
    let phase_weights = |phase: usize| -> Vec<[u32; 4]> {
        (0..WINDOW_COUNT)
            .map(|step| lanes(&weights[FIRST_ROW + step * STEP_ROWS + phase]))
            .collect()
    };
    let (w_t, w_x, w_y) = (
        phase_weights(PHASE_T),
        phase_weights(PHASE_X_IN),
        phase_weights(PHASE_Y_IN),
    );
    let phase_sum = |w: &[[u32; 4]]| -> Challenge {
        from_sums(w.iter().fold([0u64; 4], |acc, lane| {
            [0, 1, 2, 3].map(|i| acc[i] + u64::from(lane[i]))
        }))
    };
    // The balanced offset of each slot: D and X in the first, X in the second.
    let offset_p = phase_sum(&w_t) + phase_sum(&w_y);
    let offset_q = phase_sum(&w_x);

    let table = table();
    for entry in 0..TABLE_ENTRIES {
        for k in 0..NIBBLES {
            let (mut p, mut q) = ([0u64; 4], [0u64; 4]);
            for step in 0..WINDOW_COUNT {
                let point = &table[step * TABLE_ENTRIES + entry];
                let nibble =
                    |field: usize| u64::from((point[32 * field + k / 2] >> (4 * (k % 2))) & 0xf);
                let (x, y, d) = (nibble(0), nibble(1), nibble(2));
                for lane in 0..4 {
                    let (t, ix, iy) = (
                        u64::from(w_t[step][lane]),
                        u64::from(w_x[step][lane]),
                        u64::from(w_y[step][lane]),
                    );
                    p[lane] += t * d + ix * y + iy * x;
                    q[lane] += ix * x + iy * y;
                }
            }
            let at = entry * NIBBLES + k;
            out[PERIODIC_TABLE_P_BASE + at] =
                from_sums(p) - offset_p * KoalaBear::from_u64(BALANCED_OFFSET);
            out[PERIODIC_TABLE_Q_BASE + at] =
                from_sums(q) - offset_q * KoalaBear::from_u64(BALANCED_OFFSET);
        }
    }

    for value in &mut out {
        *value *= scaling;
    }
    Some(out)
}
