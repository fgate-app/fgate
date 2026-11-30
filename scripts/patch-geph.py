#!/usr/bin/env python3
"""Patch only the pinned Geph client networking chokepoints; fail on drift."""
import pathlib,shutil,sys
ROOT=pathlib.Path(__file__).resolve().parents[1]
def replace(path,old,new):
 source=path.read_text()
 if source.count(old)!=1:raise ValueError('Geph source patch does not match: '+str(path.name))
 path.write_text(source.replace(old,new))
def patch(root):
 client=pathlib.Path(root)/'binaries/geph5-client/src'
 replace(client.parent/'Cargo.toml','crate-type = ["lib", "staticlib", "cdylib"]','crate-type = ["lib"]')
 shutil.copy2(ROOT/'server/geph/egress.rs',client/'fg_egress.rs')
 replace(client/'lib.rs','mod broker;','mod broker;\nmod fg_egress;')
 replace(client/'bound_dialer.rs','async fn connect_bound(dest: SocketAddr) -> std::io::Result<tokio::net::TcpStream> {','''async fn connect_bound(dest: SocketAddr) -> std::io::Result<tokio::net::TcpStream> {
    return crate::fg_egress::connect(&dest.ip().to_string(), dest.port()).await;
    #[allow(unreachable_code)]
''')
 replace(client/'bound_dialer.rs','pub async fn udp_socket_v4() -> std::io::Result<tokio::net::UdpSocket> {','''pub async fn udp_socket_v4() -> std::io::Result<tokio::net::UdpSocket> {
    return Err(std::io::Error::other("Direct UDP egress is disabled by FreedomGate"));
    #[allow(unreachable_code)]
''')
 replace(client/'broker/http_client.rs',"    if !binding {",'''    return Ok(Some(vec![crate::fg_egress::http_forward_fixed(url,fixed).await?]));
    #[allow(unreachable_code)]
    if !binding {''')
 replace(client/'broker/fronted_http.rs','let url = reqwest::Url::parse(&self.url)', 'let mut url = reqwest::Url::parse(&self.url)')
 replace(client/'broker/fronted_http.rs','let mut request_builder = client.post(url)', 'url.set_port(None).map_err(|_| anyhow::anyhow!("Invalid broker URL"))?;\n        let mut request_builder = client.post(url)')
 # This metadata endpoint must follow the same transport as broker/bridges.
 replace(client/'device_metadata.rs','if crate::bound_dialer::binding_active() {','''if true {
        let url=reqwest::Url::parse("https://checkip.amazonaws.com")?;
        let forwarded=crate::fg_egress::http_forward(&url).await?;
        builder=builder.dns_resolver(std::sync::Arc::new(crate::broker::fronted_http::OverrideDnsResolve(vec![forwarded])));
    } else if crate::bound_dialer::binding_active() {''')
 # Module updates belong to FreedomGate, not the embedded client's RPC API.
 replace(client/'updates.rs','pub async fn get_update_manifest() -> anyhow::Result<(serde_json::Value, String)> {','''pub async fn get_update_manifest() -> anyhow::Result<(serde_json::Value, String)> {
    anyhow::bail!("Geph updates are managed by FreedomGate");
    #[allow(unreachable_code)]
''')
if __name__=='__main__':patch(sys.argv[1])
