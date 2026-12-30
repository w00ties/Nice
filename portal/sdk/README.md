# Nice developer preview 0.1

Serve this folder from a dedicated HTTPS origin with .mjs served as JavaScript. Keep browser.mjs and worker.mjs together. The included page builds unsigned previews and paths locally. It disables network requests. Integrate wallet operations only in your own reviewed application. No npm install or Nice website is required. Node 22+ can import nice.mjs.

## A project paying for its users

1. Collect public roots from opted-in holders. Verify any purchase eligibility separately. A purchase alone cannot authorize a recovery declaration.
2. Freeze the ordered list. Build once and persist the exact result before publishing. Each record in records corresponds to the same input position.
3. Fund a dedicated publisher wallet yourself. Review the transaction, pay the native network fee and save its ID. Never retry an uncertain send until you check wallet history.
4. Send each participant their own record, chain, transaction ID and applicable payer. Each checks their own inclusion and archives the evidence. Keep independent historical checkpoints.

```js
import * as nice from './nice.mjs'
import {wallet} from './browser.mjs'

const group = nice.batch(publicRoots)
const payer = await wallet('ETH')
const review = await payer.review(group.root)
console.log(review.request) // Show destination, data, value and publisher to the operator.
// Only in a separate, deliberate approval handler
// const id = await review.send()
```

Use wallet('SOL', index) with solWallets or wallet('BTC') with UniSat. For Bitcoin call review(root, {txid,index,fee}) with one ordinary confirmed bc1q output and a total fee in sats. Inspect review.funding for fee, change and PSBT. No collectible detection. SOL needs a mainnet wallet. The SDK contacts public RPC endpoints. Provider blocks and expired blockhashes can interrupt publication.

request(chain, root, payer) returns unsigned mainnet parameters for your own integration. ETH targets chain 1. SOL uses the memo program. BTC returns the marker script. ICP returns the pinned Nice log call. publishICP(root) immediately writes to the log at operator cycle expense. No other chains are supported.

## Independent evidence

```js
const leaf = nice.publicRoot(myPublicRecord)
nice.inclusion(leaf, myPath) // Returns the batch root or throws.
const receipt = {chain:'ETH', id:transactionHash, payer:publisherAddress}
const archive = await nice.archive(myPublicRecord, receipt, myPath)
const report = await nice.verifyArchive(archive, trustedCheckpoint, cutoffUnixSeconds)
```

Omit myPath for direct publication. BTC and ICP receipts omit payer. SOL needs its base58 signer and transaction signature. ETH requires the publisher and lowercase transaction hash. Save the archive promptly. verifyArchive also works offline with no checkpoint, but this checks internal consistency only. Independently establish historical finality and time, especially for Solana. Nice evidence concerns historical control. It grants no spending rights or guaranteed migration acceptance.

## Registration on a trusted origin

Prefer letting users create their own public records separately. When integrating registration, run this code only on a trusted page without third-party scripts. Never collect a user's private backup or password.

```js
import {registration, wallet} from './browser.mjs'
import {recordOf, publicRoot} from './nice.mjs'
const account = await wallet('ETH')
const draft = await registration([{chain:'ETH',wallet:account.address}])
// Display the complete declaration and obtain consent before signing.
const signature = await account.sign(draft.messages[0])
const backup = await draft.seal([signature], localPassword)
const record = recordOf(backup)
const root = publicRoot(record)
```

Save the encrypted backup and password separately before any publication. The user needs both for recovery. Each draft has its own worker. Use cancel() on abandonment. seal is single use even on failure. Up to eight addresses can sign in order. BTC uses BIP-322 simple, ETH personal_sign, SOL base64. ICP needs a compatible external authorization for the exact message. Use the full Nice client for NNS or OISY instructions.

## Optional Nice sponsor

enqueue(root) submits one public leaf and may trigger paid automatic publication. Get consent first. status(root) checks the queue and inclusion. sealed(number) reads the public group. The official and suggested receipt strings are unverified leads. After the community upgrade, report(number, expectedRoot, receipt) checks network evidence and submits a reference for that existing group. Check sharingAvailable before paying. Another payer or the worker could already be publishing. No reimbursement or exclusive reservation. Independent batches require none of these calls.

The SDK does not collect token taxes, swap assets, enforce eligibility or run a background treasury. Keep those policies in the integrating project. Never put a sponsor secret in browser code.
