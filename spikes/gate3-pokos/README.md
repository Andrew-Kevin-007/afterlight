# Gate 3: PoKoS locally (throwaway)

```bash
cargo build --release
./measure.ps1                                   # proving time and peak memory, 3 runs
target/release/gate3-pokos checks               # rejections, determinism, tamper sweep
stellar keys secret <name> | target/release/gate3-pokos stellar <G...>
```

The secret is read from stdin and never written. Results: `docs/gates/results.md`.
