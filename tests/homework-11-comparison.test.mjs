import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {test} from 'node:test';
const context=vm.createContext({setTimeout});
new vm.Script(readFileSync(new URL('../homework-11/script.js',import.meta.url),'utf8')).runInContext(context);
const api=vm.runInContext('StochasticProcessesHW10',context),plain=x=>JSON.parse(JSON.stringify(x));
const p=(extra={})=>({...plain(api.comparisonDefaults),steps:8,pathCount:3,...extra,gbm:{...plain(api.comparisonDefaults.gbm),...extra.gbm},ou:{...plain(api.comparisonDefaults.ou),...extra.ou}});
const near=(actual,expected,tol=3e-12)=>assert.ok(Number.isFinite(actual)&&Math.abs(actual-expected)<=tol*Math.max(1,Math.abs(expected)),`${actual} != ${expected}`);
const invalid=fn=>assert.throws(fn,e=>e.status==='Invalid');
const unavailable=fn=>assert.throws(fn,e=>e.status==='Unavailable');
const fast={yieldControl:()=>Promise.resolve()};let defaultResult;

test('Comparison defaults: actual reference ensemble agrees with an independent Python recurrence',()=>{
 defaultResult=api.simulatePairedGBMOU(api.comparisonDefaults);const s=defaultResult.summary;
 near(s.gbm.mean,128.75202512964628);near(s.gbm.variance,4046.4703860629184);
 near(s.ou.mean,-0.023312937032503152);near(s.ou.variance,0.3491624666163187);
 near(defaultResult.pairs[0].gbm.finalValue,49.25421455549049);near(defaultResult.pairs[0].ou.finalValue,-0.7521580284882563);
 assert.equal(defaultResult.diagnostics.transitions,200000);assert.equal(defaultResult.diagnostics.normalDraws,100000);assert.equal(defaultResult.diagnostics.uniformDraws,200000);
});
test('Comparison grids: every pair has the same frozen N+1 times, exact initial values and endpoints',()=>{
 const r=api.simulatePairedGBMOU(p({steps:13}));assert.equal(r.times.length,14);assert.equal(r.times[0],0);assert.equal(r.times.at(-1),5);
 for(const [id,pair]of r.pairs.entries()){
  assert.equal(pair.id,id);assert.equal(pair.normals.length,13);assert.equal(pair.gbm.times,r.times);assert.equal(pair.ou.times,r.times);
  for(const kind of ['gbm','ou']){assert.equal(pair[kind].values.length,14);assert.equal(pair[kind].values[0],r.parameters[kind].initialValue);assert.equal(pair[kind].finalValue,pair[kind].values[13]);}
 }
 assert.ok(r.times.every((time,i)=>i===0||time>r.times[i-1]));assert.ok(Object.isFrozen(r)&&Object.isFrozen(r.pairs[0].normals));
});
test('Common random numbers: independently recovered GBM and OU innovations equal the recorded shared Z',()=>{
 const r=api.simulatePairedGBMOU(p()),dt=5/8;
 for(const pair of r.pairs)for(let i=1;i<=8;i++){
  const zG=(Math.log(pair.gbm.values[i]/pair.gbm.values[i-1])-(0.05-0.2**2/2)*dt)/(0.2*Math.sqrt(dt));
  const zO=(pair.ou.values[i]-pair.ou.values[i-1]*Math.exp(-1.5*dt))/Math.sqrt((1-Math.exp(-3*dt))/3);
  near(zG,pair.normals[i-1]);near(zO,pair.normals[i-1]);
 }
});
test('Comparison uses exact original step APIs at every point rather than Euler updates',()=>{
 const r=api.simulatePairedGBMOU(p());
 for(const pair of r.pairs)for(let i=1;i<=8;i++){
  assert.equal(pair.gbm.values[i],api.gbmExactStep(pair.gbm.values[i-1],0.05,0.2,5/8,pair.normals[i-1]));
  assert.equal(pair.ou.values[i],api.ouExactStep(pair.ou.values[i-1],1.5,0,1,5/8,pair.normals[i-1]));
 }
});
test('Comparison marginal samplers match the standalone schemes to floating-point accuracy',()=>{
 const r=api.simulatePairedGBMOU(p());
 for(const pair of r.pairs){
  const g=api.simulateGBMPath(100,0.05,0.2,5,8,api.createSeededRandom(42,pair.id));
  const o=api.simulateOUPath(5,1.5,0,1,5,8,api.createSeededRandom(42,pair.id));
  pair.gbm.values.forEach((value,i)=>near(value,g.values[i]));assert.deepEqual(pair.ou.values,o.values);
 }
});
test('Comparison streams: repeatability, seed sensitivity and no restarted noise across replicas',()=>{
 const a=api.simulatePairedGBMOU(p()),b=api.simulatePairedGBMOU(p());assert.deepEqual(a,b);
 assert.notDeepEqual(a.pairs[0].normals,a.pairs[1].normals);assert.notDeepEqual(a.pairs[0].normals,api.simulatePairedGBMOU(p({seed:43})).pairs[0].normals);
 near(a.pairs[0].normals[0],-0.38971621316512917);near(a.pairs[0].normals[1],1.2625736973572632);
});
test('Comparison state spaces: GBM remains positive, OU admits negative values and zero',()=>{
 assert.ok(defaultResult.pairs.every(pair=>pair.gbm.values.every(v=>Number.isFinite(v)&&v>0)));
 assert.ok(defaultResult.pairs[0].ou.values.some(v=>v<0));
 const r=api.simulatePairedGBMOU(p({ou:{initialValue:0,equilibrium:0,volatility:0}}));assert.ok(r.pairs.every(pair=>pair.ou.values.every(value=>value===0)));
});
test('Comparison theoretical moments: independent lognormal and Gaussian formulas at all five times',()=>{
 const r=defaultResult;
 assert.deepEqual(Array.from(r.momentRows,row=>row.time),[0,1.25,2.5,3.75,5]);
 for(const row of r.momentRows){
  const t=row.time;near(row.gbm.mean,100*Math.exp(.05*t));near(row.gbm.variance,10000*Math.exp(.1*t)*(Math.exp(.04*t)-1));
  near(row.ou.mean,5*Math.exp(-1.5*t));near(row.ou.variance,(1-Math.exp(-3*t))/3);
 }
 near(r.summary.gbm.theoreticalVariance,3650.3143677034845);near(r.summary.ou.stationaryVariance,1/3);assert.ok(r.summary.ou.theoreticalVariance<r.summary.ou.stationaryVariance);
});
test('Comparison moments at time zero are defined without normalizing zero variances',()=>{
 const m=api.compareTheoreticalMoments(p(),0);assert.equal(m.gbm.mean,100);assert.equal(m.ou.mean,5);assert.equal(m.gbm.variance,0);assert.equal(m.ou.variance,0);
 invalid(()=>api.compareTheoreticalMoments(p(),-1));invalid(()=>api.compareTheoreticalMoments(p(),Infinity));
});
test('Comparison quarter-times are theoretical evaluation times even if N is not divisible by four',()=>{
 const r=api.simulatePairedGBMOU(p({steps:3,horizon:2}));assert.deepEqual(Array.from(r.momentRows,row=>row.time),[0,.5,1,1.5,2]);near(r.momentRows[1].ou.mean,5*Math.exp(-.75));
});
test('Comparison sample summaries: all terminal states contribute and variance uses M-1',()=>{
 const r=api.simulatePairedGBMOU(p());
 for(const kind of ['gbm','ou']){
  const values=Array.from(r.pairs,pair=>pair[kind].finalValue),mean=values.reduce((sum,value)=>sum+value,0)/3;
  near(r.summary[kind].mean,mean);near(r.summary[kind].variance,values.reduce((sum,value)=>sum+(value-mean)**2,0)/2);
  assert.equal(r.summary[kind].pathCount,3);assert.equal(r.summary[kind].minimum,Math.min(...values));assert.equal(r.summary[kind].maximum,Math.max(...values));
 }
 assert.deepEqual(api.summarizeGBMOUComparison(r),r.summary);
});
test('Comparison M=1: terminal mean defined, both sample variances and standard deviations Undefined',()=>{
 const r=api.simulatePairedGBMOU(p({pathCount:1}));for(const kind of ['gbm','ou']){assert.equal(r.summary[kind].mean,r.pairs[0][kind].finalValue);assert.equal(r.summary[kind].variance,null);assert.equal(r.summary[kind].standardDeviation,null);}
});
test('Comparison sigma=0: deterministic models consume no noise effect and have zero ensemble variance',()=>{
 const r=api.simulatePairedGBMOU(p({gbm:{volatility:0},ou:{volatility:0}}));
 for(const pair of r.pairs)r.times.forEach((t,i)=>{near(pair.gbm.values[i],100*Math.exp(.05*t));near(pair.ou.values[i],5*Math.exp(-1.5*t));});
 for(const kind of ['gbm','ou']){assert.equal(r.summary[kind].variance,0);assert.equal(r.summary[kind].theoreticalVariance,0);}
 assert.equal(r.pairs[0].normals.length,8);
});
test('One deterministic model does not shift or restart the other model random inputs',()=>{
 const r=api.simulatePairedGBMOU(p()),g=api.simulatePairedGBMOU(p({gbm:{volatility:0}})),o=api.simulatePairedGBMOU(p({ou:{volatility:0}}));
 for(let id=0;id<3;id++){assert.deepEqual(g.pairs[id].normals,r.pairs[id].normals);assert.deepEqual(g.pairs[id].ou.values,r.pairs[id].ou.values);assert.deepEqual(o.pairs[id].gbm.values,r.pairs[id].gbm.values);}
});
test('Configuration B: theta=3 halves half-life/stationary variance and preserves every GBM state and shared input',()=>{
 const b=api.simulatePairedGBMOU(api.comparisonConfigurations.faster);
 near(b.summary.ou.mean,-0.006390066842453233);near(b.summary.ou.variance,0.17197915792403218);
 near(b.summary.ou.theoreticalMean,5*Math.exp(-15));near(b.summary.ou.theoreticalVariance,(1-Math.exp(-30))/6);
 near(b.summary.ou.stationaryVariance,1/6);near(b.summary.ou.halfLife,Math.LN2/3);
 assert.ok(b.summary.ou.theoreticalMean<defaultResult.summary.ou.theoreticalMean);
 for(let id=0;id<200;id++){assert.deepEqual(b.pairs[id].gbm.values,defaultResult.pairs[id].gbm.values);assert.deepEqual(b.pairs[id].normals,defaultResult.pairs[id].normals);}
});
test('Comparison series: identical pair IDs, original coordinates and all-path empirical means',()=>{
 const r=api.simulatePairedGBMOU(p({pathCount:8}));assert.equal(r.series.displayedPairCount,5);assert.equal(r.series.gbm.length,7);assert.equal(r.series.ou.length,8);
 for(const kind of ['gbm','ou']){
  for(let id=0;id<5;id++){assert.equal(r.series[kind][id].pairId,id);r.series[kind][id].data.forEach((point,i)=>assert.deepEqual(plain(point),{x:r.times[i],y:r.pairs[id][kind].values[i]}));}
  r.series.empiricalMeans[kind].forEach((value,i)=>near(value,r.pairs.reduce((sum,pair)=>sum+pair[kind].values[i],0)/8));
 }
 assert.ok(r.series.ou.at(-1).data.every(point=>point.y===0));assert.deepEqual(api.buildGBMOUComparisonSeries(r),r.series);
});
test('Comparison display budget retains complete paths, including N=10000, and limits only visible pairs',()=>{
 const r=api.simulatePairedGBMOU(p({steps:10000,pathCount:1}));assert.equal(r.pairs[0].gbm.values.length,10001);assert.equal(r.pairs[0].ou.values.length,10001);
 assert.equal(r.series.gbm[0].data.length,10001);assert.equal(r.series.ou[0].data.length,10001);assert.ok(2*r.series.displayedPairCount*10001<=api.comparisonLimits.maxIndividualChartPoints);
});
test('Comparison combined workload validates the cost of BOTH models, including exact boundary',()=>{
 const boundary=p({steps:10000,pathCount:50});assert.equal(api.validateComparisonParameters(boundary).pathCount,50);
 invalid(()=>api.simulatePairedGBMOU(p({steps:10000,pathCount:51})));invalid(()=>api.simulatePairedGBMOU(p({steps:10001,pathCount:1})));invalid(()=>api.simulatePairedGBMOU(p({pathCount:5001})));
});
test('Comparison input validation rejects nonfinite values, invalid domains, integers and seed',()=>{
 for(const extra of [{horizon:0},{horizon:Infinity},{steps:0},{steps:1.5},{pathCount:0},{seed:-1},{seed:2**32},{seed:'42'},{gbm:{initialValue:0}},{gbm:{volatility:-1}},{gbm:{drift:NaN}},{ou:{initialValue:Infinity}},{ou:{equilibrium:NaN}},{ou:{meanReversion:0}},{ou:{volatility:-1}}])invalid(()=>api.simulatePairedGBMOU(p(extra)));
 invalid(()=>api.simulatePairedGBMOU(null));invalid(()=>api.simulatePairedGBMOU({}));
});
test('Comparison numerical errors: overflow, underflow and unresolved dispersion are never partial Valid results',()=>{
 for(const extra of [{gbm:{volatility:5},horizon:100},{gbm:{drift:-10},horizon:100},{gbm:{volatility:1e-18}},{ou:{volatility:1e-200}},{ou:{volatility:1e-20}},{ou:{meanReversion:1e6}}])unavailable(()=>api.simulatePairedGBMOU(p(extra)));
});
test('Comparison summary/series reject incomplete ensembles, inconsistent grids and invalid states',()=>{
 const r=api.simulatePairedGBMOU(p());invalid(()=>api.summarizeGBMOUComparison({...r,complete:false}));invalid(()=>api.buildGBMOUComparisonSeries({...r,pairs:[]}));
 for(const mutate of [r=>r.pairs[0].gbm.times[1]=0,r=>r.pairs[0].ou.values.pop(),r=>r.pairs[0].normals[0]=NaN,r=>r.pairs[0].id=2,r=>r.pairs[0].gbm.parameters.drift=2]){
  const corrupt=plain(r);mutate(corrupt);invalid(()=>api.summarizeGBMOUComparison(corrupt));
 }
 const bad=plain(r);bad.pairs[0].gbm.values[1]=-1;invalid(()=>api.buildGBMOUComparisonSeries(bad));
});
test('Fixed-seed statistical check: both coupled marginals agree with their own analytical moments within six SE',()=>{
 const r=api.simulatePairedGBMOU(p({steps:8,pathCount:5000})),m=5000;
 const gm=100*Math.exp(.25),gv=10000*Math.exp(.5)*(Math.exp(.2)-1),kurtosis=Math.exp(.8)+2*Math.exp(.6)+3*Math.exp(.4)-6;
 const om=5*Math.exp(-7.5),ov=(1-Math.exp(-15))/3;
 assert.ok(Math.abs(r.summary.gbm.mean-gm)<6*Math.sqrt(gv/m));
 assert.ok(Math.abs(r.summary.gbm.variance-gv)<6*gv*Math.sqrt((kurtosis+2*m/(m-1))/m));
 assert.ok(Math.abs(r.summary.ou.mean-om)<6*Math.sqrt(ov/m));assert.ok(Math.abs(r.summary.ou.variance-ov)<6*ov*Math.sqrt(2/(m-1)));
});
test('Comparison pure samplers and builders never commit any application result',()=>{
 assert.equal(api.lastComparisonResult,null);assert.equal(api.lastGBMResult,null);assert.equal(api.lastOUResult,null);
 api.simulatePairedGBMOU(p());assert.equal(api.lastComparisonResult,null);
});
test('Comparison asynchronous transaction matches the pure result and preserves independent model states',async()=>{
 const originalG=await api.runGBMSimulationAsync({...plain(api.defaults),steps:8,pathCount:3},fast),originalO=await api.runOUSimulationAsync({...plain(api.ouDefaults),steps:8,pathCount:3},fast);
 const r=await api.runGBMOUComparisonAsync(p(),fast);assert.deepEqual(r,api.simulatePairedGBMOU(p()));assert.equal(api.lastComparisonResult,r);
 assert.equal(api.lastGBMResult,originalG);assert.equal(api.lastOUResult,originalO);
});
test('Comparison invalid and unavailable transactions preserve the exact previous completed object',async()=>{
 const before=api.lastComparisonResult;
 await assert.rejects(api.runGBMOUComparisonAsync(p({seed:-1}),fast),e=>e.status==='Invalid');assert.equal(api.lastComparisonResult,before);
 await assert.rejects(api.runGBMOUComparisonAsync(p({ou:{volatility:1e-20}}),fast),e=>e.status==='Unavailable');assert.equal(api.lastComparisonResult,before);
});
test('Comparison yields, cancellation and overlapping runs never publish partial or stale data',async()=>{
 const before=api.lastComparisonResult;let yields=0;
 await assert.rejects(api.runGBMOUComparisonAsync(p(),{yieldControl:async()=>{if(++yields===1)api.cancelGBMOUComparison();}}),e=>e.name==='AbortError');assert.equal(api.lastComparisonResult,before);
 let release;const first=api.runGBMOUComparisonAsync(p(),{yieldControl:()=>new Promise(resolve=>{release=resolve;})});const second=await api.runGBMOUComparisonAsync(p({seed:7}),fast);
 release();await assert.rejects(first,e=>e.status==='Cancelled');assert.equal(api.lastComparisonResult,second);
});
test('All three cancellation revisions are independent during concurrent work',async()=>{
 let triggered=false;const g=api.lastGBMResult,o=api.lastOUResult;
 const r=await api.runGBMOUComparisonAsync(p(),{yieldControl:async()=>{if(!triggered){triggered=true;api.cancelGBMSimulation();api.cancelOUSimulation();}}});
 assert.equal(api.lastComparisonResult,r);assert.equal(api.lastGBMResult,g);assert.equal(api.lastOUResult,o);
 const before=api.lastComparisonResult;
 await Promise.all([api.runGBMSimulationAsync({...plain(api.defaults),steps:8,pathCount:3},{yieldControl:async()=>api.cancelGBMOUComparison()}),api.runOUSimulationAsync({...plain(api.ouDefaults),steps:8,pathCount:3},fast)]);
 assert.equal(api.lastComparisonResult,before);
});
test('Comparison reset restores only comparison defaults; original results remain byte-for-byte unchanged',async()=>{
 const g=api.lastGBMResult,o=api.lastOUResult,r=await api.resetGBMOUComparison(fast);
 assert.deepEqual(plain(r.parameters),plain(api.comparisonDefaults));assert.equal(api.lastGBMResult,g);assert.equal(api.lastOUResult,o);
 near(r.summary.gbm.mean,128.75202512964628);near(r.summary.ou.mean,-0.023312937032503152);
});

test('Comparison pointwise resolution: accumulated horizon spread cannot justify unresolved scalar innovations',()=>{
 unavailable(()=>api.simulatePairedGBMOU(p({steps:10000,gbm:{drift:0,volatility:1e-14}})));
});
