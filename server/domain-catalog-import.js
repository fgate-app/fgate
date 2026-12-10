import {readFileSync,rmSync} from 'node:fs';
import {normalizeDomainCatalog} from './domain-lists.js';
import {writeCatalogDatabase} from './domain-catalog-db.js';
const [source,destination,signature]=process.argv.slice(2);
try{
 const snapshot=normalizeDomainCatalog(JSON.parse(readFileSync(source,'utf8')));
 if(!snapshot)throw new Error('Invalid domain catalog.');
 writeCatalogDatabase(destination,snapshot,signature);
}catch(error){rmSync(destination,{force:true});throw error;}
