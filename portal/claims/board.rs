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
    fn time() -> u64;
}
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
// Append-only bulletin board. Storage is untrusted. Clients must verify each claim.
const LIMIT: u32 = 4096;
const DATA: u32 = 6 * 65536;
const MAX: usize = 196608;
#[link(wasm_import_module = "ic0")]
extern "C" {
    fn is_controller(p: u32, n: u32) -> u32;
    fn stable_size() -> u32;
    fn canister_cycle_balance128(p: u32);
}
fn input(max: usize) -> Option<Vec<u8>> {
    let n = unsafe { msg_arg_data_size() } as usize;
    if n < 10 || n > max + 12 {
        return None;
    }
    let mut b = vec![0; n];
    unsafe { msg_arg_data_copy(b.as_mut_ptr() as _, 0, n as _) }
    if !b.starts_with(PREFIX) {
        return None;
    }
    let mut len = 0;
    for i in 0..3 {
        let byte = *b.get(9 + i)?;
        len |= ((byte & 127) as usize) << (7 * i);
        if byte < 128 {
            if len > max || len + 10 + i != n || (i > 0 && byte == 0) {
                return None;
            }
            return Some(b.split_off(10 + i));
        }
    }
    None
}
fn num(at: u32) -> u32 {
    u32::from_be_bytes(load(at))
}
fn entry(i: u32) -> u32 {
    64 + i * 80
}
#[export_name = "canister_init"]
pub extern "C" fn init() {
    unsafe { assert_eq!(stable_grow(6), 0) }
}
// The first incident cutoff is immutable. A controller may pause and resume.
#[export_name = "canister_update configure"]
pub extern "C" fn configure() {
    let mut caller = [0u8; 29];
    unsafe {
        let n = msg_caller_size();
        if n > 29 {
            return reject("Invalid caller");
        }
        msg_caller_copy(caller.as_mut_ptr() as _, 0, n);
        if is_controller(caller.as_ptr() as _, n) != 1 {
            return reject("Controller only");
        }
    }
    let Some(b) = input(4) else {
        return reject("Expected cutoff");
    };
    let Ok(bytes) = <[u8; 4]>::try_from(b.as_slice()) else {
        return reject("Expected 4 bytes");
    };
    let cutoff = u32::from_be_bytes(bytes);
    if cutoff != 0 {
        if cutoff as u64 > unsafe { time() } / 1_000_000_000 || (num(4) != 0 && num(4) != cutoff) {
            return reject("Invalid or changed cutoff");
        }
        put(4, &bytes);
    }
    put(0, &bytes);
    reply(&bytes)
}
#[export_name = "canister_update status"]
pub extern "C" fn status() {
    reply(&load::<8>(0))
}
#[export_name = "canister_update publish"]
pub extern "C" fn publish() {
    let cutoff = num(0);
    if cutoff == 0 {
        return reject("Public claims closed");
    }
    let Some(b) = input(MAX + 68) else {
        return reject("Claim too large");
    };
    if b.len() < 39000
        || b[..4] != load::<4>(0)
        || !b[68..].starts_with(br#"{"format":"Nice-public-claim-1","#)
    {
        return reject("Invalid envelope");
    }
    let now = unsafe { time() };
    let count = num(8);
    let day = (now / 86_400_000_000_000) as u32;
    let used = if num(12) == day { num(16) } else { 0 };
    let mut balance = 0u128;
    unsafe { canister_cycle_balance128(&mut balance as *mut _ as _) }
    if balance < 200_000_000_000 || count >= LIMIT || used >= 100 {
        return reject("Board capacity reached");
    }
    let at = num(20).max(DATA);
    let end = at + (b.len() - 68) as u32;
    unsafe {
        let pages = end.div_ceil(65536);
        if pages > stable_size() && stable_grow(pages - stable_size()) < 0 {
            return reject("Storage full");
        }
    }
    let row = entry(count);
    put(row, &b[4..68]);
    put(row + 64, &at.to_be_bytes());
    put(row + 68, &end.to_be_bytes());
    put(row + 72, &now.to_be_bytes());
    put(at, &b[68..]);
    put(8, &(count + 1).to_be_bytes());
    put(12, &day.to_be_bytes());
    put(16, &(used + 1).to_be_bytes());
    put(20, &end.to_be_bytes());
    reply(&count.to_be_bytes())
}
#[export_name = "canister_update search"]
pub extern "C" fn search() {
    let Some(key) = input(64) else {
        return reject("Invalid lookup");
    };
    if key.len() != 64 {
        return reject("Expected wallet index");
    }
    let mut out = Vec::new();
    for i in 0..num(8) {
        let row = entry(i);
        if load::<64>(row) == key.as_slice() {
            out.extend(i.to_be_bytes());
            out.extend(load::<8>(row + 72))
        }
    }
    reply(&out)
}
#[export_name = "canister_update fetch"]
pub extern "C" fn fetch() {
    let Some(b) = input(4) else {
        return reject("Invalid ID");
    };
    let Ok(bytes) = <[u8; 4]>::try_from(b.as_slice()) else {
        return reject("Invalid ID");
    };
    let i = u32::from_be_bytes(bytes);
    if i >= num(8) {
        return reject("No such claim");
    }
    let row = entry(i);
    let at = num(row + 64);
    let mut out = vec![0u8; (num(row + 68) - at) as usize];
    unsafe { stable_read(out.as_mut_ptr() as _, at, out.len() as _) }
    reply(&out)
}
