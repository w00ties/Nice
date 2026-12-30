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
    fn stable_grow(n: u32) -> i32;
    fn stable_read(dst: u32, offset: u32, size: u32);
    fn stable_write(offset: u32, src: u32, size: u32);
    fn certified_data_set(src: u32, size: u32);
    fn data_certificate_size() -> u32;
    fn data_certificate_copy(dst: u32, offset: u32, size: u32);
    fn time() -> u64;
}
const BASE: u32 = 1 << 18;
const PREFIX: &[u8] = b"DIDL\x01\x6d\x7b\x01\x00";
fn load<const N: usize>(at: u32) -> [u8; N] {
    let mut b = [0; N];
    unsafe { stable_read(b.as_mut_ptr() as _, at, N as _) };
    b
}
fn put(at: u32, b: &[u8]) {
    unsafe { stable_write(at, b.as_ptr() as _, b.len() as _) }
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
    unsafe { certified_data_set(load::<32>(32).as_ptr() as _, 32) }
}
#[export_name = "canister_init"]
pub extern "C" fn init() {
    unsafe { assert_eq!(stable_grow(256), 0) }
    certify()
}
#[export_name = "canister_post_upgrade"]
pub extern "C" fn upgrade() {
    certify()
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
fn append(root: Vec<u8>, auth: bool) {
    let i = u32::from_le_bytes(load(0));
    let now = unsafe { time() };
    if i >= BASE || root.iter().all(|x| *x == 0) {
        return reject("Invalid root or full log");
    }
    if now.saturating_sub(u64::from_le_bytes(load(4))) < 1_000_000_000 {
        return reject("Busy. Wait a second.");
    }
    let mut node = BASE + i;
    let mut h = Sha256::new()
        .chain_update(if auth {
            b"Nice/ICP/auth/1".as_slice()
        } else {
            b"Nice/ICP/1".as_slice()
        })
        .chain_update(i.to_le_bytes())
        .chain_update(now.to_le_bytes())
        .chain_update(root)
        .finalize();
    put(node * 32, &h);
    while node > 1 {
        node /= 2;
        h = Sha256::new()
            .chain_update([1])
            .chain_update(load::<64>(node * 64))
            .finalize();
        put(node * 32, &h);
    }
    put(0, &(i + 1).to_le_bytes());
    put(4, &now.to_le_bytes());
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
    if i >= u32::from_le_bytes(load(0)) {
        return reject("Unknown index");
    }
    let mut n = BASE + i;
    let mut out = Vec::new();
    while n > 1 {
        out.extend(load::<32>((n ^ 1) * 32));
        n /= 2
    }
    unsafe {
        let len = data_certificate_size();
        let start = out.len();
        out.resize(start + len as usize, 0);
        data_certificate_copy(out[start..].as_mut_ptr() as _, 0, len);
    }
    reply(&out)
}
