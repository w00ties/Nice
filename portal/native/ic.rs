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
fn hex(bytes:&[u8])->String{
 const ALPH:&[u8]=b"0123456789abcdef";
 let mut v=Vec::new();for &b in bytes{v.push(ALPH[(b>>4)as usize]);v.push(ALPH[(b&15)as usize])}
 String::from_utf8(v).unwrap()
}
fn h(s:&str)->String{hex(&Sha3_512::digest(s.as_bytes()))}
fn valid_hex(s:&str)->bool{s.len()==128&&s.bytes().all(|x|x.is_ascii_digit()||(b'a'..=b'f').contains(&x))}
