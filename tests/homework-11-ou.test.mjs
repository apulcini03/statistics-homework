import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {test} from 'node:test';
const context=vm.createContext({setTimeout});
new vm.Script(readFileSync(new URL('../homework-11/script.js',import.meta.url),'utf8')).runInContext(context);
const api=vm.runInContext('StochasticProcessesHW10',context);
const plain=x=>JSON.parse(JSON.stringify(x));
const p=extra=>({...plain(api.ouDefaults),steps:8,pathCount:3,...extra});
const near=(a,b,tol=3e-12)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=tol*Math.max(1,Math.abs(b)),`${a} != ${b}`);
const relative=(a,b)=>assert.ok(Math.abs(a/b-1)<3e-12,`${a} != ${b}`);
const invalid=fn=>assert.throws(fn,e=>e.status==='Invalid');
const unavailable=fn=>assert.throws(fn,e=>e.status==='Unavailable');
const fast={yieldControl:()=>Promise.resolve()};
function manual(finals,params){return finals.map((value,id)=>({id,parameters:params,times:[0,params.horizon],values:[params.initialValue,value],initialValue:params.initialValue,finalValue:value}));}

test('OU exact step: independent conditional mean and Gaussian innovation formula',()=>{
 const expected=-2+7*Math.exp(-0.15)+0.7*Math.sqrt((1-Math.exp(-0.3))/3)*1.25;
 near(api.ouExactStep(5,1.5,-2,0.7,0.1,1.25),expected);
 near(api.ouExactStep(5,1.5,-2,0.7,0.1,0),-2+7*Math.exp(-0.15));
});
test('OU conditional variance and decay diagnostics agree with the exact transition',()=>{
 const path=api.simulateOUPath(5,1.5,0,1,5,500,api.createSeededRandom(42));
 near(path.diagnostics.decay,Math.exp(-0.015));near(path.diagnostics.conditionalVariance,(1-Math.exp(-0.03))/3);
 near(path.values[1],4.8868785452575105);near(path.finalValue,-0.7521580284882563);
});
test('OU expm1: tiny theta*dt retains Brownian-scale innovation rather than rounded-zero variance',()=>{
 relative(api.ouExactStep(0,1e-20,0,2,1e-10,1),2e-5);
 relative(api.ouExactStep(0,1e-300,0,1,1e-300,1),1e-150);
});
test('OU large theta*dt and balanced scales avoid intermediate square and denominator overflow',()=>{
 near(api.ouExactStep(1,1e300,3,1e150,1,1),3+Math.SQRT1_2);
 const t=api.ouTheoreticalMoments(3,1e300,3,1e150,1);near(t.variance,0.5);near(t.stationaryVariance,0.5);
});
test('OU signed states and zero crossings are permitted, without positivity or equilibrium clamps',()=>{
 assert.ok(api.ouExactStep(-5,1,-2,1,0.2,-2)<0);
 assert.equal(api.ouExactStep(0,1,0,1,0.2,0),0);
 assert.ok(api.ouExactStep(0,1,0,1,0.2,10)>0);
 near(api.ouExactStep(1e308,1,-1e308,0,Math.LN2,0),0);
});
test('OU default moments: independent analytic mean, finite-time variance, stationary variance and half-life',()=>{
 const t=api.ouTheoreticalMoments(5,1.5,0,1,5);
 near(t.mean,0.002765421850739168);near(t.variance,0.33333323136589316);
 near(t.stationaryVariance,1/3);near(t.standardDeviation,Math.sqrt((1-Math.exp(-15))/3));
 near(t.stationaryStandardDeviation,1/Math.sqrt(3));near(t.halfLife,0.46209812037329684);
 assert.ok(t.variance<t.stationaryVariance);
});
test('OU time zero preserves the initial deterministic state and zero finite-time variance',()=>{
 const t=api.ouTheoreticalMoments(-5,1.5,-2,1,0);assert.equal(t.mean,-5);assert.equal(t.variance,0);near(t.stationaryVariance,1/3);
});
test('OU deterministic sigma=0 paths consume no randomness and follow the analytic relaxation',()=>{
 const r=api.simulateOUEnsemble(p({volatility:0}));const first=r.paths[0];
 first.values.forEach((value,i)=>near(value,5*Math.exp(-1.5*r.times[i])));
 for(const path of r.paths){assert.deepEqual(path.values,first.values);assert.equal(path.diagnostics.uniformDraws,0);}
 assert.equal(r.summary.variance,0);assert.equal(r.summary.theoreticalVariance,0);assert.equal(r.summary.stationaryVariance,0);
});
test('OU initial equilibrium: constant ensemble mean is theoretical, individual noisy paths fluctuate',()=>{
 const r=api.simulateOUEnsemble(p({initialValue:-2,equilibrium:-2}));
 assert.ok(r.theoreticalMeans.every(x=>x===-2));assert.ok(r.paths[0].values.some(x=>x!==-2));
 const variances=r.times.map(t=>api.ouTheoreticalMoments(-2,1.5,-2,1,t).variance);
 assert.ok(variances.every((x,i)=>i===0||x>variances[i-1]));
});
test('OU theta=0.5 versus theta=2: mean decay, half-life and stationary spread differ as predicted',()=>{
 const slow=api.ouTheoreticalMoments(5,0.5,0,1,1),fast=api.ouTheoreticalMoments(5,2,0,1,1);
 near(slow.mean,5*Math.exp(-0.5));near(fast.mean,5*Math.exp(-2));
 assert.ok(slow.mean>fast.mean);near(slow.halfLife/fast.halfLife,4);near(slow.stationaryVariance,1);near(fast.stationaryVariance,0.25);
});
test('OU paths: exactly N+1 strictly increasing grid points, shared grid and exact endpoints',()=>{
 const params=p({initialValue:-5,equilibrium:-2,steps:13}),r=api.simulateOUEnsemble(params);
 for(const [id,path]of r.paths.entries()){
  assert.equal(path.id,id);assert.equal(path.values.length,14);assert.equal(path.values[0],-5);assert.equal(path.finalValue,path.values[13]);
  assert.equal(path.times,r.times);assert.equal(path.times[13],5);assert.ok(path.times.every((t,i)=>i===0||t>path.times[i-1]));
  assert.ok(path.values.every(Number.isFinite));assert.equal(path.diagnostics.normalDraws,13);
 }
 assert.ok(Object.isFrozen(r)&&Object.isFrozen(r.paths[0].values));
});
test('OU seeded reproducibility: no global Gaussian cache, distinct streams and seed sensitivity',()=>{
 const a=api.simulateOUEnsemble(p()),b=api.simulateOUEnsemble(p());assert.deepEqual(a,b);
 assert.notDeepEqual(a.paths[0].values,a.paths[1].values);assert.notDeepEqual(a.paths[0].values,api.simulateOUEnsemble(p({seed:43})).paths[0].values);
 const single=api.simulateOUPath(5,1.5,0,1,5,8,api.createSeededRandom(42));assert.deepEqual(single.values,a.paths[0].values);
 assert.equal(a.paths[0].diagnostics.uniformDraws,16);
});
test('OU terminal sample moments: manually verified negative/zero/positive values and M-1 convention',()=>{
 const params=p({initialValue:0,steps:1}),s=api.summarizeOUEnsemble(manual([-1,0,1],params),params);
 assert.equal(s.mean,0);near(s.variance,1);assert.equal(s.minimum,-1);assert.equal(s.maximum,1);assert.equal(s.varianceConvention,'sample (M-1)');
});
test('OU signed summaries preserve narrow dispersion at a high offset',()=>{
 const params=p({initialValue:1e12,equilibrium:1e12,steps:1});const s=api.summarizeOUEnsemble(manual([1e12-1,1e12,1e12+1],params),params);
 assert.equal(s.mean,1e12);near(s.variance,1,1e-12);
});
test('OU M=1: mean defined; sample variance and standard deviation explicitly Undefined',()=>{
 const s=api.simulateOUEnsemble(p({pathCount:1})).summary;
 assert.equal(s.variance,null);assert.equal(s.standardDeviation,null);assert.equal(s.varianceError,null);assert.equal(s.varianceStatus,'Undefined');
});
test('OU ensemble curves use all paths, actual coordinates and a distinct horizontal equilibrium series',()=>{
 const r=api.simulateOUEnsemble(p({equilibrium:-2}));
 r.empiricalMeans.forEach((v,i)=>near(v,r.paths.reduce((sum,path)=>sum+path.values[i],0)/3));
 near(r.empiricalMeans.at(-1),r.summary.mean);assert.equal(r.chartSeries.length,6);
 assert.equal(r.chartSeries.at(-1).role,'equilibrium');assert.ok(r.chartSeries.at(-1).data.every(point=>point.y===-2));
 for(const series of r.chartSeries){assert.equal(series.data.length,9);series.data.forEach((point,i)=>assert.equal(point.x,r.times[i]));}
});
test('OU display limits never truncate the full simulation or terminal statistics',()=>{
 const r=api.simulateOUEnsemble(p({pathCount:12,steps:8}));assert.equal(r.paths.length,12);assert.equal(r.summary.pathCount,12);assert.equal(r.displayedPathCount,10);
 const long=api.simulateOUEnsemble(p({steps:10000,pathCount:1}));assert.equal(long.paths[0].values.length,10001);assert.equal(long.chartSeries[0].data.length,10001);
});
test('OU validation: finite signed parameters, positive theta/horizon, strict integers and seed bounds',()=>{
 for(const extra of [{initialValue:NaN},{initialValue:Infinity},{meanReversion:0},{meanReversion:-1},{meanReversion:Infinity},{equilibrium:NaN},{volatility:-1},{horizon:0},{horizon:Infinity},{steps:0},{steps:1.5},{pathCount:0},{pathCount:5001},{seed:-1},{seed:2**32},{seed:'42'}])invalid(()=>api.simulateOUEnsemble(p(extra)));
 invalid(()=>api.simulateOUEnsemble(p({steps:10000,pathCount:101})));invalid(()=>api.simulateOUEnsemble(p({steps:10001})));
 assert.equal(api.validateOUParameters(p({initialValue:0,equilibrium:-5})).initialValue,0);
});
test('OU pure step and moment validation reject nonfinite draws and invalid mathematical domains',()=>{
 for(const z of [NaN,Infinity,'0'])invalid(()=>api.ouExactStep(0,1,0,1,1,z));
 invalid(()=>api.ouExactStep(0,0,0,1,1,0));invalid(()=>api.ouExactStep(0,1,0,1,0,0));
 invalid(()=>api.ouTheoreticalMoments(0,1,0,1,-1));invalid(()=>api.ouTheoreticalMoments(0,1,0,-1,1));
});
test('OU numerical failures: variance overflow/underflow and nonrepresentable nonzero means are explicit',()=>{
 unavailable(()=>api.ouTheoreticalMoments(0,1,0,1e308,1));unavailable(()=>api.ouTheoreticalMoments(0,1,0,1e-200,1));
 unavailable(()=>api.ouExactStep(1,1,0,0,1000,0));unavailable(()=>api.ouExactStep(0,1,0,1e150,1,1e308));
 unavailable(()=>api.simulateOUPath(0,1,0,1,Number.MIN_VALUE,10,api.createSeededRandom(42)));
});
test('OU nonzero but unresolved noise is Unavailable rather than a false deterministic result',()=>{
 unavailable(()=>api.simulateOUEnsemble(p({volatility:1e-20})));
 unavailable(()=>api.simulateOUPath(5,1.5,0,1e-20,5,8,api.createSeededRandom(42)));
 const r=api.simulateOUEnsemble(p({initialValue:0,equilibrium:0,volatility:1e-100}));assert.ok(r.summary.variance>0);
});
test('OU summaries reject corrupt metadata, grids, endpoints and partial paths',()=>{
 const params=p(),r=api.simulateOUEnsemble(params);
 for(const change of [paths=>paths.pop(),paths=>paths[0].values.pop(),paths=>paths[0].times[1]=0,paths=>paths[0].finalValue=0,paths=>paths[0].parameters.meanReversion=2,paths=>paths[0].values[1]=NaN]){
  const paths=plain(r.paths);change(paths);invalid(()=>api.summarizeOUEnsemble(paths,params));
 }
});
test('OU statistical check with fixed seed: 5000 paths within six analytical Gaussian standard errors',()=>{
 const params=p({steps:16,pathCount:5000}),s=api.simulateOUEnsemble(params).summary;
 const mean=5*Math.exp(-7.5),variance=(1-Math.exp(-15))/3;
 const meanSE=Math.sqrt(variance/5000),varianceSE=variance*Math.sqrt(2/4999);
 assert.ok(Math.abs(s.mean-mean)<6*meanSE);assert.ok(Math.abs(s.variance-variance)<6*varianceSE);
});
test('OU default seed-42 results match a separate Python recurrence and analytical moments',()=>{
 const r=api.simulateOUEnsemble(api.ouDefaults);
 near(r.summary.mean,-0.009622690608586086);near(r.summary.variance,0.3249226869964628);near(r.paths[0].finalValue,-0.7521580284882563);
 const meanSE=Math.sqrt(((1-Math.exp(-15))/3)/1000);assert.ok(Math.abs(r.summary.mean-5*Math.exp(-7.5))<6*meanSE);
 assert.ok(Math.abs(r.summary.variance-(1-Math.exp(-15))/3)<6*((1-Math.exp(-15))/3)*Math.sqrt(2/999));
});
test('OU pure APIs do not commit state; asynchronous and synchronous results are identical',async()=>{
 assert.equal(api.lastOUResult,null);const sync=api.simulateOUEnsemble(p());assert.equal(api.lastOUResult,null);
 const result=await api.runOUSimulationAsync(p(),fast);assert.deepEqual(result,sync);assert.equal(api.lastOUResult,result);
});
test('OU invalid and numerical runs preserve the exact last complete result',async()=>{
 const before=api.lastOUResult;
 await assert.rejects(api.runOUSimulationAsync(p({meanReversion:0}),fast),e=>e.status==='Invalid');assert.equal(api.lastOUResult,before);
 await assert.rejects(api.runOUSimulationAsync(p({volatility:1e-20}),fast),e=>e.status==='Unavailable');assert.equal(api.lastOUResult,before);
});
test('OU cancellation and overlapping transactions cannot publish stale partial ensembles',async()=>{
 const before=api.lastOUResult;let yields=0;
 await assert.rejects(api.runOUSimulationAsync(p(),{yieldControl:async()=>{if(++yields===1)api.cancelOUSimulation();}}),e=>e.name==='AbortError');assert.equal(api.lastOUResult,before);
 let release;const first=api.runOUSimulationAsync(p(),{yieldControl:()=>new Promise(resolve=>{release=resolve;})});
 const second=await api.runOUSimulationAsync(p({seed:7}),fast);release();await assert.rejects(first,e=>e.status==='Cancelled');assert.equal(api.lastOUResult,second);
});
test('OU and GBM transactions, cancellation and reproducibility remain independent',async()=>{
 const gbmParams={...plain(api.defaults),steps:8,pathCount:3};
 const [gbm,ou]=await Promise.all([api.runGBMSimulationAsync(gbmParams,fast),api.runOUSimulationAsync(p(),fast)]);
 assert.equal(api.lastGBMResult,gbm);assert.equal(api.lastOUResult,ou);
 api.cancelOUSimulation();assert.equal(api.lastGBMResult,gbm);api.cancelGBMSimulation();assert.equal(api.lastOUResult,ou);
 let cancelled=false;
 const running=api.runGBMSimulationAsync(gbmParams,{yieldControl:async()=>{if(!cancelled){cancelled=true;await api.runOUSimulationAsync(p({seed:8}),fast);api.cancelOUSimulation();}}});
 assert.deepEqual(await running,gbm);near(api.simulateGBMEnsemble(api.defaults).summary.mean,107.36838791529455);
});
test('OU reset restores only OU defaults and leaves the GBM result object intact',async()=>{
 const before=api.lastGBMResult;const result=await api.resetOUSimulation(fast);
 assert.deepEqual(plain(result.parameters),plain(api.ouDefaults));assert.equal(api.lastGBMResult,before);near(result.summary.mean,-0.009622690608586086);
});

test('OU fast relaxation: decayed initial scales do not falsely classify resolvable innovations as unavailable',()=>{
 const r=api.simulateOUEnsemble(p({initialValue:1e100,equilibrium:1,meanReversion:1e6,steps:1}));
 near(r.summary.theoreticalMean,1);near(r.summary.theoreticalVariance,5e-7);
 assert.ok(r.paths.every(path=>Math.abs(path.finalValue-1)<0.01));assert.ok(r.summary.variance>0);
});
