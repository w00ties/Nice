#![no_std]
// Local only. FIPS 205 algorithms 5, 6, 9 and 18, SHAKE-256s top XMSS tree.
// OpenSSL performs all signing and verification. No wallet keys enter this module.
use sha3::{
    digest::{ExtendableOutput, Update},
    Shake256,
};
#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}
type Node = [u8; 32];

fn tweak(
    seed: &Node,
    kind: u32,
    keypair: u32,
    chain_or_height: u32,
    step_or_index: u32,
    data: &[u8],
) -> Node {
    let mut address = [0; 32];
    address[3] = 7; // top layer, tree 0
    for (chunk, x) in
        address[16..]
            .chunks_exact_mut(4)
            .zip([kind, keypair, chain_or_height, step_or_index])
    {
        chunk.copy_from_slice(&x.to_be_bytes());
    }
    let mut hash = Shake256::default();
    hash.update(seed);
    hash.update(&address);
    hash.update(data);
    let mut result = [0; 32];
    hash.finalize_xof_into(&mut result);
    result
}
fn top(sk: &Node, pk: &Node) -> Node {
    let mut level = [[0u8; 32]; 256];
    for (i, leaf) in level.iter_mut().enumerate() {
        let mut ends = [0; 67 * 32];
        for (j, slot) in ends.chunks_exact_mut(32).enumerate() {
            let mut x = tweak(pk, 5, i as u32, j as u32, 0, sk);
            for step in 0..15 {
                x = tweak(pk, 0, i as u32, j as u32, step, &x);
            }
            slot.copy_from_slice(&x);
        }
        *leaf = tweak(pk, 1, i as u32, 0, 0, &ends);
    }
    for h in 1..=8 {
        for i in 0..(256 >> h) {
            let mut pair = [0; 64];
            pair[..32].copy_from_slice(&level[2 * i]);
            pair[32..].copy_from_slice(&level[2 * i + 1]);
            level[i] = tweak(pk, 2, 0, h, i as u32, &pair);
        }
    }
    level[0]
}
static mut IO: [u8; 64] = [0; 64];
#[no_mangle]
pub extern "C" fn buffer() -> u32 {
    core::ptr::addr_of_mut!(IO) as u32
}
#[no_mangle]
pub extern "C" fn derive() {
    // Single caller, no imports, no callbacks.
    let io = unsafe { &mut *core::ptr::addr_of_mut!(IO) };
    let root = top(io[..32].try_into().unwrap(), io[32..].try_into().unwrap());
    io[..32].copy_from_slice(&root);
}
