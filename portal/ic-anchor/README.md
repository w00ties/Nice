# Nice ICP evidence log · automatic growth

The first 262,144 entries retain the original 16 MiB layout. Publish and authorize share the same counter. The first write beyond a full tree allocates a second tree and a 1 MiB directory. Each later rollover allocates another 16 MiB in the same canister. Empty siblings are zero. A failed growth request rejects before any writes. Funding and available subnet resources still matter.

The four-byte little-endian index and eight-byte timestamp stay unchanged. Header bytes 12–15 are a new high counter word for the terminal count of 2^32. This is a finite ceiling of 16,384 trees. Creation of another canister is never automatic. Throughput and sponsorship limits are separate.

The certified digest is the original root until the first rollover. Thereafter it is a depth-14 directory of depth-18 segment roots. A witness contains 576 sibling bytes and the certificate before rollover. After rollover it contains the same first 576 bytes, ASCII NICE32, 448 directory sibling bytes, then the certificate. Only the concatenated siblings are archived as the path. Updated verifiers accept both lengths. Old archived proofs keep working against their own certificate. Update offline software before checking a newly retrieved extended proof.

The capacity query returns four unsigned little-endian 64-bit fields in a blob: count, maximum count, allocated stable bytes and last accepted entry time in nanoseconds. This is operational information, not a certified inclusion proof.

## Submission limits

Direct publication (including anonymous calls), ICP wallet authorization and the automatic publisher have separate allowances. Each regains one write per whole second, with room for bursts of four, two and one respectively. Only the configured worker can use the publisher allowance. The three clocks persist in header bytes 16 through 30. A rejected request gets a busy response and must be retried later.

The limits isolate traffic across these paths. They allow up to three sustained writes per second in total. Callers using the same path still compete, and all paths share storage, processing and cycles.

## Offline build and checks

Use Rust 1.86.0 with wasm32-unknown-unknown and Node 24 with portal dependencies. In this directory:

    cargo build --locked --release --target wasm32-unknown-unknown
    cp target/wasm32-unknown-unknown/release/nice_anchor.wasm guarded.wasm
    node forest.test.mjs --guard --full

Build anchor.wasm from b17cdb8 and forest.wasm from 7a8564b using separate checkouts and the same Cargo command. Place both alongside guarded.wasm for the upgrade test. The public repository excludes the binaries. The full simulation fills the first tree, tests rollover with old and new authorization and publication proofs, and uses sparse storage fixtures near the 32-bit ceiling. The mock host supplies a dummy certificate and checks the Merkle calculation against the actual Wasm certified root. It does not test mainnet consensus.

## Operator release

In the private release checkout use bash expand.sh --check, then bash expand.sh status. The original launch.sh, icp.yaml and anchor.wasm describe the initial installation only. The upgrade command is bash expand.sh upgrade. Review the target and prompts. It publishes the compatible website first and uses only upgrade mode on the existing log. It never reinstalls, creates a replacement, removes controllers or updates sponsor keys. If a call times out, check status before retrying. Never downgrade to the old module after rollover.

For an already expanded log, use bash protect.sh --check and bash protect.sh status in the private checkout. Run bash protect.sh upgrade to apply the submission limits to that log alone. Confirm that status reports active limits.
