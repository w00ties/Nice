# Nice offline recovery kit

## Save before you need it

Keep this entire extracted folder, your encrypted Nice backup, your public registration and a complete Nice-archive-1 evidence archive for each publication. For a sponsored registration save the archive after confirmation, including the batch path. Keep the password separately. A commitment hash alone cannot recover a credential. Keep independent copies on different media.

Authenticate the kit before entering secrets. Disconnect and open the HTML files directly in a trusted modern desktop browser with extensions disabled. No installation or server is required. Keep the holder device private. Signing can take several minutes. Closing the page clears the session, but downloaded files remain.

1. The verifier opens Nice-Holder.html, chooses Create a challenge, loads the archive and enters the original wallet network and address. Save the challenge and send a copy privately. No password is needed for this step.
2. The holder opens Nice-Holder.html, chooses Answer a private challenge, loads that challenge and the encrypted backup, and enters the backup password. Confirm the intended address and registration. Send only the response privately. It discloses an opening and a wallet signature.
3. The verifier opens Nice-Verifier.html with the archive, independent checkpoint, original challenge and reply. Verify the result and retire the challenge. Use a fresh challenge each time.
4. Only if the network requests it during migration, prepare a public claim in Nice-Holder.html. Use the network's actual exclusive UTC cutoff and an authenticated checkpoint. Check the resulting file with Nice-Verifier.html before deciding whether to share it. Nothing is broadcast. A proof does not transfer funds, prove control of a replacement address or guarantee acceptance by a network.

The wallet network and the publication chain may differ. For BTC and ETH preserve an independently authenticated finalized block hash. For SOL and ICP preserve an independently authenticated Nice snapshot checkpoint and its provenance. A checkpoint copied out of the same archive is insufficient. Solana finality and timing must be established separately. Obtain missing transaction history and inclusion evidence before services disappear. See EVIDENCE.md for details.

The HTML files contain embedded JavaScript. The holder source is bundled without minification. The command line verifier below is optional.

Keep this kit and the archive for each confirmed publication on separate media. No Nice account, sponsor, controller identity, wallet extension or RPC service is needed. This is an offline build of the same verification logic used by Nice. It is not a separately audited implementation.

## Without a terminal

Open Nice-Verifier.html in a trusted offline browser. Load a Nice-archive-1 JSON file from Build evidence archive or a confirmed sponsored archive. Preserve the registration, original evidence, batch path and independent checkpoints too. A private backup is for the holder only. Never supply passwords, backup files or seed phrases to a reviewer.

## Command line

Run the bundled nice.cjs with Node.js 22 or newer. No npm install is needed. Replace filenames, addresses and uppercase placeholders below. Keep JSON in its original field order. Each file is limited to 4 MiB. Disconnect from the network if desired. No step broadcasts transactions or sends files.

    node nice.cjs verify archive.json
    node nice.cjs verify archive.json --root REGISTRATION_ROOT --checkpoint TRUSTED_HASH --json
    node nice.cjs verify archive.json --claim claim.json --checkpoint TRUSTED_HASH --before 2026-01-01T00:00:00Z
    node nice.cjs path REGISTRATION_ROOT path.json BATCH_ROOT

The date is an example only. Use the exact independently agreed exclusive UTC cutoff. A batch path alone checks membership in a supplied root. A plain archive check does not prove that anyone currently controls the registered key.

Exit 1 means the check failed or inputs could not be read. Exit 2 means internal checks passed but the checkpoint is missing or the requested Solana time test remains unresolved. Exit 0 means the requested local checks passed. It never grants ownership, decides a conflict or establishes chain finality. Check the report fields, especially proof, expectedRoot and cutoff. A printed checkpoint is derived from the archive, so never take it as independent evidence.

## Independent history

- Bitcoin and Ethereum require independently authenticated block hashes. Ethereum uses a 0x prefix. Check finality and the network deadline separately.
- Solana needs an independently verified finalized execution record with a trusted date. The reference is SHA3-512 of UTF-8 JSON.stringify(["Nice/SOL/finalized/1",block,id,signer,root]).
- ICP uses SHA3-512 of UTF-8 JSON.stringify(["Nice/ICP/checkpoint/1",canisterId,id,root]). Check the provenance of the preserved receipt. Certificate time is not the original signing time.
- These reference formulas use the published root, which is the batch root for a sponsored publication. The --root flag always takes the individual registration root.

## Present control

    node nice.cjs challenge archive.json ETH WALLET_ADDRESS challenge.json
    node nice.cjs verify archive.json --challenge challenge.json --response response.json --checkpoint TRUSTED_HASH

Select BTC, ETH, SOL or ICP according to the registered wallet, regardless of the chain carrying the publication. Keep the original challenge, send a copy privately to the holder and have them use Nice-Holder.html. Verify against your original and retire it once. Generating a challenge does not establish that the address is registered. The holder's response reveals the selected opening. Protect these files. Request a public claim only when the relevant network explicitly asks for one.

## Integrity

Authenticate the ZIP digest through an independent channel before relying on the kit. SHA256SUMS covers the extracted files. In Ubuntu run sha256sum -c SHA256SUMS in this directory. A manifest from the same untrusted source cannot prove authenticity. The HTML and CLI share implementation assumptions. Keep a known-good copy and review the code before use.

In the Nice source checkout, the developer commands from portal/independent are node build.mjs and node test.mjs. They require the project's installed dependencies. Tests use synthetic chain data and temporary keys. No deployment is needed.
