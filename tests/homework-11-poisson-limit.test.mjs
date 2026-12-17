import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {test} from 'node:test';
const context=vm.createContext({setTimeout});vm.runInContext(readFileSync(new URL('../homework-11/script.js',import.meta.url),'utf8'),context);
const api=vm.runInContext('StochasticProcessesHW10',context),plain=x=>JSON.parse(JSON.stringify(x));
const p=extra=>({...plain(api.poissonLimitDefaults),...extra});
const near=(a,b,tol=3e-12)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=tol*Math.max(1,Math.abs(b)),`${a} != ${b}`);
const relative=(a,b,tol=3e-12)=>assert.ok(Number.isFinite(a)&&Math.abs(a/b-1)<=tol,`${a} != ${b}`);
const invalid=fn=>assert.throws(fn,e=>e.status==='Invalid'),unavailable=fn=>assert.throws(fn,e=>e.status==='Unavailable');
const factorial=n=>{let v=1;for(let i=2;i<=n;i++)v*=i;return v;};

test('Poisson PMF: independent elementary values and the scalar zero-rate degenerate case',()=>{
 near(api.poissonPMF(2,0),Math.exp(-2));near(api.poissonPMF(2,1),2*Math.exp(-2));near(api.poissonPMF(2,3),8*Math.exp(-2)/6);
 assert.equal(api.poissonPMF(0,0),1);assert.equal(api.poissonPMF(0,2),0);
});
test('Binomial PMF: independent exact small-support references including j=0 and j=n',()=>{
 near(api.binomialPMF(5,.2,0),.8**5);near(api.binomialPMF(5,.2,1),5*.2*.8**4);near(api.binomialPMF(5,.2,5),.2**5);
 assert.equal(api.binomialPMF(5,.2,6),0);
});
test('Binomial p=0, p=1 and n=0 handle endpoints without zero times log zero',()=>{
 for(const p of [0,.5,1])assert.equal(api.binomialPMF(0,p,0),1);
 assert.equal(api.binomialPMF(5,0,0),1);assert.equal(api.binomialPMF(5,0,1),0);assert.equal(api.binomialPMF(5,1,5),1);assert.equal(api.binomialPMF(5,1,4),0);
});
test('Reflected binomial tails retain tiny original probabilities without a double complement',()=>{
 relative(api.binomialPMF(1,1e-20,1),1e-20);relative(api.binomialPMF(2,1e-100,2),1e-200);
 const p=1-Number.EPSILON/2;relative(api.binomialPMF(1,p,0),1-p);near(api.logBinomialPMF(1000000000,.5,1000000000),1000000000*Math.log(.5));
});
test('Small binomial supports normalize without renormalization and all masses lie in [0,1]',()=>{
 for(let n=0;n<=12;n++)for(const p of [0,.01,.2,.7,.99,1]){
  const values=Array.from({length:n+1},(_,j)=>api.binomialPMF(n,p,j));near(values.reduce((s,v)=>s+v,0),1,2e-13);assert.ok(values.every(v=>v>=0&&v<=1));
 }
});
test('Poisson PMF normalization over a sufficiently wide independently bounded small-rate support',()=>{
 near(Array.from({length:31},(_,j)=>api.poissonPMF(2,j)).reduce((s,v)=>s+v,0),1,2e-13);
});
test('Multinomial rare joint: direct small-factorial reference with positive residual category',()=>{
 const n=10,a=2,b=3,j=1,k=2;
 const expected=factorial(n)/(factorial(n-j-k)*factorial(j)*factorial(k))*(a/n)**j*(b/n)**k*(1-(a+b)/n)**(n-j-k);
 near(api.multinomialRareJointPMF(n,[a,b],[j,k]),expected);near(expected,.050625);
});
test('Residual p0=0: zero residual count is valid; a positive residual count is impossible',()=>{
 near(api.multinomialRareJointPMF(5,[2,3],[2,3]),10*.4**2*.6**3);
 near(api.multinomialRareJointPMF(5,[2,3],[5,0]),.4**5);
 assert.equal(api.multinomialRareJointPMF(5,[2,3],[1,2]),0);assert.equal(api.multinomialRareJointPMF(5,[2,3],[0,0]),0);
});
test('Impossible counts are exact zeros, distinct from numerical failures and underflow',()=>{
 assert.equal(api.multinomialRareJointPMF(5,[2,3],[4,2]),0);assert.equal(api.multinomialRareJointPMF(5,[2,3],[1000000,0]),0);
 const r=api.buildPoissonLimitComparison(p({n:5,count1:10,count2:2}));assert.equal(r.summary.selected.multinomial.status,'Impossible');assert.equal(r.summary.selected.multinomial.value,0);assert.equal(r.summary.selected.relativeError,1);assert.equal(r.summary.selected.ratio,null);
});
test('Small multinomial support normalizes and agrees with independent sequence enumeration',()=>{
 const n=4,weights=[.5,.25,.25],masses=new Map();
 for(let code=0;code<3**n;code++){let work=code,j=0,k=0,mass=1;for(let i=0;i<n;i++){const category=work%3;work=Math.floor(work/3);mass*=weights[category];if(category===1)j++;if(category===2)k++;}const key=j+','+k;masses.set(key,(masses.get(key)||0)+mass);}
 let sum=0;for(let j=0;j<=n;j++)for(let k=0;k<=n-j;k++){const value=api.multinomialRareJointPMF(n,[1,1],[j,k]);near(value,masses.get(j+','+k));sum+=value;}near(sum,1);
});
test('Independent Poisson limit product equals 9 exp(-5) and the separate scalar PMFs',()=>{
 const expected=9*Math.exp(-5);near(api.poissonLimitJointPMF([2,3],[1,2]),expected);near(api.poissonLimitJointPMF([2,3],[1,2]),api.poissonPMF(2,1)*api.poissonPMF(3,2));
});
test('Default n=100 joint and finite marginal product agree with independent Decimal references',()=>{
 const s=api.summarizePoissonLimit(p()).selected;near(s.multinomial.value,.060296692866146836);near(s.poissonLimit.value,.060641522991769204);
 const finiteProduct=(100*.02*.98**99)*(100*99/2*.03**2*.97**98);near(s.marginalProduct.value,finiteProduct);
 assert.notEqual(s.multinomial.value,s.marginalProduct.value);near(s.absoluteError.value,Math.abs(.060296692866146836-9*Math.exp(-5)));near(s.relativeError,s.absoluteError.value/(9*Math.exp(-5)));near(s.ratio,s.multinomial.value/s.poissonLimit.value);
});
test('Default increasing-n table uses fixed lambdas/counts and independent high-precision reference masses',()=>{
 const r=api.buildPoissonLimitComparison(p()),expected=[.050625,.057842905766156036,.059860144630206946,.060296692866146836,.060579279554261480,.060610803650122443];
 assert.deepEqual(Array.from(r.convergenceRows,row=>row.n),[10,20,50,100,500,1000]);
 r.convergenceRows.forEach((row,i)=>{assert.deepEqual(plain(row.lambdas),[2,3]);assert.deepEqual(plain(row.counts),[1,2]);near(row.multinomial.value,expected[i]);near(row.poissonLimit.value,9*Math.exp(-5));near(row.p1,2/row.n);near(row.p2,3/row.n);near(row.absoluteError.value,Math.abs(row.multinomial.value-row.poissonLimit.value));});
});
test('Adapted n grid removes incompatible values explicitly and never changes lambdas or counts',()=>{
 const r=api.buildPoissonLimitComparison(p({lambda1:30,lambda2:40,n:100,count1:100,count2:50}));assert.equal(r.grid.minimum,150);assert.equal(r.grid.adapted,true);assert.equal(r.grid.selectedIncluded,false);
 assert.ok(r.convergenceRows.every(row=>row.n>=150));assert.ok(r.convergenceRows.every(row=>row.lambdas[0]===30&&row.lambdas[1]===40&&row.counts[0]===100&&row.counts[1]===50));
});
test('Changing lambda2 updates the joint law/covariance but cannot alter the first marginal',()=>{
 const a=api.buildPoissonLimitComparison(p()),b=api.buildPoissonLimitComparison(p({lambda2:7}));assert.deepEqual(a.marginal,b.marginal);assert.notEqual(a.summary.selected.multinomial.value,b.summary.selected.multinomial.value);near(b.summary.moments.covariance,-.14);
});
test('General decimal lambdas and selected zero counts are not tied to defaults',()=>{
 const r=api.buildPoissonLimitComparison(p({lambda1:.75,lambda2:1.25,n:40,count1:0,count2:2}));
 near(r.summary.selected.multinomial.value,(40*39/2)*(1.25/40)**2*.95**38);near(r.summary.selected.poissonLimit.value,Math.exp(-2)*1.25**2/2);
});
test('Multinomial moments: fixed means, finite-n variances and negative covariance tending to zero',()=>{
 for(const n of [10,100,1000]){const m=api.multinomialRareMoments(n,[2,3]);assert.deepEqual(plain(m.means),[2,3]);near(m.variances[0],2*(1-2/n));near(m.variances[1],3*(1-3/n));near(m.covariance,-6/n);assert.equal(m.covarianceLimit,0);near(m.residualProbability,1-5/n);}
 const r=api.buildPoissonLimitComparison(p({n:1000000000}));assert.ok(r.summary.moments.covariance<0);near(r.summary.moments.variances[0],2-4e-9);
});
test('Marginal convergence at n=1e9 avoids huge factorials and converges for fixed counts',()=>{
 for(let j=0;j<=6;j++){const expected=Math.exp(-2)*2**j/factorial(j);near(api.binomialPMF(1000000000,2/1000000000,j),expected,2e-9);}
 near(api.multinomialRareJointPMF(1000000000,[2,3],[1,2]),.060641522961448441977,2e-14);
});
test('Marginal chart range has true integer counts, exact support zeros and no normalization',()=>{
 const r=api.buildPoissonLimitComparison(p({lambda1:.25,lambda2:.75,n:1,count1:0,count2:0}));
 assert.equal(r.maximumCount,Math.ceil(.25+10*Math.sqrt(.25)+10));
 r.marginal.forEach((row,j)=>{assert.equal(row.count,j);near(row.poisson.value,Math.exp(-.25)*.25**j/factorial(j));if(j>1)assert.equal(row.binomial.value,0);});
 const d=api.buildPoissonLimitComparison(p());assert.equal(d.marginal.length,28);near(d.marginal[0].binomial.value,.98**100);near(d.marginal[0].poisson.value,Math.exp(-2));
});
test('Joint fixed-pair table includes five references plus a unique selected pair and exact support statuses',()=>{
 const r=api.buildPoissonLimitComparison(p());assert.deepEqual(plain(r.jointRows.map(row=>row.counts)),[[0,0],[1,0],[0,1],[1,1],[2,1],[1,2]]);
 const small=api.buildPoissonLimitComparison(p({lambda1:.25,lambda2:.75,n:1,count1:1,count2:1}));assert.ok(small.jointRows.filter(row=>row.counts[0]+row.counts[1]>1).every(row=>row.multinomial.status==='Impossible'));
});
test('Underflow is declared for positive masses, logs are retained and ratios are not fabricated',()=>{
 const r=api.buildPoissonLimitComparison(p({n:1000,count1:1000,count2:0})),s=r.summary.selected;
 assert.equal(s.multinomial.value,0);assert.equal(s.multinomial.status,'Underflow');assert.ok(Number.isFinite(s.multinomial.logProbability));assert.equal(s.poissonLimit.status,'Underflow');assert.equal(s.absoluteError.status,'Underflow');assert.equal(s.relativeError,null);assert.equal(s.ratio,null);assert.equal(s.relativeErrorStatus,'Unavailable');assert.equal(s.ratioStatus,'Unavailable');assert.ok(r.numerical.underflowCount>0);
 assert.equal(api.poissonPMF(1000,0),0);assert.equal(api.logPoissonPMF(1000,0),-1000);
});
test('Subnormal probabilities remain positive with explicit limited-precision diagnostics',()=>{
 const r=api.buildPoissonLimitComparison(p({lambda1:1,lambda2:1,n:1000,count1:171,count2:0}));assert.equal(r.summary.selected.poissonLimit.status,'Subnormal');assert.ok(r.summary.selected.poissonLimit.value>0);assert.equal(r.summary.selected.relativeError,null);assert.equal(r.summary.selected.ratio,null);
 assert.ok(api.poissonPMF(740,0)>0);assert.ok(api.poissonPMF(740,0)<2**-1022);
});
test('Pure PMF inputs reject invalid domains, malformed arrays and noninteger counts',()=>{
 for(const value of [-1,NaN,Infinity,'2'])invalid(()=>api.poissonPMF(value,0));for(const value of [-1,.5,NaN,Infinity])invalid(()=>api.poissonPMF(2,value));
 for(const args of [[-1,.5,0],[1.5,.5,0],[2,-.1,0],[2,1.1,0],[2,.5,-1],[2,.5,1.5]])invalid(()=>api.binomialPMF(...args));
 for(const args of [[4,[2,3],[1,2]],[10,[0,3],[1,2]],[10,[-1,3],[1,2]],[10,[2],[1,2]],[10,[2,3],[1]],[10,[2,3],[1,-1]]])invalid(()=>api.multinomialRareJointPMF(...args));
 invalid(()=>api.poissonLimitJointPMF([2,0],[1,2]));
});
test('UI parameter validation has explicit bounds, accepts impossible selected counts and rejects zero lambdas',()=>{
 for(const extra of [{lambda1:0},{lambda2:0},{lambda1:101},{lambda2:NaN},{lambda1:Infinity},{n:4},{n:0},{n:1.5},{n:1000000001},{count1:-1},{count2:.5},{count1:1001}])invalid(()=>api.buildPoissonLimitComparison(p(extra)));
 assert.equal(api.validatePoissonLimitParameters(p({n:5,count1:1000})).count1,1000);
});
test('Explicit computational/numerical limits never return an unreliable Valid PMF',()=>{
 unavailable(()=>api.poissonPMF(100,100001));unavailable(()=>api.binomialPMF(1000000000,.5,500000000));unavailable(()=>api.multinomialRareMoments(1,[Number.MIN_VALUE,Number.MIN_VALUE]));
 unavailable(()=>api.multinomialRareJointPMF(2,[2,1e-100],[1,0]));
});
test('All valid experiment probabilities stay within [0,1] and their full-precision errors are nonnegative',()=>{
 for(const params of [p(),p({n:5,count1:2,count2:3}),p({n:1000000000}),p({lambda1:100,lambda2:100,n:200})]){
  const r=api.buildPoissonLimitComparison(params);for(const row of r.convergenceRows){assert.ok(row.multinomial.value>=0&&row.multinomial.value<=1);assert.ok(row.poissonLimit.value>=0&&row.poissonLimit.value<=1);assert.ok(row.absoluteError.value>=0);}
 }
});
test('Pure probability builders do not commit any application state and return immutable results',()=>{
 assert.equal(api.lastPoissonLimitResult,null);assert.equal(api.lastGBMResult,null);assert.equal(api.lastOUResult,null);assert.equal(api.lastComparisonResult,null);
 const r=api.buildPoissonLimitComparison(p());assert.equal(api.lastPoissonLimitResult,null);assert.ok(Object.isFrozen(r)&&Object.isFrozen(r.parameters)&&Object.isFrozen(r.convergenceRows)&&Object.isFrozen(r.marginal[0].poisson));assert.deepEqual(api.summarizePoissonLimit(p()),r.summary);
});
test('Poisson-limit transactions preserve the last valid result on invalid or unavailable input',()=>{
 const before=api.runPoissonLimitComparison(p());assert.equal(api.lastPoissonLimitResult,before);invalid(()=>api.runPoissonLimitComparison(p({lambda1:0})));assert.equal(api.lastPoissonLimitResult,before);
 const original=vm.runInContext('Math.log1p',context);
 try{vm.runInContext('Math.log1p=()=>NaN',context);unavailable(()=>api.runPoissonLimitComparison(p()));assert.equal(api.lastPoissonLimitResult,before);}
 finally{context.restoreLog1p=original;vm.runInContext('Math.log1p=restoreLog1p;delete globalThis.restoreLog1p',context);}
 // UI-supported positive tiny masses remain Valid and labelled.
 const small=api.runPoissonLimitComparison(p({n:1000,count1:1000,count2:0}));assert.equal(small.status,'Valid');assert.equal(api.lastPoissonLimitResult,small);
});
test('Reset and probability comparisons cannot change any of the three stochastic experiment states',async()=>{
 const fast={yieldControl:()=>Promise.resolve()};const g=await api.runGBMSimulationAsync({...plain(api.defaults),steps:8,pathCount:3},fast),o=await api.runOUSimulationAsync({...plain(api.ouDefaults),steps:8,pathCount:3},fast),c=await api.runGBMOUComparisonAsync({...plain(api.comparisonDefaults),steps:8,pathCount:3},fast);
 api.runPoissonLimitComparison(p({lambda1:4,lambda2:5}));const r=api.resetPoissonLimitComparison();assert.deepEqual(plain(r.parameters),plain(api.poissonLimitDefaults));assert.equal(api.lastGBMResult,g);assert.equal(api.lastOUResult,o);assert.equal(api.lastComparisonResult,c);
 api.cancelGBMSimulation();api.cancelOUSimulation();api.cancelGBMOUComparison();assert.equal(api.lastPoissonLimitResult,r);
});
