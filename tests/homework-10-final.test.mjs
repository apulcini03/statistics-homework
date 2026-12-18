import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
const root=new URL('../',import.meta.url),read=file=>readFileSync(new URL(file,root),'utf8');
const html=read('homework-10/index.html'),source=read('homework-10/script.js'),home=read('index.html'),readme=read('README.md');
const api=vm.runInNewContext(source+'\nPoissonQuadratic',{setTimeout});
const text=value=>value.replace(/<[^>]+>/g,' ').replaceAll('&gt;','>').replaceAll('&lt;','<').replaceAll('&amp;','&').replace(/\s+/g,' ').trim();
const block=id=>{const m=html.match(new RegExp(`<([a-z][\\w-]*)\\b[^>]*\\bid="${id}"[^>]*>([\\s\\S]*?)<\\/\\1>`));assert.ok(m,id);return text(m[2]);};
const section=id=>{const marker=`aria-labelledby="${id}">`;assert.ok(html.includes(marker));return text(html.split(marker)[1].split('</section>')[0]);};
const near=(a,b,tol=2e-12)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=tol*Math.max(1,Math.abs(b)),`${a} != ${b}`);
const scientific=api.computeScientificComparisons();

test('HW9 final homepage: unique Completed card uses existing styling and maps academic HW9 to homework-10',()=>{
  const card=home.match(/<div class="card">\s*<h3>Homework 9[^]*?<\/h3>([^]*?)<\/div>/)?.[0];assert.ok(card);
  assert.match(card,/<h3>Homework 9 — Poisson Processes &amp; Quadratic Regression<\/h3>/);assert.match(card,/<span class="status">Completed<\/span>/);
  assert.match(card,/href="homework-10\/" class="homework-button"/);assert.equal((home.match(/href="homework-10\/"/g)||[]).length,1);
  assert.deepEqual([...home.matchAll(/href="(homework-\d+\/)"/g)].map(m=>m[1]),Array.from({length:11},(_,i)=>`homework-${String(i+1).padStart(2,'0')}/`));
  assert.match(html,/Step 8 of 8 — Completed/);
});
test('HW9 final README: both exercises, numerical method, identities, limitations and local route',()=>{
  const body=readme.split('## Homework 9 — Poisson Processes & Quadratic Regression')[1]?.split('## Project Structure')[0];assert.ok(body);
  assert.equal((readme.match(/^## Homework 9 —/gm)||[]).length,1);
  for(const pattern of [/Poisson counting trajectories N\(t\)/,/exponential interarrival/,/Gamma\/Erlang arrival/,/proofs/,/histograms/,/ECDF/,
    /censoring/,/shape-rate/,/comparative experiments/,/coefficients a, b, c/,/Householder QR/,/pivoting/,/Linear OLS/,
    /SSE, SST, SSR and R²/,/Pearson correlation/,/no SSE reduction/,/conclusions/,/cancellation/,/Chart.js is unavailable/])assert.match(body,pattern);
  assert.match(body,/\[Open Homework 9\]\(homework-10\/\)/);assert.match(readme,/homework-10\/\s+# HW ?9 — Poisson Processes & Quadratic Regression/);
});
for(const [name,markup]of [['homepage',home],['HW9',html]])test(`HW9 final HTML: ${name} has balanced elements, unique IDs and valid accessibility targets`,()=>{
  assert.match(markup,/^<!DOCTYPE html>/i);assert.match(markup,/<html lang="en">/);assert.match(markup,/name="viewport"/);
  const stack=[],voids=new Set(['meta','link','input','img','br','hr','area','base','col','embed','param','source','track','wbr']);
  for(const [,close,tag]of markup.replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/g,'').matchAll(/<(\/?)([a-z][\w-]*)\b[^>]*>/gi)){
    const lower=tag.toLowerCase();if(voids.has(lower))continue;if(close)assert.equal(stack.pop(),lower);else stack.push(lower);
  }
  assert.deepEqual(stack,[]);const ids=[...markup.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);assert.equal(new Set(ids).size,ids.length);
  for(const [,refs]of markup.matchAll(/(?:aria-labelledby|aria-describedby|for)="([^"]+)"/g))for(const id of refs.split(/\s+/))assert.ok(ids.includes(id),id);
  assert.doesNotMatch(markup,/\son\w+\s*=/i);
});
test('HW9 final local links: homepage, homework assets/anchors and README destinations resolve',()=>{
  for(const [file,markup]of [['index.html',home],['homework-10/index.html',html]]){
    const ids=[...markup.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
    for(const [,ref]of markup.matchAll(/(?:href|src)="([^"]+)"/g)){
      if(ref.startsWith('#')){assert.ok(ids.includes(ref.slice(1)),ref);continue;}
      if(/^https?:/.test(ref))continue;const target=new URL(ref,new URL(file,root));target.hash='';assert.ok(existsSync(target),ref);
      if(statSync(target).isDirectory())assert.ok(existsSync(new URL('index.html',target)),ref);
    }
  }
  for(const [,ref]of readme.matchAll(/\[[^\]]+\]\(([^)]+)\)/g))if(!/^https?:/.test(ref))assert.ok(existsSync(new URL(ref,root)),ref);
});
test('HW9 final assignment: original sections plus Exercise 1.B, four interactive forms and six existing charts',()=>{
  const ids=['poisson-theory','poisson-simulation','interarrival-distribution','arrival-distribution','cauchy-schwarz','quadratic-theory','quadratic-experiment','r-squared-comparison','conclusions'];
  assert.deepEqual([...html.matchAll(/<li><a href="#([^"]+)"/g)].map(m=>m[1]),ids);
  for(const id of ids)assert.ok(html.includes(`aria-labelledby="${id}"`));
  assert.match(section('assignment'),/empirical distributions/);assert.match(section('assignment'),/prove the theoretical results/);assert.match(section('assignment'),/parabola instead of a straight line/);
  assert.equal((html.match(/<canvas\b/g)||[]).length,6);assert.equal((html.match(/<form\b/g)||[]).length,4);assert.doesNotMatch(html,/not yet implemented/);
});
test('HW9 final exponential proof: zero-count derivation and justified random-time restart establish the iid law',()=>{
  const first=block('first-wait-proof'),restart=block('iid-waits-proof');
  assert.ok(first.includes('P(W₁ > t) = P(N(t) = 0) = exp(−λt)'));assert.ok(first.includes('differentiating'));
  for(const concept of ['stopping time','finite almost surely','independent stationary increments','dyadic','bounded convergence','mutual independence'])assert.ok(restart.includes(concept),concept);
  assert.ok(restart.includes('alone would not prove independence'));assert.ok(first.includes('rate, not a scale'));
  assert.equal(block('waiting-moments'),'E[W] = 1/λ; Var(W) = 1/λ²');
});
test('HW9 final Erlang proof: base case, independent convolution and count duality agree on fixed-order arrival times',()=>{
  const proof=block('gamma-convolution-proof'),cdf=block('arrival-cdf-proof');
  for(const concept of ['T₁ = W₁','Tₖ independent of Wₖ₊₁','induction'])assert.ok(proof.includes(concept),concept);
  assert.ok(proof.includes('∫₀^t'));assert.ok(proof.includes('λ^(k+1) t^k exp(−λt) / k!'));
  assert.equal(block('count-arrival-duality'),'P(Tₖ ≤ t) = P(N(t) ≥ k)');assert.ok(cdf.includes('differentiat'));
  assert.equal(block('arrival-moments'),'E[Tₖ] = k/λ; Var(Tₖ) = k/λ²');
});
test('HW9 final Poisson references: N(10) mean/variance 5,10,20,40 and generated comparative counts',()=>{
  scientific.counts.forEach((r,i)=>{assert.equal(r.rate,[.5,1,2,4][i]);assert.equal(r.horizon,10);assert.equal(r.pathCount,1000);
    assert.equal(r.summary.theoreticalMean,[5,10,20,40][i]);assert.equal(r.summary.theoreticalVariance,[5,10,20,40][i]);
    assert.equal(r.counts.reduce((s,n)=>s+n,0)/1000,r.summary.empiricalMean);assert.equal(r.diagnostics.complete,true);
  });
});
test('HW9 final exponential references: analytic functions and actual seeded mean/variance/D match independent benchmarks',()=>{
  const r=api.resetInterarrivalExperiment();assert.equal(r.rate,2);assert.equal(r.sample.length,5000);assert.equal(r.censored,false);
  near(r.summary.theoreticalMean,.5);near(r.summary.theoreticalVariance,.25);near(r.summary.mean,.4982363913,5e-10);near(r.summary.variance,.2411270338,5e-10);near(r.distance.D,.0076698374,5e-10);
  near(api.exponentialPDF(2,1),2*Math.exp(-2));near(api.exponentialCDF(2,1),1-Math.exp(-2));near(api.exponentialSurvival(2,1),Math.exp(-2));
  near(api.exponentialMoments(1).mean,1);near(api.exponentialMoments(1).variance,1);
  const mean=r.sample.reduce((s,v)=>s+v,0)/5000,variance=r.sample.reduce((s,v)=>s+(v-mean)**2,0)/4999;near(r.summary.mean,mean);near(r.summary.variance,variance);
});
test('HW9 final Erlang references: k=1,2,5,10, k=1 exponential reduction and genuine uncensored seeded arrivals',()=>{
  for(const [i,k]of [1,2,5,10].entries()){
    const r=scientific.arrivals[i];assert.equal(r.arrivalIndex,k);assert.equal(r.sample.length,5000);assert.equal(r.censored,false);assert.equal(r.diagnostics.generatedGaps,5000*k);
    near(r.summary.theoreticalMean,k/2);near(r.summary.theoreticalVariance,k/4);near(r.summary.coefficientOfVariation,1/Math.sqrt(k));
  }
  const r=api.resetArrivalExperiment();near(r.summary.mean,2.5207876336,5e-10);near(r.summary.variance,1.2475584358,5e-10);near(r.distance.D,.0148006341,5e-10);
  near(api.erlangCDF(2,2,1),1-3*Math.exp(-2));near(api.erlangPDF(1,2,1),2*Math.exp(-2));near(api.erlangCDF(1,2,1),1-Math.exp(-2));
  assert.ok(scientific.arrivals[3].sample.some(t=>t>10));
});
test('HW9 final empirical geometry: density area/counts and right/left ECDF limits use every observation',()=>{
  for(const r of [api.lastInterarrivalResult,api.lastArrivalResult]){
    const area=r.histogram.bins.reduce((s,b)=>s+b.density*b.width,0),count=r.histogram.bins.reduce((s,b)=>s+b.count,0);near(area,1);assert.equal(count,5000);
    let previous=0,D=0;for(const p of r.ecdf.points){assert.ok(p.left>=previous&&p.right>=p.left);near(p.right-p.left,p.count/5000);previous=p.right;
      const F=r.arrivalIndex?api.erlangCDF(r.arrivalIndex,r.rate,p.x):1-Math.exp(-r.rate*p.x);D=Math.max(D,p.right-F,F-p.left);}
    assert.equal(previous,1);near(r.distance.D,D);
  }
});
test('HW9 final quadratic derivation: three normal equations, full rank and actual QR estimates recover a general polynomial',()=>{
  for(const [id,equation]of Object.entries({'normal-equation-a':'na + bΣxᵢ + cΣxᵢ² = Σyᵢ','normal-equation-b':'aΣxᵢ + bΣxᵢ² + cΣxᵢ³ = Σxᵢyᵢ','normal-equation-c':'aΣxᵢ² + bΣxᵢ³ + cΣxᵢ⁴ = Σxᵢ²yᵢ'}))assert.equal(block(id),equation);
  for(const id of ['normal-derivative-a','normal-derivative-b','normal-derivative-c'])assert.ok(block(id).endsWith('= 0'));
  assert.ok(block('rank-conditions').includes('three distinct observed X'));assert.ok(section('quadratic-theory').includes('linear in the parameters'));
  const data=[-2,-1,0,1,2].map(x=>({x,y:3-2*x+.5*x*x})),m=api.computeQuadraticRegression(data);
  assert.equal(m.status,'Valid');assert.match(m.diagnostics.method,/Householder QR/);assert.equal(m.diagnostics.rank,3);near(m.a,3);near(m.b,-2);near(m.c,.5);assert.ok(m.SSE<1e-25);
});
test('HW9 final regression A–E: independent reference fractions and signed Pearson/constant-fit exceptions',()=>{
  const refs={A:[0,0,1,1,1],'B+':[1,1,1,0,1],'B−':[-1,1,1,0,1],C:[-1/Math.sqrt(37),1/37,187/259,180/259,187/259],D:[null,null,null,null,null],E:[0,0,0,0,null]};
  for(const r of scientific.regressions){const c=r.comparison,expected=refs[r.id];[c.pearson.r,c.linear.rSquared,c.quadratic.rSquared,c.deltaRSquared,c.fittedPearson.rSquared].forEach((v,i)=>expected[i]===null?assert.equal(v,null):near(v,expected[i]));
    assert.equal(c.identities.linear.status,r.id==='D'?'Undefined':'Verified');assert.equal(c.identities.fitted.status,['D','E'].includes(r.id)?'Undefined':'Verified');
    assert.equal(c.identities.nested.status,r.id==='D'?'Undefined':'Verified');
  }
  const a=scientific.regressions[0].comparison;assert.equal(a.quadratic.a,0);assert.equal(a.quadratic.b,0);assert.equal(a.quadratic.c,1);assert.equal(a.linear.SSE,14);assert.equal(a.quadratic.SSE,0);
});
test('HW9 final identity conditions and scientific limitations remain explicit in completed conclusions',()=>{
  const assumptions=block('conclusion-r-squared')+' '+block('conclusion-equality');
  for(const concept of ['intercept','same fitting observations','positive variance','SST>0','full quadratic rank','no further SSE reduction','c=0','exact arithmetic'])assert.ok(assumptions.includes(concept),concept);
  assert.ok(assumptions.includes('Corr(X,Y)²'));assert.ok(assumptions.includes('Corr(Y,Ŷ)²'));
  const exceptions=block('conclusion-degenerate');for(const concept of ['SST=0','Undefined','predictions are constant','R²=0','three distinct X'])assert.ok(exceptions.includes(concept));
  const limits=block('conclusions-limitations');for(const concept of ['p-value','causality','new data','Floating-point','coupled','not force D to decrease'])assert.ok(limits.includes(concept));
  assert.ok(block('conclusions-poisson').includes('simulations illustrate them rather than prove them'));
});
test('HW9 final numerical status: rank deficiency and unreliable reconstruction never fabricate coefficients',()=>{
  const rank=api.computeQuadraticRegression([{x:0,y:0},{x:0,y:1},{x:1,y:2}]);assert.equal(rank.status,'Undefined');assert.equal(rank.a,null);
  const unstable=api.computeQuadraticRegression([-2,-1,0,1,2].map(x=>({x:1e12+x,y:x*x})));assert.equal(unstable.status,'Unavailable');assert.equal(unstable.a,null);assert.deepEqual(Array.from(unstable.predictions),[]);
  const p=api.computePearsonCorrelation([-1,0,1].map(x=>({x:x*1e-300,y:-x*1e15})));assert.equal(p.status,'Valid');near(p.r,-1);
});
