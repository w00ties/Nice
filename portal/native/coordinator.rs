// Nice timer-driven, non-custodial checkpoint coordinator. No payment or signing keys.
include!("ic.rs");
#[link(wasm_import_module="ic0")]
extern "C" { fn time()->u64; fn global_timer_set(timestamp:u64)->u64; }
const LIMIT:u32=512;
const START:u64=5*PAGE;
const PERIOD:u64=900_000_000_000;
fn pos(n:u32)->u64{assert!(n>=1&&n<=LIMIT);START+(n-1)as u64*PAGE}
fn put(at:u64,n:u32){write(at,&n.to_le_bytes())}
fn caller()->(String,bool){
 unsafe{
  let mut p=[0u8;29];let len=msg_caller_size();assert!(len>1&&len<=29);
  msg_caller_copy(p.as_mut_ptr() as _,0,len);
  (hex(&p[..len as usize]),is_controller(p.as_ptr() as _,len)==1)
 }
}
fn controller(){assert!(caller().1)}
fn reporter(){let (id,admin)=caller();assert!(admin||id==string(32,num(24) as usize))}
fn arm(deadline:u64){
 write(8,&deadline.to_le_bytes());unsafe{global_timer_set(deadline);}
}
#[export_name="canister_init"]
fn init(){
 assert_eq!(arg(),"Nice/1");
 unsafe{assert_eq!(stable64_grow(5),0)}
 write(100,b"NICE1");
}
#[export_name="canister_post_upgrade"]
fn resume(){
 assert_eq!(string(100,5),"NICE1");
 let deadline=u64::from_le_bytes(read(8,8).try_into().unwrap());if deadline!=0{arm(deadline)}
}
#[export_name="canister_update set_observer"]
fn set_observer(){
 controller();let id=arg();
 assert!(id.is_empty()||((4..=58).contains(&id.len())&&id.len()%2==0&&id.bytes().all(|x|x.is_ascii_hexdigit()&&!x.is_ascii_uppercase())));
 put(24,id.len() as u32);write(32,id.as_bytes());reply("ok")
}
fn root_at(i:u32,idx:u32)->String{string(pos(i)+1024+idx as u64*512,128)}
fn index(root:&str)->(u64,u32){
 assert!(valid_hex(root)&&root!="0".repeat(128));
 let start=u32::from_str_radix(&h(root)[..4],16).unwrap();
 for k in 0..65536{
  let at=PAGE+((start+k)%65536)as u64*4;
  let v=num(at);if v==0{return(at,0)}
  let n=(v-1)/64+1;
  if root_at(n,(v-1)%64)==root{return(at,n)}
 }
 panic!()
}
fn seal(){
 let len=num(4);if len==0{return}
 let n=num(0)+1;
 let mut row:Vec<_>=(0..len).map(|i|h(&format!("Nice/leaf/1|{}",root_at(n,i)))).collect();
 while row.len()>1{
  row=row.chunks(2).map(|pair|h(&format!("Nice/node/1|{}|{}",pair[0],pair.last().unwrap()))).collect();
 }
 let top=h(&format!("Nice/batch/1|{len}|{}",row[0]));
 write(pos(n),top.as_bytes());put(0,n);put(4,0);arm(0)
}
#[export_name="canister_global_timer"]
fn tick(){seal()}
#[export_name="canister_update close"]
fn close(){controller();seal();reply(&num(0).to_string())}
fn offset(asset:&str)->u64{match asset{"BTC"=>160,"ETH"=>320,"SOL"=>480,_=>panic!()}}
fn checked(line:&str)->(&str,&str,&str){
 assert!(line.len()==261&&line.is_ascii());
 let parts:Vec<_>=line.split('|').collect();
 let [root,asset,digest]=parts.as_slice() else{panic!()};
 offset(asset);assert!(valid_hex(root)&&valid_hex(digest)&&*digest!="0".repeat(128));
 (root,asset,digest)
}
#[export_name="canister_update observe"]
fn observe(){
 reporter();let line=arg();let (root,_,_)=checked(&line);
 let (slot,found)=index(root);
 if found>0{return reply(&found.to_string())}
 let n=num(0)+1;let at=pos(n);let len=num(4);assert!(len<64);
 if len==0{
  unsafe{assert_eq!(stable64_grow(1),n as i64+4);arm(time()+PERIOD)}
 }
 write(at+1024+len as u64*512,line.as_bytes());
 put(at+128,len+1);put(slot,(n-1)*64+len+1);put(4,len+1);
 if len==63{seal()}
 reply(&n.to_string())
}
#[export_name="canister_update attest"]
fn attest(){
 reporter();let a=arg();
 let (s,line)=a.split_once('|').unwrap();
 let n:u32=s.parse().unwrap();assert!(n<=num(0));
 let (record,reference)=line.split_once(':').unwrap();
 let (root,asset,digest)=checked(record);
 let (tx,signer)=reference.split_once(':').unwrap();
 assert!(tx.len()<=90&&signer.len()<=90&&tx.bytes().chain(signer.bytes()).all(|b|b.is_ascii_alphanumeric()));
 match asset{
  "BTC"=>assert!(tx.len()==64&&signer.is_empty()),
  "ETH"=>assert!(tx.len()==66&&signer.len()==42&&tx.starts_with("0x")&&signer.starts_with("0x")),
  "SOL"=>assert!(tx.len()>=64&&signer.len()>=32),
  _=>panic!()
 }
 let at=pos(n);assert_eq!(string(at,128),root);
 let target=at+offset(asset);
 let loc=target+35000+offset(asset);
 if num(target)==0{
  write(target+4,digest.as_bytes());put(target,1);
  put(loc,reference.len()as u32);write(loc+4,reference.as_bytes())
 }else{assert_eq!(string(target+4,128),digest);assert_eq!(string(loc+4,num(loc)as usize),reference)}
 reply("ok")
}
#[export_name="canister_update find"]
fn find(){reply(&index(&arg()).1.to_string())}
#[export_name="canister_update status"]
fn status(){reply(&format!("{}|{}",num(0),num(4)))}
#[export_name="canister_update batch"]
fn batch(){
 let n:u32=arg().parse().unwrap();assert!(n<=num(0));let at=pos(n);
 let mut data=string(at,128);
 for asset in ["BTC","ETH","SOL"]{
  let p=at+offset(asset);
  data.push('|');if num(p)==1{
   let loc=p+35000+offset(asset);
   data.push_str(&string(p+4,128));data.push(':');data.push_str(&string(loc+4,num(loc)as usize))
  }else{data.push('-')}
 }
 for i in 0..num(at+128){data.push('\n');data.push_str(&string(at+1024+i as u64*512,261))}
 reply(&data)
}
