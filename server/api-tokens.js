import {storedSectionAccess} from '../shared/section-access.js';
import {API_TOKEN_MAX_DAYS,API_TOKEN_SCOPES} from '../shared/api-tokens.js';
import {randomBytes,randomUUID} from 'node:crypto';
import {hashToken,AuthError,roles} from './auth.js';

export const apiScopes=role=>API_TOKEN_SCOPES.filter(scope=>Object.hasOwn(roles,role) && roles[role].includes(scope.permission)).map(scope=>scope.value);
export class ApiTokens {
 constructor(db){this.db=db;db.exec(`CREATE TABLE IF NOT EXISTS api_tokens(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,name TEXT NOT NULL,hash TEXT UNIQUE NOT NULL,hint TEXT NOT NULL,scopes TEXT NOT NULL,created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,last_used_at INTEGER);`);}
 list(user){return this.db.prepare('SELECT id,name,hint,scopes,created_at AS createdAt,expires_at AS expiresAt,last_used_at AS lastUsedAt FROM api_tokens WHERE user_id=? ORDER BY created_at DESC').all(user.id).map(row=>({...row,scopes:JSON.parse(row.scopes)}));}
 create(user,input){
  const name=typeof input.name==='string'?input.name.trim():'';
  if(!name || name.length>80)throw new AuthError(400,'Token name must be 1–80 characters.');
  const allowed=apiScopes(user.role),scopes=input.scopes;
  if(!Array.isArray(scopes)||!scopes.length||scopes.some(scope=>!allowed.includes(scope)))throw new AuthError(403,'Invalid token permissions.');
  const expiresAt=Date.parse(input.expiresAt),now=Date.now();
  if(!Number.isFinite(expiresAt)||expiresAt<=now||expiresAt>now+API_TOKEN_MAX_DAYS*86400000)throw new AuthError(400,'Token expiry must be within the next year.');
  if(this.list(user).length>=100)throw new AuthError(409,'Revoke an existing token before creating another.');
  const id=randomUUID(),token='fg_api_'+randomBytes(32).toString('base64url'),hint=token.slice(0,14);
  this.db.prepare('INSERT INTO api_tokens(id,user_id,name,hash,hint,scopes,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?)').run(id,user.id,name,hashToken(token),hint,JSON.stringify([...new Set(scopes)]),now,expiresAt);
  return {...this.list(user).find(row=>row.id===id),token};
 }
 revoke(user,id){return this.db.prepare('DELETE FROM api_tokens WHERE id=? AND user_id=?').run(id,user.id).changes>0;}
 authenticate(header){
  const token=/^Bearer (fg_api_[A-Za-z0-9_-]{43})$/i.exec(header||'')?.[1];if(!token)return null;
  const row=this.db.prepare('SELECT t.id AS tokenId,t.scopes,u.id,u.username,u.role,u.section_access,u.is_owner FROM api_tokens t JOIN users u ON u.id=t.user_id WHERE t.hash=? AND t.expires_at>? AND u.disabled=0').get(hashToken(token),Date.now());if(!row)return null;
  row.isOwner=row.is_owner===1;delete row.is_owner;row.sectionAccess=storedSectionAccess(row.role,row.section_access,row.isOwner);delete row.section_access;
  row.scopes=JSON.parse(row.scopes).filter(scope=>apiScopes(row.role).includes(scope));
  this.db.prepare('UPDATE api_tokens SET last_used_at=? WHERE id=? AND (last_used_at IS NULL OR last_used_at<?)').run(Date.now(),row.tokenId,Date.now()-60000);
  return row;
 }
}
