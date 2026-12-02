#!/usr/bin/env python3
"""Close only established non-loopback TCP sockets owned by one test Geph PID."""
import argparse,pathlib,os,socket,json,ipaddress,time,ctypes
p=argparse.ArgumentParser();p.add_argument('--pid',required=True,type=int);p.add_argument('--binary',required=True);a=p.parse_args()
proc=pathlib.Path('/proc')/str(a.pid);binary=pathlib.Path(a.binary).resolve()
assert binary.parent.name.startswith('fg-geph-public-') and binary.parent.parent==pathlib.Path('/home/admin')
assert (proc/'exe').resolve()==binary and proc.stat().st_uid!=0
def owned():
 result=set()
 for fd in (proc/'fd').iterdir():
  try:
   target=os.readlink(fd)
   if target.startswith('socket:['):result.add(target[8:-1])
  except FileNotFoundError:pass
 return result
def addr(value,version):
 host,port=value.split(':');data=bytes.fromhex(host)
 if version==4:host=socket.inet_ntoa(data[::-1])
 else:host=socket.inet_ntop(socket.AF_INET6,b''.join(data[i:i+4][::-1] for i in range(0,16,4)))
 return host,int(port,16)
def loopback(host):
 ip=ipaddress.ip_address(host);return ip.is_loopback or bool(getattr(ip,'ipv4_mapped',None) and ip.ipv4_mapped.is_loopback)
inodes=owned();targets=[]
for table,version in [('tcp',4),('tcp6',6)]:
 for line in pathlib.Path('/proc/net/'+table).read_text().splitlines()[1:]:
  cols=line.split()
  if cols[9] not in inodes or cols[3]!='01':continue
  local,remote=addr(cols[1],version),addr(cols[2],version)
  if loopback(local[0]) or loopback(remote[0]):continue
  targets.append((cols[9],local,remote,version))
# Clone only this known test process's socket FDs, then shut down the shared
# TCP endpoint. This does not alter routes or rely on ss filter matching.
pidfd=os.pidfd_open(a.pid);libc=ctypes.CDLL(None,use_errno=True)
try:
 for inode,local,remote,version in targets:
  assert (proc/'exe').resolve()==binary
  fd=next(int(p.name) for p in (proc/'fd').iterdir() if os.readlink(p)==f'socket:[{inode}]')
  duplicate=libc.syscall(438,pidfd,fd,0) # Linux pidfd_getfd on aarch64/x86-64.
  if duplicate<0:raise OSError(ctypes.get_errno(),'Cannot duplicate the test socket')
  with socket.socket(fileno=duplicate) as connection:connection.shutdown(socket.SHUT_RDWR)
finally:os.close(pidfd)
time.sleep(.1);remaining=len({t[0] for t in targets}&owned())
active=set()
for table in ['tcp','tcp6']:
 for line in pathlib.Path('/proc/net/'+table).read_text().splitlines()[1:]:
  cols=line.split()
  if cols[3]=='01':active.add(cols[9])
remaining_established=len({t[0] for t in targets}&active)
print(json.dumps({'shutdown_test_tcp_sockets':len(targets),'ipv6_table_sockets':sum(t[3]==6 for t in targets),'old_socket_handles_remaining':remaining,'old_established_connections_remaining':remaining_established,'system_routes_changed':False}))
assert targets and remaining_established==0,'Old test TCP connections still established'
