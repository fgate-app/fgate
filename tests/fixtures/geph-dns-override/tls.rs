pub mod tls_tests {
    use std::{net::SocketAddr,sync::Arc,time::Duration};
    struct LocalDns(SocketAddr);
    impl reqwest::dns::Resolve for LocalDns {
        fn resolve(&self,_:reqwest::dns::Name)->reqwest::dns::Resolving {
            let addr=self.0;
            Box::pin(async move {let result:Box<dyn Iterator<Item=SocketAddr>+Send>=Box::new(std::iter::once(addr));Ok(result)})
        }
    }
    async fn request(url:&reqwest::Url,forward:SocketAddr,cert:&[u8])->Result<serde_json::Value,reqwest::Error>{
        let text=reqwest::Client::builder().no_proxy().timeout(Duration::from_secs(30))
            .add_root_certificate(reqwest::Certificate::from_pem(cert).unwrap())
            .dns_resolver(Arc::new(LocalDns(forward))).build().unwrap()
            .post(url.clone()).header("Host","broker.fixture.invalid").body("{}").send().await?.text().await?;
        Ok(serde_json::from_str(&text).unwrap())
    }
    pub async fn fixed_ipv4_ipv6_tls_and_host_and_cache_do_not_fall_back_to_dns(){
        let path=std::env::var("FG_GEPH_DNS_FIXTURE").expect("Run via the isolated Node TLS fixture");
        let config:serde_json::Value=serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
        let cert=std::fs::read(config["cert"].as_str().unwrap()).unwrap();
        let v4:SocketAddr=format!("127.0.0.1:{}",config["ipv4"].as_u64().unwrap()).parse().unwrap();
        let v6:SocketAddr=format!("[::1]:{}",config["ipv6"].as_u64().unwrap()).parse().unwrap();
        let bad:SocketAddr=format!("127.0.0.2:{}",config["closed"].as_u64().unwrap()).parse().unwrap();
        let url=reqwest::Url::parse("https://front.fixture.invalid/").unwrap();
        let ordinary=crate::adapter::http_forward(&url).await.unwrap();
        let a=crate::adapter::http_forward_fixed(&url,Some(&[v4])).await.unwrap();
        let b=crate::adapter::http_forward_fixed(&url,Some(&[v6])).await.unwrap();
        assert_ne!(a,ordinary);assert_ne!(a,b);
        let clear_url=reqwest::Url::parse("http://front.fixture.invalid:443/").unwrap();
        assert_ne!(a,crate::adapter::http_forward_fixed(&clear_url,Some(&[v4])).await.unwrap());
        assert_eq!(a,crate::adapter::http_forward_fixed(&url,Some(&[v4])).await.unwrap());
        for forward in [a,b,crate::adapter::http_forward_fixed(&url,Some(&[bad,v6])).await.unwrap()]{
            let value=request(&url,forward,&cert).await.unwrap();
            assert_eq!(value["sni"],"front.fixture.invalid");assert_eq!(value["host"],"broker.fixture.invalid");
        }
        let ordinary_url=reqwest::Url::parse(&format!("https://localhost:{}/",config["ipv4"].as_u64().unwrap())).unwrap();
        let ordinary_forward=crate::adapter::http_forward(&ordinary_url).await.unwrap();
        let value=request(&reqwest::Url::parse("https://localhost/").unwrap(),ordinary_forward,&cert).await.unwrap();
        assert_eq!(value["sni"],"localhost");assert_eq!(value["host"],"broker.fixture.invalid");
        let unavailable=crate::adapter::http_forward_fixed(&url,Some(&[bad])).await.unwrap();
        assert!(request(&url,unavailable,&cert).await.is_err());
        assert!(crate::adapter::http_forward_fixed(&url,Some(&[])).await.is_err());
    }
}
