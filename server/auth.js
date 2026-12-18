import {roles,validateSectionAccess,fullAdministrator,storedSectionAccess} from '../shared/section-access.js';
export {roles} from '../shared/section-access.js';
import {normalizeTrafficPreferences,validateTrafficPreferences} from '../shared/traffic-preferences.js';
import {validUsername,validPassword} from '../shared/account-validation.js';
import {randomBytes,timingSafeEqual,createHash} from 'node:crypto';
import {boundedScrypt as scrypt} from './scrypt-budget.js';
const dummyHash='0'.repeat(32)+':'+ '0'.repeat(128);
export const LOGIN_ADDRESS_LIMIT=4096;
export class AuthError extends Error { constructor(status, message) { super(message); this.status = status; } }
export const hashToken = token => createHash('sha256').update(token).digest('hex');
async function passwordHash(password, salt = randomBytes(16).toString('hex')) {
  const key = await scrypt(password, salt, 64);
  return salt + ':' + key.toString('hex');
}
function validatePassword(password) {
  if (!validPassword(password)) throw new AuthError(400, "Password must be 12–256 characters.");
}
export class Auth {
  constructor(db) {
    this.db = db;
    db.exec(`CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL, disabled INTEGER NOT NULL DEFAULT 0); CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, csrf TEXT NOT NULL, expires INTEGER NOT NULL);`);
    if(!db.prepare('PRAGMA table_info(users)').all().some(column=>column.name==='dashboard_preferences'))db.exec("ALTER TABLE users ADD COLUMN dashboard_preferences TEXT NOT NULL DEFAULT '{}'");
    if(!db.prepare('PRAGMA table_info(users)').all().some(column=>column.name==='section_access'))db.exec("ALTER TABLE users ADD COLUMN section_access TEXT NOT NULL DEFAULT '{}'");
    if(!db.prepare('PRAGMA table_info(users)').all().some(column=>column.name==='is_owner'))db.exec('ALTER TABLE users ADD COLUMN is_owner INTEGER NOT NULL DEFAULT 0');
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS one_system_owner ON users(is_owner) WHERE is_owner=1');
    if(!db.prepare('SELECT 1 FROM users WHERE is_owner=1').get())db.exec("UPDATE users SET is_owner=1 WHERE id=(SELECT id FROM users WHERE role='admin' ORDER BY rowid LIMIT 1)");
    this.attempts = new Map();
  }
  dashboardPreferences(id){let value;try{value=JSON.parse(this.db.prepare('SELECT dashboard_preferences FROM users WHERE id=?').get(id)?.dashboard_preferences || '{}');}catch{}return normalizeTrafficPreferences(value);}
  saveDashboardPreferences(id,value){let normalized;try{normalized=validateTrafficPreferences(value);}catch{throw new AuthError(400,'Invalid traffic card settings.');}this.db.prepare('UPDATE users SET dashboard_preferences=? WHERE id=?').run(JSON.stringify(normalized),id);return normalized;}
  needsSetup() { return this.db.prepare('SELECT count(*) AS n FROM users').get().n === 0; }
  users() { return this.db.prepare('SELECT id,username,role,disabled,section_access,is_owner FROM users ORDER BY username').all().map(({section_access,is_owner,...u})=>({...u,disabled:!!u.disabled,isOwner:is_owner===1,sectionAccess:storedSectionAccess(u.role,section_access,is_owner===1)})); }
  async create(input, setup=false) {
    if (setup && !this.needsSetup()) throw new AuthError(409, "An administrator has already been created.");
    if (!input || !validUsername(input.username)) throw new AuthError(400, "Username: 3–40 Latin letters, digits, or _ . -");
    if(Object.hasOwn(input,'isOwner') || Object.hasOwn(input,'is_owner'))throw new AuthError(400,'System ownership cannot be changed.');
    validatePassword(input.password);
    const role = setup ? 'admin' : input.role;
    if (!Object.hasOwn(roles, role)) throw new AuthError(400, "Unknown role.");
    let sectionAccess;try{sectionAccess=validateSectionAccess(role,setup?{}:input.sectionAccess ?? {});}catch(error){throw new AuthError(400,error.message);}
    const hash = await passwordHash(input.password);
    // Recheck after asynchronous hashing to prevent two initial administrators.
    if (setup && !this.needsSetup()) throw new AuthError(409, "An administrator has already been created.");
    const owner=role==='admin' && !this.db.prepare('SELECT 1 FROM users WHERE is_owner=1').get();
    const id = randomBytes(16).toString('hex');
    try { this.db.prepare('INSERT INTO users (id,username,password_hash,role,section_access,is_owner) VALUES (?,?,?,?,?,?)').run(id,input.username.toLowerCase(),hash,role,JSON.stringify(sectionAccess),Number(owner)); }
    catch(e) { if(e.code?.includes('CONSTRAINT')) throw new AuthError(409,"This username is already in use."); throw e; }
    return this.users().find(u=>u.id===id);
  }
  async login(username, password, address) {
    const now=Date.now();
    // Expiration is request-driven; never evict a live blocked peer for a new one.
    for(const [key,value] of this.attempts)if(value.until<=now)this.attempts.delete(key);
    const bucket=this.attempts.get(address);
    if(bucket && bucket.count>=10 || !bucket && this.attempts.size>=LOGIN_ADDRESS_LIMIT)throw new AuthError(429,"Too many attempts. Try again in 15 minutes.");
    const attempt=bucket || {count:0,until:now+900000};
    attempt.count++;this.attempts.set(address,attempt);
    const user=typeof username==='string' ? this.db.prepare('SELECT * FROM users WHERE username=?').get(username.toLowerCase()) : null;
    const stored=user?.password_hash || dummyHash;
    const candidate=await passwordHash(typeof password==='string' && password.length<=256 ? password : '',stored.split(':')[0]);
    // Password resets revoke sessions while hashing is in flight. Do not issue
    // a new session from the stale row after that revocation has completed.
    const current=user ? this.db.prepare('SELECT * FROM users WHERE id=?').get(user.id) : null;
    if(!timingSafeEqual(Buffer.from(candidate),Buffer.from(stored)) || !current || current.disabled || current.password_hash!==stored) throw new AuthError(401,"Incorrect username or password.");
    this.attempts.delete(address);
    const token=randomBytes(32).toString('hex'), csrf=randomBytes(32).toString('hex');
    this.db.prepare('DELETE FROM sessions WHERE expires<?').run(now);
    this.db.prepare('INSERT INTO sessions VALUES (?,?,?,?)').run(hashToken(token),current.id,csrf,now+8*3600000);
    return {token,csrf,user:{id:current.id,username:current.username,role:current.role,isOwner:current.is_owner===1,sectionAccess:storedSectionAccess(current.role,current.section_access,current.is_owner===1)}};
  }
  session(token) {
    if(!token || !/^[a-f0-9]{64}$/.test(token)) return null;
    const user=this.db.prepare('SELECT u.id,u.username,u.role,u.section_access,u.is_owner,s.csrf FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=? AND s.expires>? AND u.disabled=0').get(hashToken(token),Date.now());
    if(!user)return null;const {section_access,is_owner,...result}=user;return {...result,isOwner:is_owner===1,sectionAccess:storedSectionAccess(user.role,section_access,is_owner===1)};
  }
  logout(token) { if(token) this.db.prepare('DELETE FROM sessions WHERE hash=?').run(hashToken(token)); }
  update(id,input) {
    const user=this.db.prepare('SELECT * FROM users WHERE id=?').get(id);
    if(!user) throw new AuthError(404,"User not found.");
    if(Object.hasOwn(input,'isOwner') || Object.hasOwn(input,'is_owner'))throw new AuthError(400,'System ownership cannot be changed.');
    const role=input.role ?? user.role, disabled=input.disabled ?? !!user.disabled;
    if(!Object.hasOwn(roles,role) || typeof disabled!=='boolean') throw new AuthError(400,"Invalid role or status.");
    let sectionAccess;try{sectionAccess=validateSectionAccess(role,input.sectionAccess ?? (role===user.role?storedSectionAccess(user.role,user.section_access,user.is_owner===1):{}));}catch(error){throw new AuthError(400,error.message);}
    if(user.is_owner===1 && (role!=='admin' || Object.values(sectionAccess).some(row=>!row.view || !row.edit)))throw new AuthError(409,'The system owner always has full access.');
    const previous={...user,isOwner:user.is_owner===1,sectionAccess:storedSectionAccess(user.role,user.section_access,user.is_owner===1)},next={role,disabled,sectionAccess};
    if(fullAdministrator(previous) && !fullAdministrator(next) && this.users().filter(fullAdministrator).length<=1)throw new AuthError(409,"You cannot disable or demote the last administrator.");
    this.db.prepare('UPDATE users SET role=?,disabled=?,section_access=? WHERE id=?').run(role,Number(disabled),JSON.stringify(sectionAccess),id);
    this.db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
    return this.users().find(u=>u.id===id);
  }
  async changePassword(id, input) {
    validatePassword(input.password);
    const original=this.db.prepare('SELECT password_hash FROM users WHERE id=?').get(id);
    if(!original) throw new AuthError(401,"Please sign in.");
    const candidate=await passwordHash(typeof input.currentPassword==='string' && input.currentPassword.length<=256 ? input.currentPassword : '',original.password_hash.split(':')[0]);
    if(!timingSafeEqual(Buffer.from(candidate),Buffer.from(original.password_hash))) throw new AuthError(400,"The current password is incorrect.");
    const hash=await passwordHash(input.password);
    const result=this.db.prepare('UPDATE users SET password_hash=? WHERE id=? AND password_hash=?').run(hash,id,original.password_hash);
    if(!result.changes) throw new AuthError(409,"Password already changed. Sign in again.");
    this.db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
  }
  async setPassword(id, input) {
    validatePassword(input.password);
    const user = this.db.prepare('SELECT 1 FROM users WHERE id=?').get(id);
    if (!user) throw new AuthError(404, "User not found.");
    const hash = await passwordHash(input.password);
    this.db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hash, id);
    this.db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
  }
}
