# Gate 1: Soroban costs (throwaway)

```bash
source "$TOOLS_DIR/env.sh"  # TOOLS_DIR: your toolchain folder
stellar contract build
G1_ARGS_DIR=<dir outside the repo> cargo test --release -p g1-harness -- --nocapture   # 1a, 1b, 1c, 1e
python -I testnet/metrics.py testnet/hashes.tsv                                        # recorded testnet resources
(cd oz-policy && stellar contract build && cargo test -p g1f-harness -- --nocapture)    # 1f
pokos-r1/port.sh                                                                        # 1d, then see measure.rs
```

Results: `docs/gates/results.md`.
