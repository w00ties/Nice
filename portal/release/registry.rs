// QR6 isolated, controller-admitted registry. No transaction signing keys.
use sha3::{Sha3_512,Digest};
#[link(wasm_import_module="ic0")]
extern "C" {
 fn msg_arg_data_size()->u32;
 fn msg_arg_data_copy(dst:u32,at:u32,len:u32);
 fn msg_reply_data_append(p:u32,n:u32);
 fn msg_reply();
 fn stable64_grow(n:u64)->i64;
 fn stable64_read(dst:u64,at:u64,n:u64);
 fn stable64_write(at:u64,src:u64,n:u64);
 fn is_controller(src:u32,n:u32)->u32;
 fn msg_caller_size()->u32;
 fn msg_caller_copy(p:u32,at:u32,n:u32);

}
const TEXT:&[u8]=b"DIDL\0\x01\x71";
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
   _=>panic!()
  }
  assert!(valid_hex(f[1])&&!ids.contains(&f[1]));ids.push(f[1]);
  rows.push(format!("[\"{}\"]",f.join("\",\"")));
 }
 h(&format!(r#"["QR6","order",[{}]]"#,rows.join(",")))
}
fn id(n:u32)->String{string(n as u64*PAGE,128)}
fn root(n:u32)->String{
 if n==0{return h(&format!(r#"["QR6","genesis","qr6-mainnet-sha3-512-slh-shake-256s","{}"]"#,registry()))}
 string(n as u64*PAGE+128,128)
}
#[export_name="canister_init"]
pub extern "C" fn init(){
 let site=arg();assert!(site.starts_with("qr6-"));assert!((5..=64).contains(&site.len())&&site.bytes().all(|c|c.is_ascii_lowercase()||c.is_ascii_digit()||c==45));
 unsafe{assert_eq!(stable64_grow(1),0)};
 write(4,&(site.len() as u32).to_le_bytes());write(8,site.as_bytes())
}
fn controller(){
 unsafe{
  let mut p=[0u8;29];let len=msg_caller_size();assert!(len>1&&len<=29);
  msg_caller_copy(p.as_mut_ptr() as _,0,len);assert_eq!(is_controller(p.as_ptr() as _,len),1)
 }
}
#[export_name="canister_update admit"]
pub extern "C" fn append(){
 controller();
 let request=arg();
 let (meta,body)=request.split_once('\n').unwrap();
 let (payment,route)=meta.split_once('|').unwrap();
 assert!(matches!(route,"BTC"|"ETH"|"SOL"|"ALL"));
 assert!(valid_hex(payment)&&payment!="0".repeat(128));
 let raw=body.to_owned();
 let order=digest(&raw);
 let last=num(0);
 for i in 1..=last{
  let used=string(i as u64*PAGE+48000,128);
  if id(i)==order{assert_eq!(used,payment);assert_eq!(string(i as u64*PAGE+48128,3),route);return reply(&i.to_string())}
  assert_ne!(used,payment);
 }
 // Reject overlapping initial enrollment even when submitted in another group.
 if raw.starts_with("register|"){
  for i in 1..=last{
   let at=i as u64*PAGE;
   let len=num(at+256) as usize;
   assert!(len<=8192);
   let before=string(at+260,len);
   for r in raw.lines(){let key=&r[..137];assert!(!before.lines().any(|x|x.starts_with(key)))}
  }
 }
 let n=last+1;assert!(n<=MAX);
 let leaf=h(&format!(r#"["QR6","leaf","{order}"]"#));
 let top=h(&format!(r#"["QR6","checkpoint","qr6-mainnet-sha3-512-slh-shake-256s","{}",{n},"{}",1,"{leaf}"]"#,registry(),root(last)));
 let at=n as u64*PAGE;unsafe{assert_eq!(stable64_grow(1),n as i64)}
 write(at+48128,route.as_bytes());
 write(at+48000,payment.as_bytes());write(at,order.as_bytes());write(at+128,top.as_bytes());write(at+256,&(raw.len() as u32).to_le_bytes());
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
// One bounded reply keeps history reads independent of the number of network round trips.
#[export_name="canister_update snapshot"]
pub extern "C" fn snapshot(){
 let n=num(0);
 let mut s=format!("{}|{n}|{}",registry(),root(n));
 for i in 1..=n{
  let at=i as u64*PAGE;
  let len=num(at+256) as usize;assert!(len<=8192);
  s.push_str(&format!("\n\n{}\n{}",root(i),string(at+260,len)));
 }
 reply(&s)
}
fn progress(i:u32)->String{
 let at=i as u64*PAGE;
 let done=if num(at+48132)==1{string(at+48136,128)}else{"-".to_string()};
 format!("{}|{}|{}|{}",i,id(i),string(at+48128,3),done)
}
#[export_name="canister_update queue"]
pub extern "C" fn queue(){
 reply(&(1..=num(0)).map(progress).collect::<Vec<_>>().join("\n"))
}
// Controller attestation only. The receipt verifier must still check native chain evidence.
#[export_name="canister_update complete"]
pub extern "C" fn complete(){
 controller();
 let input=arg();
 let items:Vec<_>=input.split('|').collect();
 let [index,order,top,route,digest]=items.as_slice() else {panic!()};
 let n:u32=index.parse().unwrap();assert!(n>0&&n<=num(0));
 let at=n as u64*PAGE;
 assert!(id(n)==*order&&root(n)==*top&&string(at+48128,3)==*route);
 assert!(valid_hex(digest)&&*digest!="0".repeat(128));
 if num(at+48132)==1{assert_eq!(string(at+48136,128),*digest)}
 else{write(at+48136,digest.as_bytes());write(at+48132,&1u32.to_le_bytes())}
 reply(&progress(n))
}
