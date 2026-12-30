use sha2::{Digest, Sha256};
#[link(wasm_import_module = "ic0")]
extern "C" {
    fn msg_caller_size() -> u32;
    fn msg_caller_copy(dst: u32, offset: u32, size: u32);
    fn msg_arg_data_size() -> u32;
    fn msg_arg_data_copy(dst: u32, offset: u32, size: u32);
    fn msg_reply_data_append(src: u32, size: u32);
    fn msg_reply();
    fn msg_reject(src: u32, size: u32);
    fn stable64_size() -> u64;
    fn stable64_grow(n: u64) -> i64;
    fn stable64_read(dst: u64, offset: u64, size: u64);
    fn stable64_write(offset: u64, src: u64, size: u64);
    fn certified_data_set(src: u32, size: u32);
    fn data_certificate_size() -> u32;
    fn data_certificate_copy(dst: u32, offset: u32, size: u32);
    fn time() -> u64;
}
const BASE: u32 = 1 << 18;
const SEGMENTS: u32 = 1 << 14;
const LIMIT: u64 = BASE as u64 * SEGMENTS as u64;
const PAGE: u64 = 65536;
const TREE: u64 = BASE as u64 * 64;
// Original heap and header remain at [0, TREE). Allocate the directory
// only on first rollover. Its leaves are copies of the segment roots.
const DIRECTORY: u64 = SEGMENTS as u64 * 64;
fn segment(k: u32) -> u64 {
    if k == 0 {
        0
    } else {
        DIRECTORY + k as u64 * TREE
    }
}
const PREFIX: &[u8] = b"DIDL\x01\x6d\x7b\x01\x00";
fn load<const N: usize>(at: u64) -> [u8; N] {
    let mut b = [0; N];
    unsafe { stable64_read(b.as_mut_ptr() as u64, at, N as u64) };
    b
}
fn put(at: u64, b: &[u8]) {
    unsafe { stable64_write(at, b.as_ptr() as u64, b.len() as u64) }
}
// Bytes 4..12 retain the legacy timestamp. Previously unused 12..16
// hold the high word so the last valid u32 receipt cannot wrap to zero.
fn count() -> u64 {
    u32::from_le_bytes(load(0)) as u64 | ((u32::from_le_bytes(load(12)) as u64) << 32)
}
fn pages(n: u64) -> u64 {
    segment((n.saturating_sub(1) / BASE as u64) as u32) / PAGE + TREE / PAGE
}
fn insert(at: u64, mut node: u32, mut h: [u8; 32]) -> [u8; 32] {
    put(at + node as u64 * 32, &h);
    while node > 1 {
        node /= 2;
        h = Sha256::new()
            .chain_update([1])
            .chain_update(load::<64>(at + node as u64 * 64))
            .finalize()
            .into();
        put(at + node as u64 * 32, &h);
    }
    h
}
fn path(at: u64, mut node: u32, out: &mut Vec<u8>) {
    while node > 1 {
        out.extend(load::<32>(at + (node ^ 1) as u64 * 32));
        node /= 2;
    }
}
fn reject(s: &str) {
    unsafe { msg_reject(s.as_ptr() as _, s.len() as _) }
}
fn argument(n: usize) -> Option<Vec<u8>> {
    let mut b = vec![0; 10 + n];
    unsafe {
        if msg_arg_data_size() != b.len() as u32 {
            return None;
        }
        msg_arg_data_copy(b.as_mut_ptr() as _, 0, b.len() as _)
    }
    if !b.starts_with(PREFIX) || b[9] != n as u8 {
        return None;
    }
    Some(b.split_off(10))
}
fn reply(b: &[u8]) {
    let mut h = PREFIX.to_vec();
    let mut n = b.len();
    while n >= 128 {
        h.push((n as u8) | 128);
        n >>= 7
    }
    h.push(n as u8);
    unsafe {
        for v in [h.as_slice(), b] {
            msg_reply_data_append(v.as_ptr() as _, v.len() as _)
        }
        msg_reply()
    }
}
fn certify() {
    let at = if count() > BASE as u64 { TREE } else { 0 };
    unsafe { certified_data_set(load::<32>(at + 32).as_ptr() as _, 32) }
}
#[export_name = "canister_init"]
pub extern "C" fn init() {
    unsafe { assert_eq!(stable64_grow(pages(0)), 0) }
    certify()
}
#[export_name = "canister_post_upgrade"]
pub extern "C" fn upgrade() {
    let n = count();
    assert!(n <= LIMIT && unsafe { stable64_size() } == pages(n));
    certify()
}
#[export_name = "canister_query capacity"]
pub extern "C" fn capacity() {
    let mut out = Vec::new();
    for x in [
        count(),
        LIMIT,
        unsafe { stable64_size() } * PAGE,
        u64::from_le_bytes(load(4)),
    ] {
        out.extend(x.to_le_bytes());
    }
    reply(&out)
}
#[export_name = "canister_update publish"]
pub extern "C" fn publish() {
    let Some(root) = argument(64) else {
        return reject("Expected a 64-byte root");
    };
    append(root, false)
}

// Candid text contains the expected principal (29 bytes) and declaration
// digest (32 bytes), both lowercase hex. Reject before writing on mismatch.
#[export_name = "canister_update authorize"]
pub extern "C" fn authorize() {
    let mut arg = [0u8; 130];
    let mut caller = [0u8; 29];
    unsafe {
        if msg_arg_data_size() != 130 || msg_caller_size() != 29 {
            return reject("Expected a principal and declaration");
        }
        msg_arg_data_copy(arg.as_mut_ptr() as _, 0, 130);
        msg_caller_copy(caller.as_mut_ptr() as _, 0, 29);
    }
    if caller[28] != 2 || !arg.starts_with(b"DIDL\x00\x01\x71\x7a") {
        return reject("Expected a self-authenticating caller and Candid text");
    }
    let mut payload = Vec::with_capacity(61);
    for pair in arg[8..].chunks_exact(2) {
        let mut b = 0u8;
        for c in pair {
            b = b * 16
                + match c {
                    b'0'..=b'9' => c - b'0',
                    b'a'..=b'f' => c - b'a' + 10,
                    _ => return reject("Invalid authorization"),
                }
        }
        payload.push(b)
    }
    if payload[..29] != caller {
        return reject("Wrong principal. Check the wallet and CLI identity.");
    }
    append(payload, true)
}
// Three independent clocks in previously unused header bytes 16..31.
// Seconds fit in five bytes throughout the IC's u64 nanosecond range.
// Bind the publisher lane to the caller, never to user-supplied arguments.
fn admission(auth: bool, now: u64) -> Option<(u64, u64)> {
    // 4iqnt-ayaaa-aaaag-azmza-cai
    const WORKER: [u8; 10] = [0, 0, 0, 0, 0, 192, 203, 50, 1, 1];
    let mut caller = [0u8; 10];
    if !auth && unsafe { msg_caller_size() } == 10 {
        unsafe { msg_caller_copy(caller.as_mut_ptr() as _, 0, 10) };
    }
    let (at, burst) = if auth {
        (21, 2)
    } else if caller == WORKER {
        (26, 1)
    } else {
        (16, 4)
    };
    let second = now / 1_000_000_000;
    let mut b = [0u8; 8];
    b[..5].copy_from_slice(&load::<5>(at));
    let next = u64::from_le_bytes(b).max(second);
    (next < second + burst).then_some((at, next + 1))
}
fn append(root: Vec<u8>, auth: bool) {
    let used = count();
    let now = unsafe { time() };
    if used >= LIMIT || root.iter().all(|x| *x == 0) {
        return reject("Invalid root or full log");
    }
    let Some((clock, next)) = admission(auth, now) else {
        return reject("Busy. Wait a second.");
    };
    let i = used as u32;
    let k = i / BASE;
    let extra = pages(used + 1) - pages(used);
    if extra > 0 && unsafe { stable64_grow(extra) } < 0 {
        return reject("Log storage unavailable. Check cycles and memory limits.");
    }
    let h = Sha256::new()
        .chain_update(if auth {
            b"Nice/ICP/auth/1".as_slice()
        } else {
            b"Nice/ICP/1".as_slice()
        })
        .chain_update(i.to_le_bytes())
        .chain_update(now.to_le_bytes())
        .chain_update(root)
        .finalize();
    let sub = insert(segment(k), BASE + i % BASE, h.into());
    if k > 0 {
        if i == BASE {
            put(TREE + SEGMENTS as u64 * 32, &load::<32>(32));
        }
        insert(TREE, SEGMENTS + k, sub);
    }
    put(0, &((used + 1) as u32).to_le_bytes());
    put(12, &(((used + 1) >> 32) as u32).to_le_bytes());
    put(4, &now.to_le_bytes());
    put(clock, &next.to_le_bytes()[..5]);
    certify();
    let mut out = i.to_le_bytes().to_vec();
    out.extend(now.to_le_bytes());
    if auth {
        let mut response = b"DIDL\x00\x01\x71\x18".to_vec();
        let hex = b"0123456789abcdef";
        for b in out {
            response.push(hex[(b >> 4) as usize]);
            response.push(hex[(b & 15) as usize]);
        }
        unsafe {
            msg_reply_data_append(response.as_ptr() as _, response.len() as _);
            msg_reply()
        }
    } else {
        reply(&out)
    }
}
#[export_name = "canister_query witness"]
pub extern "C" fn witness() {
    let Some(arg) = argument(4) else {
        return reject("Expected an index");
    };
    let i = u32::from_le_bytes(arg.try_into().unwrap());
    let used = count();
    if i as u64 >= used {
        return reject("Unknown index");
    }
    let mut out = Vec::new();
    path(segment(i / BASE), BASE + i % BASE, &mut out);
    if used > BASE as u64 {
        // Framing only. Legacy certificates start with CBOR, never this marker.
        out.extend(b"NICE32");
        path(TREE, SEGMENTS + i / BASE, &mut out);
    }
    unsafe {
        let len = data_certificate_size();
        let start = out.len();
        out.resize(start + len as usize, 0);
        data_certificate_copy(out[start..].as_mut_ptr() as _, 0, len);
    }
    reply(&out)
}
