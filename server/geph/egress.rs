//! FreedomGate-owned, authenticated loopback SOCKS egress. No direct fallback.
use std::{collections::HashMap,io,net::{IpAddr,SocketAddr},sync::{OnceLock,Arc}};
use tokio::{io::{AsyncReadExt,AsyncWriteExt},net::{TcpStream,TcpListener},sync::Mutex};
#[derive(serde::Deserialize,Clone)]
struct Upstream {port:u16,username:String,password:String}
fn settings()->io::Result<Upstream>{
 static VALUE:OnceLock<Result<Upstream,()>>=OnceLock::new();
 VALUE.get_or_init(||{
  let file=std::env::var_os("FG_GEPH_EGRESS_FILE").ok_or(())?;
  let data=std::fs::read(file).map_err(|_|())?;if data.len()>4096{return Err(());}
  let value:Upstream=serde_json::from_slice(&data).map_err(|_|())?;
  if value.port==0 || value.username.is_empty() || value.username.len()>255 || value.password.is_empty() || value.password.len()>255{return Err(());}
  Ok(value)
 }).clone().map_err(|_|io::Error::other("FreedomGate Geph egress is unavailable"))
}
pub async fn connect(host:&str,port:u16)->io::Result<TcpStream>{
 tokio::time::timeout(std::time::Duration::from_secs(20),async{
  let cfg=settings()?;let mut stream=TcpStream::connect(("127.0.0.1",cfg.port)).await?;
  stream.write_all(&[5,1,2]).await?;let mut ack=[0;2];stream.read_exact(&mut ack).await?;
  if ack!=[5,2]{return Err(io::Error::other("Geph egress authentication required"));}
  let mut auth=vec![1,cfg.username.len() as u8];auth.extend(cfg.username.as_bytes());auth.push(cfg.password.len() as u8);auth.extend(cfg.password.as_bytes());stream.write_all(&auth).await?;stream.read_exact(&mut ack).await?;
  if ack!=[1,0]{return Err(io::Error::other("Geph egress authentication failed"));}
  let mut request=vec![5,1,0];
  match host.parse::<IpAddr>(){
   Ok(IpAddr::V4(ip))=>{request.push(1);request.extend(ip.octets());},
   Ok(IpAddr::V6(ip))=>{request.push(4);request.extend(ip.octets());},
   Err(_)=>{if host.is_empty() || host.len()>255{return Err(io::Error::other("Invalid Geph egress host"));}request.extend([3,host.len() as u8]);request.extend(host.as_bytes());}
  }
  request.extend(port.to_be_bytes());stream.write_all(&request).await?;
  let mut header=[0;4];stream.read_exact(&mut header).await?;
  if header[0]!=5 || header[1]!=0 || header[2]!=0{return Err(io::Error::other("Geph egress connection rejected"));}
  let size=match header[3]{1=>4,4=>16,3=>stream.read_u8().await? as usize,_=>return Err(io::Error::other("Invalid Geph egress response"))};
  let mut bound=vec![0;size+2];stream.read_exact(&mut bound).await?;Ok(stream)
 }).await.map_err(|_|io::Error::new(io::ErrorKind::TimedOut,"Geph egress timed out"))?
}
// Keep the URL's TLS identity and Host separate from its TCP destination.
async fn dial_http_target_with<T,F,Fut>(host:&str,port:u16,fixed:Option<&[SocketAddr]>,mut dial:F)->io::Result<T>
where F:FnMut(String,u16)->Fut,Fut:std::future::Future<Output=io::Result<T>> {
    match fixed {
        None=>dial(host.to_owned(),port).await,
        Some([])=>Err(io::Error::new(io::ErrorKind::InvalidInput,"Broker DNS override contains no addresses")),
        Some(addresses)=>{
            let mut last=None;
            for address in addresses {
                match dial(address.ip().to_string(),address.port()).await {
                    Ok(stream)=>return Ok(stream),
                    Err(error)=>last=Some(error),
                }
            }
            Err(last.unwrap_or_else(||io::Error::other("Broker DNS override is unavailable")))
        }
    }
}

// A SOCKS success can precede the real upstream dial in mihomo. Only replay
// one complete ClientHello, before any server byte or application data crosses.
fn replayable_client_hello(record:&[u8])->bool {
    record.len()>=9 && record[0]==22 && record[1]==3 && record[5]==1
        && u16::from_be_bytes([record[3],record[4]]) as usize==record.len()-5
        && (((record[6] as usize)<<16)|((record[7] as usize)<<8)|record[8] as usize)+4==record.len()-5
}
async fn splice_http(mut client:TcpStream,host:&str,port:u16,fixed:Option<&[SocketAddr]>,tls:bool)->io::Result<()> {
    let mut prefix=Vec::new();
    if tls && fixed.is_some_and(|values|values.len()>1) {
        let mut header=[0;5];client.read_exact(&mut header).await?;
        let size=u16::from_be_bytes([header[3],header[4]]) as usize;
        if size>18*1024{return Err(io::Error::new(io::ErrorKind::InvalidData,"Broker TLS record exceeds limit"));}
        prefix.extend(header);prefix.resize(5+size,0);client.read_exact(&mut prefix[5..]).await?;
        if replayable_client_hello(&prefix) {
            let mut last=None;
            for address in fixed.unwrap() {
                let attempt=tokio::time::timeout(std::time::Duration::from_secs(20),async {
                    let mut upstream=connect(&address.ip().to_string(),address.port()).await?;
                    upstream.write_all(&prefix).await?;
                    let first=upstream.read_u8().await?;
                    Ok::<_,io::Error>((upstream,first))
                }).await;
                match attempt {
                    Ok(Ok((mut upstream,first)))=>{
                        client.write_all(&[first]).await?;
                        tokio::io::copy_bidirectional(&mut client,&mut upstream).await?;
                        return Ok(());
                    }
                    Ok(Err(error))=>last=Some(error),
                    Err(_)=>last=Some(io::Error::new(io::ErrorKind::TimedOut,"Broker TLS destination timed out")),
                }
            }
            return Err(last.unwrap_or_else(||io::Error::other("Broker DNS override is unavailable")));
        }
        // Fragmented or unrecognized handshakes remain opaque. Never replay
        // arbitrary buffered data or a request whose execution is unknown.
    }
    let mut upstream=dial_http_target_with(host,port,fixed,|host,port|async move{connect(&host,port).await}).await?;
    if !prefix.is_empty(){upstream.write_all(&prefix).await?;}
    tokio::io::copy_bidirectional(&mut client,&mut upstream).await?;
    Ok(())
}

pub async fn http_forward(url:&reqwest::Url)->anyhow::Result<SocketAddr>{
    http_forward_fixed(url,None).await
}

pub async fn http_forward_fixed(url:&reqwest::Url,fixed:Option<&[SocketAddr]>)->anyhow::Result<SocketAddr>{
    // reqwest skips DNS overrides for literal IP URLs. Reject them instead of
    // allowing an HTTP connection to bypass the authenticated managed egress.
    anyhow::ensure!(url.domain().is_some(),"Geph broker HTTP endpoints require a DNS name");
    let host=url.host_str().ok_or_else(||io::Error::other("Invalid broker URL"))?.to_string();
    let port=url.port_or_known_default().ok_or_else(||io::Error::other("Invalid broker port"))?;
    let tls=url.scheme()=="https";
    anyhow::ensure!(!matches!(fixed,Some([])),"Broker DNS override contains no addresses");
    // Distinct fixed destination lists must never reuse the ordinary DNS path.
    type Cache=Mutex<HashMap<(String,u16,bool,Option<Vec<SocketAddr>>),SocketAddr>>;
    static CACHE:OnceLock<Cache>=OnceLock::new();
    let mut cache=CACHE.get_or_init(||Mutex::new(HashMap::new())).lock().await;
    let fixed=fixed.map(<[SocketAddr]>::to_vec);let key=(host.clone(),port,tls,fixed.clone());
    if let Some(addr)=cache.get(&key){return Ok(*addr);}
    anyhow::ensure!(cache.len()<32,"Too many Geph broker destinations");
    let listener=TcpListener::bind("127.0.0.1:0").await?;
    let addr=listener.local_addr()?;let host=Arc::new(host);let fixed=Arc::new(fixed);
    geph5_rt::spawn(async move{
        while let Ok((client,_))=listener.accept().await {
            let host=host.clone();let fixed=fixed.clone();
            geph5_rt::spawn(async move{
                let _=splice_http(client,&host,port,fixed.as_ref().as_deref(),tls).await;
            }).detach();
        }
    }).detach();
    cache.insert(key,addr);Ok(addr)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_complete_client_hello_is_replayable(){
        let complete=[22,3,1,0,8,1,0,0,4,0,0,0,0];assert!(replayable_client_hello(&complete));
        let mut other=complete;other[0]=23;assert!(!replayable_client_hello(&other));
        other=complete;other[5]=2;assert!(!replayable_client_hello(&other));
        other=complete;other[8]=8;assert!(!replayable_client_hello(&other));
        assert!(!replayable_client_hello(&[]));
    }
    #[tokio::test]
    async fn fixed_addresses_bypass_dns_and_retry_only_the_given_ipv4_ipv6_destinations(){
        let fixed=["192.0.2.1:8443".parse().unwrap(),"[2001:db8::2]:443".parse().unwrap()];
        let calls=std::sync::Mutex::new(Vec::new());
        let result=dial_http_target_with("unresolvable.invalid",443,Some(&fixed),|host,port|{
            calls.lock().unwrap().push((host.clone(),port));
            async move{if host=="192.0.2.1"{Err(io::Error::from(io::ErrorKind::ConnectionRefused))}else{Ok(())}}
        }).await;
        assert!(result.is_ok());
        assert_eq!(*calls.lock().unwrap(),vec![("192.0.2.1".to_string(),8443),("2001:db8::2".to_string(),443)]);
    }
    #[tokio::test]
    async fn unavailable_override_never_falls_back_to_the_hostname(){
        assert!(http_forward(&reqwest::Url::parse("https://127.0.0.1/").unwrap()).await.is_err());
        let fixed=["192.0.2.1:443".parse().unwrap()];let mut calls=0;
        let result:io::Result<()>=dial_http_target_with("unresolvable.invalid",443,Some(&fixed),|host,_|{calls+=1;assert_eq!(host,"192.0.2.1");async{Err(io::Error::from(io::ErrorKind::ConnectionRefused))}}).await;
        assert!(result.is_err());assert_eq!(calls,1);
        let result:io::Result<()>=dial_http_target_with("unresolvable.invalid",443,Some(&[]),|_,_|{calls+=1;async{Ok(())}}).await;
        assert!(result.is_err());assert_eq!(calls,1);
    }
    #[tokio::test]
    async fn absent_override_keeps_remote_hostname_resolution(){
        let result=dial_http_target_with("ordinary.example",443,None,|host,port|async move{Ok((host,port))}).await.unwrap();
        assert_eq!(result,("ordinary.example".to_string(),443));
    }
}
