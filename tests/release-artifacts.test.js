import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
test('release provenance, manifest, private file and symlink fixtures',()=>{
 const result=execFileSync('python3',['-m','unittest','discover','-s','tests','-p','test_release_artifacts.py'],{encoding:'utf8',stdio:['ignore','pipe','pipe']});assert.equal(result,'');
});
