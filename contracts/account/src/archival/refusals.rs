//! What recovery and app permissions refuse on a live account.
use super::*;

/// The epoch, the daily key and the state of recovery.
fn authority(f: &Fixture) -> (u32, BytesN<1952>, Recovery) {
    let account = f.c.state().account;
    (account.epoch, account.key, account.recovery)
}

#[test]
fn recovery_takes_only_a_proof_for_a_new_key_that_signs() {
    let f = Fixture::new(0, ALLOWANCE_END);
    let (next, other) = (Signer::new(5), Signer::new(6));
    let (proof, key, possession) = f.claim(&next);
    let (foreign, _, forged) = f.claim(&other);
    let before = authority(&f);

    assert_eq!(
        f.c.try_recover(&foreign, &key, &possession),
        Err(Ok(Failure::OtherContext))
    );
    assert_eq!(
        f.c.try_recover(&Bytes::new(&f.e), &key, &possession),
        Err(Ok(Failure::ProofRefused))
    );
    assert_eq!(
        f.c.try_recover(&proof, &key, &forged),
        Err(Err(InvokeError::Abort))
    );
    let (proof_for_daily, daily, signed) = f.claim(&f.daily);
    assert_eq!(
        f.c.try_recover(&proof_for_daily, &daily, &signed),
        Err(Ok(Failure::SameKey))
    );
    assert_eq!(authority(&f), before);

    f.recover(&(proof, key, possession));
    let (proof, key, possession) = f.claim(&other);
    assert_eq!(
        f.c.try_recover(&proof, &key, &possession),
        Err(Ok(Failure::Frozen))
    );
}

#[test]
fn a_request_above_its_cap_disconnects_only_that_app() {
    let f = Fixture::with(0, ALLOWANCE_END, true);
    let (greedy, honest) = (f.grant(2, 50), f.grant(3, 50));
    assert_eq!(
        f.spend(&greedy, &f.request(&greedy, &f.alice, 10)),
        Ok(true)
    );
    // Using up the rest of a cap is not abuse.
    assert_eq!(
        f.spend(&greedy, &f.request(&greedy, &f.alice, 41)),
        Err(Failure::OverCap)
    );
    assert_eq!(
        f.spend(&greedy, &f.request(&greedy, &f.alice, 40)),
        Ok(true)
    );
    f.holds(950, 50, 0);

    assert_eq!(
        f.spend(&greedy, &f.request(&greedy, &f.alice, 51)),
        Ok(false)
    );
    assert_eq!(
        f.spend(&greedy, &f.request(&greedy, &f.alice, 1)),
        Err(Failure::Revoked)
    );
    f.holds(950, 50, 0);
    assert_eq!(f.spend(&honest, &f.request(&honest, &f.bob, 5)), Ok(true));
    f.holds(945, 50, 5);
}

#[test]
fn every_app_draws_on_the_same_daily_limit() {
    let f = Fixture::new(0, ALLOWANCE_END);
    let apps = [2, 3, 4].map(|seed| f.grant(seed, 50));
    for app in &apps[..2] {
        assert_eq!(f.spend(app, &f.request(app, &f.alice, 50)), Ok(true));
    }
    assert_eq!(
        f.spend(&apps[2], &f.request(&apps[2], &f.alice, 1)),
        Err(Failure::OverLimit)
    );
    f.holds(900, 100, 0);
}

#[test]
fn a_signed_payment_works_once() {
    let f = Fixture::new(0, ALLOWANCE_END);
    let (order, signature) = f.payment(&f.daily, &f.alice, 10);
    assert_eq!(f.c.pay(&order, &signature), None);
    assert_eq!(f.c.try_pay(&order, &signature), Err(Ok(Failure::Nonce)));
    f.holds(990, 10, 0);
}
