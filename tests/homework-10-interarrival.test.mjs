import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
const api=vm.runInNewContext(readFileSync(new URL('../homework-10/script.js',import.meta.url),'utf8')+'\nPoissonQuadratic',{setTimeout});
const plain=x=>JSON.parse(JSON.stringify(x));
const near=(a,b,tol=64*Number.EPSILON)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=tol*Math.max(Math.abs(b),Number.MIN_VALUE),`${a} != ${b}`);

test('HW9 exponential theory: independent lambda=2 reference values, support and rate parametrization',()=>{
  const e=.1353352832366127;
  near(api.exponentialPDF(2,0),2);near(api.exponentialPDF(2,1),2*e);near(api.exponentialCDF(2,1),1-e);near(api.exponentialSurvival(2,1),e);
  for(const w of [-100,-1,-Number.MIN_VALUE]){assert.equal(api.exponentialPDF(2,w),0);assert.equal(api.exponentialCDF(2,w),0);assert.equal(api.exponentialSurvival(2,w),1);}
  assert.equal(api.exponentialCDF(2,0),0);assert.equal(api.exponentialSurvival(2,0),1);
  assert.deepEqual(plain(api.exponentialMoments(2)),{mean:.5,variance:.25,standardDeviation:.5});
  near(api.exponentialPDF(4,.25),4*Math.exp(-1));near(api.exponentialCDF(4,.25),api.exponentialCDF(2,.5));
});
test('HW9 exponential stability: expm1 near zero, log PDF, and documented tail saturation',()=>{
  near(api.exponentialCDF(2,1e-20),2e-20);near(api.exponentialSurvival(2,1e-20),1);
  near(api.exponentialPDF(1e308,7.1e-306),Math.exp(Math.log(1e308)-710),1e-12);
  assert.equal(api.exponentialCDF(2,Number.MAX_VALUE),1);assert.equal(api.exponentialPDF(2,Number.MAX_VALUE),0);assert.equal(api.exponentialSurvival(2,Number.MAX_VALUE),0);
  for(const rate of [0,-1,Infinity,NaN,Number.MIN_VALUE])for(const f of [api.exponentialPDF,api.exponentialCDF,api.exponentialSurvival])assert.throws(()=>f(rate,1));
  for(const value of [NaN,Infinity,-Infinity,'1'])assert.throws(()=>api.exponentialCDF(2,value));
  assert.throws(()=>api.exponentialMoments(1e200),/range/);assert.throws(()=>api.exponentialMoments(1e-200),/range/);
});
test('HW9 fixed-size sample: seeded reproducibility, positive complete values, no horizon selection',()=>{
  const a=api.simulateInterarrivalSample(2,5000,42),b=api.simulateInterarrivalSample(2,5000,42);
  assert.equal(a.length,5000);assert.ok(Object.isFrozen(a)&&a.every(x=>Number.isFinite(x)&&x>0));assert.deepEqual(plain(a),plain(b));
  assert.notDeepEqual(plain(a.slice(0,20)),plain(api.simulateInterarrivalSample(2,5000,43).slice(0,20)));
  near(a[0],.08502337262701694);near(a[1],.5019035105522679);
  const path=api.simulatePoissonPath(2,.01,api.createSeededRandom(42));assert.equal(path.observedCount,0);assert.ok(a.some(x=>x>.01));
  const r=api.resetInterarrivalExperiment();assert.equal(r.mode,'fixed-sample');assert.equal(r.censored,false);assert.equal(r.sample.length,r.sampleSize);
});
test('HW9 interarrival parameters: sample, bins, seed and finite rate bounds are enforced',()=>{
  for(const override of [{rate:0},{rate:-1},{rate:NaN},{rate:Infinity},{rate:1e-7},{sampleSize:0},{sampleSize:50001},{sampleSize:1.5},
    {seed:-1},{seed:2**32},{seed:1.5},{binCount:0},{binCount:201},{binCount:1.5}])assert.throws(()=>api.runInterarrivalExperiment({...api.interarrivalDefaults,...override}));
  for(const sample of [[],[-1],[NaN],[Infinity],[Number.MIN_VALUE],['1']]){
    assert.throws(()=>api.summarizeInterarrivalSample(sample,2));assert.throws(()=>api.buildEmpiricalCDF(sample));assert.throws(()=>api.buildDensityHistogram(sample,2));
  }
});
test('HW9 moments deterministic: hand sample [1,2,3], singleton and constant samples',()=>{
  const s=api.summarizeInterarrivalSample([1,2,3],2);
  assert.equal(s.mean,2);assert.equal(s.variance,1);assert.equal(s.standardDeviation,1);assert.equal(s.minimum,1);assert.equal(s.maximum,3);
  assert.equal(s.relativeMeanError,3);assert.equal(s.relativeVarianceError,3);assert.equal(s.varianceConvention,'sample (M-1)');
  const one=api.summarizeInterarrivalSample([.5],2);assert.equal(one.mean,.5);assert.equal(one.variance,null);assert.equal(one.standardDeviation,null);assert.equal(one.varianceStatus,'undefined');
  const constant=api.summarizeInterarrivalSample([.5,.5,.5],2);assert.equal(constant.variance,0);assert.equal(constant.standardDeviation,0);
});
test('HW9 moment stability: high offsets, very small/large scales and unrepresentable variance',()=>{
  const offset=api.summarizeInterarrivalSample([1e15,1e15+1,1e15+3],1e-15);near(offset.variance,7/3);
  for(const scale of [1e-150,1e150]){const s=api.summarizeInterarrivalSample([scale,2*scale,3*scale],1/scale);near(s.mean,2*scale);near(s.variance,scale*scale);near(s.standardDeviation,scale);}
  assert.throws(()=>api.summarizeInterarrivalSample([1e-200,2e-200],2),/range/);
  assert.throws(()=>api.summarizeInterarrivalSample([1e200,2e200],2),/range/);
});
test('HW9 statistical sanity (fixed seed): 5000 complete exponential gaps meet analytical six-SE moment bounds',()=>{
  const n=5000,mean=.5,variance=.25,s=api.summarizeInterarrivalSample(api.simulateInterarrivalSample(2,n,42),2);
  // Exponential fourth centered moment=9*sigma^4; Var(s²)=[9-(n-3)/(n-1)]*sigma^4/n.
  const meanSE=mean/Math.sqrt(n),varianceSE=Math.sqrt((9-(n-3)/(n-1))*variance**2/n);
  assert.ok(Math.abs(s.mean-mean)<=6*meanSE);assert.ok(Math.abs(s.variance-variance)<=6*varianceSE);
});
test('HW9 ECDF: sorted right-continuous jumps combine duplicates without modifying the input',()=>{
  const sample=[2,1,1,0],copy=[...sample],e=api.buildEmpiricalCDF(sample);assert.deepEqual(sample,copy);
  assert.deepEqual(plain(e.points),[{x:0,left:0,right:.25,count:1},{x:1,left:.25,right:.75,count:2},{x:2,left:.75,right:1,count:1}]);
  assert.ok(e.points.every((p,i)=>p.left<p.right&&(i===0||p.left===e.points[i-1].right)));
  assert.equal(e.points.at(-1).right,1);assert.ok(Object.isFrozen(e)&&Object.isFrozen(e.points));
});
test('HW9 descriptive D: independent reference cases require both sides of each duplicate jump',()=>{
  const a=api.computeExponentialCDFDistance([1,1],2);near(a.D,.8646647167633873);near(a.dMinus,.8646647167633873);near(a.dPlus,.1353352832366127);
  const b=api.computeExponentialCDFDistance([0,Math.LN2,Math.LN2],1);near(b.D,.5);near(b.dPlus,.5);near(b.dMinus,1/6);
  assert.equal(api.computeExponentialCDFDistance([0,0],2).D,1);
  const sample=[.1,.2,.3,1],sorted=[...sample].sort((a,b)=>a-b);
  const expected=Math.max(...sorted.flatMap((x,i)=>[Math.abs(i/4-(1-Math.exp(-2*x))),Math.abs((i+1)/4-(1-Math.exp(-2*x)))]));
  near(api.computeExponentialCDFDistance(sample,2).D,expected);
});
test('HW9 histogram deterministic: edge assignment, all counts, positive widths and unit area',()=>{
  const h=api.buildDensityHistogram([0,1,2,3,4],2);
  assert.deepEqual(plain(h.edges),[0,2,4]);assert.deepEqual(plain(h.bins.map(b=>b.count)),[2,3]);
  near(h.bins[0].density,.2);near(h.bins[1].density,.3);near(h.area,1);assert.equal(h.size,5);
  for(const sample of [[.5],[.5,.5,.5],[0,0],[1e-150,2e-150],[1e150,2e150]]){
    const r=api.buildDensityHistogram(sample,30);near(r.area,1);assert.equal(r.bins.reduce((s,b)=>s+b.count,0),sample.length);
    assert.ok(r.bins.every(b=>b.width>0&&Number.isFinite(b.density)));assert.ok(r.upper>=Math.max(...sample));
  }
  assert.match(api.buildDensityHistogram([0,0],2).rangeReason,/unit plotting range/);
  assert.throws(()=>api.buildDensityHistogram([2**-1022],200),/width/);
});
test('HW9 interarrival result: exact API curves, all data, empirical distance and immutable state',()=>{
  const r=api.resetInterarrivalExperiment();
  assert.equal(r.sample.length,5000);assert.equal(r.ecdf.points.reduce((s,p)=>s+p.count,0),5000);
  assert.equal(r.histogram.bins.reduce((s,b)=>s+b.count,0),5000);near(r.histogram.area,1);
  for(const p of r.theory){assert.equal(p.pdf,api.exponentialPDF(2,p.x));assert.equal(p.cdf,api.exponentialCDF(2,p.x));}
  assert.deepEqual(plain(r.distance),plain(api.computeExponentialCDFDistance(r.sample,2)));
  assert.equal(r.theoreticalTail,api.exponentialSurvival(2,r.histogram.upper));assert.ok(r.theoreticalTail>0);assert.equal(r.histogram.upper,r.summary.maximum);
  assert.ok(Object.isFrozen(r)&&Object.isFrozen(r.sample)&&Object.isFrozen(r.summary)&&Object.isFrozen(r.theory));
});
test('HW9 experiment state isolation: changes, reset and failed samples cannot alter Poisson paths',()=>{
  const paths=api.resetSimulation(),sample=api.resetInterarrivalExperiment();
  api.runInterarrivalExperiment({...api.interarrivalDefaults,seed:17});assert.equal(api.lastResult,paths);
  api.runSimulation({...api.defaults,seed:17});const newPaths=api.lastResult,other=api.lastInterarrivalResult;
  api.resetSimulation();assert.equal(api.lastInterarrivalResult,other);api.resetInterarrivalExperiment();assert.deepEqual(plain(api.lastInterarrivalResult),plain(sample));
  const previous=api.lastInterarrivalResult;assert.throws(()=>api.runInterarrivalExperiment({...api.interarrivalDefaults,binCount:0}));assert.equal(api.lastInterarrivalResult,previous);
  assert.notEqual(newPaths,paths);assert.equal(api.lastResult.seed,42);
});
test('HW9 asynchronous sampling: fixed sequence, timer yielding, independent state and atomic cancellation',async()=>{
  const expected=api.resetInterarrivalExperiment(),paths=api.resetSimulation();let timer=false,cancel=false;setTimeout(()=>{timer=true;},0);
  const actual=await api.runInterarrivalExperimentAsync(api.interarrivalDefaults);assert.deepEqual(plain(actual),plain(expected));assert.equal(timer,true);assert.equal(api.lastResult,paths);
  const previous=api.lastInterarrivalResult,pending=api.runInterarrivalExperimentAsync({...api.interarrivalDefaults,sampleSize:50000},{isCancelled:()=>cancel});cancel=true;
  await assert.rejects(pending,/cancelled/);assert.equal(api.lastInterarrivalResult,previous);assert.equal(api.lastResult,paths);
});
test('HW9 sampling limit: 50000 observations, 200 bins and all exact ECDF jumps retained',()=>{
  const r=api.runInterarrivalExperiment({...api.interarrivalDefaults,sampleSize:50000,binCount:200});
  assert.equal(r.sample.length,50000);assert.equal(r.histogram.bins.length,200);assert.equal(r.ecdf.points.reduce((s,p)=>s+p.count,0),50000);near(r.histogram.area,1);
});
