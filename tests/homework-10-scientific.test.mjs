import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
const html=readFileSync(new URL('../homework-10/index.html',import.meta.url),'utf8');
const api=vm.runInNewContext(readFileSync(new URL('../homework-10/script.js',import.meta.url),'utf8')+'\nPoissonQuadratic',{setTimeout});
const result=api.computeScientificComparisons(),plain=x=>JSON.parse(JSON.stringify(x));
const near=(a,b,tol=2e-12)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=tol*Math.max(1,Math.abs(b)),`${a} != ${b}`);
const sum=a=>a.reduce((s,v)=>s+v,0);
const moments=a=>{const mean=sum(a)/a.length;return {mean,variance:sum(a.map(x=>(x-mean)**2))/(a.length-1)};};
function independentD(sample,cdf){const sorted=[...sample].sort((a,b)=>a-b);return Math.max(...sorted.map((x,i)=>Math.max((i+1)/sorted.length-cdf(x),cdf(x)-i/sorted.length)));}
function erlangCDF(k,rate,t){let series=0;for(let j=0;j<k;j++){let factorial=1;for(let i=2;i<=j;i++)factorial*=i;series+=(rate*t)**j/factorial;}return 1-Math.exp(-rate*t)*series;}

test('HW9 scientific plan: requested configurations and genuine on-demand results without touching active state',()=>{
  assert.deepEqual(plain(result.plan.rates),[.5,1,2,4]);assert.equal(result.plan.seed,42);assert.equal(result.plan.horizon,10);assert.equal(result.plan.pathCount,1000);
  assert.deepEqual(plain(result.plan.interarrivals),[{rate:1,sampleSize:500},{rate:1,sampleSize:5000},{rate:2,sampleSize:500},{rate:2,sampleSize:5000}]);
  assert.deepEqual(plain(result.plan.arrivalIndices),[1,2,5,10]);assert.equal(result.plan.arrivalSampleSize,5000);assert.equal(result.plan.arrivalRate,2);
  assert.equal(api.lastScientificComparisons,null);assert.equal(api.lastResult,null);assert.equal(api.lastInterarrivalResult,null);assert.equal(api.lastArrivalResult,null);assert.equal(api.lastQuadraticResult,null);
  assert.equal(result.complete,true);assert.ok(Object.isFrozen(result)&&Object.isFrozen(result.plan)&&Object.isFrozen(result.counts));
});
test('HW9 scientific counts: independent theoretical references, count moments, differences and sample convention',()=>{
  result.counts.forEach((r,i)=>{
    const reference=[5,10,20,40][i],m=moments(r.counts);assert.equal(r.summary.theoreticalMean,reference);assert.equal(r.summary.theoreticalVariance,reference);
    assert.equal(r.counts.length,1000);assert.ok(r.counts.every(Number.isSafeInteger));near(r.summary.empiricalMean,m.mean);near(r.summary.empiricalVariance,m.variance);
    near(r.summary.meanDifference,m.mean-reference);near(r.summary.varianceDifference,m.variance-reference);assert.equal(r.summary.varianceConvention,'sample (n-1)');
    assert.equal(sum(r.counts),[4860,9886,19826,39529][i]);assert.equal(r.diagnostics.complete,true);
    assert.equal(r.diagnostics.totalEvents,sum(r.counts));assert.ok(r.diagnostics.totalEvents<=api.limits.maxEvents);
  });
});
test('HW9 scientific count API integration: every retained count matches the existing trajectory generator',()=>{
  for(const r of result.counts){const actual=api.simulatePoissonEnsemble(r.rate,10,1000,42);assert.deepEqual(plain(r.counts),plain(actual.paths.map(p=>p.observedCount)));}
});
test('HW9 scientific count statistical check: fixed seed meets analytical six-standard-error bounds',()=>{
  for(const r of result.counts){const theta=r.rate*10,n=1000;
    assert.ok(Math.abs(r.summary.empiricalMean-theta)<=6*Math.sqrt(theta/n));
    // Poisson fourth central moment theta+3theta² gives Var(sample variance).
    assert.ok(Math.abs(r.summary.empiricalVariance-theta)<=6*Math.sqrt(theta/n+2*theta*theta/(n-1)));
  }
});
test('HW9 scientific waits: complete fixed-size samples, independently verified moments and ECDF distances',()=>{
  for(const r of result.interarrivals){
    assert.equal(r.censored,false);assert.equal(r.mode,'fixed-sample');assert.equal(r.sample.length,r.sampleSize);assert.ok(r.sample.every(x=>Number.isFinite(x)&&x>0));
    const m=moments(r.sample);near(r.summary.mean,m.mean);near(r.summary.variance,m.variance);
    near(r.summary.theoreticalMean,r.rate===1?1:.5);near(r.summary.theoreticalVariance,r.rate===1?1:.25);
    near(r.distance.D,independentD(r.sample,x=>1-Math.exp(-r.rate*x)));
    assert.deepEqual(plain(r.sample),plain(api.simulateInterarrivalSample(r.rate,r.sampleSize,42)));
  }
});
test('HW9 scientific wait coupling: M=500 prefix and rate scaling are documented without assuming monotone D',()=>{
  for(const rate of [1,2]){
    const a=result.interarrivals.find(r=>r.rate===rate&&r.sampleSize===500),b=result.interarrivals.find(r=>r.rate===rate&&r.sampleSize===5000);
    assert.deepEqual(plain(a.sample),plain(b.sample.slice(0,500)));
    near(a.distance.D,.03819133113138373);near(b.distance.D,.007669837430119508);
  }
  for(const size of [500,5000]){
    const a=result.interarrivals.find(r=>r.rate===1&&r.sampleSize===size),b=result.interarrivals.find(r=>r.rate===2&&r.sampleSize===size);
    assert.deepEqual(plain(a.sample.map(x=>x/2)),plain(b.sample));near(a.summary.mean/2,b.summary.mean);near(a.summary.variance/4,b.summary.variance);
  }
  // No general inequality between D at different M is required.
});
test('HW9 scientific wait statistical check: six-SE mean and variance bounds use exponential fourth moments',()=>{
  for(const r of result.interarrivals){const n=r.sampleSize,v=1/r.rate**2;
    assert.ok(Math.abs(r.summary.mean-1/r.rate)<=6*Math.sqrt(v/n));
    // Exponential central fourth moment is 9v².
    assert.ok(Math.abs(r.summary.variance-v)<=6*Math.sqrt((9-(n-3)/(n-1))*v*v/n));
  }
});
test('HW9 scientific arrivals: independent theoretical moments and CV for k=1,2,5,10',()=>{
  const refs=[[.5,.25,1],[1,.5,1/Math.sqrt(2)],[2.5,1.25,1/Math.sqrt(5)],[5,2.5,1/Math.sqrt(10)]];
  result.arrivals.forEach((r,i)=>{const [mean,variance,cv]=refs[i];near(r.summary.theoreticalMean,mean);near(r.summary.theoreticalVariance,variance);near(r.summary.theoreticalStandardDeviation,Math.sqrt(variance));near(r.summary.coefficientOfVariation,cv);
    const m=moments(r.sample);near(r.summary.mean,m.mean);near(r.summary.variance,m.variance);assert.equal(r.summary.varianceConvention,'sample (M-1)');
    near(r.distance.D,independentD(r.sample,x=>erlangCDF(r.arrivalIndex,2,x)));
  });
});
test('HW9 scientific arrival sampling: M independent streams each with exactly k gaps and no horizon filtering',()=>{
  for(const r of result.arrivals){
    assert.equal(r.mode,'fixed-arrival');assert.equal(r.complete,true);assert.equal(r.censored,false);assert.equal(r.sample.length,5000);
    assert.equal(r.diagnostics.completedReplicas,5000);assert.equal(r.diagnostics.generatedGaps,5000*r.arrivalIndex);
    assert.equal(r.diagnostics.firstPath.arrivalTimes.length,r.arrivalIndex);
    const generated=api.simulateArrivalTimeSample(2,r.arrivalIndex,5000,42);assert.deepEqual(plain(r.sample),plain(generated.sample));
    for(const id of [0,1,4999]){const path=api.simulateFixedArrivalPath(2,r.arrivalIndex,api.createSeededRandom(42,id));assert.equal(r.sample[id],path.arrivalTime);}
  }
  assert.ok(result.arrivals.at(-1).sample.some(t=>t>10),'Do not discard kth arrivals beyond the counting horizon');
  assert.notDeepEqual(plain(result.arrivals[0].sample),plain(result.interarrivals.find(r=>r.rate===2&&r.sampleSize===5000).sample));
});
test('HW9 scientific arrival statistical check: fixed-seed means/variances satisfy six-SE Gamma moment bounds',()=>{
  for(const r of result.arrivals){const n=5000,k=r.arrivalIndex,v=k/4;
    assert.ok(Math.abs(r.summary.mean-k/2)<=6*Math.sqrt(v/n));
    // Gamma kurtosis 3+6/k; sample-variance uncertainty uses its fourth moment.
    assert.ok(Math.abs(r.summary.variance-v)<=6*Math.sqrt((3+6/k-(n-3)/(n-1))*v*v/n));
  }
});
test('HW9 scientific regression cases: independent exact references, degeneracy and actual reused example data',()=>{
  const expected={A:[0,0,1,1,1],'B+':[1,1,1,0,1],'B−':[-1,1,1,0,1],C:[-1/Math.sqrt(37),1/37,187/259,180/259,187/259],D:[null,null,null,null,null],E:[0,0,0,0,null]};
  for(const row of result.regressions){const c=row.comparison,ref=expected[row.id];assert.equal(row.dataset,api.quadraticExamples[row.example].dataset);
    [c.pearson.r,c.linear.rSquared,c.quadratic.rSquared,c.deltaRSquared,c.fittedPearson.rSquared].forEach((value,i)=>ref[i]===null?assert.equal(value,null):near(value,ref[i]));
    assert.equal(c.identities.linear.status,row.id==='D'?'Undefined':'Verified');assert.equal(c.identities.fitted.status,['D','E'].includes(row.id)?'Undefined':'Verified');
    assert.equal(c.identities.nested.status,row.id==='D'?'Undefined':'Verified');
  }
  assert.equal(result.regressions.length,6);assert.equal(result.regressions.find(r=>r.id==='C').comparison.identities.equality.improved,true);
  assert.equal(result.regressions.find(r=>r.id==='E').comparison.identities.equality.equivalent,true);
});
test('HW9 scientific reproducibility and isolation: pure repeated results are identical and active experiments are untouched',()=>{
  const p=api.resetSimulation(),w=api.resetInterarrivalExperiment(),a=api.resetArrivalExperiment(),q=api.loadQuadraticExample('noisy');
  assert.deepEqual(plain(api.computeScientificComparisons()),plain(result));
  assert.equal(api.lastResult,p);assert.equal(api.lastInterarrivalResult,w);assert.equal(api.lastArrivalResult,a);assert.equal(api.lastQuadraticResult,q);assert.equal(api.lastScientificComparisons,null);
});
test('HW9 scientific asynchronous orchestration: yields to timers, commits only completed results and preserves previous state on cancellation/error',async()=>{
  const before=[api.lastResult,api.lastInterarrivalResult,api.lastArrivalResult,api.lastQuadraticResult];let timer=false,progress=[];
  setTimeout(()=>{timer=true;},0);const completed=await api.runScientificComparisonsAsync({onProgress:phase=>progress.push(phase)});
  assert.equal(timer,true);assert.equal(progress.length,18);assert.deepEqual(plain(completed),plain(result));assert.equal(api.lastScientificComparisons,completed);
  let ticks=0;await assert.rejects(api.runScientificComparisonsAsync({isCancelled:()=>++ticks>20}),{name:'AbortError'});assert.equal(api.lastScientificComparisons,completed);
  await assert.rejects(api.runScientificComparisonsAsync({onProgress:()=>{throw Error('Controlled comparison error');}}),/Controlled comparison error/);assert.equal(api.lastScientificComparisons,completed);
  assert.deepEqual([api.lastResult,api.lastInterarrivalResult,api.lastArrivalResult,api.lastQuadraticResult],before);
});
test('HW9 scientific reset/concurrency: pending work cannot republish results after reset or overwrite a newer run',async()=>{
  const pending=api.runScientificComparisonsAsync();api.resetScientificComparisons();await assert.rejects(pending,{name:'AbortError'});assert.equal(api.lastScientificComparisons,null);
  const old=api.runScientificComparisonsAsync(),newer=api.runScientificComparisonsAsync();await assert.rejects(old,{name:'AbortError'});const done=await newer;assert.equal(api.lastScientificComparisons,done);
  const cancelled=api.runScientificComparisonsAsync();assert.equal(api.cancelScientificComparisons(),done);await assert.rejects(cancelled,{name:'AbortError'});assert.equal(api.lastScientificComparisons,done);
  api.resetScientificComparisons();assert.equal(api.lastScientificComparisons,null);
});
test('HW9 scientific conclusions: both exercises, distinct correlation identities, equality assumptions and numerical exceptions',()=>{
  const section=id=>html.slice(html.indexOf(`id="${id}"`),html.indexOf('</div>',html.indexOf(`id="${id}"`))).replace(/<[^>]+>/g,' ').replaceAll('&gt;','>').replace(/\s+/g,' ');
  const poisson=section('conclusions-poisson'),regression=section('conclusions-regression'),limitations=section('conclusions-limitations');
  for(const word of ['Poisson','Exponential','Gamma','rate','censoring','fixed','finite'])assert.ok(poisson.includes(word));
  for(const word of ['QR','parameters','SSE','Corr(X,Y)²','Corr(Y,Ŷ)²','SST>0','full quadratic rank','c=0','R²=1','ΔR²=1','Undefined','three distinct X'])assert.ok(regression.includes(word),word);
  assert.ok(regression.includes('does not imply independence'));assert.ok(limitations.includes('causality'));assert.ok(limitations.includes('not a p-value'));
  assert.ok(limitations.includes('does not force D to decrease'));assert.ok(limitations.includes('training R²'));assert.ok(limitations.includes('Floating-point'));
  assert.equal((html.match(/<canvas\b/g)||[]).length,6);assert.ok(!html.includes('not yet implemented'));
});
