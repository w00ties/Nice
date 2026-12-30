# Integration security review

Scope covers the SDK, public batch and wallet boundaries, and selected sponsor controls. This is an internal code review with offline tests. It is not an independent audit or approval for unattended custody.

## Highest priority before public use

- The embedding origin can read credentials and change requests. A worker isolates draft state but the caller supplies passwords. Keep registration on a trusted origin. Partners can use only public roots. The preview uses textContent and blocks network connections.
- Anonymous intake on the existing sponsor can consume funded batches. The pending upgrade throttles global input and per-session requests but a fresh session creates a fresh identity. A single entry can start a paid batch. Keep native balances small, monitor usage and add an aggregate spend ceiling before scaling.
- The worker does not stop for community reports. A third party may pay twice. Check native history first. Reported IDs are untrusted until independently checked. Bounded slots may fill. Preserve and distribute paths and receipts separately.
- Automatic publication depends on canister controllers, balances and network data. Two providers can share upstreams. Checkpoints need independent provenance. Never infer ownership solely from a root or successful wallet transaction. Unverified network history is inadequate for migration decisions.

## SDK controls and limitations

- One send attempt per reviewed object. Recreating the object or reloading the page resets that guard. Use durable per-chain transaction journals and reconcile before retrying.
- The SDK checks the unsigned Bitcoin transaction in the returned PSBT before broadcast and rejects unsupported layouts. This assumes a trusted extension and signer. The existing website uses its own wallet adapter and has not inherited this additional SDK check.
- Chain plans and receipt references have constrained formats. Updated sponsor module hashes require a new reviewed build. An independent group can publish and verify without Nice's queue.
- Compare SHA256SUMS with an authenticated copy acquired separately. A manifest delivered alongside a modified bundle can also be changed. Do not publish signing secrets, passwords, raw backup files or all participant paths together.
- Tests cover local path compatibility, malformed input, wallet preflight failure, reuse, encrypted browser registration and altered unsigned PSBT bytes. Live broadcasts and full independent mainnet archive validation remain outside these tests.
