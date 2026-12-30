// Separate sponsored queue. Reuses Nice/1 Merkle domains, not the direct coordinator's state.
include!("../native/ic.rs");
include!("wire.rs");
use sha2::Sha256;
use sha3::Keccak256;
#[link(wasm_import_module = "ic0")]
extern "C" {
    fn time() -> u64;
    fn global_timer_set(t: u64) -> u64;
    fn call_new(p: u32, n: u32, m: u32, len: u32, ok: u32, a: u32, fail: u32, b: u32);
    fn call_data_append(p: u32, n: u32);
    fn call_cycles_add128(hi: u64, lo: u64);
    fn call_perform() -> u32;
    fn canister_cycle_balance128(dst: u32);
}
const PERIOD: u64 = 86_400_000_000_000;
fn pos(n: u32) -> u64 {
    assert!((1..=512).contains(&n));
    (5 + (n - 1) as u64 * 4) * PAGE
}
fn put(at: u64, n: u32) {
    write(at, &n.to_le_bytes())
}
fn save(at: u64, s: &str) {
    put(at, s.len() as u32);
    write(at + 4, s.as_bytes())
}
fn get(at: u64) -> String {
    string(at + 4, num(at) as usize)
}
fn enabled() {
    assert_eq!(num(16), 1)
}
fn budget() {
    let mut b = 0u128;
    unsafe { canister_cycle_balance128(&mut b as *mut _ as _) }
    assert!(b >= 300_000_000_000)
}
fn deadline() -> u64 {
    u64::from_le_bytes(read(8, 8).try_into().unwrap())
}
fn decode(s: &str, n: usize) -> Vec<u8> {
    assert!(s.len() == 2 * n && s.is_ascii());
    (0..n)
        .map(|i| u8::from_str_radix(&s[i * 2..i * 2 + 2], 16).unwrap())
        .collect()
}
fn caller() -> (String, bool) {
    unsafe {
        let n = msg_caller_size();
        assert!((2..=29).contains(&n));
        let mut b = [0u8; 29];
        msg_caller_copy(b.as_mut_ptr() as _, 0, n);
        (
            hex(&b[..n as usize]),
            is_controller(b.as_ptr() as _, n) == 1,
        )
    }
}
fn controller() {
    assert!(caller().1)
}
fn worker() {
    let (p, admin) = caller();
    assert!(admin || p == get(32))
}
fn arm(t: u64) {
    write(8, &t.to_le_bytes());
    unsafe {
        global_timer_set(t);
    }
}
#[export_name = "canister_init"]
fn init() {
    assert_eq!(arg(), "Nice/Sponsor/1");
    unsafe { assert_eq!(stable64_grow(5), 0) }
    write(300, b"NSP1")
}
#[export_name = "canister_post_upgrade"]
fn upgrade() {
    assert_eq!(string(300, 4), "NSP1");
    arm(deadline())
}
#[export_name = "canister_update configure"]
fn configure() {
    controller();
    let a = arg();
    if a == "pause" {
        put(16, 0);
        return reply("paused");
    }
    if let Some(id) = a.strip_prefix("enroll|") {
        assert_eq!(num(16), 0);
        assert_eq!(decode(id, 29)[28], 2);
        save(32, id);
        return reply("enrolled");
    }
    let v: Vec<_> = a.split('|').collect();
    assert_eq!(v.len(), 3);
    let who = decode(v[0], 29);
    assert_eq!(who[28], 2);
    let btc = decode(v[1], 20);
    let sol = decode(v[2], 32);
    assert_eq!(get(32), v[0]);
    if num(20) > 0 {
        assert_eq!(read(128, 20), btc);
        assert_eq!(read(160, 32), sol)
    }
    put(20, 1);
    write(128, &btc);
    write(160, &sol);
    put(16, 1);
    reply("active")
}
#[export_name = "canister_update status"]
fn status() {
    reply(&format!("{}|{}|{}|{}", num(0), num(4), deadline(), num(16)))
}
fn leaf(n: u32, i: u32) -> String {
    string(pos(n) + 256 + 128 * i as u64, 128)
}
fn index(root: &str) -> (u64, u32) {
    assert!(valid_hex(root) && root != "0".repeat(128));
    let start = u32::from_str_radix(&h(root)[..4], 16).unwrap();
    for k in 0..65536 {
        let at = PAGE + ((start + k) % 65536) as u64 * 4;
        let v = num(at);
        if v == 0 {
            return (at, 0);
        }
        let n = (v - 1) / 64 + 1;
        if leaf(n, (v - 1) % 64) == root {
            return (at, n);
        }
    }
    panic!()
}
#[export_name = "canister_update find"]
fn find() {
    reply(&index(&arg()).1.to_string())
}
#[export_name = "canister_update join"]
fn join() {
    let root = arg();
    let (slot, found) = index(&root);
    if found != 0 {
        return reply(&found.to_string());
    }
    enabled();
    budget();
    let n = num(0) + 1;
    let at = pos(n);
    let len = num(4);
    if len == 64 {
        return reply("full");
    }
    if len == 0 {
        unsafe {
            assert_eq!(stable64_grow(4), (at / PAGE) as i64);
            arm(time() + PERIOD)
        }
    }
    if unsafe { time() } >= deadline() {
        return reply("full");
    }
    write(at + 256 + 128 * len as u64, root.as_bytes());
    put(slot, (n - 1) * 64 + len + 1);
    put(at + 128, len + 1);
    put(4, len + 1);
    reply(&n.to_string())
}
#[export_name = "canister_global_timer"]
fn tick() {
    let len = num(4);
    if len == 0 {
        return;
    }
    if unsafe { time() } < deadline() {
        return arm(deadline());
    }
    let n = num(0) + 1;
    let mut row: Vec<_> = (0..len)
        .map(|i| h(&format!("Nice/leaf/1|{}", leaf(n, i))))
        .collect();
    while row.len() > 1 {
        row = row
            .chunks(2)
            .map(|pair| h(&format!("Nice/node/1|{}|{}", pair[0], pair.last().unwrap())))
            .collect()
    }
    write(
        pos(n),
        h(&format!("Nice/batch/1|{len}|{}", row[0])).as_bytes(),
    );
    put(0, n);
    put(4, 0);
    arm(0)
}
fn slot(c: &str) -> u64 {
    match c {
        "ICP" => 0,
        "ETH" => 1,
        "BTC" => 2,
        "SOL" => 3,
        _ => panic!(),
    }
}
fn sealed(s: &str) -> u32 {
    let n = s.parse::<u32>().unwrap();
    assert!(n > 0 && n <= num(0));
    n
}
fn record(n: u32, c: &str) -> u64 {
    pos(n) + PAGE + slot(c) * 48000
}
#[export_name = "canister_update batch"]
fn batch() {
    let n = sealed(&arg());
    let at = pos(n);
    let mut lines = vec![string(at, 128)];
    for i in 0..num(at + 128) {
        lines.push(leaf(n, i))
    }
    reply(&lines.join("|"))
}
#[export_name = "canister_update receipt"]
fn receipt() {
    let a = arg();
    let (n, c) = a.split_once('|').unwrap();
    reply(&get(record(sealed(n), c)))
}
#[export_name = "canister_update store"]
fn store() {
    worker();
    let a = arg();
    let mut v = a.splitn(3, '|');
    let n = sealed(v.next().unwrap());
    let at = record(n, v.next().unwrap());
    let data = v.next().unwrap();
    assert!(data.len() < 47000 && data.starts_with('{'));
    if num(at) == 0 {
        save(at, data)
    } else {
        assert_eq!(get(at), data)
    }
    reply("saved")
}

fn ticket(n: u32, k: u64) -> u64 {
    pos(n) + 10000 + k * 4096
}
extern "C" fn success(i: u32) {
    let b = bytes();
    assert!(b.len() <= 512);
    let s = hex(&b);
    if i > 0 {
        let at = ticket(i / 4, (i % 4) as u64);
        save(at + 1024, &s);
        put(at, 2)
    }
    reply(&s)
}
extern "C" fn failure(i: u32) {
    if i > 0 {
        put(ticket(i / 4, (i % 4) as u64), 3)
    }
    reply("rejected")
}
fn manage(m: &str, data: &[u8], i: u32) {
    unsafe {
        call_new(
            0,
            0,
            m.as_ptr() as _,
            m.len() as _,
            success as usize as _,
            i,
            failure as usize as _,
            i,
        );
        call_data_append(data.as_ptr() as _, data.len() as _);
        if i > 0 {
            call_cycles_add128(0, 30_000_000_000)
        }
        if call_perform() != 0 {
            failure(i)
        }
    }
}
#[export_name = "canister_update key"]
fn key() {
    worker();
    match arg().as_str() {
        "BTC" => manage("ecdsa_public_key", BTC_KEY, 0),
        "ETH" => manage("ecdsa_public_key", ETH_KEY, 0),
        "SOL" => manage("schnorr_public_key", SOL_KEY, 0),
        _ => panic!(),
    }
}
fn double(x: &[u8]) -> Vec<u8> {
    Sha256::digest(Sha256::digest(x)).to_vec()
}
fn item(b: &[u8], prefix: u8) -> Vec<u8> {
    if prefix == 128 && b.len() == 1 && b[0] < 128 {
        return b.to_vec();
    }
    assert!(b.len() < 256);
    let mut out = if b.len() <= 55 {
        vec![prefix + b.len() as u8]
    } else {
        vec![prefix + 56, b.len() as u8]
    };
    out.extend_from_slice(b);
    out
}
fn number(n: u64) -> Vec<u8> {
    item(&n.to_be_bytes()[(n.leading_zeros() / 8) as usize..], 128)
}
fn signing(root: &str, parts: &[&str]) -> Vec<u8> {
    let (template, offset, msg) = match parts {
        ["ETH", nonce, price] => {
            let p = price.parse().unwrap();
            assert!((1..=5_000_000_000).contains(&p));
            let to = decode("28bba23a66b23e41fde71476dd5c159883e95ddc", 20);
            let data = decode(&format!("e3ce094d{root}"), 68);
            let tx = item(
                &[
                    number(nonce.parse().unwrap()),
                    number(p),
                    number(60000),
                    item(&to, 128),
                    number(0),
                    item(&data, 128),
                    number(1),
                    number(0),
                    number(0),
                ]
                .concat(),
                192,
            );
            (ETH_SIGN, ETH_AT, Keccak256::digest(tx).to_vec())
        }
        ["SOL", block] => {
            let msg = [
                vec![1, 0, 1, 2],
                read(160, 32),
                MEMO.to_vec(),
                decode(block, 32),
                vec![1, 1, 0, 133, 1],
                format!("QR06:{root}").into_bytes(),
            ]
            .concat();
            assert_eq!(msg.len(), 238);
            (SOL_SIGN, SOL_AT, msg)
        }
        ["BTC", txid, vout, value, fee] => {
            let amount = value.parse::<u64>().unwrap();
            let cost = fee.parse::<u64>().unwrap();
            assert!(
                (190..=5000).contains(&cost) && amount >= cost + 546 && amount <= 2100000000000000
            );
            let mut point = decode(txid, 32);
            point.reverse();
            point.extend(vout.parse::<u32>().unwrap().to_le_bytes());
            let key = read(128, 20);
            let seq = vec![255; 4];
            let outputs = [
                vec![0; 8],
                vec![70, 106, 68, 81, 82, 48, 54],
                decode(root, 64),
                (amount - cost).to_le_bytes().to_vec(),
                vec![22, 0, 20],
                key.clone(),
            ]
            .concat();
            let pre = [
                vec![2, 0, 0, 0],
                double(&point),
                double(&seq),
                point,
                vec![25, 118, 169, 20],
                key,
                vec![136, 172],
                amount.to_le_bytes().to_vec(),
                seq,
                double(&outputs),
                vec![0, 0, 0, 0, 1, 0, 0, 0],
            ]
            .concat();
            (BTC_SIGN, BTC_AT, double(&pre))
        }
        _ => panic!(),
    };
    let mut wire = template.to_vec();
    wire[offset..offset + msg.len()].copy_from_slice(&msg);
    wire
}
#[export_name = "canister_update signed"]
fn signed() {
    worker();
    let a = arg();
    let (n, c) = a.split_once('|').unwrap();
    let t = ticket(sealed(n), slot(c));
    reply(&format!("{}:{}:{}", num(t), get(t + 16), get(t + 1024)))
}
#[export_name = "canister_update sign"]
fn sign() {
    worker();
    enabled();
    budget();
    let a = arg();
    assert!(a.len() < 512);
    let v: Vec<_> = a.split('|').collect();
    let n = sealed(v[0]);
    let k = slot(v[1]);
    let t = ticket(n, k);
    assert!(num(t) == 0 && num(record(n, v[1])) == 0);
    let wire = signing(&string(pos(n), 128), &v[1..]);
    save(t + 16, &a);
    put(t, 1);
    manage(
        if k == 3 {
            "sign_with_schnorr"
        } else {
            "sign_with_ecdsa"
        },
        &wire,
        n * 4 + k as u32,
    )
}
// A rejected management request returned no signature. Expired Solana messages need
// explicit controller reconciliation before any replacement may be authorized.
#[export_name = "canister_update reset"]
fn reset() {
    controller();
    let a = arg();
    let (n, c) = a.split_once('|').unwrap();
    let n = sealed(n);
    let t = ticket(n, slot(c));
    assert!(num(record(n, c)) == 0 && (num(t) == 3 || (c == "SOL" && num(t) == 2)));
    save(t + 16, "");
    save(t + 1024, "");
    put(t, 0);
    reply("reset")
}
