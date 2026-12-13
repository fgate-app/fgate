import test from 'node:test';
import {execFileSync} from 'node:child_process';
test('release cache selection, signed download and independent component reuse',()=>{
 execFileSync('python3',['-B','-m','unittest','discover','-s','tests','-p','test_release_cache.py'],{stdio:['ignore','pipe','pipe'],timeout:30000});
});
