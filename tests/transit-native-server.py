#!/usr/bin/env python3
import socket,threading,struct,time,http.server
class Handler(http.server.BaseHTTPRequestHandler):
 def do_GET(self):
  self.send_response(200);self.send_header('Content-Length','7');self.end_headers();time.sleep(.4);self.wfile.write(b'fixture')
 def log_message(self,*args):pass
def udp():
 sock=socket.socket(socket.AF_INET,socket.SOCK_DGRAM);sock.bind(('0.0.0.0',9999))
 while True:
  packet,addr=sock.recvfrom(1024);sock.sendto(packet,addr)
def dns():
 sock=socket.socket(socket.AF_INET,socket.SOCK_DGRAM);sock.bind(('0.0.0.0',53))
 while True:
  packet,addr=sock.recvfrom(4096);end=12
  while packet[end]:end+=packet[end]+1
  end+=5;answer=packet[:2]+b'\x81\x80'+packet[4:6]+b'\x00\x01\x00\x00\x00\x00'+packet[12:end]+b'\xc0\x0c\x00\x01\x00\x01'+struct.pack('!I',60)+b'\x00\x04'+socket.inet_aton('203.0.113.10');sock.sendto(answer,addr)
threading.Thread(target=udp,daemon=True).start();threading.Thread(target=dns,daemon=True).start();http.server.ThreadingHTTPServer(('0.0.0.0',8000),Handler).serve_forever()
