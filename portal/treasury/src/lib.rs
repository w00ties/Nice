use candid::{CandidType, Deserialize, Principal};
use ic_cdk::{api, call::Call};
use serde::Serialize;
use sha2::{Digest, Sha224};
use std::{cell::RefCell, time::Duration};

const TARGETS: [&str; 5] = [
    "hy6rz-3qaaa-aaaae-qkxeq-cai",
    "grtpc-iyaaa-aaaaa-qh5aq-cai",
    "o6mwd-taaaa-aaaah-qvhmq-cai",
    "lnub2-xiaaa-aaaai-ra6ta-cai",
    "vxdhn-3qaaa-aaaac-qhtxq-cai",
];
const LEDGER: &str = "ryjl3-tyaaa-aaaaa-aaaba-cai";
const CMC: &str = "rkp4c-7iaaa-aaaaa-aaaca-cai";
const T: u128 = 1_000_000_000_000;
const DAY: u64 = 86400;
const FEE: u64 = 10000;
const MIN: u64 = 1_000_000;
const MAX: u64 = 100_000_000;
fn id(s: &str) -> Principal {
    Principal::from_text(s).unwrap()
}
fn now() -> u64 {
    api::time() / 1_000_000_000
}
fn owner() {
    assert!(
        api::is_controller(&api::msg_caller()),
        "controller required"
    )
}
fn account(p: Principal, sub: [u8; 32]) -> Vec<u8> {
    let mut h = Sha224::new();
    h.update(b"\x0Aaccount-id");
    h.update(p.as_slice());
    h.update(sub);
    let d = h.finalize();
    let mut out = crc32fast::hash(&d).to_be_bytes().to_vec();
    out.extend_from_slice(&d);
    out
}
fn cmc_account() -> Vec<u8> {
    let me = api::canister_self();
    let b = me.as_slice();
    let mut sub = [0; 32];
    sub[0] = b.len() as u8;
    sub[1..1 + b.len()].copy_from_slice(b);
    account(id(CMC), sub)
}
#[derive(CandidType, Deserialize, Default, Serialize, Clone)]
struct Target {
    balance: Option<u128>,
    threshold: u128,
    last: u64,
    paid: u128,
    note: String,
}
#[derive(CandidType, Deserialize, Serialize, Clone)]
struct Intent {
    at: u64,
    e8s: u64,
    block: Option<u64>,
}
#[derive(CandidType, Deserialize, Default, Serialize, Clone)]
struct State {
    active: bool,
    busy: bool,
    last: u64,
    ledger: Option<u64>,
    pending: Option<Intent>,
    minted: u128,
    spent: u128,
    conversion: String,
    last_block: Option<u64>,
    targets: [Target; 5],
    events: Vec<String>,
}
thread_local! {static S:RefCell<State>=RefCell::new(State::default());}
fn state<R>(f: impl FnOnce(&mut State) -> R) -> R {
    S.with(|s| f(&mut s.borrow_mut()))
}
fn event(msg: String) {
    state(|s| {
        if s.events.len() >= 40 {
            s.events.remove(0);
        }
        s.events.push(format!("{} {}", now(), msg));
    })
}
#[derive(CandidType)]
struct TargetId {
    canister_id: Principal,
}
#[derive(CandidType, Deserialize)]
struct Settings {
    freezing_threshold: u128,
}
#[derive(CandidType, Deserialize)]
struct Status {
    cycles: u128,
    idle_cycles_burned_per_day: u128,
    settings: Settings,
}
#[derive(CandidType)]
struct Account {
    owner: Principal,
    subaccount: Option<Vec<u8>>,
}
#[derive(CandidType, Deserialize)]
struct Tokens {
    e8s: u64,
}
#[derive(CandidType)]
struct Time {
    timestamp_nanos: u64,
}
#[derive(CandidType)]
struct Transfer {
    memo: u64,
    amount: Tokens,
    fee: Tokens,
    from_subaccount: Option<Vec<u8>>,
    to: Vec<u8>,
    created_at_time: Option<Time>,
}
#[derive(CandidType, Deserialize)]
enum LedgerError {
    BadFee { expected_fee: Tokens },
    InsufficientFunds { balance: Tokens },
    TxTooOld { allowed_window_nanos: u64 },
    TxCreatedInFuture,
    TxDuplicate { duplicate_of: u64 },
}
#[derive(CandidType)]
struct Notify {
    block_index: u64,
    canister_id: Principal,
}
#[derive(CandidType, Deserialize)]
enum MintError {
    Refunded {
        reason: String,
        block_index: Option<u64>,
    },
    Processing,
    TransactionTooOld(u64),
    InvalidTransaction(String),
    Other {
        error_code: u64,
        error_message: String,
    },
}
fn active() -> bool {
    state(|s| s.active)
}
fn stop(msg: &str) {
    state(|s| {
        s.active = false;
        s.conversion = msg.into()
    });
    event(msg.into())
}
async fn convert() -> Result<&'static str, &'static str> {
    let pending = state(|s| s.pending.clone());
    let mut op = if let Some(p) = pending {
        p
    } else {
        let account = Account {
            owner: api::canister_self(),
            subaccount: None,
        };
        let bal: u128 = Call::bounded_wait(id(LEDGER), "icrc1_balance_of")
            .with_arg(account)
            .await
            .map_err(|_| "ledger unavailable")?
            .candid()
            .map_err(|_| "ledger balance invalid")?;
        let available = u64::try_from(bal).map_err(|_| "balance too large")?;
        state(|s| s.ledger = Some(available));
        if available < MIN + FEE {
            return Ok("collecting");
        }
        if !active() {
            return Ok("paused");
        }
        let p = Intent {
            at: api::time(),
            e8s: (available - FEE).min(MAX),
            block: None,
        };
        state(|s| s.pending = Some(p.clone()));
        p
    };
    let block = if let Some(b) = op.block {
        b
    } else {
        if api::time().saturating_sub(op.at) >= 20 * 3600 * 1_000_000_000 {
            stop("check ledger history before reconciliation");
            return Err("transfer uncertain");
        }
        let args = Transfer {
            memo: 0x50555054,
            amount: Tokens { e8s: op.e8s },
            fee: Tokens { e8s: FEE },
            from_subaccount: None,
            to: cmc_account(),
            created_at_time: Some(Time {
                timestamp_nanos: op.at,
            }),
        };
        let r: Result<u64, LedgerError> = Call::unbounded_wait(id(LEDGER), "transfer")
            .with_arg(args)
            .await
            .map_err(|_| "transfer pending")?
            .candid()
            .map_err(|_| "check transfer response")?;
        let b = match r {
            Ok(b) | Err(LedgerError::TxDuplicate { duplicate_of: b }) => b,
            Err(LedgerError::TxCreatedInFuture) => return Err("retry original timestamp"),
            Err(_) => {
                stop("ledger rejected, reconcile");
                return Err("ledger rejected");
            }
        };
        op.block = Some(b);
        state(|s| {
            s.pending = Some(op.clone());
            s.ledger = None
        });
        event(format!("CMC payment {} e8s block {}", op.e8s, b));
        b
    };
    // Complete notification even if paused while the ledger processed payment.
    let arg = Notify {
        block_index: block,
        canister_id: api::canister_self(),
    };
    let r: Result<u128, MintError> = Call::unbounded_wait(id(CMC), "notify_top_up")
        .with_arg(arg)
        .await
        .map_err(|_| "notification pending")?
        .candid()
        .map_err(|_| "check CMC response")?;
    match r {
        Ok(amount) => {
            state(|s| {
                s.pending = None;
                s.last_block = Some(block);
                s.minted += amount;
            });
            event(format!("minted {} cycles block {}", amount, block));
            Ok("credited")
        }
        Err(MintError::Processing | MintError::Other { .. }) => Err("retry notification"),
        Err(MintError::Refunded { block_index, .. }) => {
            state(|s| s.pending = None);
            stop(&format!("CMC refund, review {:?}", block_index));
            Err("refunded")
        }
        Err(_) => {
            stop("CMC rejected, reconcile");
            Err("CMC rejected")
        }
    }
}
async fn inspect(i: usize) {
    let arg = TargetId {
        canister_id: id(TARGETS[i]),
    };
    let r = Call::bounded_wait(Principal::management_canister(), "canister_status")
        .with_arg(arg)
        .await
        .ok()
        .and_then(|v| v.candid::<Status>().ok());
    state(|s| {
        let t = &mut s.targets[i];
        if let Some(v) = r {
            t.balance = Some(v.cycles);
            let days = (v.settings.freezing_threshold.div_ceil(DAY as u128)).saturating_add(30);
            t.threshold = (T / 2).max(v.idle_cycles_burned_per_day.saturating_mul(days));
            t.note = if v.cycles < t.threshold { "low" } else { "ok" }.into();
        } else {
            t.balance = None;
            t.note = "status unavailable".into()
        }
    });
}
fn eligible(i: usize) -> Option<u128> {
    state(|s| {
        let t = &mut s.targets[i];
        let b = t.balance?;
        if b >= t.threshold {
            return None;
        }
        if t.last != 0 && now() < t.last + DAY {
            t.note = "daily cap".into();
            return None;
        }
        let amount = T.min(t.threshold.saturating_add(T / 2).saturating_sub(b));
        if api::canister_cycle_balance() < T + amount + 10_000_000_000 {
            t.note = "treasury reserve".into();
            return None;
        }
        Some(amount)
    })
}
async fn distribute() {
    for i in 0..5 {
        if !active() {
            return;
        }
        let Some(amount) = eligible(i) else { continue };
        let arg = TargetId {
            canister_id: id(TARGETS[i]),
        };
        state(|s| {
            s.targets[i].last = now();
            s.targets[i].note = "deposit pending".into()
        });
        let r = Call::unbounded_wait(Principal::management_canister(), "deposit_cycles")
            .with_arg(arg)
            .with_cycles(amount)
            .await;
        if r.is_ok() {
            state(|s| {
                let t = &mut s.targets[i];
                t.note = "funded".into();
                t.paid += amount;
                t.balance = t.balance.map(|v| v + amount);
                s.spent += amount
            });
            event(format!("deposited {} cycles {}", amount, TARGETS[i]));
        } else {
            state(|s| s.targets[i].note = "deposit failed".into());
            event(format!("deposit failed {}", TARGETS[i]));
        }
    }
}
struct Lock;
impl Drop for Lock {
    fn drop(&mut self) {
        state(|s| s.busy = false)
    }
}
async fn run() {
    if state(|s| std::mem::replace(&mut s.busy, true)) {
        return;
    }
    let _lock = Lock;
    if active() {
        let info = convert().await.unwrap_or_else(|e| e);
        state(|s| s.conversion = info.into());
    }
    for i in 0..5 {
        inspect(i).await
    }
    if active() {
        distribute().await
    }
    state(|s| s.last = now());
}
fn timers() {
    ic_cdk_timers::set_timer_interval(Duration::from_secs(900), || {
        if state(|s| {
            s.active && !s.busy && now() >= s.last + if s.pending.is_some() { 900 } else { 21600 }
        }) {
            ic_cdk::futures::spawn(run())
        }
    });
}
#[ic_cdk::init]
fn init() {
    timers()
}
#[ic_cdk::pre_upgrade]
fn pre() {
    state(|s| {
        assert!(!s.active && !s.busy);
        ic_cdk::storage::stable_save((&*s,)).unwrap()
    })
}
#[ic_cdk::post_upgrade]
fn post() {
    let (s,): (State,) = ic_cdk::storage::stable_restore().unwrap();
    state(|v| *v = s);
    timers()
}
#[ic_cdk::update]
fn pause() {
    owner();
    state(|s| s.active = false)
}
#[ic_cdk::update]
async fn scan() {
    owner();
    assert!(!active() && !state(|s| s.busy));
    run().await
}
#[ic_cdk::update]
fn start(confirm: String) {
    owner();
    assert_eq!(confirm, "ENABLE NICE TREASURY");
    state(|s| {
        assert!(
            !s.active
                && !s.busy
                && s.last != 0
                && now() < s.last + 3600
                && s.targets.iter().all(|t| t.balance.is_some())
        );
        s.active = true;
        s.last = 0
    })
}
#[ic_cdk::query]
fn status() -> String {
    let me = api::canister_self();
    state(|s| {
        serde_json::json!({"version":1,"id":me.to_text(),"account":hex::encode(account(me,[0;32])),"cycles":api::canister_cycle_balance().to_string(),"ids":TARGETS,"state":s}).to_string()
    })
}
