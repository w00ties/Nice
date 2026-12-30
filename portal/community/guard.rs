// Header page: virtual clocks at 512/520. Batch area: tickets end before
// 26400, session digests at 27000, public references at 32000..40192.
// No modification to legacy roots, tickets, keys, operator or official receipts.
fn clock(at:u64)->u64 { u64::from_le_bytes(read(at,8).try_into().unwrap()) }
fn consume(at:u64, spacing:u64, burst:u64)->bool {
    let now=unsafe{time()};
    let next=clock(at).max(now);
    if next>now+spacing*(burst-1) { return false; }
    write(at,&(next+spacing).to_le_bytes());true
}
fn session()->Vec<u8>{
    let (who,_)=caller();
    assert!(who.len()==58 && who.ends_with("02"));
    Sha256::digest(who.as_bytes()).to_vec()
}
fn accept_root(at:u64,len:u32,id:&[u8])->bool{
    let offset=at+27000;
    if (0..len).any(|i|read(offset+32*i as u64,32)==id) {return false;}
    if !consume(512,1_200_000_000_000,8){return false;}

    true
}
fn reference(n:u32,c:&str,i:u64)->u64{pos(n)+32000+slot(c)*2048+i*512}
fn digits(s:&str,k:usize)->bool{
    s.len()==k && s.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))
}
fn b58(s:&str)->bool{
    s.bytes().all(|b|b"123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz".contains(&b))
}
#[export_name="canister_update suggest"]
fn suggest(){
    enabled();budget();
    let a=arg();assert!(a.len()<320);
    let parts=a.split('|').collect::<Vec<_>>();
    assert_eq!(parts.len(),5);
    let n=sealed(parts[0]);assert_eq!(parts[0],n.to_string());let c=parts[1];let id=parts[3];let payer=parts[4];
    assert_eq!(parts[2],string(pos(n),128));
    assert!(match c{
        "ICP"=>digits(id,24)&&payer.is_empty(),
        "BTC"=>digits(id,64)&&payer.is_empty(),
        "ETH"=>id.starts_with("0x")&&digits(&id[2..],64)&&payer.starts_with("0x")&&digits(&payer[2..],40),
        "SOL"=>(80..=90).contains(&id.len())&&b58(id)&&(32..=44).contains(&payer.len())&&b58(payer),
        _=>false
    });
    let who=session();
    let now=unsafe{time()};let mut target=None;
    for i in 0..4{
        let at=reference(n,c,i);
        let existing=get(at);
        if existing==a {return reply("known")}
        if read(at+352,32)==who&&clock(at+400)+PERIOD>now{return reply("limited")}
        if target.is_none()&&(existing.is_empty()||clock(at+400)+7*PERIOD<=now){target=Some(at);}
    }
    let Some(at)=target else{return reply("full")};
    if !consume(520,900_000_000_000,8){return reply("limited")}
    save(at,&a);write(at+352,&who);write(at+400,&now.to_le_bytes());reply("submitted")
}
#[export_name="canister_update suggestions"]
fn suggestions(){
    let n=sealed(&arg());let mut all=Vec::new();
    for c in ["ETH","BTC","SOL","ICP"]{
        for i in 0..4{
            let v=get(reference(n,c,i));
            if !v.is_empty(){all.push(v)}
        }
    }
    reply(&all.join("\n"))
}
