import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {test} from 'node:test';
import {stopBrowserProcess} from './browser-helper.mjs';

// A real descendant inherits stderr and stays alive after its parent exits,
// reproducing Chrome's Crashpad/updater descriptor inheritance without Chrome.
test('Browser cleanup releases inherited stderr after parent exit, leaving the descendant alive',async()=>{
 const script=`const {spawn}=require('node:child_process');const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:['ignore','ignore',2],detached:true});console.log(child.pid);child.unref();`;
 const child=spawn(process.execPath,['-e',script],{stdio:['ignore','pipe','pipe']});
 const exited=once(child,'exit');let descendant;
 try{
  let output='';for await(const chunk of child.stdout)output+=chunk;
  descendant=Number(output.trim());assert.ok(Number.isSafeInteger(descendant)&&descendant>0);
  await exited;assert.equal(child.exitCode,0);assert.equal(child.stderr.destroyed,false);
  process.kill(descendant,0);
  const closed=once(child.stderr,'close');await stopBrowserProcess(child);
  assert.equal(child.stderr.destroyed,true);await closed;
  assert.doesNotThrow(()=>process.kill(descendant,0),'Cleanup closes the owned descriptor, not the independent service');
 }finally{
  child.stderr.destroy();if(child.exitCode===null&&child.signalCode===null)child.kill();
  if(descendant)try{process.kill(descendant,'SIGTERM');}catch(error){if(error.code!=='ESRCH')throw error;}
 }
});

test('Browser cleanup terminates its live parent, closes stderr and can be repeated after a signal exit',async()=>{
 const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:['ignore','ignore','pipe']});
 try{
  const closed=once(child.stderr,'close');await stopBrowserProcess(child);await closed;
  assert.equal(child.signalCode,'SIGTERM');assert.equal(child.stderr.destroyed,true);
  await stopBrowserProcess(child);
  assert.throws(()=>process.kill(child.pid,0),error=>error.code==='ESRCH');
 }finally{child.stderr.destroy();if(child.exitCode===null&&child.signalCode===null)child.kill();}
});
