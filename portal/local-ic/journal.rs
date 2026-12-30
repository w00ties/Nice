// Single-order QR5 local test registry, independent of the fee service.
// Stable memory survives upgrades. All state reads are replicated updates.
// Only the public part of the declaration is accepted.
use sha3::{Sha3_512,Sha3_256,Digest};
include!("messages.rs");
#[link(wasm_import_module="ic0")]
extern "C" {
 fn msg_arg_data_size()->u32;
 fn msg_arg_data_copy(dst:u32,at:u32,len:u32);
 fn msg_reply_data_append(p:u32,n:u32);
 fn msg_reply();
 fn stable64_size()->u64;
 fn stable64_grow(n:u64)->i64;
 fn stable64_read(dst:u64,at:u64,n:u64);
 fn stable64_write(at:u64,src:u64,n:u64);
 fn is_controller(src:u32,n:u32)->u32;
 fn msg_caller_size()->u32;
 fn msg_caller_copy(p:u32,at:u32,n:u32);
 fn call_new(c:u32,n:u32,m:u32,l:u32,r:u32,re:u32,j:u32,je:u32);
 fn call_data_append(p:u32,n:u32);
 fn call_cycles_add128(hi:u64,lo:u64);
 fn call_perform()->u32;
 fn msg_reject_msg_size()->u32;
 fn msg_reject_msg_copy(dst:u32,at:u32,n:u32);
}
const TEXT:&[u8]=b"DIDL\0\x01\x71";
const BLOB:&[u8]=b"DIDL\x01\x6d\x7b\x01\x00";
const PAGE:u64=65536;
const MAX:u32=128;
fn bytes()->Vec<u8>{
 unsafe{let n=msg_arg_data_size();assert!(n<=48000);let mut v=vec![0;n as usize];msg_arg_data_copy(v.as_mut_ptr() as _,0,n);v}
}
fn arg()->String{
 let v=bytes();assert!(v.starts_with(TEXT));
 let mut i=TEXT.len();let mut n=0;
 for shift in [0,7,14]{let b=v[i];i+=1;n|=((b&127) as usize)<<shift;if b<128{break}}
 assert_eq!(n,v.len()-i);String::from_utf8(v[i..].to_vec()).unwrap()
}
fn out(prefix:&[u8],data:&[u8]){
 let mut b=prefix.to_vec();let mut n=data.len();
 while n>=128{b.push(128|n as u8);n>>=7}
 b.push(n as u8);b.extend_from_slice(data);
 unsafe{msg_reply_data_append(b.as_ptr() as _,b.len() as _);msg_reply()}
}
fn reply(s:&str){out(TEXT,s.as_bytes())}
fn read(pos:u64,len:usize)->Vec<u8>{let mut v=vec![0;len];unsafe{stable64_read(v.as_mut_ptr() as _,pos,len as _)};v}
fn write(pos:u64,v:&[u8]){unsafe{stable64_write(pos,v.as_ptr() as _,v.len() as _)}}
fn num(at:u64)->u32{u32::from_le_bytes(read(at,4).try_into().unwrap())}
fn string(at:u64,n:usize)->String{String::from_utf8(read(at,n)).unwrap()}
fn registry()->String{string(8,num(4) as usize)}
fn hex(bytes:&[u8])->String{
 const ALPH:&[u8]=b"0123456789abcdef";
 let mut v=Vec::new();for &b in bytes{v.push(ALPH[(b>>4)as usize]);v.push(ALPH[(b&15)as usize])}
 String::from_utf8(v).unwrap()
}
fn h(s:&str)->String{hex(&Sha3_512::digest(s.as_bytes()))}
fn valid_hex(s:&str)->bool{s.len()==128&&s.bytes().all(|x|x.is_ascii_digit()||(b'a'..=b'f').contains(&x))}
fn b64(s:&str)->bool{s.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'+'||b==b'/')}
fn pk(s:&str)->bool{s.len()==112&&s.starts_with("MFAwCwYJYIZIAWUDBAMeA0EA")&&s.ends_with("==")&&b64(&s[..110])&&b"AQgw".contains(&s.as_bytes()[109])}
fn auth(s:&str)->bool{s.len()==39724&&s.ends_with('=')&&b64(&s[..39723])}
fn digest(raw:&str)->String{
 assert!(raw.is_ascii()&&raw.len()<=46500);
 let mut ids=Vec::new();let mut rows=Vec::new();
 for row in raw.split('\n'){
  let f:Vec<&str>=row.split('|').collect();assert!(ids.len()<8);
  match f.as_slice(){
   ["register",id,key,stop,seal]=>{
     assert!(pk(key)&&pk(stop)&&key!=stop&&valid_hex(seal));
     assert_eq!(h(&format!(r#"["QR4","id","{key}","{stop}"]"#)),*id);
   },
   ["rotate",_,key,prior,seal,sig]=>assert!(!raw.contains('\n')&&pk(key)&&valid_hex(prior)&&valid_hex(seal)&&auth(sig)),
   ["revoke",_,by,sig]=>assert!(!raw.contains('\n')&&(*by=="emergency"||*by=="active")&&auth(sig)),
   _=>panic!()
  }
  assert!(valid_hex(f[1])&&!ids.contains(&f[1]));ids.push(f[1]);
  rows.push(format!("[\"{}\"]",f.join("\",\"")));
 }
 h(&format!(r#"["QR5","order",[{}]]"#,rows.join(",")))
}
fn id(n:u32)->String{string(n as u64*PAGE,128)}
fn root(n:u32)->String{
 if n==0{return h(&format!(r#"["QR5","genesis","fusion-regtest","{}"]"#,registry()))}
 string(n as u64*PAGE+128,128)
}
#[export_name="canister_init"]
pub extern "C" fn init(){
 let site=arg();assert!((5..=64).contains(&site.len())&&site.bytes().all(|c|c.is_ascii_lowercase()||c.is_ascii_digit()||c==45));
 unsafe{assert_eq!(stable64_grow(1),0)};
 write(4,&(site.len() as u32).to_le_bytes());write(8,site.as_bytes())
}
#[export_name="canister_update append"]
pub extern "C" fn append(){
 let raw=arg();let order=digest(&raw);
 let last=num(0);
 for i in 1..=last{if id(i)==order{return reply(&i.to_string())}}
 let n=last+1;assert!(n<=MAX);
 let leaf=h(&format!(r#"["QR5","leaf","{order}"]"#));
 let top=h(&format!(r#"["QR5","checkpoint","fusion-regtest","{}",{n},"{}",1,"{leaf}"]"#,registry(),root(last)));
 let at=n as u64*PAGE;unsafe{assert_eq!(stable64_grow(1),n as i64)}
 write(at,order.as_bytes());write(at+128,top.as_bytes());write(at+256,&(raw.len() as u32).to_le_bytes());
 write(at+260,raw.as_bytes());write(0,&n.to_le_bytes());reply(&n.to_string());
}
#[export_name="canister_update head"]
pub extern "C" fn head(){let n=num(0);reply(&format!("{}|{n}|{}",registry(),root(n)))}
#[export_name="canister_update entry"]
pub extern "C" fn entry(){
 let n:u32=arg().parse().unwrap();assert!(n>0&&n<=num(0));let at=n as u64*PAGE;
 reply(&format!("{}\n{}",root(n),string(at+260,num(at+256) as usize)))
}
#[export_name="canister_update lookup"]
pub extern "C" fn lookup(){
 let which=arg();assert!(valid_hex(&which));for i in 1..=num(0){if id(i)==which{return reply(&i.to_string())}}reply("0")
}
// Controller-only management tests. Caller chooses a fixed test case,
// never a signing path, recipient, message or transaction.
#[export_name="canister_update probe"]
pub extern "C" fn probe(){
 unsafe{
  let mut p=[0u8;29];let len=msg_caller_size();assert!(len<=29&&len>1);
  msg_caller_copy(p.as_mut_ptr() as _,0,len);assert_eq!(is_controller(p.as_ptr() as _,len),1);
  let which:usize=arg().parse().unwrap();let (method,template,at)=CALLS[which];let mut input=template.to_vec();
  let last=num(0);assert!(last>0);
  if at!=0{let message=format!("QRecovery/local/signature-check/{}/{last}/{}",registry(),root(last));
   input[at..at+32].copy_from_slice(&Sha3_256::digest(message.as_bytes()));}
  call_new(0,0,method.as_ptr() as _,method.len() as _,ok as usize as u32,0,reject as usize as u32,0);
  call_data_append(input.as_ptr() as _,input.len() as _);
  if at!=0{call_cycles_add128(0,30_000_000_000)}
  assert_eq!(call_perform(),0)
 }
}
extern "C" fn ok(_:u32){let mut b=vec![0];b.extend(bytes());out(BLOB,&b)}
extern "C" fn reject(_:u32){
 unsafe{let n=msg_reject_msg_size().min(500);let mut b=vec![1;n as usize+1];msg_reject_msg_copy(b.as_mut_ptr().add(1) as _,0,n);out(BLOB,&b)}
}
