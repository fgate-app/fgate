// Owned-server research only. This does not grant access to Psiphon's public network.
export function ownedPsiphonConfig({directory,serverEntry,upstreamProxyUrl}={}){
 if(typeof directory!=='string' || !directory || typeof serverEntry!=='string' || !/^[a-f0-9]{100,1048576}$/i.test(serverEntry))throw Error('An owned server entry and private data directory are required.');
 if(upstreamProxyUrl && !/^http:\/\/127\.0\.0\.1:\d+$/.test(upstreamProxyUrl))throw Error('The research upstream must be an explicit loopback HTTP proxy.');
 return {DataRootDirectory:directory,ClientVersion:'1',ClientPlatform:'FreedomGateResearch',PropagationChannelId:'0000000000000000',SponsorId:'0000000000000000',NetworkID:'UNKNOWN',LocalSocksProxyPort:18087,LocalHttpProxyPort:18088,ListenInterface:'lo',TargetServerEntry:serverEntry,LimitTunnelProtocols:['OSSH'],TunnelPoolSize:1,ConnectionWorkerPoolSize:1,DisableTactics:true,DisableRemoteServerListFetcher:true,SplitTunnelOwnRegion:false,SplitTunnelRegions:[],EmitDiagnosticNotices:false,...(upstreamProxyUrl?{UpstreamProxyURL:upstreamProxyUrl,UpstreamProxyAllowAllServerEntrySources:true}:{})};
}
