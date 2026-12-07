import test from 'node:test';
import {execFileSync} from 'node:child_process';
test('corresponding source archives exclude OS/build metadata from new and reused dependencies and retain source bytes',()=>{
 execFileSync('python3',['-m','unittest','discover','-s','tests','-p','test_release_sources.py'],{stdio:['ignore','pipe','pipe']});
});
