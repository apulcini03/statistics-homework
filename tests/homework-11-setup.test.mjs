import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const page = new URL('../homework-11/index.html', import.meta.url);
const html = readFileSync(page, 'utf8');
const source = readFileSync(new URL('script.js', page), 'utf8');
const strip = s => s.replace(/<[^>]*>/g, ' ').replaceAll('&gt;', '>').replaceAll('&lt;', '<').replaceAll('&amp;', '&').replace(/\s+/g, ' ').trim();
const compact = s => strip(s).replace(/\s+/g, '').replaceAll('−', '-');
function element(id) {
  const open = new RegExp(`<([a-z][\\w-]*)\\b[^>]*\\bid="${id}"[^>]*>`).exec(html);
  assert.ok(open, `Missing ${id}`);
  const pattern = new RegExp(`<(/?)${open[1]}\\b[^>]*>`, 'g');
  pattern.lastIndex = open.index + open[0].length;
  let depth = 1, match;
  while ((match = pattern.exec(html))) {
    depth += match[1] ? -1 : 1;
    if (!depth) return strip(html.slice(open.index + open[0].length, match.index));
  }
  assert.fail(`Unclosed ${id}`);
}
function formulas(expected) {
  for (const [id, value] of Object.entries(expected)) assert.equal(compact(element(id)), compact(value), id);
}
function card(id) {
  const start = html.indexOf(`<section class="card" aria-labelledby="${id}"`);
  assert.ok(start >= 0, `Missing card ${id}`);
  return strip(html.slice(start, html.indexOf('</section>', start)));
}
const sections = ['stochastic-theory','gbm-simulation','ou-simulation','trajectory-comparison','poisson-limit','markov-inequality','chebyshev-inequality','conclusions'];

test('HW10 setup: files, metadata and shared design system without new dependencies', () => {
  assert.ok(existsSync(page)); assert.ok(existsSync(new URL('script.js', page)));
  assert.match(html, /^<!DOCTYPE html>/i); assert.match(html, /<html lang="en">/);
  assert.match(html, /charset="UTF-8"/); assert.match(html, /name="viewport" content="width=device-width, initial-scale=1.0"/);
  assert.match(html, /<body class="homework-page">/); assert.match(html, /href="\.\.\/css\/style.css"/);
  assert.match(html, /<title>HW 10 — Stochastic Processes, Poisson Limit &amp; Probability Inequalities<\/title>/);
  assert.match(html, /src="script.js" defer/); assert.doesNotMatch(html, /<style\b|\bstyle=/i);
});

test('HW10 structure: original assignments, three exercises, eight sections and internal navigation', () => {
  assert.deepEqual([...html.matchAll(/<li><a href="#([^"]+)"/g)].map(m=>m[1]), sections);
  assert.deepEqual([...html.matchAll(/<section class="card" aria-labelledby="([^"]+)"/g)].map(m=>m[1]), ['assignment',...sections]);
  for (const id of ['exercise-1','exercise-2','exercise-3']) assert.match(element(id), /Exercise [123]/);
  const assignment = card('assignment');
  for (const concept of [/Geometric Brownian Motion/,/Ornstein–Uhlenbeck/,/Multinomial/,/Markov/,/Chebyshev/]) assert.match(assignment,concept);
  assert.match(strip(html), /Step 8 of 8 — Completed/); assert.match(strip(html), /Back to homepage/);
});

test('HW10 HTML: balanced elements, unique IDs, accessible references and resolvable local links', () => {
  const stack=[], voids=new Set(['meta','link','input','br','hr','img','area','base','col','embed','param','source','track','wbr']);
  for (const [,close,tag] of html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/g,'').matchAll(/<(\/?)([a-z][\w-]*)\b[^>]*>/gi)) {
    if (voids.has(tag.toLowerCase())) continue;
    if (close) assert.equal(stack.pop(),tag.toLowerCase()); else stack.push(tag.toLowerCase());
  }
  assert.deepEqual(stack,[]);
  const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]); assert.equal(new Set(ids).size,ids.length);
  for (const [,refs] of html.matchAll(/(?:aria-labelledby|aria-describedby|for)="([^"]+)"/g)) for (const id of refs.split(/\s+/)) assert.ok(ids.includes(id),id);
  for (const [,ref] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    if(ref.startsWith('#')) assert.ok(ids.includes(ref.slice(1)),ref);
    else if(!/^https?:/.test(ref)) assert.ok(existsSync(new URL(ref,page)),ref);
  }
});

test('HW10 namespace: immutable metadata and GBM/OU APIs are browser-independent; other experiments remain absent', () => {
  const context=vm.createContext({}); new vm.Script(source).runInContext(context);
  const api=vm.runInContext('StochasticProcessesHW10',context);
  assert.deepEqual([api.academicHomework,api.step,api.totalSteps],[10,8,8]);
  assert.ok(Object.isFrozen(api));
  for(const name of ['createSeededRandom','sampleStandardNormal','gbmExactStep','simulateGBMPath','simulateGBMEnsemble','gbmTheoreticalMoments','summarizeGBMEnsemble','ouExactStep','simulateOUPath','simulateOUEnsemble','ouTheoreticalMoments','summarizeOUEnsemble','simulatePairedGBMOU','summarizeGBMOUComparison','buildGBMOUComparisonSeries','compareTheoreticalMoments','poissonPMF','binomialPMF','multinomialRareJointPMF','poissonLimitJointPMF','multinomialRareMoments','buildPoissonLimitComparison','summarizePoissonLimit']) assert.equal(typeof api[name],'function');
  assert.equal(api.lastGBMResult,null);assert.equal(api.lastOUResult,null);assert.equal(api.lastComparisonResult,null);assert.equal(api.lastPoissonLimitResult,null);
  assert.doesNotMatch(source,/Math\.random\s*\(/);
  for(const name of ['buildMarkovExperiment','buildChebyshevExperiment'])assert.equal(typeof api[name],'function');
  const start=html.indexOf('<section class="card" aria-labelledby="conclusions"');assert.doesNotMatch(html.slice(start,html.indexOf('</section>',start)),/<(?:canvas|form|input|select|textarea)\b/i);assert.equal(typeof api.buildScientificComparisons,'function');
});

test('HW10 Wiener process: independent stationary Gaussian increments and continuous paths', () => {
  const text=element('wiener-background');
  for (const concept of [/W\(0\)=0/,/independent increments/,/stationary/,/Gaussian/,/continuous paths almost surely/,/variance/,/independent of the past/]) assert.match(text,concept);
  formulas({'wiener-increment':'W(t) − W(s) ~ Normal(0, t−s)','brownian-grid':'ΔWᵢ = √(Δt) Zᵢ, with Zᵢ i.i.d. Normal(0,1)'});
});

test('HW10 GBM: SDE, complete Ito logarithm derivation and noncircular positivity justification', () => {
  formulas({'gbm-sde':'dS_t = μ S_t dt + σ S_t dW_t',
    'gbm-ito':'d(log S_t) = (1/S_t)dS_t − (1/(2S_t²))d[S]_t = (μ−σ²/2)dt + σdW_t',
    'gbm-log-solution':'log S_t − log S₀ = (μ−σ²/2)t + σW_t',
    'gbm-solution':'S_t = S₀ exp((μ−σ²/2)t + σW_t)'});
  const proof=element('gbm-proof');
  for(const concept of [/f′\(s\)=1\/s/,/f″\(s\)=−1\/s²/,/quadratic variation/,/Integrate/,/Exponentiating/,/candidate/,/uniqueness/]) assert.match(proof,concept);
  assert.match(element('gbm-background'),/S₀ > 0/); assert.match(element('gbm-background'),/σ ≥ 0/);
});

test('HW10 GBM: lognormal law, exponential moments, drift distinction and deterministic exception', () => {
  formulas({'gbm-mean':'E[S_t] = S₀ exp(μt)', 'gbm-second-moment':'E[S_t²] = S₀² exp((2μ+σ²)t)',
    'gbm-variance':'Var(S_t) = S₀² exp(2μt)(exp(σ²t)−1)'});
  const text=element('gbm-background');
  for(const concept of [/lognormal when σ > 0 and t > 0/,/σ=0.*deterministic/,/log S_t is μ−σ²\/2/,/does not change.*mean/]) assert.match(text,concept);
});

test('HW10 exact GBM transition: independent normal innovations and grid-only exactness', () => {
  formulas({'gbm-transition':'Sᵢ₊₁ = Sᵢ exp((μ−σ²/2)Δt + σ√(Δt)Zᵢ)'});
  const text=element('gbm-exactness');
  for(const concept of [/Independent Zᵢ/,/exact joint law/,/floating-point/,/no Euler–Maruyama discretization error/,/between grid points/]) assert.match(text,concept);
});

test('HW10 OU: additive mean-reverting model and integrating-factor solution', () => {
  formulas({'ou-sde':'dX_t = θ(m−X_t)dt + σdW_t',
    'ou-integrating-factor':'d(exp(θt)(X_t−m)) = σ exp(θt)dW_t',
    'ou-solution':'X_t = m + (X₀−m)exp(−θt) + σ∫₀ᵗ exp(−θ(t−s))dW_s'});
  const text=element('ou-background');
  for(const concept of [/θ > 0/,/deterministic X₀/,/additive/,/drift is positive/,/drift is negative/]) assert.match(text,concept);
  assert.match(element('ou-proof'),/integrating factor/); assert.match(element('ou-proof'),/initial value/);
});

test('HW10 OU: Gaussian law, mean, variance via Ito isometry and long-term moments', () => {
  formulas({'ou-mean':'E[X_t] = m + (X₀−m)exp(−θt)', 'ou-variance':'Var(X_t) = σ²(1−exp(−2θt))/(2θ)',
    'ou-isometry':'Var(X_t) = σ²∫₀ᵗ exp(−2θ(t−s))ds = σ²(1−exp(−2θt))/(2θ)',
    'ou-long-term':'E[X_t] → m; Var(X_t) → σ²/(2θ), as t → ∞'});
  for(const concept of [/zero expectation/,/Gaussian/,/isometry/]) assert.match(element('ou-proof'),concept);
  assert.match(element('ou-background'),/negative values/); assert.match(element('ou-background'),/not lognormal/);
});

test('HW10 OU stationarity: marginal limit, correct initialization and continuing noisy fluctuations', () => {
  const text=element('ou-stationarity');
  for(const concept of [/Normal\(m, σ²\/\(2θ\)\)/,/not stationary at time zero/,/independent of future/,/does not mean paths converge almost surely/,/continuing fluctuations/,/σ=0/,/point mass/]) assert.match(text,concept);
});

test('HW10 exact OU transition: exact conditional variance rather than Euler variance', () => {
  formulas({'ou-innovation-variance':'q(Δt) = σ²(1−exp(−2θΔt))/(2θ)',
    'ou-transition':'Xᵢ₊₁ = m + (Xᵢ−m)exp(−θΔt) + σ√((1−exp(−2θΔt))/(2θ))Zᵢ'});
  for(const concept of [/independent Normal\(0,1\)/,/conditional mean/,/innovation variance/,/approximation/,/σ=0/]) assert.match(element('ou-exactness'),concept);
});

test('HW10 process comparison: six theoretical properties and explicit limits of path comparisons', () => {
  const start=html.indexOf('<section class="card" aria-labelledby="trajectory-comparison"');
  const table=html.slice(start,html.indexOf('</section>',start)).match(/<table\b[\s\S]*?<\/table>/)[0];
  assert.equal((table.match(/scope="col"/g)||[]).length,3); assert.equal((table.match(/scope="row"/g)||[]).length,6);
  for(const concept of [/Multiplicative/,/Additive/,/μS/,/θ\(m−X\)/,/Positive/,/Real-valued/,/Lognormal/,/Gaussian/,/Mean reversion/]) assert.match(strip(table),concept);
  const text=card('trajectory-comparison');
  for(const concept of [/single trajectory cannot/,/scales can differ/,/common time grid/,/parameters/,/coupl/]) assert.match(text,concept);
});

test('HW10 multinomial definition: vector-valued counts, support, mass and residual category', () => {
  formulas({'multinomial-model':'(N₀,N₁,…,Nₖ) ~ Multinomial(n; p₀,p₁,…,pₖ), with Σ[i=0,…,k]pᵢ = 1 and Σ[i=0,…,k]Nᵢ = n',
    'multinomial-pmf':'P(N₀=n₀,…,Nₖ=nₖ) = n!/(n₀!⋯nₖ!) ∏[i=0,…,k]pᵢ^nᵢ'});
  assert.match(element('multinomial-definition'),/nonnegative integers summing to n/);
  assert.match(element('rare-event-regime'),/Category 0 collects/);
});

test('HW10 rare-event scaling: fixed dimension and lambdas, valid probabilities and no residual Poisson claim', () => {
  formulas({'rare-probabilities':'pᵢ = λᵢ/n for i=1,…,k; p₀ = 1−Λ/n'});
  const text=element('rare-event-regime');
  for(const concept of [/Keep k and λ₁,…,λₖ > 0 fixed/,/Λ=λ₁\+⋯\+λₖ/,/n ≥ Λ/,/only the rare-count vector/,/not.*finite Poisson limit.*N₀/]) assert.match(text,concept);
});

test('HW10 joint proof: fixed counts, exact mass and correctly collected n powers', () => {
  formulas({'joint-probability':'P(N₁=j₁,…,Nₖ=jₖ) = n!/((n−J)! ∏jᵢ!) ∏(λᵢ/n)^jᵢ (1−Λ/n)^(n−J)',
    'joint-rearranged':'P(N₁=j₁,…,Nₖ=jₖ) = [n!/((n−J)! n^J)] ∏(λᵢ^jᵢ/jᵢ!) (1−Λ/n)^(n−J)'});
  for(const concept of [/Fix nonnegative integers/,/J=j₁\+⋯\+jₖ/,/n ≥ J/,/N₀=n−J/]) assert.match(element('joint-limit-proof'),concept);
});

test('HW10 joint proof: factorial and residual limits produce a normalized independent Poisson vector', () => {
  formulas({'factorial-limit':'n!/((n−J)! n^J) = ∏[r=0,…,J−1](1−r/n) → 1',
    'residual-limit':'(n−J)log(1−Λ/n) → −Λ; (1−Λ/n)^(n−J) → exp(−Λ)',
    'joint-poisson-limit':'P(N₁=j₁,…,Nₖ=jₖ) → ∏[i=1,…,k][exp(−λᵢ)λᵢ^jᵢ/jᵢ!]'});
  assert.match(element('joint-limit-proof'),/empty-product.*J=0/);
  for(const concept of [/sums to 1/,/finite box/,/escape of probability/,/independent Poisson/]) assert.match(element('joint-convergence-justification'),concept);
  for(const concept of [/dependent/,/−λᵢλⱼ\/n/,/not by vanishing covariance alone/]) assert.match(element('finite-dependence'),concept);
});

test('HW10 binomial marginal: single-category mass converges with fixed count and mean parameter', () => {
  formulas({'binomial-model':'N₁ ~ Binomial(n, λ₁/n)',
    'binomial-poisson-limit':'P(N₁=j) = [n!/(j!(n−j)!)](λ₁/n)^j(1−λ₁/n)^(n−j) → exp(−λ₁)λ₁^j/j!'});
  assert.match(element('binomial-marginal'),/fixed nonnegative integer/);
  assert.match(element('binomial-marginal'),/does not replace.*multivariate proof/);
});

test('HW10 implemented experiments: scientific conclusions without hardcoded empirical results or new charts', () => {
  assert.match(card('conclusions'),/Overall Conclusions/);assert.doesNotMatch(card('conclusions'),/Not yet implemented/);
  assert.match(element('poisson-experiment-plan'),/Deterministic Probability Experiment/);assert.match(element('poisson-experiment-plan'),/Run Limit Comparison/);
  assert.match(card('trajectory-comparison'),/Common random numbers/);assert.match(card('trajectory-comparison'),/Run Comparison/);
  assert.match(element('poisson-experiment-plan'),/keeping all λᵢ fixed/);
  assert.equal((html.match(/<canvas\b/g)||[]).length,7);
  assert.equal((html.match(/<form\b/g)||[]).length,6);
  assert.match(html,/src="https:\/\/cdn\.jsdelivr\.net\/npm\/chart\.js@4\.5\.0\/dist\/chart\.umd\.min\.js"/);
});

test('HW10 Markov: assumptions, pointwise indicator inequality, expectation and positive division', () => {
  formulas({'markov-statement':'P(X ≥ a) ≤ E[X]/a', 'markov-pointwise':'X ≥ a 1_{X≥a}',
    'markov-expectation':'E[X] ≥ a E[1_{X≥a}] = a P(X ≥ a)'});
  for(const concept of [/nonnegative/,/finite expectation/,/a > 0/]) assert.match(element('markov-assumptions'),concept);
  for(const concept of [/complement X ≥ 0/,/Monotonicity/,/linearity/,/E\[1_A\]=P\(A\)/,/positive number a/]) assert.match(element('markov-proof'),concept);
  assert.match(card('markov-inequality'),/min\(1,E\[X\]\/a\)/);
});

test('HW10 Chebyshev: square transformation, equal tail events and finite variance', () => {
  formulas({'chebyshev-statement':'P(|X−μ| ≥ a) ≤ Var(X)/a²',
    'chebyshev-markov':'P(Y ≥ a²) ≤ E[Y]/a² = Var(X)/a²', 'chebyshev-events':'{Y ≥ a²} = {|X−μ| ≥ a}'});
  for(const concept of [/finite mean/,/finite variance/,/a > 0/]) assert.match(element('chebyshev-assumptions'),concept);
  for(const concept of [/Y=\(X−μ\)²/,/E\[Y\]=Var\(X\)/,/Markov/,/positive threshold/]) assert.match(element('chebyshev-proof'),concept);
});

test('HW10 standardized Chebyshev: excludes sigma zero and treats the degenerate event correctly', () => {
  formulas({'chebyshev-standardized':'P(|X−μ| ≥ cσ) ≤ 1/c²'});
  assert.match(card('chebyshev-inequality'),/σ > 0 and c > 0/);
  for(const concept of [/X=μ almost surely/,/a > 0/,/not applicable/,/probability 1/]) assert.match(element('chebyshev-degenerate'),concept);
});

test('HW10 continuous extension: restriction of nonnegative integrals with unchanged moment assumptions', () => {
  formulas({'continuous-markov':'E[X] = ∫₀^∞ x f_X(x)dx ≥ ∫ₐ^∞ x f_X(x)dx ≥ a∫ₐ^∞ f_X(x)dx = a P(X ≥ a)',
    'continuous-chebyshev':'Var(X) = ∫_ℝ (x−μ)²f_X(x)dx ≥ ∫_{|x−μ|≥a}(x−μ)²f_X(x)dx ≥ a² P(|X−μ| ≥ a)'});
  for(const concept of [/same general inequalities/,/finite expectation/,/finite variance/,/assumptions are unchanged/,/discrete and mixed/]) assert.match(element('continuous-extension'),concept);
  for(const concept of [/upper probability bounds/,/without requiring the full distribution/,/conservative/,/signed variable/]) assert.match(element('inequality-connections'),concept);
});

test('HW10 independent scientific reference: enumerate finite multinomial outcomes and check the joint rare-event limit', () => {
  // Six trials, probabilities (1/2,1/6,1/3): manually P(N1=1,N2=1)=5/48.
  let mass=0;
  for(let code=0;code<3**6;code++) {
    let digits=code,n1=0,n2=0,p=1;
    for(let i=0;i<6;i++) {const c=digits%3;digits=Math.floor(digits/3);p*=[1/2,1/6,1/3][c];n1+=Number(c===1);n2+=Number(c===2);}
    if(n1===1&&n2===1)mass+=p;
  }
  assert.ok(Math.abs(mass-5/48)<1e-14);
  // Fixed counts (1,1) and rates (1,2), evaluated without large factorials.
  const joint=n=>(1-1/n)*2*Math.exp((n-2)*Math.log1p(-3/n));
  assert.ok(Math.abs(joint(6)-mass)<1e-14);
  assert.ok(Math.abs(joint(30000)-2*Math.exp(-3))<1e-5);
});

test('HW10 independent scientific references: sharp Markov/Chebyshev examples and the zero-threshold exception', () => {
  const markovLaw=[[0,3/4],[4,1/4]];
  const mean=markovLaw.reduce((s,[x,p])=>s+x*p,0),tail=markovLaw.filter(([x])=>x>=4).reduce((s,[,p])=>s+p,0);
  assert.equal(mean,1);assert.equal(tail,1/4);assert.equal(tail,mean/4);
  const law=[[-2,1/8],[0,3/4],[2,1/8]];
  const variance=law.reduce((s,[x,p])=>s+x*x*p,0),twoTail=law.filter(([x])=>Math.abs(x)>=2).reduce((s,[,p])=>s+p,0);
  assert.equal(variance,1);assert.equal(twoTail,1/4);assert.equal(twoTail,variance/4);
  assert.equal(Number(Math.abs(0)>=0),1);assert.ok(1>1/2**2,'A zero threshold cannot be substituted in standardized Chebyshev');
});
