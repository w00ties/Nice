# Nice website proof · release 01

The footer opens a separate ICP origin. Save its address and the 128-character release fingerprint from a trusted publication outside the website. Anyone can submit a digest to the evidence log. A receipt alone does not authenticate a publisher.

## Check without trusting the footer

From portal/proof with the portal dependencies installed, run:

    node test.mjs
    node verify.mjs nice-release-1.json EXPECTED_ROOT

Use the JSON downloaded with Save proof and replace EXPECTED_ROOT with the independently pinned fingerprint. Add a fourth argument pointing at the site assets directory to compare index.html and .ic-assets.json5 as well. To independently compute the full asset state, run the matching DFINITY state-hash build on that directory and compare its result with manifest.state. See https://docs.internetcomputer.org/guides/frontends/static-site/verifying-contents/ for tool versions and coverage.

The fingerprint is SHA3-512 of the UTF-8 JSON array defined in check.mjs. It commits to the first release number, null predecessor, website and evidence-log principals, expected website controller, checker principal, website Wasm hash, asset state, HTML SHA-256 and header configuration SHA-256. The first receipt proves inclusion at the archived certificate time. The checker requires a fresh witness as well. It checks certified website code and controller information before and after the consensus-backed state_hash read. It never needs a wallet or a user backup.

The checker compares a point in time. It cannot prove uninterrupted history, the absence of malicious code, correct original initialization, backend integrity, or the bytes in a preexisting tab. The first module pin is observed on ICP. Compare it independently to the intended static site Wasm before accepting the release. The asset state excludes dynamic environment cookies. A different release, even a legitimate one, will differ. The checker and log remain upgradeable. Save the receipt and a trusted copy of the verifier. This is a first release receipt, not an enforced single-writer release chain or a reviewer approval.

## Operator notes

Use the private deployment checkout for the website artwork and staged baseline. The public review export omits artwork and cannot reproduce the full branded site by itself. The release script stages a separate website directory and adds only a footer link. It does not change the wallet script. Use Bash in Ubuntu with the ICP CLI, Windows Node runtime and matching state-hash CLI available. The publish command can offer to install state-hash via Cargo.

    bash launch.sh --check
    bash launch.sh publish
    bash launch.sh verify

Review each prompt. CREATE funds a separate site with 2T cycles plus fee. RECORD writes one permanent release fingerprint to the existing ICP evidence log. CHECKER syncs the checker. PUBLISH updates the website. No controller changes. If an operation was interrupted, preserve the working directory. Reconcile any uncertain creation or log submission instead of deleting marker files. Verify again after sync if gateways lag.

Publish the release JSON, root, checker URL, checker state hash, module hashes, corresponding source revision and exact artifact hashes through a separate trusted channel. The website and checker cannot vouch for their own origin. Keep this checker funded separately. Use a new release for later changes. Do not run the old design sync over a linked release.
