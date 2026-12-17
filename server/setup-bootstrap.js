import {randomBytes,timingSafeEqual} from 'node:crypto';
// Same trust boundary as first administrator creation; configured devices never
// accept this credential. Both a SameSite cookie and unreadable cross-origin
// response token are required, including for the encrypted-file preview.
export class SetupBootstrap{
 constructor({now=Date.now}={}){this.now=now;this.tokens=new Map();this.busy=false;}
 issue(req,res){
  const cookie=/(?:^|; )fg_setup=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
  const existing=cookie && this.tokens.get(cookie);if(existing && existing.until>this.now())return existing.csrf;
  for(const [key,value] of this.tokens)if(value.until<=this.now())this.tokens.delete(key);
  while(this.tokens.size>=32)this.tokens.delete(this.tokens.keys().next().value);
  const key=randomBytes(32).toString('hex'),csrf=randomBytes(32).toString('hex');this.tokens.set(key,{csrf,until:this.now()+1800000});
  res.setHeader('Set-Cookie',`fg_setup=${key}; HttpOnly; SameSite=Strict; Path=/; Max-Age=1800${process.env.FREEDOMGATE_SECURE_COOKIE==='1'?'; Secure':''}`);return csrf;
 }
 valid(req){const cookie=/(?:^|; )fg_setup=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1],entry=cookie && this.tokens.get(cookie),csrf=req.headers['x-csrf-token'];return !!entry && entry.until>this.now() && typeof csrf==='string' && /^[a-f0-9]{64}$/.test(csrf) && timingSafeEqual(Buffer.from(entry.csrf),Buffer.from(csrf));}
}
