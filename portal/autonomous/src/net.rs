use super::*;
use serde_json::{json, Value};
use tx::*;
#[derive(CandidType, Deserialize)]
enum Network {
    #[serde(rename = "mainnet")]
    Mainnet,
}
#[derive(CandidType, Deserialize)]
enum Filter {
    #[serde(rename = "min_confirmations")]
    Confirmations(u32),
}
#[derive(CandidType, Deserialize)]
struct Get {
    network: Network,
    address: String,
    filter: Option<Filter>,
}
#[derive(CandidType, Deserialize)]
struct Outputs {
    utxos: Vec<Output>,
}
#[derive(CandidType, Deserialize)]
struct Output {
    outpoint: Point,
    value: u64,
}
#[derive(CandidType, Deserialize)]
struct Point {
    txid: Vec<u8>,
    vout: u32,
}
#[derive(CandidType, Deserialize)]
struct Send {
    network: Network,
    transaction: Vec<u8>,
}
#[derive(CandidType, Deserialize)]
struct Fees {
    network: Network,
}
#[derive(CandidType, Deserialize)]
struct Header {
    name: String,
    value: String,
}
#[derive(CandidType, Deserialize)]
enum Method {
    #[serde(rename = "post")]
    Post,
}
#[derive(CandidType, Deserialize)]
struct Request {
    url: String,
    method: Method,
    headers: Vec<Header>,
    body: Option<Vec<u8>>,
    max_response_bytes: Option<u64>,
    is_replicated: Option<bool>,
    pricing_version: Option<u32>,
}
#[derive(CandidType, Deserialize)]
struct Response {
    status: candid::Nat,
    body: Vec<u8>,
}
async fn management<T: CandidType>(method: &str, arg: T, bill: u128) -> R<ic_cdk::call::Response> {
    guard(bill)?;
    Call::unbounded_wait(Principal::management_canister(), method)
        .with_arg(arg)
        .with_cycles(bill)
        .await
        .map_err(|_| "management call failed")
}
async fn coins(depth: u32) -> R<Vec<Output>> {
    let r: Outputs = management(
        "bitcoin_get_utxos",
        Get {
            network: Network::Mainnet,
            address: BTC.into(),
            filter: Some(Filter::Confirmations(depth)),
        },
        10_000_000_000,
    )
    .await?
    .candid()
    .map_err(|_| "BTC response")?;
    Ok(r.utxos)
}
async fn rpc(chain: &str, i: usize, method: &str, params: Value) -> R<Value> {
    let url = match chain {
        "ETH" => [
            "https://eth.drpc.org",
            "https://ethereum.public.blockpi.network/v1/rpc/public",
        ][i],
        "SOL" => [
            "https://solana-rpc.publicnode.com",
            "https://api.mainnet-beta.solana.com",
        ][i],
        _ => return Err("invalid RPC chain"),
    };
    let req = Request {
        url: url.into(),
        method: Method::Post,
        headers: vec![Header {
            name: "content-type".into(),
            value: "application/json".into(),
        }],
        body: Some(
            json!({"jsonrpc":"2.0","id":1,"method":method,"params":params})
                .to_string()
                .into_bytes(),
        ),
        max_response_bytes: Some(if method == "eth_getBlockByNumber" {
            262144
        } else {
            16384
        }),
        is_replicated: Some(false),
        pricing_version: Some(2),
    };
    let r: Response = management("http_request", req, 10_000_000_000)
        .await?
        .candid()
        .map_err(|_| "RPC decode")?;
    if r.status != candid::Nat::from(200u32) {
        return Err("RPC HTTP rejected");
    }
    let v: Value = serde_json::from_slice(&r.body).map_err(|_| "RPC JSON")?;
    if v["id"] != 1 || !v["error"].is_null() || v["result"].is_null() {
        return Err("RPC unavailable or no result");
    }
    Ok(v["result"].clone())
}
fn field(v: &Value) -> R<&str> {
    v.as_str().ok_or("missing field")
}
fn qty(v: &Value) -> R<u64> {
    u64::from_str_radix(field(v)?.strip_prefix("0x").ok_or("quantity")?, 16).map_err(|_| "quantity")
}
async fn network(c: &str, i: usize) -> R<()> {
    if c == "ETH" {
        ensure(rpc(c, i, "eth_chainId", json!([])).await? == "0x1")?;
        let v = rpc(
            c,
            i,
            "eth_getCode",
            json!([format!("0x{CONTRACT}"), "latest"]),
        )
        .await?;
        use sha3::{Digest, Keccak256};
        ensure(
            hex::encode(Keccak256::digest(
                hex::decode(field(&v)?.strip_prefix("0x").ok_or("code")?).map_err(|_| "code")?,
            )) == CODE,
        )
    } else {
        ensure(
            rpc(c, i, "getGenesisHash", json!([])).await?
                == "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
        )
    }
}
pub async fn prepare(c: &str) -> R<String> {
    if c == "BTC" {
        let rates: Vec<u64> = management(
            "bitcoin_get_current_fee_percentiles",
            Fees {
                network: Network::Mainnet,
            },
            100_000_000,
        )
        .await?
        .candid()
        .map_err(|_| "BTC fee")?;
        let rate = *rates.get(65).ok_or("fee unavailable")?;
        let fee = rate.saturating_mul(190).div_ceil(1000).max(190);
        if fee > 5000 {
            return Err("BTC fee cap");
        }
        let fresh = coins(0).await?;
        let mut o = coins(6)
            .await?
            .into_iter()
            .filter(|o| {
                fresh.iter().any(|v| {
                    v.outpoint.txid == o.outpoint.txid
                        && v.outpoint.vout == o.outpoint.vout
                        && v.value == o.value
                })
            })
            .max_by_key(|o| o.value)
            .ok_or("no confirmed BTC")?;
        ensure(o.value >= fee + 546 && o.outpoint.txid.len() == 32)?;
        o.outpoint.txid.reverse();
        return Ok(format!(
            "{}|{}|{}|{}",
            hex::encode(o.outpoint.txid),
            o.outpoint.vout,
            o.value,
            fee
        ));
    }
    let mut nonce = None;
    let mut price = 0;
    let mut balance = u64::MAX;
    for i in 0..2 {
        network(c, i).await?;
        if c == "ETH" {
            let a = qty(&rpc(c, i, "eth_getTransactionCount", json!([ETH, "latest"])).await?)?;
            ensure(
                a == qty(&rpc(c, i, "eth_getTransactionCount", json!([ETH, "pending"])).await?)?
                    && nonce.unwrap_or(a) == a,
            )?;
            nonce = Some(a);
            price = price.max(qty(&rpc(c, i, "eth_gasPrice", json!([])).await?)?);
            balance = balance.min(qty(
                &rpc(c, i, "eth_getBalance", json!([ETH, "latest"])).await?
            )?);
        } else {
            ensure(
                rpc(c, i, "getBalance", json!([SOL,{"commitment":"finalized"}])).await?["value"]
                    .as_u64()
                    .unwrap_or(0)
                    >= 1000000,
            )?
        }
    }
    if let Some(n) = nonce {
        let p = price.saturating_mul(5) / 4;
        if p == 0 || p > 5000000000 || balance < p * 60000 {
            return Err("ETH funding or gas cap");
        }
        return Ok(format!("{n}|{p}"));
    }
    let r = rpc(
        c,
        0,
        "getLatestBlockhash",
        json!([{"commitment":"finalized"}]),
    )
    .await?;
    let b = field(&r["value"]["blockhash"])?;
    let raw = bs58::decode(b).into_vec().map_err(|_| "blockhash")?;
    ensure(
        raw.len() == 32
            && rpc(
                c,
                1,
                "isBlockhashValid",
                json!([b,{"commitment":"confirmed"}]),
            )
            .await?["value"]
                == true,
    )?;
    Ok(hex::encode(raw))
}
pub async fn broadcast(c: &str, t: &Tx) -> R<()> {
    if c == "BTC" {
        management(
            "bitcoin_send_transaction",
            Send {
                network: Network::Mainnet,
                transaction: t.raw.clone(),
            },
            5_000_000_000 + 20_000_000 * t.raw.len() as u128,
        )
        .await?;
        return Ok(());
    }
    let (method, params) = if c == "ETH" {
        (
            "eth_sendRawTransaction",
            json!([format!("0x{}", hex::encode(&t.raw))]),
        )
    } else {
        (
            "sendTransaction",
            json!([b64(&t.raw),{"encoding":"base64","skipPreflight":false,"maxRetries":2}]),
        )
    };
    for i in 0..2 {
        if let Ok(v) = rpc(c, i, method, params.clone()).await {
            if v == t.id {
                return Ok(());
            }
        }
    }
    Err("broadcast uncertain")
}
pub async fn confirmed(c: &str, id: &str, root: &str) -> R<bool> {
    if c == "BTC" {
        let mut raw = hexbytes(id, 32)?;
        raw.reverse();
        return Ok(coins(6)
            .await?
            .iter()
            .any(|o| o.outpoint.txid == raw && o.outpoint.vout == 1));
    }
    let mut prev = None;
    for i in 0..2 {
        let block = if c == "ETH" {
            let v = rpc(c, i, "eth_getTransactionReceipt", json!([id])).await?;
            if v["transactionHash"] != id
                || v["status"] != "0x1"
                || !field(&v["from"])?.eq_ignore_ascii_case(ETH)
                || !field(&v["to"])?.eq_ignore_ascii_case(&format!("0x{CONTRACT}"))
            {
                return Err("invalid ETH receipt");
            }
            ensure(v["logs"].as_array().ok_or("logs")?.iter().any(|l| {
                l["data"] == format!("0x{root}") && l["removed"] != true && l["address"] == v["to"]
            }))?;
            let height = qty(&v["blockNumber"])?;
            if qty(
                &rpc(c, i, "eth_getBlockByNumber", json!(["finalized", false])).await?["number"],
            )? < height
            {
                return Ok(false);
            }
            let hash = field(&v["blockHash"])?.to_owned();
            ensure(hash.len() == 66)?;
            hash
        } else {
            let v = rpc(
                c,
                i,
                "getSignatureStatuses",
                json!([[id],{"searchTransactionHistory":true}]),
            )
            .await?;
            let row = &v["value"][0];
            if row["confirmationStatus"] != "finalized" {
                return Ok(false);
            }
            ensure(row.get("err") == Some(&Value::Null))?;
            row["slot"].as_u64().ok_or("slot")?.to_string()
        };
        if let Some(p) = prev {
            ensure(block == p)?
        }
        prev = Some(block)
    }
    Ok(true)
}
