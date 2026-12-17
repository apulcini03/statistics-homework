import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {test} from 'node:test';
const source=readFileSync(new URL('../homework-11/script.js',import.meta.url),'utf8'),context=vm.createContext({setTimeout});vm.runInContext(source,context);
const api=vm.runInContext('StochasticProcessesHW10',context),p=extra=>({...api.inequalityDefaults,...extra});
const near=(x,y,tol=3e-13)=>assert.ok(Number.isFinite(x)&&Math.abs(x-y)<=tol*Math.max(Math.abs(y),Number.MIN_VALUE),`${x} != ${y}`);
const invalid=fn=>assert.throws(fn,e=>e.status==='Invalid'),unavailable=fn=>assert.throws(fn,e=>e.status==='Unavailable');

test('Markov raw/effective bounds: exact formula, informative and universal-only bounds',()=>{
 const a=api.computeMarkovBound(1,2);assert.equal(a.rawBound,.5);assert.equal(a.effectiveBound,.5);assert.equal(a.informative,true);
 const b=api.computeMarkovBound(3,2);assert.equal(b.rawBound,1.5);assert.equal(b.effectiveBound,1);assert.equal(b.informative,false);
});
test('Chebyshev raw/effective bounds use variance and squared deviation',()=>{
 const a=api.computeChebyshevBound(3,2);assert.equal(a.rawBound,.75);assert.equal(a.effectiveBound,.75);
 assert.equal(api.computeChebyshevBound(9,2).rawBound,2.25);assert.equal(api.computeChebyshevBound(9,2).effectiveBound,1);
});
test('Zero mean and zero variance are valid zero bounds for every positive threshold',()=>{
 for(const a of [1e-200,1,1e200]){assert.equal(api.computeMarkovBound(0,a).rawBound,0);assert.equal(api.computeChebyshevBound(0,a).rawBound,0);}
});
test('Chebyshev reordered division avoids both squared-threshold overflow and underflow',()=>{
 near(api.computeChebyshevBound(1e300,1e200).rawBound,1e-100);near(api.computeChebyshevBound(1e-300,1e-200).rawBound,1e100);
});
test('Nonrepresentable raw ratios are explicitly Unavailable, never disguised as one or zero',()=>{
 unavailable(()=>api.computeMarkovBound(1e300,1e-300));unavailable(()=>api.computeMarkovBound(1e-300,1e300));
 unavailable(()=>api.computeChebyshevBound(1,1e200));unavailable(()=>api.computeChebyshevBound(1e300,1e-100));
});
test('Bound inputs: finite nonnegative moments and strictly positive finite thresholds',()=>{
 for(const fn of [api.computeMarkovBound,api.computeChebyshevBound]){
  for(const x of [-1,NaN,Infinity,'1'])invalid(()=>fn(x,2));
  for(const a of [0,-1,NaN,Infinity,'2'])invalid(()=>fn(1,a));
 }
});
test('Bernoulli moments and exact inclusive upper tails, including endpoints',()=>{
 for(const p of [0,.25,.5,1]){const m=api.bernoulliMoments(p);assert.equal(m.mean,p);assert.equal(m.variance,p*(1-p));assert.equal(api.bernoulliUpperTail(p,1),p);assert.equal(api.bernoulliUpperTail(p,1.01),0);}
});
test('Bernoulli Chebyshev tails independently enumerated with exact support boundaries',()=>{
 for(const p of [0,.25,.5,.75,1])for(const a of [.1,.25,.5,.75,1,2]){
  const expected=[[0,1-p],[1,p]].reduce((s,[x,w])=>s+(Math.abs(x-p)>=a?w:0),0);assert.equal(api.bernoulliChebyshevTail(p,a),expected);
 }
 assert.equal(api.bernoulliChebyshevTail(.5,.5),1);
});
test('Bernoulli invalid probabilities and thresholds are rejected',()=>{
 for(const p of [-.1,1.1,NaN,Infinity])for(const fn of [api.bernoulliMoments,api.bernoulliUpperTail,api.bernoulliChebyshevTail])invalid(()=>fn(p,1));
 invalid(()=>api.bernoulliUpperTail(.5,0));invalid(()=>api.bernoulliChebyshevTail(.5,-1));
});
test('Exponential rate moments and analytic survival use independent elementary references',()=>{
 const m=api.exponentialMoments(2);assert.equal(m.mean,.5);assert.equal(m.variance,.25);assert.equal(m.standardDeviation,.5);
 near(api.exponentialUpperTail(2,1),Math.exp(-2));near(api.exponentialUpperTail(1,2),Math.exp(-2));
});
test('Exponential Chebyshev probability accounts for support and both tails',()=>{
 for(const rate of [.5,1,2,4])for(const a of [.1,.5,1,2,5]){
  const mean=1/rate,lower=mean>a?1-Math.exp(-rate*(mean-a)):0,upper=Math.exp(-rate*(mean+a));near(api.exponentialChebyshevTail(rate,a),lower+upper);
 }
 near(api.exponentialChebyshevTail(2,.5),Math.exp(-2));
});
test('Continuous tails are stable close to the mean and for a small positive threshold',()=>{
 near(api.exponentialChebyshevTail(1,1-1e-12),-Math.expm1(-1e-12)+Math.exp(-2+1e-12));
 near(api.exponentialUpperTail(1,1e-15),Math.exp(-1e-15));
});
test('Exponential invalid rates, moments and scaled thresholds fail explicitly',()=>{
 for(const r of [0,-1,NaN,Infinity]){invalid(()=>api.exponentialMoments(r));invalid(()=>api.exponentialUpperTail(r,1));}
 unavailable(()=>api.exponentialMoments(1e200));unavailable(()=>api.exponentialMoments(1e-200));unavailable(()=>api.exponentialUpperTail(1e300,1e300));unavailable(()=>api.exponentialUpperTail(1e-300,1e-300));
});
test('Default Markov result: probability exp(-2), raw .5 and actual compared values',()=>{
 const r=api.buildMarkovExperiment(p());near(r.actualProbability,Math.exp(-2));assert.equal(r.rawBound,.5);assert.equal(r.effectiveBound,.5);near(r.gap,.5-Math.exp(-2));assert.equal(r.verificationStatus,'Verified');assert.equal(r.rawEquality,false);
});
test('Default Chebyshev result: probability exp(-3), raw .25',()=>{
 const r=api.buildChebyshevExperiment(p());near(r.actualProbability,Math.exp(-3));assert.equal(r.rawBound,.25);near(r.gap,.25-Math.exp(-3));assert.equal(r.verificationStatus,'Verified');
});
test('Sharp Markov: enumerate the two-point law independently and attain equality',()=>{
 for(const weight of [0,.25,.5,1]){const r=api.buildMarkovExperiment(p({distribution:'sharp',probability:weight,amplitude:4,threshold:4}));
  const law=[[0,1-weight],[4,weight]],mean=law.reduce((s,[x,w])=>s+x*w,0),actual=law.reduce((s,[x,w])=>s+(x>=4?w:0),0);
  near(r.rawBound,mean/4);near(r.actualProbability,actual);assert.equal(r.rawEquality,true);assert.equal(r.support.reduce((s,e)=>s+e.probability,0),1);
 }
});
test('Sharp Chebyshev: symmetric signed law has mean -1 and reaches the bound',()=>{
 for(const weight of [0,.25,.5,1]){const r=api.buildChebyshevExperiment(p({distribution:'sharp',center:-1,probability:weight,amplitude:2,threshold:2}));
  const law=[[-3,weight/2],[-1,1-weight],[1,weight/2]],mean=law.reduce((s,[x,w])=>s+x*w,0),variance=law.reduce((s,[x,w])=>s+(x-mean)**2*w,0);
  assert.equal(mean,-1);near(r.moments.variance,variance);near(r.actualProbability,weight);near(r.rawBound,weight);assert.equal(r.rawEquality,true);assert.equal(r.support.reduce((s,e)=>s+e.probability,0),1);
 }
});
test('Sharp distributions away from support threshold demonstrate strict bounds',()=>{
 for(const build of [api.buildMarkovExperiment,api.buildChebyshevExperiment])for(const a of [1,3]){const r=build(p({distribution:'sharp',threshold:a}));assert.equal(r.rawEquality,false);assert.ok(r.gap>0);}
});
test('Constant distributions: Chebyshev actual probability, variance and bound are zero',()=>{
 for(const probability of [0,1]){const r=api.buildChebyshevExperiment(p({distribution:'bernoulli',probability}));assert.equal(r.actualProbability,0);assert.equal(r.moments.variance,0);assert.equal(r.rawBound,0);assert.equal(r.verificationStatus,'Verified');}
});
test('Effective bound attainment is distinct from sharpness of the raw bound',()=>{
 const r=api.buildMarkovExperiment(p({distribution:'bernoulli',probability:1,threshold:.5}));assert.equal(r.actualProbability,1);assert.equal(r.rawBound,2);assert.equal(r.effectiveEquality,true);assert.equal(r.rawEquality,false);
});
test('Underflowing positive tail retains its finite log probability and diagnostic',()=>{
 const r=api.buildMarkovExperiment(p({threshold:1000}));assert.equal(r.actualProbability,0);assert.equal(r.probabilityDiagnostics.status,'Underflow');assert.equal(r.probabilityDiagnostics.logProbability,-1000);assert.equal(r.rawEquality,false);
 const s=api.buildMarkovExperiment(p({threshold:720}));assert.equal(s.probabilityDiagnostics.status,'Subnormal');assert.ok(s.actualProbability>0);
});
test('Probability-zero events are distinguished from underflow',()=>{
 const r=api.buildMarkovExperiment(p({distribution:'bernoulli',threshold:2}));assert.equal(r.probabilityDiagnostics.status,'Impossible');assert.equal(r.probabilityDiagnostics.logProbability,-Infinity);
});
test('Unrepresentable sharp support or moments are Unavailable',()=>{
 unavailable(()=>api.buildChebyshevExperiment(p({distribution:'sharp',center:1e16,amplitude:3})));
 unavailable(()=>api.buildChebyshevExperiment(p({distribution:'sharp',center:1e308,amplitude:1e308})));
 unavailable(()=>api.buildMarkovExperiment(p({distribution:'sharp',amplitude:1e200})));
});
test('Experiments require explicit parameters and valid distribution-specific fields',()=>{
 for(const build of [api.buildMarkovExperiment,api.buildChebyshevExperiment]){
  for(const value of [null,{},p({distribution:'normal'}),p({threshold:0}),p({distribution:'sharp',amplitude:0}),p({distribution:'sharp',center:NaN}),p({rate:0}),p({distribution:'bernoulli',probability:2})])invalid(()=>build(value));
 }
});
test('Analytic builders are pure and results are frozen',()=>{
 const m=api.lastMarkovResult,c=api.lastChebyshevResult;const r=api.buildMarkovExperiment(p());api.buildChebyshevExperiment(p());assert.equal(api.lastMarkovResult,m);assert.equal(api.lastChebyshevResult,c);assert.ok(Object.isFrozen(r)&&Object.isFrozen(r.parameters)&&Object.isFrozen(r.moments));
});
test('Run/reset states are independent and all four previous results remain untouched',()=>{
 const other=[api.lastGBMResult,api.lastOUResult,api.lastComparisonResult,api.lastPoissonLimitResult];
 const m=api.runMarkovExperiment(p()),c=api.runChebyshevExperiment(p({rate:2}));assert.equal(api.lastMarkovResult,m);api.resetMarkovExperiment();assert.equal(api.lastChebyshevResult,c);const m2=api.lastMarkovResult;api.resetChebyshevExperiment();assert.equal(api.lastMarkovResult,m2);
 assert.deepEqual([api.lastGBMResult,api.lastOUResult,api.lastComparisonResult,api.lastPoissonLimitResult],other);
});
test('Invalid input and numerical failure preserve the last valid analytic states',()=>{
 const m=api.lastMarkovResult,c=api.lastChebyshevResult;invalid(()=>api.runMarkovExperiment(p({threshold:-1})));unavailable(()=>api.runChebyshevExperiment(p({threshold:1e-300})));assert.equal(api.lastMarkovResult,m);assert.equal(api.lastChebyshevResult,c);
});
test('Inequality is verified over a deterministic grid without stochastic tests',()=>{
 for(const build of [api.buildMarkovExperiment,api.buildChebyshevExperiment])for(const distribution of ['bernoulli','exponential','sharp'])for(const probability of [0,.1,.5,.9,1])for(const threshold of [.1,.5,1,2,10]){
  const r=build(p({distribution,probability,threshold}));assert.ok(r.actualProbability<=r.effectiveBound+r.tolerance);assert.ok(r.effectiveBound<=1);assert.equal(r.verificationStatus,'Verified');
 }
});
test('UI retains proofs, exposes two independent forms and explains analytic comparisons',()=>{
 const html=readFileSync(new URL('../homework-11/index.html',import.meta.url),'utf8');for(const id of ['markov-proof','chebyshev-proof','continuous-markov','continuous-chebyshev','markov-bound-form','chebyshev-bound-form'])assert.ok(html.includes('id="'+id+'"'));
 assert.match(html,/finite expectation/);assert.match(html,/finite variance/);assert.match(html,/64 machine epsilons/);assert.match(source,/Math\.expm1\(q-1\)/);
});
