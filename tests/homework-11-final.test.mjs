import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';
const root=new URL('../',import.meta.url),read=p=>readFileSync(new URL(p,root),'utf8');
const html=read('homework-11/index.html'),source=read('homework-11/script.js'),home=read('index.html'),readme=read('README.md');
const api=vm.runInNewContext(source+'\nStochasticProcessesHW10',{setTimeout});
const scientific=api.buildScientificComparisons();
const near=(x,y,tol=3e-12)=>assert.ok(Number.isFinite(x)&&Math.abs(x-y)<=tol*Math.max(1,Math.abs(y)),`${x} != ${y}`);
const text=s=>s.replace(/<[^>]*>/g,' ').replaceAll('&amp;','&').replaceAll('&gt;','>').replace(/\s+/g,' ').trim();
const element=id=>{const start=html.indexOf('id="'+id+'"');assert.ok(start>=0,id);return text(html.slice(start,html.indexOf('</div>',start)));};

test('HW10 final metadata: all eight steps completed without placeholders or obsolete implementation instructions',()=>{
 assert.match(html,/Step 8 of 8 — Completed/);assert.deepEqual([api.academicHomework,api.step,api.totalSteps],[10,8,8]);
 assert.doesNotMatch(html,/data-implementation="pending"|Not yet implemented|Future comparisons|Step [1-7] of 8/);
 for(const id of ['stochastic-theory','gbm-simulation','ou-simulation','trajectory-comparison','poisson-limit','markov-inequality','chebyshev-inequality','conclusions'])assert.ok(html.includes('id="'+id+'"'));
});
test('HW10 homepage: one Completed card, exact requested title and unchanged directory mapping/order',()=>{
 const card=home.slice(home.indexOf('<div class="card" id="homework-10-card">'),home.indexOf('    </section>',home.indexOf('id="homework-10-card"')));
 assert.match(card,/<h3>HW 10 — Stochastic Processes, Poisson Limit and Probability Inequalities<\/h3>/);assert.match(card,/<span class="status">Completed<\/span>/);assert.match(card,/href="homework-11\/" class="homework-button"/);
 assert.equal((home.match(/href="homework-11\/"/g)||[]).length,1);assert.deepEqual([...home.matchAll(/href="(homework-\d+\/)"/g)].map(m=>m[1]),Array.from({length:11},(_,i)=>`homework-${String(i+1).padStart(2,'0')}/`));
 for(const concept of [/Geometric Brownian/,/Ornstein–Uhlenbeck/,/multinomial-to-Poisson/,/Markov/,/Chebyshev/])assert.match(text(card),concept);
});
test('HW10 README: existing heading structure, three exercises, public URL and project-structure mapping',()=>{
 const title='## Homework 10 — Stochastic Processes, Poisson Limit and Probability Inequalities',body=readme.split(title)[1]?.split('## Project Structure')[0];assert.ok(body);assert.equal(readme.split(title).length,2);
 for(const concept of [/### Exercise 1/,/### Exercise 2/,/### Exercise 3/,/exact transitions/,/half-life/,/stationarity/,/common random numbers/,/joint/,/Indicator proofs/,/raw and effective/,/cancellation/,/Chart.js/])assert.match(body,concept);
 assert.match(body,/\[Open Homework 10\]\(https:\/\/apulcini03.github.io\/statistics-homework\/homework-11\/\)/);assert.match(readme,/homework-11\/\s+# HW 10 — Stochastic Processes, Poisson Limit and Probability Inequalities/);assert.doesNotMatch(body,/Bibliography|References|https?:\/\/(?!apulcini03\.github\.io)/);
});
test('HW10 final HTML: balanced markup, unique identifiers, label/ARIA targets and local links',()=>{
 for(const [path,markup]of [['index.html',home],['homework-11/index.html',html]]){
  const ids=[...markup.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);assert.equal(ids.length,new Set(ids).size,path);
  for(const [,refs]of markup.matchAll(/(?:for|aria-labelledby|aria-describedby)="([^"]+)"/g))for(const id of refs.split(/\s+/))assert.ok(ids.includes(id),path+': '+id);
  for(const [,ref]of markup.matchAll(/(?:href|src)="([^"]+)"/g)){if(ref.startsWith('#'))assert.ok(ids.includes(ref.slice(1)));else if(!/^(?:https?:|mailto:|data:)/.test(ref))assert.ok(existsSync(new URL(ref,new URL(path,root))),ref);}
  const stack=[],voids=new Set(['meta','link','input','img','br','hr','area','base','col','embed','param','source','track','wbr']);
  for(const [,close,tag]of markup.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/g,'').matchAll(/<(\/?)([a-z][\w-]*)\b[^>]*>/gi)){if(voids.has(tag.toLowerCase()))continue;if(close)assert.equal(stack.pop(),tag.toLowerCase());else stack.push(tag.toLowerCase());}assert.deepEqual(stack,[]);
 }
});
test('Final presentation reuses the shared design system and existing Chart.js dependency',()=>{
 assert.deepEqual([...html.matchAll(/<link[^>]*href="([^"]+)"/g)].map(m=>m[1]),['../css/style.css','style.css']);assert.deepEqual([...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map(m=>m[1]),['https://cdn.jsdelivr.net/npm/chart.js@4.5.0/dist/chart.umd.min.js','script.js']);assert.equal((html.match(/<canvas\b/g)||[]).length,7);assert.equal((html.match(/<form\b/g)||[]).length,6);
});
test('GBM and OU derivations are substantive: Ito, positivity verification, integrating factor and isometry',()=>{
 const g=element('gbm-proof'),o=element('ou-proof');for(const concept of [/quadratic variation/,/Integrate/,/Exponentiating/,/uniqueness/])assert.match(g,concept);for(const concept of [/integrating factor/,/zero expectation/,/Gaussian/,/isometry/])assert.match(o,concept);assert.match(element('ou-stationarity'),/does not mean paths converge almost surely/);
});
test('Multinomial proof preserves fixed rare counts, finite-product limit, joint factorization and total mass',()=>{
 const proof=element('joint-limit-proof');for(const concept of [/Fix nonnegative integers/,/J is fixed/,/finite product/,/Pointwise convergence/,/sums to 1/,/independent Poisson/])assert.match(proof,concept);assert.match(element('finite-dependence'),/not by vanishing covariance alone/);assert.match(element('binomial-marginal'),/Binomial/);
});
test('Markov/Chebyshev proofs retain hypotheses, indicator argument, squared transformation and continuous extension',()=>{
 assert.match(element('markov-assumptions'),/nonnegative.*finite expectation/);assert.match(element('markov-proof'),/Monotonicity and linearity/);assert.match(element('chebyshev-proof'),/Y=\(X−μ\)²/);assert.match(element('continuous-extension'),/same general inequalities/);assert.match(element('chebyshev-degenerate'),/P\(\|X−μ\|≥a\)=0/);
});
test('Common random numbers are explicitly distinguished from a common continuous Wiener driver',()=>{
 const body=element('comparison-noise-coupling');for(const concept of [/does not simulate/,/same continuous Brownian path/,/weighted stochastic integral/,/correlated but not perfectly correlated/,/exact marginal grid law/])assert.match(body,concept);
 // For the same Brownian driver, cov(ΔW, integral e^{-theta(dt-s)}dW)=(1-e^{-theta dt})/theta.
 const theta=1.5,dt=.01,covariance=(1-Math.exp(-theta*dt))/theta,variance=(1-Math.exp(-2*theta*dt))/(2*theta),rho=covariance/Math.sqrt(dt*variance);assert.ok(rho>0&&rho<1);
});
test('Final GBM theoretical moments independently match the lognormal formula, including sigma zero',()=>{
 const m=api.gbmTheoreticalMoments(100,.05,.2,5);near(m.mean,100*Math.exp(.25));near(m.variance,10000*Math.exp(.5)*(Math.exp(.2)-1));const d=api.gbmTheoreticalMoments(100,.05,0,1);near(d.mean,100*Math.exp(.05));assert.equal(d.variance,0);
});
test('Final OU moments, stationary variance and half-life are independently verified',()=>{
 for(const theta of [1.5,3]){const m=api.ouTheoreticalMoments(5,theta,0,1,5);near(m.mean,5*Math.exp(-theta*5));near(m.variance,(1-Math.exp(-10*theta))/(2*theta));near(m.stationaryVariance,1/(2*theta));near(m.halfLife,Math.log(2)/theta);}
 const d=api.ouTheoreticalMoments(-5,1.5,-2,0,5);near(d.mean,-2-3*Math.exp(-7.5));assert.equal(d.variance,0);
});
test('Final seeded comparative references reproduce the previously verified API results without hardcoded UI outputs',()=>{
 const [a,b]=scientific.processes;assert.deepEqual([a.parameters.steps,a.parameters.pathCount,a.parameters.seed],[500,200,42]);near(a.gbm.mean,128.75202512964626);near(a.gbm.variance,4046.4703860629243);near(a.ou.mean,-.023312937032503207);near(a.ou.variance,.3491624666163191);near(b.ou.mean,-.006390066842453188);near(b.ou.variance,.17197915792403246);near(b.ou.halfLife,a.ou.halfLife/2);near(b.ou.stationaryVariance,a.ou.stationaryVariance/2);assert.doesNotMatch(html,/128\.752025|4046\.470386|0\.349162467/);
});
test('Final Poisson numerical grid verifies PMFs, fixed lambdas/counts and covariance independently',()=>{
 assert.deepEqual(Array.from(scientific.poisson.rows,x=>x.n),[10,20,50,100,500,1000]);for(const r of scientific.poisson.rows){near(r.multinomial.value,9*(1-1/r.n)*(1-2/r.n)*(1-5/r.n)**(r.n-3));near(r.poissonLimit.value,9*Math.exp(-5));near(r.covariance,-6/r.n);assert.deepEqual(Array.from(r.lambdas),[2,3]);assert.deepEqual(Array.from(r.counts),[1,2]);}
});
test('Final analytic bounds distinguish raw and effective values and handle zero variance',()=>{
 const m=api.buildMarkovExperiment(api.inequalityDefaults),c=api.buildChebyshevExperiment(api.inequalityDefaults);near(m.actualProbability,Math.exp(-2));assert.equal(m.rawBound,.5);near(c.actualProbability,Math.exp(-3));assert.equal(c.rawBound,.25);assert.equal(api.computeMarkovBound(2,1).effectiveBound,1);assert.equal(api.computeMarkovBound(2,1).rawBound,2);assert.equal(api.computeChebyshevBound(0,2).rawBound,0);
});
test('Final equality cases preserve normalized laws and reach the raw moment bounds',()=>{
 for(const kind of ['markov','chebyshev']){const r=scientific.equality[kind];near(r.support.reduce((s,p)=>s+p.probability,0),1);near(r.actualProbability,.25);near(r.rawBound,.25);assert.equal(r.verificationStatus,'Verified');}
});
test('Final invalid/numerically unavailable inputs remain explicit rather than manufacturing valid results',()=>{
 assert.throws(()=>api.validateComparisonParameters({...api.comparisonDefaults,horizon:0}),e=>e.status==='Invalid');assert.throws(()=>api.computeChebyshevBound(1,1e-300),e=>e.status==='Unavailable');assert.throws(()=>api.binomialPMF(2,2,1),e=>e.status==='Invalid');
});
test('Final pure checks leave every experiment state unchanged and API remains immutable',()=>{
 for(const kind of ['GBM','OU','Comparison','PoissonLimit','Markov','Chebyshev','Scientific'])assert.equal(api['last'+kind+'Result'],null);assert.ok(Object.isFrozen(api));assert.doesNotMatch(source,/Math\.random\s*\(/);
});
test('Final conclusions distinguish proof, numerical illustration and methodological limitations',()=>{
 for(const id of ['conclusions-processes','conclusions-poisson','conclusions-inequalities','conclusions-limitations'])assert.ok(html.includes('id="'+id+'"'));const end=element('conclusions-limitations');for(const concept of [/noncryptographic/,/floating-point/,/fixed counts/,/underflow/,/positive thresholds/,/Raw bounds and effective bounds/])assert.match(end,concept);
});
