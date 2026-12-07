import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
const html=readFileSync(new URL('../homework-10/index.html',import.meta.url),'utf8'),readme=readFileSync(new URL('../README.md',import.meta.url),'utf8');
const api=vm.runInNewContext(readFileSync(new URL('../homework-10/script.js',import.meta.url),'utf8')+'\nPoissonQuadratic');
const text=value=>value.replace(/<[^>]+>/g,' ').replaceAll('&gt;','>').replaceAll('&lt;','<').replaceAll('&amp;','&').replace(/\s+/g,' ').trim();
const element=id=>{const m=html.match(new RegExp(`<([a-z][\\w-]*)\\b[^>]*\\bid="${id}"[^>]*>([\\s\\S]*?)<\\/\\1>`));assert.ok(m,id);return text(m[2]);};
const compact=s=>s.replace(/\s+/g,'');
const formula=(id,expected)=>assert.equal(compact(element(id)),compact(expected));
const near=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=2e-12*Math.max(1,Math.abs(b)),`${a} != ${b}`);
const sum=a=>a.reduce((s,v)=>s+v,0),dot=(x,y)=>sum(x.map((v,i)=>v*y[i])),square=x=>dot(x,x);

test('HW9 Cauchy structure: autonomous card between the existing exercises, stable stage and internal anchor',()=>{
  const marker='<section class="card" aria-labelledby="cauchy-schwarz">';assert.equal(html.split(marker).length,2);
  assert.ok(html.indexOf('aria-labelledby="exercise-1"')<html.indexOf(marker));assert.ok(html.indexOf(marker)<html.indexOf('aria-labelledby="exercise-2"'));
  assert.equal(element('cauchy-schwarz'),'Exercise 1.B — Cauchy–Schwarz Inequality');assert.match(html,/href="#cauchy-schwarz"/);
  assert.ok(text(html).includes('Step 8 of 8 — Completed'));assert.equal((html.match(/<canvas\b/g)||[]).length,6);assert.equal((html.match(/<form\b/g)||[]).length,4);
});
test('HW9 Cauchy definitions: equal-dimensional real vectors, dot product, both Euclidean norms and zero vectors',()=>{
  formula('cs-dot','x·y = Σ xᵢyᵢ');formula('cs-norm','‖x‖ = √(Σ xᵢ²), ‖y‖ = √(Σ yᵢ²)');formula('cs-inequality','|x·y| ≤ ‖x‖ ‖y‖');
  const definitions=element('cs-definitions');for(const concept of ['real vectors','same dimension','zero vectors','i=1 to n'])assert.ok(definitions.includes(concept),concept);
});
test('HW9 Cauchy proof: nonnegative squared norm, all cross terms and the minimizing scalar',()=>{
  formula('cs-expansion','0 ≤ ‖x−ty‖² = Σ(xᵢ−tyᵢ)² = ‖x‖² − 2t(x·y) + t²‖y‖²');
  formula('cs-choice','t₀ = (x·y)/‖y‖²');formula('cs-minimum','0 ≤ ‖x−t₀y‖² = ‖x‖² − (x·y)²/‖y‖²');
  formula('cs-squared-bound','(x·y)² ≤ ‖x‖²‖y‖²');formula('cs-proof-result','|x·y| ≤ ‖x‖ ‖y‖');
  const proof=element('cs-proof');for(const concept of ['every real t','positive','Substitute','nonnegative square roots','preserves'])assert.ok(proof.includes(concept),concept);
});
test('HW9 Cauchy zero case: handled before the division and equality includes either null vector',()=>{
  const zero=element('cs-zero-case'),equality=element('cs-equality');assert.ok(zero.includes('y=0'));assert.ok(zero.includes('without any division'));assert.ok(zero.includes('y≠0'));
  assert.ok(equality.includes('linearly dependent'));assert.ok(equality.includes('either vector is zero'));assert.ok(equality.includes('every coordinate is zero'));assert.ok(equality.includes('Conversely'));
  for(const [x,y]of [[[0,0],[1,2]],[[1,2],[0,0]],[[0,0],[0,0]]])assert.equal(Math.abs(dot(x,y)),Math.sqrt(square(x))*Math.sqrt(square(y)));
});
test('HW9 Cauchy proof independently checked: expansion and minimum agree with exact integer arithmetic',()=>{
  const x=[3,1],y=[1,2];assert.equal(square(x),10);assert.equal(square(y),5);assert.equal(dot(x,y),5);
  for(const t of [-2,0,1,3])assert.equal(square(x.map((v,i)=>v-t*y[i])),square(x)-2*t*dot(x,y)+t*t*square(y));
  const t=dot(x,y)/square(y),residual=x.map((v,i)=>v-t*y[i]);assert.equal(t,1);assert.equal(square(residual),5);assert.equal(square(x)-dot(x,y)**2/square(y),5);
});
test('HW9 Cauchy examples A/B/C: independently known signed products, norms and strictness',()=>{
  for(const [id,y,signed]of [['cs-example-positive',[2,4],10],['cs-example-negative',[-2,-4],-10]]){
    const x=[1,2];assert.equal(dot(x,y),signed);assert.equal(square(x),5);assert.equal(square(y),20);assert.equal(dot(x,y)**2,square(x)*square(y));
    const t=dot(x,y)/square(y);assert.ok(x.every((v,i)=>v===t*y[i]));assert.ok(element(id).includes(signed===10?'x·y=10':'x·y=−10'));assert.ok(element(id).includes('=10'));
  }
  assert.equal(dot([1,0],[0,1]),0);assert.equal(square([1,0])*square([0,1]),1);assert.ok(element('cs-example-strict').includes('0 <'));
});
test('HW9 Cauchy inequality/equality: exact BigInt references avoid a floating-point tolerance masking strictness',()=>{
  for(const [xx,yy,equal]of [[[1,2],[2,4],true],[[1,2],[-2,-4],true],[[1,0],[0,1],false],[[3,1],[1,2],false],[[0,0],[7,9],true]]){
    const x=xx.map(BigInt),y=yy.map(BigInt),d=x.reduce((s,v,i)=>s+v*y[i],0n),nx=x.reduce((s,v)=>s+v*v,0n),ny=y.reduce((s,v)=>s+v*v,0n);
    assert.ok(d*d<=nx*ny);assert.equal(d*d===nx*ny,equal);
  }
});
test('HW9 Cauchy Pearson normalization: centered sums and positive-denominator division imply the two-sided bound',()=>{
  formula('cs-centered','uᵢ = xᵢ−meanX, vᵢ = yᵢ−meanY');formula('cs-centered-sums','Sxx = ‖u‖², Syy = ‖v‖², Sxy = u·v');
  formula('cs-pearson-formula','r = (u·v)/(‖u‖ ‖v‖)');formula('cs-pearson-bound','−1 ≤ r ≤ 1');
  const proof=element('cs-pearson');assert.ok(proof.includes('strictly positive denominator'));assert.ok(proof.includes('|r|'));assert.ok(proof.includes('Undefined'));assert.ok(proof.includes('not a substitute'));
});
test('HW9 Cauchy Pearson endpoints: affine offset, slope sign and proportional centered vectors are necessary',()=>{
  const explanation=element('cs-perfect-correlation');for(const concept of ['|r|=1','proportional','β≠0','α=meanY−β meanX','β>0','β<0','through the origin'])assert.ok(explanation.includes(concept),concept);
  const x=[-2,-1,0,1,2];for(const [alpha,beta,r]of [[7,2,1],[5,-3,-1]]){
    const y=x.map(v=>alpha+beta*v),u=x.map(v=>v-sum(x)/x.length),v=y.map(z=>z-sum(y)/y.length);
    near(dot(u,v)/(Math.sqrt(square(u))*Math.sqrt(square(v))),r);near(api.computePearsonCorrelation(x.map((v,i)=>({x:v,y:y[i]}))).r,r);
  }
});
test('HW9 Cauchy Pearson undefined: one or both constant variables never become a zero correlation',()=>{
  for(const data of [[{x:1,y:0},{x:1,y:2}],[{x:0,y:5},{x:2,y:5}],[{x:1,y:5},{x:1,y:5}]]){
    const r=api.computePearsonCorrelation(data);assert.equal(r.status,'Undefined');assert.equal(r.r,null);
  }
});
test('HW9 Cauchy examples distinguish raw-vector geometry from Pearson centering',()=>{
  assert.ok(element('cs-examples').includes('Pearson first centers'));
  // Orthogonal raw vectors do not imply zero Pearson correlation.
  const x=[1,0],y=[0,1];assert.equal(dot(x,y),0);near(api.computePearsonCorrelation(x.map((v,i)=>({x:v,y:y[i]}))).r,-1);
});
test('HW9 Cauchy regression bridge: simple linear identity is conditional and is not the general quadratic R² proof',()=>{
  formula('cs-linear-r-squared','R²_linear = r², hence 0 ≤ R²_linear ≤ 1');const bridge=element('cs-regression');
  for(const concept of ['intercept','varying X and Y','same observations','separate identity','does not replace','residual orthogonality','does not hold in general'])assert.ok(bridge.includes(concept),concept);
  const r=api.compareRegressionModels(api.quadraticDefaultDataset);assert.equal(r.pearson.rSquared,0);assert.equal(r.linear.rSquared,0);assert.equal(r.quadratic.rSquared,1);
  assert.match(html,/href="#pearson-relationship"/);assert.match(html,/href="#ols-decomposition-proof"/);
});
test('HW9 Holder extension: conjugate exponents, finite p-norms, Young and zero-norm cases are explicit',()=>{
  const extension=element('holder-extension');assert.ok(extension.includes('Optional Extension'));for(const concept of ['p,q>1','1/p+1/q=1','Young','positive product MN','p=q=2'])assert.ok(extension.includes(concept),concept);
  formula('holder-inequality','Σ|xᵢyᵢ| ≤ (Σ|xᵢ|^p)^(1/p) (Σ|yᵢ|^q)^(1/q) = ‖x‖_p ‖y‖_q');
  assert.ok(element('holder-zero-case').includes('either norm is zero'));assert.ok(element('holder-young-proof').includes('b=0'));
  formula('holder-normalized','Σaᵢbᵢ ≤ (1/p)Σaᵢ^p + (1/q)Σbᵢ^q = 1/p+1/q = 1');
  formula('holder-euclidean','|Σxᵢyᵢ| ≤ Σ|xᵢyᵢ| ≤ ‖x‖₂‖y‖₂');
});
test('HW9 Holder numerical references: conjugacy, Young maximum, zero norms and signed p=q=2 specialization',()=>{
  const p=3,q=1.5;assert.equal(1/p+1/q,1);near(2*4-2**p/p,4**q/q);
  const norm=(a,p)=>sum(a.map(v=>Math.abs(v)**p))**(1/p);
  for(const [x,y]of [[[1,-2],[3,4]],[[1,1],[2,2]],[[0,0],[3,4]]])assert.ok(sum(x.map((v,i)=>Math.abs(v*y[i])))<=norm(x,p)*norm(y,q)+2e-12);
  near(norm([1,1],p)*norm([2,2],q),4);
  const x=[1,-1],y=[1,1];assert.equal(Math.abs(dot(x,y)),0);assert.equal(sum(x.map((v,i)=>Math.abs(v*y[i]))),2);near(norm(x,2)*norm(y,2),2);
});
test('HW9 Cauchy README and no premature functionality: scoped supplement and existing completed page contract',()=>{
  const body=readme.split('### Exercise 1.B — Cauchy–Schwarz Inequality')[1]?.split('### Exercise 2 — Quadratic Regression')[0];assert.ok(body);
  for(const concept of ['Mathematical proof','equality conditions','Pearson correlation normalization','Hölder','Young'])assert.ok(body.includes(concept),concept);
  const section=html.split('<section class="card" aria-labelledby="cauchy-schwarz">')[1].split('</section>')[0];assert.doesNotMatch(section,/<(?:script|canvas|svg|input|button|select|textarea|form)\b/i);
  assert.match(html,/href="\.\.\/css\/style.css"/);assert.equal((html.match(/<script src=/g)||[]).length,2);
});
