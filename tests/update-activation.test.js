import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
test('final activation: proof validation, runtime changes, metadata, health and real installer shell branches',()=>{
 const result=spawnSync('python3',['-B','-m','unittest','discover','-s','tests','-p','test_update_activation.py'],{encoding:'utf8',timeout:60000});assert.equal(result.status,0,result.stderr);assert.match(result.stderr,/OK/);
});
