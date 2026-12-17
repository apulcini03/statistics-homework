import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {before,test} from 'node:test';
const source=readFileSync(new URL('../homework-11/script.js',import.meta.url),'utf8'),html=readFileSync(new URL('../homework-11/index.html',import.meta.url),'utf8');
const c=vm.createContext({setTimeout});vm.runInContext(source,c);const api=vm.runInContext('StochasticProcessesHW10',c),plain=x=>JSON.parse(JSON.stringify(x));let r;
const near=(x,y,tol=3e-12)=>assert.ok(Number.isFinite(x)&&Math.abs(x-y)<=tol*Math.max(1,Math.abs(y)),`${x} != ${y}`);
const states=()=>['GBM','OU','Comparison','PoissonLimit','Markov','Chebyshev'].map(k=>api['last'+k+'Result']);
before(()=>{r=api.buildScientificComparisons();});

test('Scientific synthesis is pure, complete, immutable and initially uncommitted',()=>{
 assert.equal(api.lastScientificResult,null);assert.equal(r.status,'Valid');assert.equal(r.complete,true);assert.ok(Object.isFrozen(r)&&Object.isFrozen(r.processes)&&Object.isFrozen(r.thresholds));assert.deepEqual(states(),[null,null,null,null,null,null]);
});
test('Fixed seed, parameters, grid size and ensemble size are explicitly preserved',()=>{
 assert.equal(r.processes.length,2);for(const row of r.processes){assert.deepEqual([row.parameters.horizon,row.parameters.steps,row.parameters.pathCount,row.parameters.seed],[5,500,200,42]);assert.deepEqual(plain(row.parameters.gbm),{initialValue:100,drift:.05,volatility:.2});assert.equal(row.parameters.ou.initialValue,5);assert.equal(row.parameters.ou.equilibrium,0);assert.equal(row.parameters.ou.volatility,1);}
 assert.deepEqual(Array.from(r.processes,p=>p.parameters.ou.meanReversion),[1.5,3]);
});
test('GBM independent theoretical mean and lognormal variance at T=5',()=>{
 const s=r.processes[0].gbm;near(s.theoreticalMean,100*Math.exp(.25));near(s.theoreticalVariance,10000*Math.exp(.5)*(Math.exp(.2)-1));assert.equal(s.varianceConvention,'sample (M-1)');
});
test('GBM seeded empirical regression references are unchanged',()=>{
 const s=r.processes[0].gbm;near(s.mean,128.752025,5e-9);near(s.variance,4046.470386,5e-10);near(s.mean,128.75202512964626);near(s.variance,4046.4703860629243);
});
test('OU theta=1.5 theoretical and seeded empirical references',()=>{
 const s=r.processes[0].ou;near(s.theoreticalMean,5*Math.exp(-7.5));near(s.theoreticalVariance,(1-Math.exp(-15))/3);near(s.mean,-.023312937032503207);near(s.variance,.3491624666163191);assert.equal(s.varianceConvention,'sample (M-1)');
});
test('OU theta=3 moments, half-life and stationary variance use independent expressions',()=>{
 const s=r.processes[1].ou;near(s.theoreticalMean,5*Math.exp(-15));near(s.theoreticalVariance,(1-Math.exp(-30))/6);near(s.halfLife,Math.log(2)/3);near(s.stationaryVariance,1/6);near(s.mean,-.006390066842453188);near(s.variance,.17197915792403246);
});
test('Changing only theta halves half-life/stationary variance and accelerates mean relaxation',()=>{
 const [a,b]=r.processes.map(p=>p.ou);near(a.halfLife,Math.log(2)/1.5);near(a.stationaryVariance,1/3);near(b.halfLife,a.halfLife/2);near(b.stationaryVariance,a.stationaryVariance/2);assert.ok(Math.abs(b.theoreticalMean)<Math.abs(a.theoreticalMean));assert.deepEqual(plain(r.processes[0].gbm),plain(r.processes[1].gbm));
});
test('Scientific GBM/OU rows exactly reuse the existing paired-engine result',()=>{
 const original=api.simulatePairedGBMOU(api.comparisonDefaults);assert.deepEqual(plain(r.processes[0].gbm),plain(original.summary.gbm));assert.deepEqual(plain(r.processes[0].ou),plain(original.summary.ou));assert.equal(api.lastComparisonResult,null);
});
test('Finite-ensemble moments are compatible with theoretical scales, not forced equal',()=>{
 const g=r.processes[0].gbm,o=r.processes[0].ou;
 // Six mean standard errors provide a broad descriptive scale; seeded regression references above remain strict.
 for(const s of [g,o]){assert.ok(Math.abs(s.mean-s.theoreticalMean)<6*Math.sqrt(s.theoreticalVariance/200));assert.notEqual(s.mean,s.theoreticalMean);assert.notEqual(s.variance,s.theoreticalVariance);}
});
test('Poisson grid fixes lambdas and counts, while finite-n probabilities vary',()=>{
 const expected=[10,20,50,100,500,1000];assert.deepEqual(Array.from(r.poisson.rows,x=>x.n),expected);assert.deepEqual(plain(r.poisson.parameters),{lambda1:2,lambda2:3,n:100,count1:1,count2:2});
 for(const row of r.poisson.rows){assert.deepEqual(Array.from(row.lambdas),[2,3]);assert.deepEqual(Array.from(row.counts),[1,2]);near(row.p1,2/row.n);near(row.p2,3/row.n);near(row.covariance,-6/row.n);}
});
test('Multinomial PMF uses an independently rearranged falling-factor expression',()=>{
 for(const row of r.poisson.rows){const n=row.n,expected=9*(1-1/n)*(1-2/n)*(1-5/n)**(n-3);near(row.multinomial.value,expected);near(row.poissonLimit.value,9*Math.exp(-5));near(row.absoluteError.value,Math.abs(expected-9*Math.exp(-5)));}
 near(r.poisson.rows[0].multinomial.value,.050625);
});
test('Joint limit equals the product of independent Poisson masses',()=>{
 const first=2*Math.exp(-2),second=9/2*Math.exp(-3);for(const row of r.poisson.rows)near(row.poissonLimit.value,first*second);
});
test('Selected fixed-count grid has decreasing error without claiming universal monotonicity',()=>{
 const errors=Array.from(r.poisson.rows,x=>x.absoluteError.value);assert.ok(errors.slice(1).every((e,i)=>e<errors[i]));assert.ok(Math.abs(r.poisson.rows.at(-1).covariance)<Math.abs(r.poisson.rows[0].covariance));assert.match(html,/not a general theorem/);
});
test('Markov threshold table: independent exp(-a) probabilities and raw 1/a',()=>{
 assert.deepEqual(Array.from(r.thresholds,x=>x.threshold),[.5,1,2,3]);for(const row of r.thresholds){const x=row.markov;near(x.actualProbability,Math.exp(-row.threshold));near(x.rawBound,1/row.threshold);near(x.effectiveBound,Math.min(1,1/row.threshold));near(x.gap,x.effectiveBound-Math.exp(-row.threshold));}
});
test('Chebyshev threshold table includes both exponential tails where support permits',()=>{
 for(const row of r.thresholds){const a=row.threshold,expected=(a<1?1-Math.exp(-(1-a)):0)+Math.exp(-(1+a)),x=row.chebyshev;near(x.actualProbability,expected);near(x.rawBound,1/a**2);near(x.effectiveBound,Math.min(1,1/a**2));near(x.gap,x.effectiveBound-expected);}
 near(r.thresholds[2].markov.actualProbability,Math.exp(-2));near(r.thresholds[2].chebyshev.actualProbability,Math.exp(-3));
});
test('Uninformative bounds retain their raw ratios rather than replacing them with one',()=>{
 assert.equal(r.thresholds[0].markov.rawBound,2);assert.equal(r.thresholds[0].chebyshev.rawBound,4);for(const k of ['markov','chebyshev']){assert.equal(r.thresholds[0][k].effectiveBound,1);assert.equal(r.thresholds[0][k].informative,false);}
});
test('Existing sharp examples: independent support enumeration verifies moment bounds and normalized masses',()=>{
 for(const [kind,x]of Object.entries(r.equality)){const law=Array.from(x.support),mean=law.reduce((s,p)=>s+p.value*p.probability,0),variance=law.reduce((s,p)=>s+(p.value-mean)**2*p.probability,0),actual=law.reduce((s,p)=>s+((kind==='markov'?p.value>=2:Math.abs(p.value-mean)>=2)?p.probability:0),0);
  near(law.reduce((s,p)=>s+p.probability,0),1);near(actual,.25);near(x.actualProbability,actual);near(x.rawBound,kind==='markov'?mean/2:variance/4);assert.equal(x.rawEquality,true);assert.equal(x.verificationStatus,'Verified');}
 assert.deepEqual(Array.from(r.equality.markov.support,p=>p.value),[0,2]);assert.deepEqual(Array.from(r.equality.chebyshev.support,p=>p.value),[-3,-1,1]);
});
test('Async scientific transaction is reproducible and leaves all populated original states untouched',async()=>{
 await api.runGBMSimulationAsync({...api.defaults,steps:2,pathCount:2});await api.runOUSimulationAsync({...api.ouDefaults,steps:2,pathCount:2});await api.runGBMOUComparisonAsync({...api.comparisonDefaults,steps:2,pathCount:2});api.runPoissonLimitComparison(api.poissonLimitDefaults);api.runMarkovExperiment(api.inequalityDefaults);api.runChebyshevExperiment(api.inequalityDefaults);const before=states();
 const result=await api.runScientificComparisonsAsync({yieldControl:()=>Promise.resolve()});assert.deepEqual(plain(result),plain(r));assert.equal(api.lastScientificResult,result);states().forEach((value,i)=>assert.equal(value,before[i]));
});
test('Cancel preserves a complete result and stops before partial results can commit',async()=>{
 const previous=api.lastScientificResult;let yields=0;await assert.rejects(api.runScientificComparisonsAsync({yieldControl:()=>{yields++;api.cancelScientificComparisons();return Promise.resolve();}}),e=>e.status==='Cancelled');assert.equal(yields,1);assert.equal(api.lastScientificResult,previous);
});
test('Scheduler errors preserve completed results; external cancellation is supported',async()=>{
 const previous=api.lastScientificResult;await assert.rejects(api.runScientificComparisonsAsync({yieldControl:()=>Promise.reject(new Error('scheduler failed'))}),/scheduler failed/);await assert.rejects(api.runScientificComparisonsAsync({isCancelled:()=>true}),e=>e.status==='Cancelled');assert.equal(api.lastScientificResult,previous);
});
test('Reset cancels pending work, clears only scientific tables/state and prevents stale completion',async()=>{
 const before=states();const pending=api.runScientificComparisonsAsync({yieldControl:()=>{api.resetScientificComparisons();return Promise.resolve();}});await assert.rejects(pending,e=>e.status==='Cancelled');assert.equal(api.lastScientificResult,null);states().forEach((value,i)=>assert.equal(value,before[i]));
});
test('Conclusions contain four scientific blocks and six tables but no duplicated graphs',()=>{
 const section=html.slice(html.indexOf('<section class="card" aria-labelledby="conclusions"'));
 for(const id of ['conclusions-processes','conclusions-poisson','conclusions-inequalities','conclusions-limitations'])assert.ok(section.includes('id="'+id+'"'));
 assert.equal((section.match(/<table\b/g)||[]).length,6);assert.doesNotMatch(section,/<canvas|Not yet implemented/);assert.match(section,/Run Scientific Comparisons/);
});
test('Scientific interpretation distinguishes proofs, finite PMF evaluations, sampling and paired dependence',()=>{
 const section=html.slice(html.indexOf('id="conclusions"'));for(const concept of [/multiplicative/,/additive/,/positive/,/negative values/,/fluctuate/,/dependence within/,/not empirical frequencies/,/not from covariance/,/rather than proves/,/applying Markov/,/zero variance/,/Raw bounds and effective bounds/])assert.match(section,concept);
});
test('Methodological limitations document finite grids, streams, units, fixed counts, tails and moments',()=>{
 const section=html.slice(html.indexOf('id="conclusions-limitations"'));for(const concept of [/finite numbers/,/noncryptographic/,/floating-point/,/between observations/,/units/,/finite n/,/fixed λ/,/fixed counts/,/omit tails/,/underflow/,/moment assumptions/,/positive thresholds/])assert.match(section,concept);
 assert.doesNotMatch(html,/128\.752025|4046\.470386|0\.349162467/);
});
