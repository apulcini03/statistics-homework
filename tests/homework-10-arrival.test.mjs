import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
const api=vm.runInNewContext(readFileSync(new URL('../homework-10/script.js',import.meta.url),'utf8')+'\nPoissonQuadratic',{setTimeout});
const plain=x=>JSON.parse(JSON.stringify(x));
const near=(a,b,tol=3e-12)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=tol*Math.max(Math.abs(b),Number.MIN_VALUE),`${a} != ${b}`);
const sequence=values=>{let i=0;return()=>{assert.ok(i<values.length,'Unexpected extra draw');return values[i++];};};

test('HW9 Erlang k=5 rate=2: moments, origin, negative support and independent density formula',()=>{
  const m=api.erlangMoments(5,2);assert.equal(m.mean,2.5);assert.equal(m.variance,1.25);near(m.standardDeviation,Math.sqrt(5)/2);near(m.coefficientOfVariation,1/Math.sqrt(5));
  for(const t of [-1,0]){assert.equal(api.erlangPDF(5,2,t),0);assert.equal(api.erlangCDF(5,2,t),0);assert.equal(api.erlangSurvival(5,2,t),1);}
  near(api.erlangPDF(5,2,1),(4/3)*.1353352832366127);
});
test('HW9 Erlang k=1: PDF, CDF, survival and moments exactly reuse exponential APIs',()=>{
  for(const rate of [1e-6,2,1e6])for(const t of [-10,0,1e-20,.1,1,1000]){
    assert.equal(api.erlangPDF(1,rate,t),api.exponentialPDF(rate,t));assert.equal(api.erlangCDF(1,rate,t),api.exponentialCDF(rate,t));assert.equal(api.erlangSurvival(1,rate,t),api.exponentialSurvival(rate,t));
  }
  assert.equal(api.erlangMoments(1,2).mean,.5);assert.equal(api.erlangMoments(1,2).variance,.25);
});
test('HW9 Erlang deterministic references: independent 250-digit Decimal finite Poisson sums and factorial densities',()=>{
  // Calculated outside the JS implementation with Python Decimal(precision=250).
  const references=[
    [2,2,.2706705664732254,.5939941502901619,.40600584970983805],
    [5,2,.09022352215774179,.05265301734371116,.9473469826562888],
    [30,30,.07263452647159149,.52428301389368,.4757169861063199],
    [30,31,.06915464591393869,.5953478209656109,.4046521790343891],
    [30,.001,1.129865857665819e-118,3.766341020301874e-123,1],
    [30,800,6.419264635891713e-295,1,6.660391517094648e-295],
    [1000,1000,.012614611348721499,.5042052441802155,.4957947558197845],
    [1000,1001,.012595714105125343,.5168114529297863,.4831885470702138]
  ];
  // Relative allowance covers the log-prefactor arithmetic through shape 1000.
  for(const [k,t,p,c,s]of references){near(api.erlangPDF(k,1,t),p);near(api.erlangCDF(k,1,t),c);near(api.erlangSurvival(k,1,t),s);}
  near(api.erlangCDF(2,2,1),1-Math.exp(-2)*(1+2));
});
test('HW9 Erlang probabilities: monotone CDF in [0,1], consistent complements and finite extreme tails',()=>{
  for(const k of [1,2,5,30,1000]){
    const grid=[0,1e-20,...Array.from({length:101},(_,i)=>(i+1)*(2*k+10)/101),k+1-1e-8,k+1,k+1+1e-8,1e308].sort((a,b)=>a-b);
    let last=0;
    for(const t of grid){const p=api.erlangCDF(k,1,t),q=api.erlangSurvival(k,1,t);assert.ok(p>=last&&p>=0&&p<=1);assert.ok(q>=0&&q<=1);near(p+q,1);last=p;}
  }
  assert.ok(api.erlangCDF(30,1,.001)>0);assert.ok(api.erlangSurvival(30,1,800)>0);
  assert.equal(api.erlangCDF(5,2,Number.MAX_VALUE),1);assert.equal(api.erlangSurvival(5,2,Number.MAX_VALUE),0);assert.equal(api.erlangPDF(5,2,Number.MAX_VALUE),0);
});
test('HW9 Erlang validation and moments: integer shapes, finite values and no temporary squared-rate underflow',()=>{
  for(const shape of [0,-1,1.5,1001,NaN])for(const f of [api.erlangPDF,api.erlangCDF,api.erlangSurvival])assert.throws(()=>f(shape,2,1));
  for(const rate of [0,-1,Infinity,NaN])assert.throws(()=>api.erlangCDF(5,rate,1));
  for(const t of [NaN,Infinity,-Infinity,'1',undefined])assert.throws(()=>api.erlangPDF(5,2,t));
  near(api.erlangMoments(1000,1e155).variance,1e-307);assert.throws(()=>api.erlangMoments(30,2**-1022));assert.throws(()=>api.erlangMoments(30,Number.MAX_VALUE));
});
test('HW9 fixed-order path: controlled gaps and increasing arrivals yield only the k-th observation',()=>{
  const p=api.simulateFixedArrivalPath(1,3,sequence([.5,.5,.75]));
  assert.deepEqual(plain(p.interarrivalTimes),[Math.LN2,Math.LN2,2*Math.LN2]);assert.deepEqual(plain(p.arrivalTimes),[Math.LN2,2*Math.LN2,4*Math.LN2]);
  assert.equal(p.arrivalTime,4*Math.LN2);assert.equal(p.censored,false);assert.equal(p.complete,true);assert.equal(p.mode,'fixed-arrival');
  assert.ok(Object.isFrozen(p)&&Object.isFrozen(p.arrivalTimes));
  const long=api.simulateFixedArrivalPath(1,3,()=>.99);assert.ok(long.arrivalTime>10);assert.equal(long.arrivalTimes.length,3);
});
test('HW9 fixed-order sum failures: overflow, nonadvancing additions and subnormal gaps are explicit errors',()=>{
  assert.throws(()=>api.simulateFixedArrivalPath(2**-1022,2,()=>.9),/overflows/);
  assert.throws(()=>api.simulateFixedArrivalPath(1,2,sequence([.99,1e-20])),/cannot advance/);
  assert.throws(()=>api.simulateFixedArrivalPath(Number.MAX_VALUE,2,()=>.5),/subnormal/);
  for(const k of [0,-1,1.5,31])assert.throws(()=>api.simulateFixedArrivalPath(1,k,()=>.5));
});
test('HW9 arrival sampling: exactly M complete T_k values, disjoint reproducible streams and no horizon censoring',()=>{
  const r=api.simulateArrivalTimeSample(2,5,100,42),again=api.simulateArrivalTimeSample(2,5,100,42);
  assert.deepEqual(plain(r),plain(again));assert.equal(r.sample.length,100);assert.equal(r.arrivalIndex,5);assert.equal(r.censored,false);assert.equal(r.complete,true);
  assert.equal(r.diagnostics.generatedGaps,500);assert.equal(r.diagnostics.completedReplicas,100);assert.ok(r.sample.every(x=>Number.isFinite(x)&&x>0));
  assert.equal(r.sample[0],r.diagnostics.firstPath.arrivalTime);near(r.sample[0],4.623356501576904);
  assert.deepEqual(plain(r.sample.slice(0,3)),plain(api.simulateArrivalTimeSample(2,5,3,42).sample));
  assert.notDeepEqual(plain(r.sample),plain(api.simulateArrivalTimeSample(2,5,100,43).sample));
  for(let id=0;id<3;id++)assert.equal(r.sample[id],api.simulateFixedArrivalPath(2,5,api.createSeededRandom(42,id)).arrivalTime);
  const slow=api.simulateArrivalTimeSample(.1,5,100,42);assert.ok(slow.sample.some(t=>t>10));assert.equal(slow.sample.length,100);
});
test('HW9 arrival moments: unchanged empirical kernel, sample M-1 convention and singleton undefined variance',()=>{
  const s=api.summarizeArrivalTimeSample([1,2,3],5,2);assert.equal(s.mean,2);assert.equal(s.variance,1);assert.equal(s.standardDeviation,1);
  assert.equal(s.theoreticalMean,2.5);assert.equal(s.theoreticalVariance,1.25);near(s.relativeMeanError,-.2);near(s.relativeVarianceError,-.2);
  assert.equal(s.varianceConvention,'sample (M-1)');const one=api.summarizeArrivalTimeSample([2],5,2);assert.equal(one.mean,2);assert.equal(one.variance,null);assert.equal(one.standardDeviation,null);
});
test('HW9 arrival statistical sanity (fixed seed): Gamma mean and variance satisfy six analytical SE bounds',()=>{
  const r=api.resetArrivalExperiment(),n=5000,k=5,mean=2.5,variance=1.25;
  const meanSE=Math.sqrt(variance/n),varianceSE=Math.sqrt(((3+6/k)-(n-3)/(n-1))*variance**2/n);
  assert.ok(Math.abs(r.summary.mean-mean)<=6*meanSE);assert.ok(Math.abs(r.summary.variance-variance)<=6*varianceSE);
});
test('HW9 arrival comparison: reused histogram/ECDF and both-sided D agree with independent values',()=>{
  const d=api.computeErlangCDFDistance([1,1],2,2);near(d.D,.5939941502901619);near(d.dMinus,.5939941502901619);near(d.dPlus,.40600584970983805);
  const r=api.resetArrivalExperiment();near(r.histogram.area,1);assert.equal(r.histogram.bins.reduce((s,b)=>s+b.count,0),5000);
  assert.equal(r.ecdf.points.reduce((s,p)=>s+p.count,0),5000);assert.equal(r.ecdf.points.at(-1).right,1);
  assert.deepEqual(plain(r.histogram),plain(api.buildDensityHistogram(r.sample,30)));assert.deepEqual(plain(r.ecdf),plain(api.buildEmpiricalCDF(r.sample)));
  assert.deepEqual(plain(r.distance),plain(api.computeErlangCDFDistance(r.sample,5,2)));
  for(const p of r.theory){assert.equal(p.pdf,api.erlangPDF(5,2,p.x));assert.equal(p.cdf,api.erlangCDF(5,2,p.x));}
  const sample=[.1,.5,1,1];assert.deepEqual(plain(api.computeErlangCDFDistance(sample,1,2)),plain(api.computeExponentialCDFDistance(sample,2)));
});
test('HW9 arrival workload validation: replica, k, seed, bins and M*k budget reject incomplete attempts',()=>{
  for(const override of [{rate:0},{rate:Infinity},{rate:1e-7},{arrivalIndex:0},{arrivalIndex:-1},{arrivalIndex:1.5},{arrivalIndex:31},
    {sampleSize:0},{sampleSize:5001},{sampleSize:1.5},{seed:-1},{seed:2**32},{seed:1.5},{binCount:0},{binCount:201},{arrivalIndex:30,sampleSize:5000}])assert.throws(()=>api.runArrivalExperiment({...api.arrivalDefaults,...override}));
  assert.doesNotThrow(()=>api.validateArrivalParameters(2,30,3333,42,200));
});
test('HW9 triple experiment isolation: arrival changes, failures and reset preserve both earlier results',()=>{
  const p=api.resetSimulation(),w=api.resetInterarrivalExperiment(),a=api.resetArrivalExperiment();
  api.runArrivalExperiment({...api.arrivalDefaults,arrivalIndex:2,seed:17});assert.equal(api.lastResult,p);assert.equal(api.lastInterarrivalResult,w);
  const current=api.lastArrivalResult;assert.throws(()=>api.runArrivalExperiment({...api.arrivalDefaults,arrivalIndex:30}));assert.equal(api.lastArrivalResult,current);
  api.resetSimulation();api.resetInterarrivalExperiment();assert.equal(api.lastArrivalResult,current);assert.deepEqual(plain(api.resetArrivalExperiment()),plain(a));
  assert.equal(api.lastResult.summary.totalEvents,1941);near(api.lastInterarrivalResult.summary.mean,.49823639127700176);
});
test('HW9 arrival async: sync equivalence, timer yielding, cancellation and reset cannot publish stale data',async()=>{
  const expected=api.resetArrivalExperiment(),p=api.lastResult,w=api.lastInterarrivalResult;let timer=false,cancel=false;setTimeout(()=>{timer=true;},0);
  assert.deepEqual(plain(await api.runArrivalExperimentAsync(api.arrivalDefaults)),plain(expected));assert.equal(timer,true);
  const previous=api.lastArrivalResult,pending=api.runArrivalExperimentAsync({...api.arrivalDefaults,arrivalIndex:30,sampleSize:3333},{isCancelled:()=>cancel});cancel=true;
  await assert.rejects(pending,/cancelled/);assert.equal(api.lastArrivalResult,previous);assert.equal(api.lastResult,p);assert.equal(api.lastInterarrivalResult,w);
});
test('HW9 maximum arrival workload: 99990 gaps produce 3333 observations at k=30 with unit histogram area',()=>{
  const r=api.runArrivalExperiment({...api.arrivalDefaults,arrivalIndex:30,sampleSize:3333,binCount:200});
  assert.equal(r.sample.length,3333);assert.equal(r.diagnostics.generatedGaps,99990);assert.equal(r.diagnostics.firstPath.arrivalTimes.length,30);near(r.histogram.area,1);
});
