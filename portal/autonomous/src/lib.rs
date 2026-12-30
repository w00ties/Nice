use candid::{CandidType, Deserialize, Principal};
use ic_cdk::{api, call::Call};
use std::{cell::RefCell, time::Duration};
mod net;
mod tx;
use tx::*;
const SPONSOR: &str = "f3sms-niaaa-aaaad-qmseq-cai";
const ANCHOR: &str = "grtpc-iyaaa-aaaaa-qh5aq-cai";
const CHAINS: [&str; 4] = ["ICP", "SOL", "ETH", "BTC"];
type R<T> = Result<T, &'static str>;
fn ensure(ok: bool) -> R<()> {
    if ok {
        Ok(())
    } else {
        Err("consistency check failed")
    }
}
#[derive(CandidType, Deserialize, Default, Clone, Debug)]
struct Job {
    done: u32,
    id: String,
    sent: u64,
    attempts: u32,
    next: u64,
    reason: String,
}
#[derive(CandidType, Deserialize, Default, Clone, Debug)]
struct State {
    active: bool,
    busy: bool,
    jobs: [Job; 4],
    last: u64,
    reason: String,
}
thread_local! {static STATE:RefCell<State>=RefCell::new(State::default());}
fn state<T>(f: impl FnOnce(&mut State) -> T) -> T {
    STATE.with(|s| f(&mut s.borrow_mut()))
}
fn now() -> u64 {
    api::time() / 1_000_000_000
}
fn guard(cost: u128) -> R<()> {
    if !state(|s| s.active) {
        return Err("paused");
    }
    if api::canister_cycle_balance() < 300_000_000_000 + cost {
        return Err("cycle reserve");
    }
    Ok(())
}
fn owner() {
    assert!(api::is_controller(&api::msg_caller()))
}
fn install() {
    ic_cdk_timers::set_timer_interval(Duration::from_secs(180), || {
        if state(|s| s.active && !s.busy && s.last <= now()) {
            ic_cdk::futures::spawn(run())
        }
    });
}
#[ic_cdk::init]
fn init() {
    install()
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
    install()
}
#[ic_cdk::query]
fn status() -> String {
    state(|s| format!("ICP SOL ETH BTC; {s:?}"))
}
#[ic_cdk::update]
fn pause() {
    owner();
    state(|s| s.active = false)
}
#[ic_cdk::update]
fn start(confirmation: String) {
    owner();
    assert_eq!(confirmation, format!("RUN MAINNET {SPONSOR}"));
    state(|s| {
        assert!(!s.busy && !s.active);
        s.active = true;
        s.last = 0
    });
}
#[ic_cdk::update]
fn retry(chain: String) {
    owner();
    let i = CHAINS.iter().position(|v| v == &chain).unwrap();
    state(|s| {
        assert!(!s.busy && !s.active);
        let j = &mut s.jobs[i];
        j.next = 0;
        j.attempts = 0;
    });
}
async fn sponsor(m: &str, arg: &str) -> R<String> {
    guard(0)?;
    let call = Call::unbounded_wait(Principal::from_text(SPONSOR).unwrap(), m);
    let call = if m == "status" {
        call
    } else {
        call.with_arg(arg)
    };
    call.await
        .map_err(|_| "sponsor rejected")?
        .candid()
        .map_err(|_| "sponsor reply")
}
async fn key(c: &str) -> R<Vec<u8>> {
    let pk = pubkey(&sponsor("key", c).await?)?;
    match c {
        "BTC" => ensure(
            pk.len() == 33 && hex::encode(tag(&pk)) == "4f26be9cac7e9261f581890488cd2987a7a05b88",
        )?,
        "SOL" => ensure(bs58::encode(&pk).into_string() == SOL)?,
        "ETH" => ensure(addr(&pk)?.eq_ignore_ascii_case(ETH))?,
        _ => return Err("unknown chain"),
    }
    Ok(pk)
}
async fn step(i: usize, n: u32) -> R<bool> {
    let c = CHAINS[i];
    let label = format!("{n}|{c}");
    if !sponsor("receipt", &label).await?.is_empty() {
        return Ok(true);
    }
    let batch = sponsor("batch", &n.to_string()).await?;
    let root = batch.split_once('|').ok_or("bad batch")?.0;
    let raw = hexbytes(root, 64)?;
    let j = state(|s| s.jobs[i].clone());
    let id = if c == "ICP" {
        if j.id.is_empty() {
            guard(0)?;
            let bytes: Vec<u8> =
                Call::unbounded_wait(Principal::from_text(ANCHOR).unwrap(), "publish")
                    .with_arg(raw)
                    .await
                    .map_err(|_| "ICP publish")?
                    .candid()
                    .map_err(|_| "ICP receipt")?;
            ensure(bytes.len() == 12)?;
            let id = hex::encode(bytes);
            state(|s| s.jobs[i].id = id.clone());
            id
        } else {
            j.id
        }
    } else {
        let mut ticket = sponsor("signed", &label).await?;
        if ticket == "0::" {
            let args = net::prepare(c).await?;
            let _pk = key(c).await?;
            sponsor("sign", &format!("{label}|{args}")).await?;
            ticket = sponsor("signed", &label).await?;
        }
        if !ticket.starts_with("2:") {
            return Err("inspect signing ticket");
        }
        let pk = key(c).await?;
        let t = assemble(&label, root, &pk, &ticket)?;
        let prior = j.id == t.id;
        if prior && net::confirmed(c, &t.id, root).await.unwrap_or(false) {
            t.id
        } else {
            if prior && now() < j.sent + 900 {
                return Ok(false);
            }
            if prior && c == "SOL" {
                return Err("inspect SOL expiry or finality");
            }
            state(|s| {
                let job = &mut s.jobs[i];
                job.id = t.id.clone();
                job.sent = now()
            });
            net::broadcast(c, &t).await?;
            return Ok(false);
        }
    };
    let entry =
        serde_json::json!({"format":"Nice-anchor-reference-1","chain":c,"root":root,"id":id});
    ensure(sponsor("store", &format!("{label}|{entry}")).await? == "saved")?;
    Ok(true)
}
fn update(j: &mut Job, r: R<bool>, time: u64) {
    if matches!(r, Ok(true)) {
        *j = Job {
            done: j.done + 1,
            ..Default::default()
        };
        return;
    }
    j.attempts = j.attempts.saturating_add(1);
    j.reason = r.err().unwrap_or("awaiting confirmation").into();
    j.next = time
        + match j.attempts {
            1..=4 => 180,
            5..=10 => 600,
            11..=18 => 3600,
            _ => 21600,
        };
}
async fn cycle() -> R<u64> {
    let raw = sponsor("status", "").await?;
    let a = raw.split('|').collect::<Vec<_>>();
    ensure(a.len() == 4 && a[3] == "1")?;
    let max: u32 = a[0].parse().map_err(|_| "status")?;
    ensure(max <= 512)?;
    for i in 0..4 {
        let j = state(|s| s.jobs[i].clone());
        if j.done >= max || j.next > now() {
            continue;
        }
        let r = step(i, j.done + 1).await;
        state(|s| update(&mut s.jobs[i], r, now()));
    }
    Ok(if state(|s| s.jobs.iter().all(|j| j.done >= max)) {
        900
    } else {
        180
    })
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
    let r = cycle().await;
    state(|s| {
        s.reason = r.err().unwrap_or("").into();
        s.last = now() + r.unwrap_or(900)
    });
}
ic_cdk::export_candid!();
