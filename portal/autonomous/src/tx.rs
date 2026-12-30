use super::*;
use base64::{engine::general_purpose::STANDARD, Engine};
use k256::ecdsa::{signature::hazmat::PrehashVerifier, RecoveryId, Signature, VerifyingKey};
use sha2::{Digest, Sha256};
use sha3::Keccak256;
pub const ETH: &str = "0x4F830A6BD663fC197aD94C329EA3C3a4D3AAE690";
pub const BTC: &str = "bc1qfunta89v06fxravp3yzg3nffs7n6qkugymq4un";
pub const SOL: &str = "HHacCBoibnSZ8wLBambFP1uvceSaF7YAM3cJEeSoiL2h";
pub const CONTRACT: &str = "28bba23a66b23e41fde71476dd5c159883e95ddc";
pub const CODE: &str = "549439064093686249dd3b2912d8f3cb0e817dbc779f7e1c938084841aeb7fe3";
pub fn hexbytes(s: &str, n: usize) -> R<Vec<u8>> {
    let v = hex::decode(s).map_err(|_| "bad hex")?;
    ensure(v.len() == n)?;
    Ok(v)
}
fn d(a: &[u8]) -> Vec<u8> {
    Sha256::digest(Sha256::digest(a)).to_vec()
}
fn item(x: &[u8], tag: u8) -> Vec<u8> {
    if tag == 128 && x.len() == 1 && x[0] < 128 {
        return x.to_vec();
    }
    let mut v = if x.len() < 56 {
        vec![tag + x.len() as u8]
    } else {
        vec![tag + 56, x.len() as u8]
    };
    v.extend(x);
    v
}
fn num(x: &[u8]) -> Vec<u8> {
    item(&x[x.iter().take_while(|b| **b == 0).count()..], 128)
}
fn uint(n: u64) -> Vec<u8> {
    num(&n.to_be_bytes())
}
fn number(s: &str) -> R<u64> {
    s.parse().map_err(|_| "invalid number")
}
#[derive(CandidType, Deserialize)]
struct Sig {
    signature: Vec<u8>,
}
#[derive(CandidType, Deserialize)]
struct Pub {
    public_key: Vec<u8>,
}
pub fn pubkey(encoded: &str) -> R<Vec<u8>> {
    let p: Pub =
        candid::decode_one(&hex::decode(encoded).map_err(|_| "key")?).map_err(|_| "decode key")?;
    Ok(p.public_key)
}
pub fn tag(pk: &[u8]) -> Vec<u8> {
    ripemd::Ripemd160::digest(Sha256::digest(pk)).to_vec()
}
pub fn addr(pk: &[u8]) -> R<String> {
    let vk = VerifyingKey::from_sec1_bytes(pk).map_err(|_| "bad ETH key")?;
    Ok(format!(
        "0x{}",
        hex::encode(&Keccak256::digest(&vk.to_encoded_point(false).as_bytes()[1..])[12..])
    ))
}
pub struct Tx {
    pub raw: Vec<u8>,
    pub id: String,
}
pub fn assemble(label: &str, root: &str, pk: &[u8], ticket: &str) -> R<Tx> {
    let hash = hexbytes(root, 64)?;
    let mut fields = ticket.split(':');
    ensure(fields.next() == Some("2"))?;
    let args = fields
        .next()
        .ok_or("request")?
        .strip_prefix(&format!("{label}|"))
        .ok_or("ticket label")?;
    let sig: Sig = candid::decode_one(
        &hex::decode(fields.next().ok_or("signature")?).map_err(|_| "signature")?,
    )
    .map_err(|_| "decode signature")?;
    let sig = sig.signature;
    ensure(sig.len() == 64 && fields.next().is_none())?;
    let chain = label.split_once('|').ok_or("chain")?.1;
    if chain == "SOL" {
        ensure(pk.len() == 32)?;
        let memo = bs58::decode("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr")
            .into_vec()
            .map_err(|_| "memo")?;
        let raw = [
            vec![1],
            sig.clone(),
            vec![1, 0, 1, 2],
            pk.to_vec(),
            memo,
            hexbytes(args, 32)?,
            vec![1, 1, 0, 133, 1],
            format!("QR06:{root}").into_bytes(),
        ]
        .concat();
        return Ok(Tx {
            raw,
            id: bs58::encode(sig).into_string(),
        });
    }
    let s = Signature::from_slice(&sig).map_err(|_| "invalid signature")?;
    let s = s.normalize_s().unwrap_or(s);
    let key = VerifyingKey::from_sec1_bytes(pk).map_err(|_| "key")?;
    let parts = args.split('|').collect::<Vec<_>>();
    if chain == "ETH" && parts.len() == 2 {
        let price = number(parts[1])?;
        ensure((1..=5000000000).contains(&price))?;
        let tx = [
            uint(number(parts[0])?),
            uint(price),
            uint(60000),
            item(&hexbytes(CONTRACT, 20)?, 128),
            uint(0),
            item(&[vec![0xe3, 0xce, 9, 0x4d], hash].concat(), 128),
        ]
        .concat();
        let pre = Keccak256::digest(item(&[tx.clone(), vec![1, 128, 128]].concat(), 192));
        let parity = (0u8..2)
            .find(|i| {
                VerifyingKey::recover_from_prehash(&pre, &s, RecoveryId::new(*i == 1, false)).ok()
                    == Some(key)
            })
            .ok_or("ETH signature")?;
        let rs = s.to_bytes();
        let raw = item(
            &[tx, vec![37 + parity], num(&rs[..32]), num(&rs[32..])].concat(),
            192,
        );
        return Ok(Tx {
            id: format!("0x{}", hex::encode(Keccak256::digest(&raw))),
            raw,
        });
    }
    ensure(chain == "BTC" && parts.len() == 4 && pk.len() == 33)?;
    let mut point = hexbytes(parts[0], 32)?;
    point.reverse();
    point.extend(
        u32::try_from(number(parts[1])?)
            .map_err(|_| "index")?
            .to_le_bytes(),
    );
    let value = number(parts[2])?;
    let fee = number(parts[3])?;
    ensure((190..=5000).contains(&fee) && value >= fee + 546)?;
    let keyhash = tag(pk);
    let out = [
        vec![0; 8],
        vec![70, 106, 68, 81, 82, 48, 54],
        hash,
        (value - fee).to_le_bytes().to_vec(),
        vec![22, 0, 20],
        keyhash.clone(),
    ]
    .concat();
    let ver = vec![2, 0, 0, 0];
    let seq = vec![255; 4];
    let pre = [
        ver.clone(),
        d(&point),
        d(&seq),
        point.clone(),
        vec![25, 118, 169, 20],
        keyhash,
        vec![136, 172],
        value.to_le_bytes().to_vec(),
        seq.clone(),
        d(&out),
        vec![0, 0, 0, 0, 1, 0, 0, 0],
    ]
    .concat();
    key.verify_prehash(&d(&pre), &s)
        .map_err(|_| "BTC signature")?;
    let body = [vec![1], point, vec![0], seq, vec![2], out].concat();
    let mut id = d(&[ver.clone(), body.clone(), vec![0; 4]].concat());
    id.reverse();
    let der = s.to_der().as_bytes().to_vec();
    let raw = [
        ver,
        vec![0, 1],
        body,
        vec![2, der.len() as u8 + 1],
        der,
        vec![1, 33],
        pk.to_vec(),
        vec![0; 4],
    ]
    .concat();
    Ok(Tx {
        raw,
        id: hex::encode(id),
    })
}
pub fn b64(x: &[u8]) -> String {
    STANDARD.encode(x)
}
