use lb_protocol_ref::{Checkpoint, Error, Signer};

fn main() -> Result<(), Error> {
    let (master, first, second) = ([1; 32], [2; 32], [3; 32]);
    let checkpoint = Checkpoint {
        ledger: 100,
        account: master,
        master_weight: 0,
        high_threshold: 3,
        signers: &[Signer::Ed25519(first, 2), Signer::Ed25519(second, 1)],
    };
    println!("Afterlight [REFERENCE IMPLEMENTATION] [SIMULATED CAPABILITY]");
    println!("Synthetic checkpoint at ledger 100. No proof verified or account changed.");
    for (label, keys) in [
        ("Disabled master", &[master][..]),
        ("One signer", &[first][..]),
        ("Both signers", &[first, second][..]),
    ] {
        let report = checkpoint.assess(101, keys)?;
        println!(
            "{label:<16} weight {}/{}   shortfall {}",
            report.weight,
            report.required,
            report.shortfall()
        );
    }
    Ok(())
}
