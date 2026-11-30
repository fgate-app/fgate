#!/usr/bin/env python3
"""Prepare a small native assertion binary using the exact adapter source.

A normal release binary preserves the cached production panic/overflow profile;
`cargo test` would rebuild all abort-profile dependencies for unwind instead.
Only the cfg(test) block is exposed; the production source prefix is unchanged.
"""
import argparse,json,pathlib,shutil,tomllib

def prepare(source,adapter,output):
 source,adapter,output=map(pathlib.Path,(source,adapter,output));output.mkdir(parents=True,exist_ok=True)
 lock=tomllib.loads((source/'Cargo.lock').read_text());versions={p['name']:p['version'] for p in lock['package']}
 code=adapter.read_text();prefix,tests=code.split('#[cfg(test)]',1)
 tests=tests.replace('mod tests {','pub mod tests {',1).replace('#[tokio::test]','').replace('#[test]','').replace('async fn ','pub async fn ').replace('    fn ','    pub fn ')
 (output/'adapter.rs').write_text(prefix+tests)
 assert (output/'adapter.rs').read_text().startswith(prefix)
 fixture=pathlib.Path(__file__).with_name('tls.rs').read_text()
 (output/'main.rs').write_text('mod adapter;\n'+fixture+'''
#[tokio::main]
async fn main(){
 adapter::tests::only_complete_client_hello_is_replayable();
 adapter::tests::fixed_addresses_bypass_dns_and_retry_only_the_given_ipv4_ipv6_destinations().await;
 adapter::tests::unavailable_override_never_falls_back_to_the_hostname().await;
 adapter::tests::absent_override_keeps_remote_hostname_resolution().await;
 tls_tests::fixed_ipv4_ipv6_tls_and_host_and_cache_do_not_fall_back_to_dns().await;
 println!("5 native adapter checks passed");
}
''')
 lines=['[package]','name="freedomgate-geph-dns-fixture"','version="0.1.0"','edition="2024"','[[bin]]','name="freedomgate-geph-dns-fixture"','path="main.rs"','[profile.release]','panic="abort"','debug=0','overflow-checks=true','lto="thin"','[dependencies]']
 for name in ['anyhow','serde_json']:lines.append(name+'='+json.dumps('='+versions[name]))
 lines += ['serde={version='+json.dumps('='+versions['serde'])+',features=["derive"]}', 'tokio={version='+json.dumps('='+versions['tokio'])+',features=["rt-multi-thread","net","time","io-util","sync","fs","process","macros"]}', 'reqwest={version="=0.12.28",default-features=false,features=["rustls-tls-webpki-roots"]}', 'geph5-rt={path='+json.dumps(str(source/'libraries/geph5-rt'))+'}']
 (output/'Cargo.toml').write_text('\n'.join(lines)+'\n');shutil.copy2(source/'Cargo.lock',output/'Cargo.lock')
 if (source/'.cargo').is_dir():shutil.copytree(source/'.cargo',output/'.cargo',dirs_exist_ok=True)
 return output
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--geph-source',required=True,type=pathlib.Path);p.add_argument('--adapter',required=True,type=pathlib.Path);p.add_argument('--output',required=True,type=pathlib.Path);a=p.parse_args();prepare(a.geph_source,a.adapter,a.output)
