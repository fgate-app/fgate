#!/usr/bin/env python3
"""Read-only native migration checks. No shell execution, downloads or service changes."""
import argparse,ipaddress,json,os,pathlib,re,shlex,shutil,subprocess,sys
GIB=1024**3
ENV_KEYS={'HOST','PORT','FREEDOMGATE_MIHOMO_PORT','FREEDOMGATE_MIHOMO_DNS_PORT','FREEDOMGATE_MIHOMO_CONTROLLER_PORT','FREEDOMGATE_ADGUARD_PORT','FREEDOMGATE_ADGUARD_WEB_PORT'}
GATEWAY=re.compile(r'mihomo|clash|sing.?box|MIHOMO_UPLINK',re.I)

def listeners(text):
    result=[]
    for line in text.splitlines():
        if not line.strip():continue
        fields=line.split()
        if len(fields)<6 or fields[0] not in ('tcp','udp'):raise ValueError('Invalid socket inventory')
        try:host,port=fields[4].rsplit(':',1);port=int(port)
        except ValueError:raise ValueError('Invalid socket address') from None
        if not 1<=port<=65535:raise ValueError('Invalid socket port')
        host=host.replace('[','').replace(']','')
        if host.split('%')[0]=='*':host='*'
        else:ipaddress.ip_address(host.split('%')[0])
        result.append({'protocol':fields[0],'host':host,'port':port,'pids':[int(x) for x in re.findall(r'pid=(\d+)',line)],'processes':sorted(set(re.findall(r'\("([^"\n]+)"',line)))})
    return result

def overlap(a,b):
    def addresses(value):
        if value=='localhost':return {'127.0.0.1','::1'}
        if value in ('*','0.0.0.0','::'):return {value}
        ip=ipaddress.ip_address(value.split('%')[0])
        return {str(ip.ipv4_mapped) if isinstance(ip,ipaddress.IPv6Address) and ip.ipv4_mapped else str(ip)}
    left,right=addresses(a),addresses(b)
    if left & {'*','::'} or right & {'*','::'}:return True
    if '0.0.0.0' in left:return any(':' not in x for x in right)
    if '0.0.0.0' in right:return any(':' not in x for x in left)
    return bool(left & right)

def environment_files(value):
    entries=[];end=0
    for match in re.finditer(r'(\S+) \(ignore_errors=(yes|no)\)',value):
        if value[end:match.start()].strip():raise ValueError('Unsupported EnvironmentFiles format')
        if not match[1].startswith('/') or any(char in match[1] for char in '*?[]\\'):raise ValueError('Unsupported environment file path')
        entries.append((match[1],match[2]=='yes'));end=match.end()
    if value[end:].strip():raise ValueError('Unsupported EnvironmentFiles format')
    return entries

def firewall_names(text):
    parsed=json.loads(text)
    if not isinstance(parsed,dict):raise ValueError('Invalid firewall response')
    rows=parsed.get('nftables')
    if not isinstance(rows,list):raise ValueError('Invalid firewall inventory')
    names=set()
    for row in rows:
        if not isinstance(row,dict):raise ValueError('Invalid firewall entry')
        for key in ('table','chain','rule'):
            value=row.get(key,{})
            if not isinstance(value,dict):raise ValueError('Invalid firewall object')
            for field in ('table','name','chain'):
                name=value.get(field)
                if isinstance(name,str):names.add(name)
    return names

def read_environment(text):
    result={}
    for line in text.splitlines():
        line=line.strip()
        if not line or line.startswith('#'):continue
        if '=' not in line:raise ValueError('Unsupported environment file syntax')
        key,value=line.split('=',1)
        if key in ENV_KEYS:
            words=shlex.split(value,comments=False)
            if len(words)>1 or '$' in value or '`' in value:raise ValueError('Unsupported environment value; no shell expansion is performed')
            result[key]=words[0] if words else ''
    return result

class Preflight:
    def __init__(self,run=None,read=None,space=None,uid=None):
        self.run=run or (lambda args:subprocess.run(args,text=True,capture_output=True,timeout=8,check=True).stdout)
        self.read=read or (lambda name:pathlib.Path(name).read_text())
        self.space=space or self.disk;self.uid=os.geteuid() if uid is None else uid
        self.items=[];self.environment={'HOST':'0.0.0.0','PORT':'80'}
    def add(self,level,code,message,**data):self.items.append({'level':level,'code':code,'message':message,**data})
    def command(self,args,required=True):
        try:return self.run(args)
        except (OSError,subprocess.SubprocessError):
            self.add('error' if required else 'warning','inspection-unavailable','Cannot inspect '+args[0]+'. Install the inspection tool or run this check with sudo; no changes were made.')
            return None
    def disk(self,name):
        path=pathlib.Path(name)
        while not path.exists():path=path.parent
        usage=shutil.disk_usage(path);stat=os.statvfs(path)
        return {'path':str(path),'freeBytes':usage.free,'freeInodes':stat.f_favail if stat.f_files else None}
    def owned(self,pids):
        if not pids:return False
        for pid in pids:
            try:group=self.read(f'/proc/{pid}/cgroup')
            except OSError:return False
            if not re.search(r'/freedomgate(?:-network)?\.service(?:/|$)',group):return False
        return True
    def effective_environment(self):
        try:properties=self.run(['systemctl','show','freedomgate.service','--property=LoadState,MainPID,Environment,EnvironmentFiles,DropInPaths'])
        except subprocess.CalledProcessError as error:
            if 'LoadState=not-found' in (error.stdout or ''):properties=error.stdout
            else:self.add('error','service-inspection-unavailable','Cannot inspect the existing web service.');properties=''
        except (OSError,subprocess.SubprocessError):self.add('error','service-inspection-unavailable','Cannot inspect the existing web service.');properties=''
        values=dict(line.split('=',1) for line in (properties or '').splitlines() if '=' in line)
        try:
            # Read planned configuration, including drop-ins, rather than stale running env.
            for value in shlex.split(values.get('Environment','')):
                if '=' in value:self.environment.update(read_environment(value))
            files=environment_files(values['EnvironmentFiles']) if 'EnvironmentFiles' in values else [('/etc/freedomgate/freedomgate.env',True)]
            for name,optional in files:
                try:self.environment.update(read_environment(self.read(name)))
                except FileNotFoundError:
                    if not optional:raise ValueError('A required environment file is missing')
            if values.get('DropInPaths'):
                self.add('info','service-dropins','Existing service drop-ins will be preserved. Review their bind addresses and startup commands.')
            port=int(self.environment.get('PORT','80'));host=self.environment.get('HOST','0.0.0.0')
            if not 1<=port<=65535:raise ValueError('Invalid HTTP port')
            if host!='localhost':ipaddress.ip_address(host)
        except (OSError,ValueError):
            self.add('error','environment-unreadable','Cannot safely determine the planned service environment. Review Environment/EnvironmentFile/drop-ins before installation.')
    def check(self):
        self.items=[];self.environment={'HOST':'0.0.0.0','PORT':'80'}
        if self.uid!=0:self.add('error','root-inspection-required','Run sudo sh install.sh --check for complete process and firewall ownership checks.')
        self.effective_environment()
        for path,minimum in [('/opt/freedomgate',2*GIB),('/var/lib/freedomgate',256*1024**2),(os.environ.get('TMPDIR') or '/opt/freedomgate/build-cache/tmp',2*GIB)]:
            try:
                value=self.space(path)
                self.add('error' if value['freeBytes']<minimum or value['freeInodes'] is not None and value['freeInodes']<10000 else 'info','disk-space','Available space for '+path+f'; minimum {minimum//(1024**2)} MiB and 10000 free inodes. Builds may require more.',target=path,**value)
            except OSError:self.add('error','disk-unreadable','Cannot inspect destination filesystem: '+path)
        specs=[('PORT',80,self.environment.get('HOST','0.0.0.0'),'HTTP administration'),('FREEDOMGATE_MIHOMO_PORT',7890,'127.0.0.1','mihomo proxy'),('FREEDOMGATE_MIHOMO_DNS_PORT',15353,'127.0.0.1','mihomo DNS'),('FREEDOMGATE_MIHOMO_CONTROLLER_PORT',19090,'127.0.0.1','mihomo controller'),('FREEDOMGATE_ADGUARD_PORT',53053,'127.0.0.1','AdGuard DNS'),('FREEDOMGATE_ADGUARD_WEB_PORT',13000,'127.0.0.1','AdGuard administration')]
        ports=[]
        for key,default,host,label in specs:
            try:
                port=int(self.environment.get(key,default))
                if not 1<=port<=65535:raise ValueError()
                ports.append((port,host,label))
            except (TypeError,ValueError):self.add('error','invalid-port','Invalid configured port: '+key)
        for index,(port,host,label) in enumerate(ports):
            for other_port,other_host,other_label in ports[:index]:
                if port==other_port and overlap(host,other_host):self.add('error','internal-port-conflict',label+' and '+other_label+' are configured on overlapping addresses at port '+str(port)+'. Choose different ports before installation.')
        sockets=self.command(['ss','-H','-lntup'])
        try:inventory=listeners(sockets or '')
        except ValueError:self.add('error','invalid-sockets','Cannot parse the socket inventory; conflicts have not been ruled out.');inventory=[]
        for entry in inventory:
            own=self.owned(entry['pids']);owner=', '.join(entry['processes']) or 'unknown process (inspect with sudo ss -lntup)'
            for port,host,label in ports:
                if entry['port']==port and overlap(entry['host'],host) and (entry['protocol']=='tcp' or 'DNS' in label or label=='mihomo proxy'):
                    self.add('info' if own else 'error','managed-listener' if own else 'port-conflict',f'{label}: {entry["protocol"]} {entry["host"]}:{port} is used by {owner}. '+('The installer restarts its own services during activation.' if own else 'Choose a different FreedomGate port or arrange a manual service migration before retrying.'),**entry)
            if entry['port'] in (53,67) and not own:
                local=entry['host'].startswith('127.') or entry['host']=='::1'
                self.add('warning' if local else 'error','existing-dns-dhcp',f'Existing DNS/DHCP listener: {entry["protocol"]} {entry["host"]}:{entry["port"]} ({owner}). '+('Loopback resolver may coexist; review DNS before applying a client network.' if local else 'Plan DNS/DHCP ownership on the client interface before installation; no service will be stopped.'),**entry)
            if entry['port'] in (8123,6052):self.add('info','neighbour-service',f'Preserve neighbouring service {owner} on port {entry["port"]}; verify it again after activation.')
        units=self.command(['systemctl','list-units','--type=service','--state=running','--no-legend','--no-pager'])
        for line in (units or '').splitlines():
            name=line.split()[0] if line.split() else ''
            if GATEWAY.search(name):self.add('warning' if name.endswith('-api.service') else 'error','existing-gateway','Potential existing gateway service '+name+'. Review its DNS, routes and firewall; migrate it manually before retrying.')
        for args,label in [(['ip','-j','address','show'],'addresses'),(['ip','-j','route','show','table','all'],'routes'),(['ip','-j','rule','show'],'policy-rules')]:
            value=self.command(args)
            if value is not None:
                try:
                    data=json.loads(value)
                    if not isinstance(data,list) or any(not isinstance(row,dict) for row in data):raise ValueError('Invalid network inventory')
                    self.add('info',label,'Current '+label+'.',data=data)
                except ValueError:self.add('error','invalid-inspection','Invalid '+label+' inspection response.')
        try:
            # Resolver addresses only; omit search domains and other local metadata.
            resolvers=[line.split()[1] for line in self.read('/etc/resolv.conf').splitlines() if line.strip().startswith('nameserver ') and len(line.split())>1]
            self.add('info','host-dns','Current host DNS servers; preserve access while switching.',servers=resolvers)
        except OSError:self.add('error','resolver-unreadable','Cannot read current host DNS configuration.')
        firewall=self.command(['nft','-j','list','ruleset'])
        if firewall is not None:
            try:
                names=firewall_names(firewall)
                for name in sorted(names):
                    if GATEWAY.search(name):self.add('error','old-firewall','Existing gateway firewall object '+name+'. Review references and remove only agreed obsolete rules; no rules are changed automatically.')
                self.add('info','firewall-inventory','Firewall table/chain names; unknown rules still require manual review.',names=sorted(names))
            except (ValueError,KeyError,TypeError,AttributeError):self.add('error','invalid-firewall','Cannot parse nftables inspection.')
        legacy=self.command(['iptables-save'],required=False)
        for name in sorted(set(re.findall(r'(?::|-[jg] )([\w-]+)',legacy or ''))):
            if GATEWAY.search(name):self.add('error','old-iptables','Existing gateway iptables chain '+name+'. Review this legacy firewall before switching; it is not deleted automatically.')
        return {'ok':not any(x['level']=='error' for x in self.items),'checks':self.items,'plan':['Preparation: resolve reported conflicts, preserve network access and save router/DNS/firewall configuration and neighbouring service status.','Switch: installer snapshots only its own application/runtime/units, then restarts FreedomGate. It never disables unrelated services.','Return: use the saved installer rollback for FreedomGate; restore agreed old DNS/firewall/router settings separately. apt packages/build caches are outside application rollback.']}

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--json',action='store_true');args=parser.parse_args();report=Preflight().check()
    if args.json:print(json.dumps(report,indent=2))
    else:
        print('FreedomGate native installation preflight (read-only)')
        for row in report['checks']:
            print(row['level'].upper()+': '+row['message'])
            if row['code'] in ('addresses','routes','policy-rules'):print(json.dumps(row['data']))
            if row['code']=='firewall-inventory':print('  '+', '.join(row['names']))
            if row['code']=='host-dns':print('  '+', '.join(row['servers']))
            if row['code']=='disk-space':print(f'  {row["path"]}: {row["freeBytes"]//(1024**2)} MiB available, {row["freeInodes"] if row["freeInodes"] is not None else 'not reported'} free inodes')
        for line in report['plan']:print(line)
        print('Preflight passed.' if report['ok'] else 'Preflight failed. Resolve conflicts and rerun sudo sh install.sh --check before installation.')
    return 0 if report['ok'] else 1
if __name__=='__main__':sys.exit(main())
