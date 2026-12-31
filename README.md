# Nice

Nice records evidence that a wallet authorized a recovery key before a future network migration. A wallet signs a declaration. The user keeps the encrypted backup, and a public commitment can be recorded directly or in a sponsored batch. A verifier can later check the evidence against a trusted historical checkpoint.

A record cannot move funds, adjudicate ownership or guarantee recognition by a network. The public commitment alone cannot answer a recovery challenge. Keep the backup and password separate. Never enter a wallet seed phrase.

## Registration and public claims

Direct Bitcoin, Ethereum and Solana commitments are written on their respective networks. The separate ICP claims board is optional. Its 100 submissions per UTC day and 4,096 lifetime slots apply only to public recovery claims. A full board would prevent new posts there. It would leave existing chain records and local proof generation intact. The board stores untrusted submissions, so spam can consume slots.

The [v0.5.8 candidate](portal/app/design/release-0.5.8.txt) allows each claimant to supply their network's cutoff. Independently confirm the cutoff and whether the network requests public disclosure. Publishing a claim does not complete recovery. Keep your encrypted backup, password and evidence. A source update alone does not deploy the website or upgrade the board.

## Review the code

All paths below are under portal/ unless stated otherwise.

| Component | Start here |
| --- | --- |
| Browser and wallet flow | app/ui.js, app/core.js, app/wallets.js |
| Native protocol | native/protocol.mjs and the root-level v2, v3, v4 and keys directories |
| Ethereum | native/ethereum.mjs constructs the runtime. Nice.sol describes equivalent semantics. Compiling the Solidity file is not a deployment-bytecode verification procedure. |
| Bitcoin and Solana | app/bitcoin.js, app/network.js, vault/solana.js |
| ICP evidence and claims | ic-anchor/src, app/ic.js, claims/board.rs, release/registry.rs |
| Sponsored publication | sponsor, autonomous/src, community/guard.rs and community/build.mjs |
| Infrastructure | treasury/src, sol-relay, evm-relay, deployer |
| Verification and integration | vault, independent, sdk |
| Previous website release and branded HTML checksum | [Nice v0.5.7](portal/app/design/release-0.5.7.txt) |

The optional proof prototype is not used by this website release. The checksum covers the branded HTML. The artwork-free review build produces different bytes.

## Local review

Use Node 24 and npm. From the root of this checkout run

    cd portal
    npm install
    npm test
    npm run build

The test command selects offline interoperability and mocked wallet tests. The web build generates app/dist and vault/Nice-Verifier.html. Optional build entry points from portal are

    node sdk/build.mjs
    node independent/build.mjs
    node app/design/build.mjs

The design build depends on the web build. It substitutes blank graphics for omitted artwork. The default build uses the base layout. Subdirectory guides for the SDK and holder kit describe their generated distributions.

The offline tests use keys/root.wasm from the repository root. Its source and Cargo lockfile are alongside it. To build a replacement with Rust and the wasm32-unknown-unknown target installed, run cargo build --locked --release --target wasm32-unknown-unknown inside keys, then copy target/wasm32-unknown-unknown/release/qr_root.wasm to root.wasm there.

## Release scope

This is a review snapshot under the original MIT license. Dependencies retain their own licenses. The project artwork, private configuration, one-time deployment funding scripts, operator credentials, deployment history and live test material are excluded. Public network addresses, controller pins and canister mappings are included so readers can inspect trust assumptions. Some modules and older protocol variants are retained for compatibility and source review. Presence here does not establish live support.

This is not a turnkey mainnet deployment. Scripts outside the offline tests may require additional artifacts, operator configuration or network access. The full builds and deployed binary equivalence have not been verified for this export. No independent security audit is claimed. Do not use production credentials when reviewing the source.
