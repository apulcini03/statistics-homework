import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';
const context=vm.createContext({setTimeout});
new vm.Script(readFileSync(new URL('../homework-11/script.js',import.meta.url),'utf8')).runInContext(context);
const api=vm.runInContext('StochasticProcessesHW10',context);
const plain=x=>JSON.parse(JSON.stringify(x));
const near=(actual,expected,tolerance=2e-12)=>assert.ok(Number.isFinite(actual)&&Math.abs(actual-expected)<=tolerance*Math.max(1,Math.abs(expected)),`${actual} != ${expected}`);
const p=extra=>({...plain(api.defaults),steps:8,pathCount:3,...extra});
const invalid=fn=>assert.throws(fn,e=>e.status==='Invalid');
const unavailable=fn=>assert.throws(fn,e=>e.status==='Unavailable');
function manualPaths(finals,params){return finals.map((value,id)=>({id,parameters:params,times:[0,params.horizon],values:[params.initialValue,value],initialValue:params.initialValue,finalValue:value}));}

test('GBM PRNG: independently calculated seed-42 golden sequence and strict seed validation',()=>{
  const rng=api.createSeededRandom(42),expected=[0.156374619808048,0.6335184210911393,0.5499784420244396,0.9933013359550387,0.8965381442103535];
  assert.deepEqual(expected.map(()=>rng()),expected);assert.equal(rng.draws,5);
  for(const seed of [-1,2**32,1.5,NaN,Infinity,'42',null])invalid(()=>api.createSeededRandom(seed));
  const r=api.createSeededRandom(0xffffffff);assert.ok(r()>=0&&r()<1);
});
test('GBM PRNG: same seed repeats; different seeds/streams differ and consume disjoint bounded blocks',()=>{
  const take=r=>Array.from({length:20},()=>r());
  assert.deepEqual(take(api.createSeededRandom(42)),take(api.createSeededRandom(42)));
  assert.notDeepEqual(take(api.createSeededRandom(42)),take(api.createSeededRandom(43)));
  assert.notDeepEqual(take(api.createSeededRandom(42,0)),take(api.createSeededRandom(42,1)));
  const a=api.createSeededRandom(42,0),b=api.createSeededRandom(42,1);a();b();b();
  const reference=api.createSeededRandom(42);reference();assert.equal(a(),reference(),'Independent counter ownership');
  invalid(()=>api.createSeededRandom(42,-1));invalid(()=>api.createSeededRandom(42,5000));
  const limited=api.createSeededRandom(1);for(let i=0;i<api.limits.streamStride;i++)limited();invalid(()=>limited());
  assert.ok(2*api.limits.maxSteps<api.limits.streamStride);
});
test('GBM normal sampler: controlled Box–Muller inputs, finite endpoints and no shared caches',()=>{
  let draws=[0.5,0];near(api.sampleStandardNormal(()=>draws.shift()),1.1774100225154747);
  assert.equal(api.sampleStandardNormal(()=>0),0);
  draws=[1-Number.EPSILON,0];near(api.sampleStandardNormal(()=>draws.shift()),Math.sqrt(-2*Math.log(Number.EPSILON)));
  for(const pair of [[1,0],[-0.1,0],[NaN,0],[0,Infinity],[0,1],[0,'0']]){let i=0;invalid(()=>api.sampleStandardNormal(()=>pair[i++]));}
  invalid(()=>api.sampleStandardNormal(null));
  const a=api.createSeededRandom(42),b=api.createSeededRandom(42),other=api.createSeededRandom(9);
  assert.equal(api.sampleStandardNormal(a),api.sampleStandardNormal(b));api.sampleStandardNormal(other);
  assert.equal(api.sampleStandardNormal(a),api.sampleStandardNormal(b));assert.equal(a.draws,4);
});
test('GBM statistical calibration: 10000 seeded standard normals satisfy six-standard-error moment bounds',()=>{
  const rng=api.createSeededRandom(42);let sum=0,squares=0;const n=10000;
  for(let i=0;i<n;i++){const z=api.sampleStandardNormal(rng);assert.ok(Number.isFinite(z));sum+=z;squares+=z*z;}
  const mean=sum/n,variance=(squares-n*mean*mean)/(n-1);
  assert.ok(Math.abs(mean)<=6/Math.sqrt(n));assert.ok(Math.abs(variance-1)<=6*Math.sqrt(2/(n-1)));
});
test('GBM exact step: independent high-precision reference, controlled zero innovation and deterministic cases',()=>{
  near(api.gbmExactStep(100,0.05,0.2,0.25,1.5),117.05807579816937);
  near(api.gbmExactStep(100,0.05,0.2,0.25,0),100*Math.exp(0.0075));
  near(api.gbmExactStep(100,0.05,0,1,-9),105.1271096376024);
  assert.equal(api.gbmExactStep(100,0,0,1,1),100);
  near(api.gbmExactStep(100,0,0.2,1,0),98.01986733067552);
  for(const value of [0,-1,Infinity,NaN])invalid(()=>api.gbmExactStep(value,0,0,1,0));
  invalid(()=>api.gbmExactStep(1,0,-1,1,0));invalid(()=>api.gbmExactStep(1,0,1,0,0));invalid(()=>api.gbmExactStep(1,0,1,1,NaN));
});
test('GBM exact step: balanced large exponents remain finite; genuine overflow/underflow is Unavailable',()=>{
  near(api.gbmExactStep(1e-300,800,0,1,0)/2.7263745721125665e47,1,1e-12);
  near(api.gbmExactStep(1e300,-800,0,1,0)/3.667874584177687e-48,1,1e-12);
  unavailable(()=>api.gbmExactStep(1,1000,0,1,0));unavailable(()=>api.gbmExactStep(1,-1000,0,1,0));
  unavailable(()=>api.gbmExactStep(Number.MAX_VALUE,1e-15,0,1,0));
  unavailable(()=>api.gbmExactStep(Number.MIN_VALUE,0,0,1,0));
  unavailable(()=>api.gbmExactStep(1,0,1e200,1,0));
});
test('GBM path: exact N+1 grid, initial state, positive values and strict time advancement',()=>{
  const path=api.simulateGBMPath(100,0.05,0.2,1,8,api.createSeededRandom(42));
  assert.equal(path.values.length,9);assert.equal(path.values[0],100);assert.equal(path.finalValue,path.values[8]);
  assert.deepEqual([...path.times],[0,0.125,0.25,0.375,0.5,0.625,0.75,0.875,1]);
  assert.ok(path.values.every(x=>Number.isFinite(x)&&x>0));assert.equal(path.diagnostics.normalDraws,8);assert.equal(path.diagnostics.uniformDraws,16);
  assert.ok(Object.isFrozen(path)&&Object.isFrozen(path.values)&&Object.isFrozen(path.times));
  unavailable(()=>api.simulateGBMPath(1,0,0,Number.MIN_VALUE,2,()=>0));
});
test('GBM path: controlled innovations match the closed solution without Euler drift',()=>{
  const path=api.simulateGBMPath(100,0.05,0.2,1,4,()=>0);
  for(let i=0;i<=4;i++)near(path.values[i],100*Math.exp(0.03*i/4));
  const deterministic=api.simulateGBMPath(100,0.05,0,1,4,()=>{assert.fail('Sigma zero must not sample noise');});
  for(let i=0;i<=4;i++)near(deterministic.values[i],100*Math.exp(0.05*i/4));
  assert.equal(deterministic.diagnostics.normalDraws,0);
});
test('GBM path: repeatability and standalone stream identities support composition without global state',()=>{
  const draw=(seed,id=0)=>api.simulateGBMPath(100,0,0.2,1,8,api.createSeededRandom(seed,id));
  assert.deepEqual(plain(draw(42)),plain(draw(42)));assert.notDeepEqual([...draw(42).values],[...draw(43).values]);assert.equal(draw(42,1).id,1);
  const params=p({drift:0,pathCount:2});const paths=[draw(42,0),draw(42,1)];
  assert.equal(api.summarizeGBMEnsemble(paths,params).pathCount,2);
});
test('GBM theoretical moments: independently verified defaults, time zero and sigma zero',()=>{
  const m=api.gbmTheoreticalMoments(100,0.05,0.2,1);
  near(m.mean,105.1271096376024);near(m.variance,451.0288078157966);near(m.standardDeviation,21.23743882429792);
  assert.deepEqual(plain(api.gbmTheoreticalMoments(100,9,2,0)),{mean:100,variance:0,standardDeviation:0});
  assert.deepEqual(plain(api.gbmTheoreticalMoments(100,0,0,1)),{mean:100,variance:0,standardDeviation:0});
  invalid(()=>api.gbmTheoreticalMoments(100,0,0,-1));
});
test('GBM theoretical moments: expm1 retains tiny variance and log products avoid artificial overflow',()=>{
  const tiny=api.gbmTheoreticalMoments(1,0,1e-8,1).variance;
  assert.ok(tiny>0);assert.ok(Math.abs(tiny/1e-16-1)<1e-12);
  near(api.gbmTheoreticalMoments(1e200,0,1e-100,1).variance/1e200,1,1e-12);
  near(api.gbmTheoreticalMoments(1,-500,Math.sqrt(1000),1).variance,1,1e-12);
  unavailable(()=>api.gbmTheoreticalMoments(1e-100,-10,0,100));
  unavailable(()=>api.gbmTheoreticalMoments(100,0,5,100));
  unavailable(()=>api.gbmTheoreticalMoments(1e-200,0,0.2,1));
});
test('GBM precision policy: unresolved nonzero dispersion is Unavailable, never fabricated as zero sample variability',()=>{
  const tiny=p({volatility:1e-18});assert.ok(api.gbmTheoreticalMoments(100,0.05,1e-18,1).variance>0);
  unavailable(()=>api.simulateGBMEnsemble(tiny));
  unavailable(()=>api.simulateGBMPath(100,0.05,1e-18,1,8,api.createSeededRandom(42)));
  const small=api.simulateGBMEnsemble(p({volatility:1e-8,pathCount:32}));assert.equal(small.status,'Valid');assert.ok(small.summary.variance>0);
  assert.ok(api.validateGBMParameters(p({steps:10000,pathCount:100})), 'The exact transition budget remains valid');
});
test('GBM terminal summary: manual values use M-1, retain precision and handle large offsets',()=>{
  const params=p({initialValue:2,drift:0,volatility:1,steps:1,pathCount:3});
  const s=api.summarizeGBMEnsemble(manualPaths([1,2,3],params),params);
  assert.equal(s.mean,2);near(s.variance,1);near(s.standardDeviation,1);assert.equal(s.minimum,1);assert.equal(s.maximum,3);
  const shifted={...params,initialValue:1e12};const large=api.summarizeGBMEnsemble(manualPaths([1e12-1,1e12,1e12+1],shifted),shifted);
  assert.equal(large.mean,1e12);near(large.variance,1);
});
test('GBM terminal summary: one path has undefined sample variance; identical deterministic paths have zero variance',()=>{
  const single=api.simulateGBMEnsemble(p({pathCount:1}));assert.equal(single.summary.variance,null);assert.equal(single.summary.standardDeviation,null);assert.equal(single.summary.varianceStatus,'Undefined');
  const deterministic=api.simulateGBMEnsemble(p({volatility:0}));assert.equal(deterministic.summary.variance,0);assert.equal(deterministic.summary.relativeVarianceError,null);
  assert.deepEqual([...deterministic.empiricalMeans],[...deterministic.theoreticalMeans]);
});
test('GBM ensemble: every path participates; means and chart data use the same complete, immutable grid',()=>{
  const r=api.simulateGBMEnsemble(p());assert.equal(r.status,'Valid');assert.equal(r.complete,true);assert.equal(r.paths.length,3);
  for(let i=0;i<=8;i++)near(r.empiricalMeans[i],r.paths.reduce((sum,path)=>sum+path.values[i],0)/3);
  assert.equal(r.empiricalMeans.at(-1),r.summary.mean);assert.ok(r.paths.every(path=>path.times===r.times));
  assert.deepEqual([...r.chartSeries].map(s=>s.role),['path','path','path','theory','empirical']);
  for(const s of r.chartSeries){assert.equal(s.data.length,9);for(let i=0;i<9;i++){assert.equal(s.data[i].x,r.times[i]);assert.equal(s.data[i].y,s.role==='path'?r.paths[s.pathId].values[i]:s.role==='theory'?r.theoreticalMeans[i]:r.empiricalMeans[i]);}}
  assert.equal(api.lastGBMResult,null,'Pure simulation must not publish application state');
});
test('GBM ensemble: increasing path count preserves every prior stream and changing seed changes paths',()=>{
  const a=api.simulateGBMEnsemble(p({pathCount:2})),b=api.simulateGBMEnsemble(p({pathCount:4})),c=api.simulateGBMEnsemble(p({seed:43,pathCount:2}));
  for(let i=0;i<2;i++)assert.deepEqual([...a.paths[i].values],[...b.paths[i].values]);
  assert.notDeepEqual([...a.paths[0].values],[...c.paths[0].values]);assert.notDeepEqual([...a.paths[0].values],[...a.paths[1].values]);
});
for(const [key,value]of [['initialValue',0],['initialValue',Infinity],['initialValue',1e101],['drift',NaN],['drift',11],['volatility',-1],['volatility',6],['horizon',0],['horizon',101],['steps',0],['steps',1.5],['steps',10001],['pathCount',0],['pathCount',5001],['seed',-1],['seed',2**32],['seed',1.5],['seed','42']]){
  test(`GBM validation: reject ${key}=${String(value)} without silent defaults`,()=>invalid(()=>api.validateGBMParameters(p({[key]:value}))));
}
test('GBM computational limits and display limits never truncate the scientific ensemble',()=>{
  invalid(()=>api.simulateGBMEnsemble(p({steps:10000,pathCount:101})));
  const r=api.simulateGBMEnsemble(p({steps:10000,pathCount:2,volatility:0,drift:0}));
  assert.equal(r.paths.length,2);assert.equal(r.paths[0].values.length,10001);assert.equal(r.displayedPathCount,1);
  assert.equal(r.chartSeries.length,3);assert.equal(r.chartSeries[0].data.length,10001);
});
test('GBM summary rejects malformed paths, non-finite states and inconsistent metadata',()=>{
  const params=p({steps:1,pathCount:3});const paths=manualPaths([90,100,110],params);
  for(const change of [r=>r.pop(),r=>r[0].values.pop(),r=>r[0].values[1]=0,r=>r[0].values[1]=Infinity,r=>r[0].times[1]=0,r=>r[0].parameters={...params,drift:1},r=>r[0].finalValue=999]){
    const bad=plain(paths);change(bad);invalid(()=>api.summarizeGBMEnsemble(bad,params));
  }
});
test('GBM statistical calibration: 5000 seeded trajectories agree with analytic lognormal moments within six standard errors',()=>{
  const n=5000,r=api.simulateGBMEnsemble(p({pathCount:n,steps:8}));
  const mean=100*Math.exp(0.05),variance=10000*Math.exp(0.1)*Math.expm1(0.04);
  const excess=Math.exp(0.16)+2*Math.exp(0.12)+3*Math.exp(0.08)-6;
  const varianceSE=variance*Math.sqrt(((excess+3)-(n-3)/(n-1))/n);
  assert.ok(Math.abs(r.summary.mean-mean)<=6*Math.sqrt(variance/n));
  assert.ok(Math.abs(r.summary.variance-variance)<=6*varianceSE);
});
test('GBM application transaction: asynchronous output equals pure output and commits only complete results',async()=>{
  const params=p(),expected=api.simulateGBMEnsemble(params);let yields=0;
  const r=await api.runGBMSimulationAsync(params,{yieldControl:async()=>{yields++;}});
  assert.ok(yields>0);assert.deepEqual(plain(r),plain(expected));assert.equal(api.lastGBMResult,r);
  const last=r;
  await assert.rejects(api.runGBMSimulationAsync(p({seed:-1})),e=>e.status==='Invalid');assert.equal(api.lastGBMResult,last);
  await assert.rejects(api.runGBMSimulationAsync(p({volatility:5,horizon:100})),e=>e.status==='Unavailable');assert.equal(api.lastGBMResult,last);
});
test('GBM cancellation and overlapping runs preserve the last valid result and prevent stale publication',async()=>{
  const last=api.lastGBMResult;let yields=0;
  await assert.rejects(api.runGBMSimulationAsync(p({steps:10000,pathCount:100}),{yieldControl:async()=>{if(++yields===2)api.cancelGBMSimulation();}}),e=>e.name==='AbortError');assert.equal(api.lastGBMResult,last);
  let release;const old=api.runGBMSimulationAsync(p({steps:3000}),{yieldControl:()=>new Promise(resolve=>{release=resolve;})});
  const newest=await api.runGBMSimulationAsync(p({seed:7}),{yieldControl:async()=>{}});release();await assert.rejects(old,e=>e.name==='AbortError');assert.equal(api.lastGBMResult,newest);
});
test('GBM default reset: seed-42 observations and terminal summary are reproducible without hardcoded application outputs',async()=>{
  const r=await api.resetGBMSimulation({yieldControl:async()=>{}});
  assert.deepEqual(plain(r.parameters),plain(api.defaults));
  const expected=[100,99.5220542976364,101.12984162511019,101.25773948461307,101.10940207083014,101.33565559964981];
  r.paths[0].values.slice(0,6).forEach((value,i)=>near(value,expected[i]));
  near(r.paths[0].finalValue,67.01326027322341);
  near(r.summary.mean,107.36838791529455);near(r.summary.variance,464.61781815822445);
});
