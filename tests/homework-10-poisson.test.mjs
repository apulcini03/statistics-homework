import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
const source=readFileSync(new URL('../homework-10/script.js',import.meta.url),'utf8');
const api=vm.runInNewContext(source+'\nPoissonQuadratic',{setTimeout});
const plain=x=>JSON.parse(JSON.stringify(x));
const close=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=32*Number.EPSILON*Math.max(Math.abs(b),Number.MIN_VALUE),`${a} != ${b}`);
const sequence=values=>{let i=0;return()=>{assert.ok(i<values.length,'Unexpected extra RNG draw');return values[i++];};};

test('HW9 PRNG deterministic: seed 42 agrees with independently calculated integer reference words',()=>{
  const rng=api.createSeededRandom(42),words=[671623878,2720940900,2362139422,4266196753,3850602009,1044571678];
  assert.deepEqual(words.map(()=>rng()),words.map(w=>w/4294967296));
  const a=api.createSeededRandom(42),b=api.createSeededRandom(42),c=api.createSeededRandom(43);
  const x=Array.from({length:100},a);assert.deepEqual(x,Array.from({length:100},b));assert.notDeepEqual(x,Array.from({length:100},c));
  assert.ok(x.every(u=>u>=0&&u<1));
});
test('HW9 PRNG streams: disjoint counters, independent arrays, reproducible path prefixes',()=>{
  const seen=new Set();
  for(const id of [0,1,2,4999]){const r=api.createSeededRandom(42,id);for(let n=0;n<100;n++){const u=r();assert.ok(!seen.has(u));seen.add(u);}}
  const a=api.simulatePoissonEnsemble(2,10,3,42),b=api.simulatePoissonEnsemble(2,10,5,42);
  assert.deepEqual(plain(a.paths),plain(b.paths.slice(0,3)));assert.notEqual(a.paths[0].arrivalTimes,a.paths[1].arrivalTimes);
  assert.notDeepEqual(plain(a.paths[0].arrivalTimes),plain(a.paths[1].arrivalTimes));
});
test('HW9 exponential deterministic: inverse transform at controlled uniform values and tiny positive U',()=>{
  close(api.sampleExponential(2,()=>.5),Math.LN2/2);close(api.sampleExponential(4,()=>.75),Math.LN2/2);
  close(api.sampleExponential(1,()=>1e-20),1e-20);assert.ok(api.sampleExponential(1,()=>1-Number.EPSILON)>30);
  close(api.sampleExponential(2,sequence([0,.5])),Math.LN2/2);
});
test('HW9 exponential boundaries: repeated zero, invalid endpoints, overflow, subnormal and underflow fail explicitly',()=>{
  let calls=0;assert.throws(()=>api.sampleExponential(1,()=>{calls++;return 0;}),/repeatedly returned zero/);assert.equal(calls,16);
  for(const u of [-1,1,NaN,Infinity,'0.5'])assert.throws(()=>api.sampleExponential(1,()=>u),/RNG output/);
  for(const rate of [0,-1,NaN,Infinity,Number.MIN_VALUE,'2'])assert.throws(()=>api.sampleExponential(rate,()=>.5));
  assert.throws(()=>api.sampleExponential(2**-1022,()=>.99),/overflows/);
  assert.throws(()=>api.sampleExponential(Number.MAX_VALUE,()=>.5),/subnormal/);
  assert.throws(()=>api.sampleExponential(2,()=>Number.MIN_VALUE),/underflows/);
});
test('HW9 path deterministic: no events retains a censored exposure, without an artificial horizon arrival',()=>{
  const p=api.simulatePoissonPath(1,.1,()=>.99);
  assert.equal(p.observedCount,0);assert.deepEqual(plain(p.arrivalTimes),[]);assert.deepEqual(plain(p.interarrivalTimes),[]);
  assert.equal(p.censoring.exposure,.1);assert.ok(p.censoring.nextArrivalTime>.1);
  assert.deepEqual(plain(api.buildCountingPoints(p)),[{x:0,y:0},{x:.1,y:0}]);assert.equal(api.countArrivalsAt(p.arrivalTimes,.1),0);
});
test('HW9 path deterministic: one event and a crossing gap are stored in separate fields',()=>{
  const p=api.simulatePoissonPath(1,1,sequence([.5,.9]));
  assert.equal(p.observedCount,1);close(p.arrivalTimes[0],Math.LN2);close(p.interarrivalTimes[0],Math.LN2);
  close(p.censoring.exposure,1-Math.LN2);close(p.censoring.nextInterarrival,Math.log(10));assert.ok(p.censoring.nextArrivalTime>1);
  assert.equal(p.arrivalTimes.length,p.interarrivalTimes.length);assert.equal(api.countArrivalsAt(p.arrivalTimes,1),1);
});
test('HW9 horizon boundary: an actual arrival exactly at H counts once, with zero exposure and no extra draw',()=>{
  const p=api.simulatePoissonPath(1,Math.LN2,sequence([.5]));
  assert.equal(p.observedCount,1);assert.equal(p.censoring.exposure,0);assert.equal(p.censoring.nextInterarrival,null);
  assert.equal(api.countArrivalsAt(p.arrivalTimes,Math.LN2-Number.EPSILON),0);assert.equal(api.countArrivalsAt(p.arrivalTimes,Math.LN2),1);
  assert.deepEqual(plain(api.buildCountingPoints(p)),[{x:0,y:0},{x:Math.LN2,y:1}]);
});
test('HW9 count lookup: right-continuous binary search before, at and after each arrival',()=>{
  const times=[.25,.5,1,2];
  for(const [t,n]of [[0,0],[.249,0],[.25,1],[.499,1],[.5,2],[1,3],[2,4],[100,4]])assert.equal(api.countArrivalsAt(times,t),n);
  for(const bad of [[0],[1,1],[2,1],[NaN],[Infinity],[-1]])assert.throws(()=>api.countArrivalsAt(bad,1));
  for(const time of [-1,Infinity,NaN,'1'])assert.throws(()=>api.countArrivalsAt(times,time));
});
test('HW9 seeded ensemble: positive gaps, strictly increasing times, path isolation and count conservation',()=>{
  const r=api.simulatePoissonEnsemble(2,10,100,42);let total=0;
  r.paths.forEach((p,id)=>{
    assert.equal(p.id,id);assert.equal(p.rate,2);assert.equal(p.horizon,10);assert.equal(p.complete,true);assert.equal(p.mode,'horizon');
    let t=0;p.interarrivalTimes.forEach((w,i)=>{assert.ok(w>0);const next=t+w;assert.equal(next,p.arrivalTimes[i]);assert.ok(next>t&&next<=10);t=next;});
    assert.equal(api.countArrivalsAt(p.arrivalTimes,0),0);assert.equal(api.countArrivalsAt(p.arrivalTimes,10),p.observedCount);
    assert.equal(p.censoring.exposure,10-t);assert.ok(p.censoring.nextArrivalTime>10);total+=p.observedCount;
    assert.ok(Object.isFrozen(p)&&Object.isFrozen(p.arrivalTimes)&&Object.isFrozen(p.interarrivalTimes)&&Object.isFrozen(p.censoring));
  });
  assert.equal(total,r.totalEvents);assert.equal(r.totalDraws,total+100);assert.ok(Object.isFrozen(r)&&Object.isFrozen(r.paths));
  assert.deepEqual(plain(r),plain(api.simulatePoissonEnsemble(2,10,100,42)));
  assert.notDeepEqual(plain(r.paths),plain(api.simulatePoissonEnsemble(2,10,100,43).paths));
});
test('HW9 count summaries deterministic: hand-computable counts [0,1,3] give mean 4/3 and sample variance 7/3',()=>{
  const paths=[api.simulatePoissonPath(1,3,()=>.99),api.simulatePoissonPath(1,3,sequence([.5,.99])),
    api.simulatePoissonPath(1,3,sequence([.5,.5,.5,.99]))];
  const s=api.summarizePoissonCounts(paths,1,3);close(s.empiricalMean,4/3);close(s.empiricalVariance,7/3);
  assert.equal(s.totalEvents,4);assert.equal(s.pathCount,3);assert.equal(s.theoreticalMean,3);assert.equal(s.theoreticalVariance,3);
  assert.equal(s.varianceConvention,'sample (n-1)');close(s.meanDifference,-5/3);close(s.varianceDifference,-2/3);
  const single=api.summarizePoissonCounts([paths[0]],1,3);assert.equal(single.empiricalVariance,null);assert.equal(single.varianceStatus,'undefined');
});
test('HW9 statistical sanity (fixed seed): 5000 independent-stream counts agree with Poisson moments within six analytical standard errors',()=>{
  const n=5000,mu=20,r=api.simulatePoissonEnsemble(2,10,n,42),s=api.summarizePoissonCounts(r.paths,2,10);
  // Var(mean)=mu/n; Var(unbiased sample variance)=mu/n+2*mu²/(n-1) for Poisson.
  const meanSE=Math.sqrt(mu/n),varianceSE=Math.sqrt(mu/n+2*mu*mu/(n-1));
  assert.ok(Math.abs(s.empiricalMean-mu)<=6*meanSE);assert.ok(Math.abs(s.empiricalVariance-mu)<=6*varianceSE);
  assert.equal(s.pathCount,n);assert.equal(s.totalEvents,r.totalEvents);
});
test('HW9 validation: bounded parameters, finite seeds, integer path count and workload',()=>{
  for(const values of [[0,10,100,42],[-1,10,100,42],[NaN,10,100,42],[Infinity,10,100,42],[2,0,100,42],[2,-1,100,42],
    [2,Infinity,100,42],[2,10,0,42],[2,10,5001,42],[2,10,1.5,42],[2,10,100,-1],[2,10,100,2**32],[2,10,100,1.5],
    [2,10,100,NaN],[1e-7,1,1,42],[1,1e7,1,42],[2,10,5000,Infinity],[1e6,1e6,1,42]])assert.throws(()=>api.simulatePoissonEnsemble(...values));
  assert.doesNotThrow(()=>api.validateParameters(1e-6,1e-6,5000,0));assert.doesNotThrow(()=>api.validateParameters(2,10,5000,0xffffffff));
  assert.throws(()=>api.createSeededRandom(42,5000));
});
test('HW9 numerical and resource limits: nonadvancing times, event caps and draw caps never return incomplete paths',()=>{
  assert.throws(()=>api.simulatePoissonPath(1,100,sequence([.99,1e-20])),/cannot advance/);
  assert.throws(()=>api.simulatePoissonPath(1,10,()=>.5,{maxEvents:2}),/event limit/);
  assert.throws(()=>api.simulatePoissonPath(1,10,()=>.5,{maxDraws:2}),/draw limit/);
  assert.throws(()=>api.simulatePoissonEnsemble(2,10,10,42,{maxEvents:5}),/event limit/);
  assert.throws(()=>api.simulatePoissonEnsemble(2,10,10,42,{maxDraws:5}),/draw limit/);
});
test('HW9 summary validation: corrupt counts, metadata, times and incomplete paths are rejected',()=>{
  const p=api.simulatePoissonPath(1,1,sequence([.5,.9]));
  for(const override of [{observedCount:-1},{observedCount:2},{complete:false},{horizon:2},{rate:2},{interarrivalTimes:[]},
    {arrivalTimes:[.1],interarrivalTimes:[.3]},{arrivalTimes:[2],interarrivalTimes:[2]}])assert.throws(()=>api.summarizePoissonCounts([{...p,...override}],1,1));
  assert.throws(()=>api.summarizePoissonCounts([],1,1));assert.throws(()=>api.buildCountingPoints({}));
});
test('HW9 state atomicity: invalid input and exhausted resources preserve the exact previous result',()=>{
  const previous=api.resetSimulation();
  assert.throws(()=>api.runSimulation({rate:0,horizon:10,pathCount:100,seed:42}));assert.equal(api.lastResult,previous);
  assert.throws(()=>api.runSimulation(api.defaults,{maxEvents:3}));assert.equal(api.lastResult,previous);
  assert.throws(()=>api.runSimulation(api.defaults,{maxDraws:3}));assert.equal(api.lastResult,previous);
  const next=api.runSimulation({...api.defaults,seed:43});assert.equal(api.lastResult,next);assert.notDeepEqual(plain(next),plain(previous));
  assert.deepEqual(plain(api.resetSimulation()),plain(previous));
});
test('HW9 asynchronous simulation: sync equivalence, timer yielding and cancelled work cannot commit stale state',async()=>{
  const expected=api.runSimulation(api.defaults);let cancelled=false,timerRan=false;
  setTimeout(()=>{timerRan=true;},0);
  assert.deepEqual(plain(await api.runSimulationAsync(api.defaults)),plain(expected));assert.equal(timerRan,true);
  const previous=api.lastResult;
  const pending=api.runSimulationAsync({...api.defaults,pathCount:5000},{isCancelled:()=>cancelled});cancelled=true;
  await assert.rejects(pending,/cancelled/);assert.equal(api.lastResult,previous);
});
