// Only the controller may invoke these methods. No general signing API.
// Ethereum mainnet, EIP-155 legacy signatures. Creation always consumes nonce zero.
use sha3::{Digest,Keccak256};
include!("data.rs");
#[link(wasm_import_module="ic0")]
extern "C" {
 fn msg_arg_data_size()->u32;
 fn msg_arg_data_copy(dst:u32,at:u32,n:u32);
 fn msg_caller_size()->u32;
 fn msg_caller_copy(dst:u32,at:u32,n:u32);
 fn is_controller(p:u32,n:u32)->u32;
 fn stable64_grow(n:u64)->i64;
 fn stable64_write(at:u64,p:u64,n:u64);
 fn stable64_read(p:u64,at:u64,n:u64);
 fn msg_reply_data_append(p:u32,n:u32);
 fn msg_reply();
 fn call_new(p:u32,n:u32,m:u32,len:u32,ok:u32,a:u32,fail:u32,b:u32);
 fn call_data_append(p:u32,n:u32);
 fn call_cycles_add128(hi:u64,lo:u64);
 fn call_perform()->u32;
}
const TEXT:&[u8]=b"DIDL\0\x01\x71";
fn owner(){
 unsafe{
  let n=msg_caller_size();
  assert!(n>=2&&n<=29);
  let mut v=[0u8;29];
  msg_caller_copy(v.as_mut_ptr() as _,0,n);
  assert_eq!(is_controller(v.as_ptr() as _,n),1);
 }
}
fn raw()->Vec<u8>{
 unsafe{
  let n=msg_arg_data_size();assert!(n<=1024);
  let mut b=vec![0;n as usize];msg_arg_data_copy(b.as_mut_ptr() as _,0,n);b
 }
}
fn arg()->String{
 let b=raw();assert!(b.starts_with(TEXT)&&b.len()>=8&&b[7]<128&&b.len()==8+b[7] as usize);
 String::from_utf8(b[8..].to_vec()).unwrap()
}
fn reply(s:&str){
 let mut b=TEXT.to_vec();let mut n=s.len();
 while n>=128{b.push((n as u8)|128);n>>=7;}
 b.push(n as u8);b.extend(s.as_bytes());
 unsafe{msg_reply_data_append(b.as_ptr() as _,b.len() as _);msg_reply()}
}
fn hex(b:&[u8])->String{b.iter().map(|x|format!("{:02x}",x)).collect()}
fn dest()->[u8;20]{
 let mut b=[0;20];unsafe{stable64_read(b.as_mut_ptr() as _,0,20)}b
}
#[export_name="canister_init"]
pub extern "C" fn init(){
 assert_eq!(arg(),"Nice/Deploy/1");
 unsafe{assert_eq!(stable64_grow(1),0)}
}
#[export_name="canister_update bind_refund"]
pub extern "C" fn bind(){
 owner();let s=arg();assert!(s.len()==40&&s.bytes().all(|c|c.is_ascii_hexdigit()));
 let mut b=[0;20];
 for (i,v) in b.iter_mut().enumerate(){*v=u8::from_str_radix(&s[i*2..i*2+2],16).unwrap();}
 assert!(b[..18].iter().any(|v|*v!=0));
 let prior=dest();assert!(prior==[0;20]||prior==b);
 unsafe{stable64_write(0,b.as_ptr() as _,20)}
 reply(&hex(&b))
}
extern "C" fn success(_:u32){reply(&hex(&raw()))}
extern "C" fn failure(_:u32){reply("rejected")}
fn manage(method:&str,data:&[u8],paid:bool){
 unsafe{
  call_new(0,0,method.as_ptr() as _,method.len() as _,success as usize as u32,0,failure as usize as u32,0);
  call_data_append(data.as_ptr() as _,data.len() as _);
  if paid{call_cycles_add128(0,30_000_000_000);}
  if call_perform()!=0{reply("failed")}
 }
}
#[export_name="canister_update get_key"]
pub extern "C" fn get_key(){
 owner();assert_eq!(raw(),b"DIDL\0\0");
 manage("ecdsa_public_key",KEY,false)
}
// Canonical RLP for bounded byte strings, integers and one short top-level list.
fn item(b:&[u8],prefix:u8)->Vec<u8>{
 if prefix==128&&b.len()==1&&b[0]<128{return b.to_vec()}
 assert!(b.len()<256);
 let mut out=if b.len()<=55{vec![prefix+b.len() as u8]}else{vec![prefix+56,b.len() as u8]};
 out.extend_from_slice(b);out
}
fn number(n:u128)->Vec<u8>{item(&n.to_be_bytes()[(n.leading_zeros()/8)as usize..],128)}
fn payload(request:&str,to:&[u8;20])->Vec<u8>{
 let parts:Vec<_>=request.split('|').collect();
 let (nonce,price,gas,recipient,amount,data)=match parts.as_slice(){
  ["deploy",p]=>(0,p,90_000,&[][..],0,CREATE),
  ["refund",n,p,v]=>{
   let value=v.parse::<u128>().unwrap();assert!(value>0);
   let nonce=n.parse::<u64>().unwrap();
   (nonce as u128,p,21_000,&to[..],value,&[][..])
  },
  _=>panic!()
 };
 let price=price.parse::<u64>().unwrap();
 assert!((1..=10_000_000_000).contains(&price));
 item(&[number(nonce),number(price as u128),number(gas),item(recipient,128),
        number(amount),item(data,128),number(1),number(0),number(0)].concat(),192)
}
#[export_name="canister_update sign"]
pub extern "C" fn sign(){
 owner();let to=dest();assert!(to!=[0;20]);
 let digest=Keccak256::digest(payload(&arg(),&to));
 let mut msg=SIGN.to_vec();msg[OFFSET..OFFSET+32].copy_from_slice(&digest);
 manage("sign_with_ecdsa",&msg,true)
}
