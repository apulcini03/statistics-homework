import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const page=new URL('../homework-10/index.html',import.meta.url);
const html=readFileSync(page,'utf8'),source=readFileSync(new URL('script.js',page),'utf8');
const strip=value=>value.replace(/<[^>]*>/g,'').replaceAll('&gt;','>').replaceAll('&lt;','<').replaceAll('&amp;','&').replace(/\s+/g,' ').trim();
const compact=value=>strip(value).replace(/\s+/g,'').replaceAll('−','-');
const element=id=>{
  const found=html.match(new RegExp(`<([a-z][\\w-]*)\\b[^>]*\\bid="${id}"[^>]*>([\\s\\S]*?)<\\/\\1>`));
  assert.ok(found,`Missing ${id}`);return strip(found[2]);
};
const card=id=>strip(html.split(`<section class="card" aria-labelledby="${id}">`)[1].split('</section>')[0]);
const formula=(id,expected)=>assert.equal(compact(element(id)),compact(expected));
const sections=['poisson-theory','poisson-simulation','interarrival-distribution','arrival-distribution','cauchy-schwarz',
  'quadratic-theory','quadratic-experiment','r-squared-comparison','conclusions'];

test('HW9 setup: files, metadata, shared assets and academic directory mapping',()=>{
  assert.ok(existsSync(page));assert.ok(existsSync(new URL('script.js',page)));
  assert.match(html,/^<!DOCTYPE html>/i);assert.match(html,/<html lang="en">/);
  assert.match(html,/<meta charset="UTF-8">/);assert.match(html,/name="viewport" content="width=device-width, initial-scale=1.0"/);
  assert.match(html,/<title>HW 9 — Poisson Processes &amp; Quadratic Regression<\/title>/);
  assert.match(html,/href="\.\.\/css\/style.css"/);assert.match(html,/src="script.js" defer/);
  assert.match(strip(html),/Step 8 of 8/);assert.match(strip(html),/Back to homepage/);
});

test('HW9 structure: both assignments and original eight sections plus Exercise 1.B with local navigation',()=>{
  assert.deepEqual([...html.matchAll(/<section class="card" aria-labelledby="([^"]+)"/g)].map(m=>m[1]),['assignment',...sections]);
  assert.deepEqual([...html.matchAll(/<li><a href="#([^"]+)"/g)].map(m=>m[1]),sections);
  assert.match(element('exercise-1'),/Exercise 1 — Poisson Process/);assert.match(element('exercise-2'),/Exercise 2 — Quadratic Regression/);
  const assignment=card('assignment');
  for(const pattern of [/empirical distributions/,/arrival times and interarrival times/,/prove the theoretical results/,/parabola instead of a straight line/,/square of the Pearson correlation coefficient/])assert.match(assignment,pattern);
});

test('HW9 HTML: balanced elements, unique IDs, label targets and resolvable local links',()=>{
  const voidTags=new Set(['meta','link','br','hr','img','input','area','base','col','embed','param','source','track','wbr']);
  const stack=[];
  for(const [,closing,tag]of html.replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/g,'').matchAll(/<(\/?)([a-z][\w-]*)\b[^>]*>/gi)){
    const name=tag.toLowerCase();if(voidTags.has(name))continue;
    if(closing)assert.equal(stack.pop(),name);else stack.push(name);
  }
  assert.deepEqual(stack,[]);
  const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);assert.equal(new Set(ids).size,ids.length);
  for(const [,refs]of html.matchAll(/(?:aria-labelledby|aria-describedby|for)="([^"]+)"/g))for(const id of refs.split(/\s+/))assert.ok(ids.includes(id),id);
  for(const [,ref]of html.matchAll(/(?:href|src)="([^"]+)"/g)){
    if(ref.startsWith('#'))assert.ok(ids.includes(ref.slice(1)),ref);
    else if(!ref.startsWith('https:'))assert.ok(existsSync(new URL(ref,page)),ref);
  }
});

test('HW9 Poisson definition: rate, paths, independent stationary increments and count law',()=>{
  const text=card('poisson-theory');
  for(const pattern of [/finite rate λ > 0/,/counting process/,/right-continuous/,/unit jumps/,/bounded time interval/,
    /disjoint[^.]*independent/,/stationary[^.]*duration/,/mean number of events per unit time/])assert.match(text,pattern);
  formula('initial-condition','N(0) = 0 almost surely');
  formula('poisson-increments','N(s + t) − N(s) ~ Poisson(λt); N(t) ~ Poisson(λt)');
  formula('count-pmf','P(N(t) = n) = exp(−λt)(λt)^n / n!, for n = 0, 1, 2, …');
  assert.match(text,/0\^0 = 1/);
});

test('HW9 notation: arrival order and individual gaps have different definitions',()=>{
  formula('arrival-definition','Tₖ = inf{t ≥ 0: N(t) ≥ k}');
  formula('waiting-definition','W₁ = T₁; Wᵢ = Tᵢ − Tᵢ₋₁ for i ≥ 2');
  assert.match(card('poisson-theory'),/T₀ = 0/);
  formula('arrival-sum','Tₖ = W₁ + W₂ + … + Wₖ ~ Gamma(shape = k, rate = λ)');
});

test('HW9 exponential proof: zero-count survival, CDF, density and support',()=>{
  formula('waiting-survival','P(W₁ > t) = P(N(t) = 0) = exp(−λt)');
  formula('waiting-cdf','F_W(t) = 1 − exp(−λt), for t ≥ 0');
  formula('waiting-density','f_W(t) = λ exp(−λt), for t ≥ 0');
  assert.match(element('first-wait-proof'),/differentiating/);assert.match(element('first-wait-proof'),/zero for t < 0/);
});

test('HW9 independence proof: finite stopping times and a justified restart, not marginal memorylessness alone',()=>{
  const text=element('iid-waits-proof');
  for(const pattern of [/stopping time/,/N\(t\) ≥ k/,/finite almost surely/,/tends to zero/,/strong Markov/,
    /independent of ℱ_S/,/dyadic grid/,/independent stationary increments/,/right-continuity/,/mutual independence/])assert.match(text,pattern);
  formula('conditional-wait','P(Wₖ₊₁ > t | ℱ_Tₖ) = exp(−λt), for t ≥ 0');
  formula('iid-waits','W₁, W₂, … are i.i.d. Exponential(λ)');
  assert.match(text,/Memorylessness[^.]*alone would not prove independence/);
});

test('HW9 waiting moments and both distribution parameterizations use rate rather than scale',()=>{
  formula('waiting-moments','E[W] = 1/λ; Var(W) = 1/λ²');
  assert.match(element('waiting-moments-proof'),/E\[W²\][^.]*2\/λ²/);
  assert.match(card('interarrival-distribution'),/rate, not a scale[^.]*1\/λ/);
  assert.match(card('arrival-distribution'),/scale is 1\/λ/);
  formula('arrival-moments','E[Tₖ] = k/λ; Var(Tₖ) = k/λ²');
  assert.match(card('arrival-distribution'),/variances add because the gaps are independent/);
});

test('HW9 Gamma/Erlang proof: base case and explicit independent convolution induction',()=>{
  formula('arrival-density','f_Tₖ(t) = λ^k t^(k−1) exp(−λt) / (k−1)!, for t ≥ 0');
  const proof=element('gamma-convolution-proof');
  for(const pattern of [/T₁ = W₁/,/shape = 1/,/independence/,/Tₖ independent of Wₖ₊₁/,/induction/])assert.match(proof,pattern);
  formula('convolution-step','f_Tₖ₊₁(t) = ∫₀^t f_Tₖ(u) f_W(t − u) du');
  formula('convolution-integrand','= [λ^(k+1) exp(−λt) / (k−1)!] ∫₀^t u^(k−1) du');
  formula('convolution-result','= λ^(k+1) t^k exp(−λt) / k!');
  assert.match(card('arrival-distribution'),/Erlang/);assert.match(card('arrival-distribution'),/t\^0 = 1/);
});

test('HW9 arrival CDF: count duality, finite Poisson sum and differentiation agree',()=>{
  formula('count-arrival-duality','P(Tₖ ≤ t) = P(N(t) ≥ k)');
  formula('arrival-cdf','F_Tₖ(t) = 1 − exp(−λt) Σ[j=0,…,k−1] (λt)^j / j!, for t ≥ 0');
  const proof=element('arrival-cdf-proof');
  for(const pattern of [/complement/,/zero through k − 1/,/starts at zero/,/tends to one/,/differentiat/,/terms cancel/,/k = 1/])assert.match(proof,pattern);
});

test('HW9 simulation methodology: fixed k across independent trajectories, no pooling or silent censoring',()=>{
  const text=card('poisson-simulation');
  for(const pattern of [/same Exponential\(λ\) law/,/different Gamma laws/,/fixed Tₖ/,/independent trajectories/,
    /Do not pool T₁, T₂, T₃/,/right censoring/,/Silently dropping/,/conditional distribution/,/final unfinished waiting time/,/complete arrivals/])assert.match(text,pattern);
});

test('HW9 quadratic model: linear parameters, quadratic predictor and least squared vertical residuals',()=>{
  formula('quadratic-model','ŷᵢ = a + bxᵢ + cxᵢ²');
  formula('quadratic-objective','SSE(a, b, c) = Σ(yᵢ − a − bxᵢ − cxᵢ²)²');
  const text=card('quadratic-theory');
  for(const pattern of [/intercept is a/,/b[^.]*linear term/,/c[^.]*quadratic term/,/c = 0[^.]*straight line/,
    /nonlinear in the predictor X/,/linear in the parameters/,/squared vertical residuals/])assert.match(text,pattern);
});

test('HW9 normal equations: all derivatives, expanded equations and design matrix formulation',()=>{
  for(const [id,expected]of Object.entries({
    'normal-derivative-a':'∂SSE/∂a = −2Σeᵢ = 0','normal-derivative-b':'∂SSE/∂b = −2Σxᵢeᵢ = 0','normal-derivative-c':'∂SSE/∂c = −2Σxᵢ²eᵢ = 0',
    'normal-equation-a':'na + bΣxᵢ + cΣxᵢ² = Σyᵢ','normal-equation-b':'aΣxᵢ + bΣxᵢ² + cΣxᵢ³ = Σxᵢyᵢ',
    'normal-equation-c':'aΣxᵢ² + bΣxᵢ³ + cΣxᵢ⁴ = Σxᵢ²yᵢ','design-row':'rowᵢ(X) = [1, xᵢ, xᵢ²]; β = [a, b, c]ᵀ; ŷ = Xβ',
    'matrix-normal-equations':'(XᵀX)β = Xᵀy'}))formula(id,expected);
  assert.match(element('normal-equations-proof'),/Differentiating/);
});

test('HW9 rank: three distinct predictor values, unique minimum and planned QR without explicit inverse',()=>{
  const text=element('rank-conditions');
  for(const pattern of [/if and only if rank\(X\) = 3/,/n ≥ 3/,/three distinct observed X values/,/also sufficient/,
    /polynomial of degree at most two/,/strictly convex/,/not uniquely identifiable/,/QR factorization/,/Explicit inversion[^.]*avoided/,/squares the spectral condition number/])assert.match(text,pattern);
});

test('HW9 R²: residual/total/explained sums and constant-response exception',()=>{
  formula('sst-definition','SST = Σ(yᵢ − ȳ)²');formula('sse-definition','SSE = Σ(yᵢ − ŷᵢ)²');formula('ssr-definition','SSR = Σ(ŷᵢ − ȳ)²');
  formula('r-squared-definition-formula','R² = 1 − SSE/SST, when SST > 0');
  assert.match(element('r-squared-definition'),/Y is constant[^.]*undefined/);
});

test('HW9 OLS decomposition: orthogonality and intercept justify the training-only range',()=>{
  formula('ols-decomposition','SST = SSR + SSE; 0 ≤ R² ≤ 1 when SST > 0');
  const text=element('ols-decomposition-proof');
  for(const pattern of [/orthogonal/,/intercept/,/Σeᵢ = 0/,/Σeᵢŷᵢ = 0/,/fitted mean equals ȳ/,
    /in-sample/,/without an intercept/,/new data/,/out-of-sample R² can be negative/])assert.match(text,pattern);
});

test('HW9 Pearson identities: raw predictor versus fitted response and the constant-fit exception',()=>{
  formula('linear-r-squared','R²_linear = Corr(X, Y)²');
  formula('quadratic-r-squared','R²_quadratic = Corr(Y, ŷ)², when this correlation is defined');
  formula('quadratic-not-pearson-x','R²_quadratic ≠ Corr(X, Y)² in general');
  const text=element('pearson-relationship');
  for(const pattern of [/sample vectors/,/strictly positive/,/simple linear OLS with an intercept/,/SST > 0 and SSR > 0/,
    /Σ\(yᵢ − ȳ\)\(ŷᵢ − ȳ\) = SSR/,/SSR \/ √\(SST × SSR\)/,/SSR = 0/,/fitted response is constant/,/Corr\(Y, ŷ\) is undefined/])assert.match(text,pattern);
});

test('HW9 nested models: improvement, exact equality condition and prediction limitations',()=>{
  formula('nested-sse','SSE_quadratic ≤ SSE_linear; R²_quadratic ≥ R²_linear');
  const text=element('nested-models');
  for(const pattern of [/same dataset/,/intercept/,/identifiable models/,/SST > 0/,/no further reduction in SSE/,
    /full-rank/,/estimated c = 0/,/uniqueness/,/Corr\(X, Y\)² exactly when/,/new data/,/fit noise/,/causality/])assert.match(text,pattern);
});

test('HW9 theoretical counterexample: independently checkable sums and polynomial coefficients',()=>{
  formula('counterexample-data','X = [−2, −1, 0, 1, 2]; Y = [4, 1, 0, 1, 4]');
  // Test-only arithmetic verifies the exact illustrative example; the project has no calculator.
  const x=[-2,-1,0,1,2],y=[4,1,0,1,4],sum=a=>a.reduce((s,v)=>s+v,0);
  assert.equal(sum(x),0);assert.equal(sum(y)/5,2);assert.equal(sum(x.map(v=>v*v)),10);
  assert.equal(sum(y.map(v=>(v-2)**2)),14);assert.equal(sum(x.map((v,i)=>v*(y[i]-2))),0);
  const row=x.map(v=>[1,v,v*v]);
  const gram=[0,1,2].map(a=>[0,1,2].map(b=>sum(row.map(r=>r[a]*r[b]))));
  assert.deepEqual(gram,[[5,0,10],[0,10,0],[10,0,34]]);
  assert.deepEqual([0,1,2].map(a=>sum(row.map((r,i)=>r[a]*y[i]))),[10,0,34]);
  assert.ok(x.every((v,i)=>v*v===y[i]));
  const text=element('quadratic-counterexample');
  for(const pattern of [/r\(X, Y\) = 0/,/SSE_linear = 14/,/R²_linear = 0/,/a = 0, b = 0, c = 1/,
    /SSE_quadratic = 0/,/R²_quadratic = 1/,/Corr\(Y, ŷ\) = 1/])assert.match(text,pattern);
});

test('HW9 completed scientific content: conclusions are present, comparative tables await genuine measurements and no extra graphs are introduced',()=>{
  assert.doesNotMatch(card('conclusions'),/not yet implemented/);
  assert.equal([...html.matchAll(/class="status"/g)].length,0);
  for(const id of ['conclusions-poisson','conclusions-regression','conclusions-limitations'])assert.ok(element(id).length>100);
  assert.match(element('scientific-feedback'),/only on request/);
  for(const id of ['scientific-count-body','scientific-wait-body','scientific-arrival-body','scientific-regression-body'])assert.equal(element(id),'');
  assert.doesNotMatch(html,/\son\w+\s*=/i);
  assert.equal([...html.matchAll(/<canvas\b/g)].length,6);
  assert.deepEqual([...html.matchAll(/<script src="([^"]+)"/g)].map(m=>m[1]),['https://cdn.jsdelivr.net/npm/chart.js@4.5.0/dist/chart.umd.min.js','script.js']);
});

test('HW9 namespace: immutable experiment API without premature inference',()=>{
  const api=vm.runInNewContext(source+'\nPoissonQuadratic');
  assert.ok(Object.isFrozen(api));assert.equal(api.lastResult,null);
  assert.deepEqual(Object.keys(api),['limits','defaults','validateParameters','createSeededRandom','sampleExponential',
    'simulatePoissonPath','simulatePoissonEnsemble','countArrivalsAt','summarizePoissonCounts','buildCountingPoints',
    'runSimulation','runSimulationAsync','resetSimulation','lastResult',
    'interarrivalLimits','interarrivalDefaults','validateInterarrivalParameters','exponentialPDF','exponentialCDF','exponentialSurvival','exponentialMoments',
    'simulateInterarrivalSample','summarizeInterarrivalSample','buildEmpiricalCDF','buildDensityHistogram','computeExponentialCDFDistance',
    'runInterarrivalExperiment','runInterarrivalExperimentAsync','resetInterarrivalExperiment','lastInterarrivalResult',
    'arrivalLimits','arrivalDefaults','validateArrivalParameters','erlangPDF','erlangCDF','erlangSurvival','erlangMoments',
    'simulateFixedArrivalPath','simulateArrivalTimeSample','summarizeArrivalTimeSample','computeErlangCDFDistance',
    'runArrivalExperiment','runArrivalExperimentAsync','resetArrivalExperiment','lastArrivalResult',
    'quadraticLimits','quadraticDefaultDataset','quadraticExamples','validateQuadraticDataset','parseQuadraticDataset',
    'computeQuadraticRegression','predictQuadratic','buildQuadraticCurve','applyQuadraticDataset','loadQuadraticExample',
    'resetQuadraticDataset','lastQuadraticResult','computeLinearRegression','computePearsonCorrelation','predictLinear','compareRegressionModels','scientificComparisonPlan','computeScientificComparisons','runScientificComparisonsAsync','cancelScientificComparisons','resetScientificComparisons','lastScientificComparisons']);
  assert.doesNotMatch(source,/Math\.random|computeRegressionXOnY|sampleGamma|gammaDensity/);
});
