include!("wire.rs");
#[link(wasm_import_module="ic0")]
extern "C" {
 fn msg_arg_data_size()->u32;
 fn msg_arg_data_copy(dst:u32,at:u32,len:u32);
 fn msg_reply_data_append(p:u32,n:u32);
 fn msg_reply();
 fn msg_reject(p:u32,n:u32);
 fn call_new(p:u32,n:u32,m:u32,len:u32,ok:u32,a:u32,fail:u32,b:u32);
 fn call_data_append(p:u32,n:u32);
 fn call_cycles_add128(hi:u64,lo:u64);
 fn call_perform()->u32;
 fn canister_cycle_balance128(dst:u32);
 fn time()->u64;
}
fn read(max:u32)->Vec<u8>{unsafe{
 let n=msg_arg_data_size();assert!(n<=max);let mut b=vec![0;n as usize];
 msg_arg_data_copy(b.as_mut_ptr() as _,0,n);b
}}
fn reject(s:&str){unsafe{msg_reject(s.as_ptr() as _,s.len() as _)}}
extern "C" fn success(_:u32){let b=read(800000);unsafe{msg_reply_data_append(b.as_ptr() as _,b.len() as _);msg_reply()}}
extern "C" fn failure(_:u32){reject("Solana HTTPS outcall rejected. Check provider availability and cycles.")}
fn base58(s:&str,min:usize,max:usize)->bool{
 (min..=max).contains(&s.len())&&s.bytes().all(|b|b"123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz".contains(&b))
}
fn build(input:&str)->Option<(Vec<u8>,u64)>{
 let mut fields=input.split('|');
 let host=match fields.next()?{"0"=>0,"1"=>1,_=>return None};
 let method=fields.next()?;
 let a=fields.next()?;
 if fields.next().is_some(){return None}
 let (size,params)=match method{
 "getGenesisHash" if a.is_empty()=>(0,"[]".to_string()),
 "getLatestBlockhash" if a.is_empty()=>(0,r#"[{"commitment":"finalized"}]"#.to_string()),
 "isBlockhashValid" if base58(a,32,44)=>(0,format!(r#"["{}",{{"commitment":"confirmed"}}]"#,a)),
 "getSignatureStatuses" if base58(a,64,88)=>(0,format!(r#"[["{}"],{{"searchTransactionHistory":true}}]"#,a)),
 "getTransaction" if base58(a,64,88)=>(1,format!(r#"["{}",{{"encoding":"jsonParsed","commitment":"finalized","maxSupportedTransactionVersion":0}}]"#,a)),
 "getSignaturesForAddress" if base58(a,32,44)=>(1,format!(r#"["{}",{{"limit":100,"commitment":"confirmed"}}]"#,a)),
 "getBlock" if a.len()<=12&&a.parse::<u64>().ok()?.to_string()==a=>(2,format!(r#"[{},{{"encoding":"json","transactionDetails":"signatures","rewards":false,"commitment":"finalized","maxSupportedTransactionVersion":0}}]"#,a)),
 _=>return None};
 let body=format!(r#"{{"jsonrpc":"2.0","id":1,"method":"{}","params":{}}}"#,method,params);
 let (start,end)=parts(host,size);
 let mut data=start.to_vec();
 let n=body.len();if n>=128{data.push(128|n as u8);data.push((n>>7) as u8)}else{data.push(n as u8)}
 data.extend(body.as_bytes());data.extend(end);
 Some((data,[80_000_000,200_000_000,1_500_000_000][size as usize]))
}
// Bound public outcall attachments per UTC day and per minute, reset on upgrade.
static mut DAY:u64=0;
static mut SPENT:u64=0;
static mut MINUTE:u64=0;
static mut COUNT:u32=0;
#[export_name="canister_update lookup"]
pub extern "C" fn lookup(){
 let b=read(136);
 if b.len()<8||!b.starts_with(b"DIDL\0\x01\x71")||b[7] as usize!=b.len()-8||b[7]>=128{return reject("Invalid request")}
 let Some((data,fee))=std::str::from_utf8(&b[8..]).ok().and_then(build) else{return reject("Unsupported Solana read")};
 unsafe{
 let minute=time()/60_000_000_000;
 if DAY!=minute/1440{DAY=minute/1440;SPENT=0}
 if MINUTE!=minute{MINUTE=minute;COUNT=0}
 let mut balance=0u128;canister_cycle_balance128(&mut balance as *mut _ as _);
 if balance<200_000_000_000+fee as u128||COUNT>=60||SPENT+fee>100_000_000_000{return reject("Nice relay budget unavailable")}
 SPENT+=fee;COUNT+=1;
 let m=b"http_request";
 call_new(0,0,m.as_ptr() as _,m.len() as _,success as usize as _,0,failure as usize as _,0);
 call_data_append(data.as_ptr() as _,data.len() as _);
 call_cycles_add128(0,fee);
 if call_perform()!=0{reject("Outcall unavailable")}
 }
}
