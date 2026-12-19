use lb_protocol_ref::{Checkpoint, Error, Key, Signer};

const MASTER: Key = [1; 32];
const A: Key = [2; 32];
const B: Key = [3; 32];

fn checkpoint(signers: &[Signer]) -> Checkpoint<'_> {
    Checkpoint {
        ledger: 100,
        account: MASTER,
        master_weight: 0,
        high_threshold: 3,
        signers,
    }
}

#[test]
fn rotated_keys_can_meet_threshold_without_master() {
    let cp = checkpoint(&[Signer::Ed25519(A, 1), Signer::Ed25519(B, 2)]);
    let partial = cp
        .assess(101, &[MASTER, B, B, [4; 32]])
        .expect("valid checkpoint");
    assert_eq!(partial.weight, 2);
    assert_eq!(partial.shortfall(), 1);
    assert_eq!(
        cp.assess(101, &[A, B])
            .expect("valid checkpoint")
            .shortfall(),
        0
    );
}

#[test]
fn master_counts_once_at_the_break_boundary() {
    let cp = Checkpoint {
        master_weight: 3,
        ..checkpoint(&[])
    };
    assert_eq!(
        cp.assess(100, &[MASTER, MASTER])
            .expect("valid checkpoint")
            .weight,
        3
    );
    assert_eq!(cp.assess(99, &[MASTER]), Err(Error::LateCheckpoint));
}

#[test]
fn non_ed25519_signers_never_contribute() {
    let cp = checkpoint(&[Signer::HashX(A, 255), Signer::PreAuthTx(B, 255)]);
    assert_eq!(cp.assess(101, &[A, B]).expect("valid checkpoint").weight, 0);
}

#[test]
fn zero_threshold_still_requires_a_key_with_weight() {
    let cp = Checkpoint {
        high_threshold: 0,
        ..checkpoint(&[])
    };
    assert_eq!(
        cp.assess(100, &[]).expect("valid checkpoint").shortfall(),
        1
    );
}

#[test]
fn malformed_checkpoint_cannot_double_count_keys() {
    for signers in [
        vec![Signer::Ed25519(A, 1), Signer::Ed25519(A, 2)],
        vec![Signer::Ed25519(MASTER, 3)],
    ] {
        assert_eq!(
            checkpoint(&signers).assess(100, &[MASTER, A]),
            Err(Error::DuplicateKey)
        );
    }
}

#[test]
fn weight_accumulation_is_wider_than_a_threshold() {
    let cp = checkpoint(&[Signer::Ed25519(A, 255), Signer::Ed25519(B, 255)]);
    let report = cp.assess(101, &[A, B]).expect("valid checkpoint");
    assert_eq!(report.weight, 510);
    assert_eq!(report.shortfall(), 0);
    let oversized = checkpoint(&[Signer::Ed25519(A, 1); 21]);
    assert_eq!(oversized.assess(101, &[A]), Err(Error::TooManySigners));
}
