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
pub async fn http_forward(url:&reqwest::Url)->anyhow::Result<SocketAddr>{
 let host=url.host_str().ok_or_else(||io::Error::other("Invalid broker URL"))?.to_string();let port=url.port_or_known_default().ok_or_else(||io::Error::other("Invalid broker port"))?;
 type Cache=Mutex<HashMap<(String,u16),SocketAddr>>;
 static CACHE:OnceLock<Cache>=OnceLock::new();let mut cache=CACHE.get_or_init(||Mutex::new(HashMap::new())).lock().await;
 let key=(host.clone(),port);if let Some(addr)=cache.get(&key){return Ok(*addr);}anyhow::ensure!(cache.len()<32,"Too many Geph broker destinations");
 let listener=TcpListener::bind("127.0.0.1:0").await?;let addr=listener.local_addr()?;let host=Arc::new(host);
 geph5_rt::spawn(async move{while let Ok((mut client,_))=listener.accept().await{let host=host.clone();geph5_rt::spawn(async move{if let Ok(mut upstream)=connect(&host,port).await{let _=tokio::io::copy_bidirectional(&mut client,&mut upstream).await;}}).detach();}}).detach();
 cache.insert(key,addr);Ok(addr)
}
