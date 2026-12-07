import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const root=new URL('../',import.meta.url),read=file=>readFileSync(new URL(file,root),'utf8');
const html=read('homework-09/index.html'),source=read('homework-09/script.js');
const home=read('index.html'),readme=read('README.md');
const text=value=>value.replace(/<h[1-6]\b[^>]*>[\s\S]*?<\/h[1-6]>/g,'').replace(/<[^>]+>/g,'')
  .replaceAll('&gt;','>').replaceAll('&lt;','<').replaceAll('&amp;','&').replace(/\s+/g,' ');
const section=id=>text(html.split(`aria-labelledby="${id}">`)[1].split('</section>')[0]);
const api=vm.runInNewContext(source+'\nCorrelationRegression');
// Small, independently known fixtures: allow accumulated double rounding, never display rounding.
const close=(actual,expected)=>assert.ok(Number.isFinite(actual)&&Math.abs(actual-expected)<=64*Number.EPSILON*Math.max(1,Math.abs(expected)),`${actual} != ${expected}`);

test('HW8 final publication: unique Completed card maps academic HW8 to homework-09',()=>{
  assert.equal([...home.matchAll(/href="homework-09\/"/g)].length,1);
  const card=home.match(/<div class="card">\s*<h3>Homework 8[^]*?<\/h3>([^]*?)<\/div>/)?.[0];
  assert.ok(card);assert.match(card,/<h3>Homework 8 — Correlation &amp; Linear Regression<\/h3>/);
  assert.match(card,/<span class="status">Completed<\/span>/);assert.match(card,/href="homework-09\/" class="homework-button"/);
  assert.ok(existsSync(new URL('homework-09/index.html',root)));
  assert.match(html,/Step 8 of 8 — Completed/);
});

test('HW8 final README: concise features, local route and explicit directory mapping',()=>{
  const body=readme.split('## Homework 8 — Correlation & Linear Regression')[1]?.split('## Project Structure')[0];
  assert.ok(body);assert.equal(readme.split('## Homework 8 —').length,2);
  for(const pattern of [/paired numeric datasets/i,/descriptive statistics/i,/Pearson correlation/i,/Y on X and X on Y/,
    /Predictions/,/vertical and horizontal residuals/,/SSE and R²/,/scatter plot/,/both fitted lines/,
    /geometric mean as \|r\|/,/sign/,/independence implies uncorrelation/,/finite second moments/,/Y = X²/,/population and sample/,/conclusions/])assert.match(body,pattern);
  assert.match(body,/\[Open Homework 8\]\(homework-09\/\)/);
  assert.match(readme,/homework-09\/\s+# HW ?8 — Correlation & Linear Regression/);
});

test('HW8 final assignment: correlation definitions and interpretations exist beyond headings',()=>{
  const body=section('pearson');
  for(const pattern of [/covariance[^.]*vary together/i,/s_xy = Sxy \/ \(n − 1\)/,/measurement units/,
    /dimensionless/,/r = Sxy \/ √\(Sxx × Syy\)/,/Sxx > 0 and Syy > 0/,/constant[^.]*undefined/,
    /larger X[^.]*larger Y/,/larger X[^.]*smaller Y/,/nonlinear dependence/,/sign of r/,/\|r\|/,
    /does not establish causation/,/without universal qualitative thresholds/])assert.match(body,pattern);
  const sums=section('dataset');
  for(const formula of ['Sxx = Σ(x_i − x̄)²','Syy = Σ(y_i − ȳ)²','Sxy = Σ(x_i − x̄)(y_i − ȳ)'])assert.ok(sums.includes(formula));
});

test('HW8 final assignment: OLS coefficients are derived from normal equations with a unique minimum',()=>{
  const f=section('regression-yx'),i=section('regression-xy');
  for(const formula of ['Q(a, b) = Σ(y_i − a − bx_i)²','Σ(y_i − a − bx_i) = 0','Σx_i(y_i − a − bx_i) = 0',
    'Sxy − bSxx = 0','b = Sxy / Sxx','a = ȳ − bx̄'])assert.ok(f.includes(formula),formula);
  assert.match(f,/partial derivatives[^.]*zero/);assert.match(f,/Sxx > 0[^.]*strictly convex[^.]*unique least-squares minimum/);
  for(const formula of ['X̂ = c + dY','d = b_XY = Sxy / Syy','c = x̄ − dȳ','residualX_i = x_i − x̂_i'])assert.ok(i.includes(formula));
  assert.match(f,/squared vertical/);assert.match(i,/horizontal deviations/);assert.match(i,/not obtained by algebraically inverting/);
  assert.match(i,/Both pass through \(x̄, ȳ\) when defined/);
  assert.match(section('conclusions'),/OLS fit with an intercept and positive variances, R² = r²/);
  for(const body of [f,i])for(const pattern of [/SSE/,/SST/,/SSR/,/R²/,/constant/,/Undefined/,/Unavailable/])assert.match(body,pattern);
});

test('HW8 final assignment: signed identity and population independence proof retain all conditions',()=>{
  const id=section('identity'),ind=section('independence');
  for(const formula of ['Sxx > 0 and Syy > 0','b_YX × b_XY = (Sxy / Sxx) × (Sxy / Syy) = Sxy² / (Sxx × Syy) = r²',
    '√(b_YX × b_XY) = |r|','r = sign(Sxy) × √(b_YX × b_XY)'])assert.ok(id.includes(formula));
  assert.match(id,/both slopes are negative/);assert.match(id,/both slopes and r are zero/);
  for(const formula of ['P(X ∈ A, Y ∈ B) = P(X ∈ A) P(Y ∈ B)','E[X²] < ∞','E[Y²] < ∞','E[XY] = E[X]E[Y]',
    'Cov(X, Y) = E[XY] − E[X]E[Y]','X ~ Uniform({−2, −1, 0, 1, 2})','P(Y = 0 | X = 0) = 1','P(Y = 0) = 1/5'])assert.ok(ind.includes(formula),formula);
  for(const pattern of [/measurable sets/,/uncorrelated when Cov\(X, Y\) = 0/,/finite second moments/,/constant[^.]*covariance is zero/,
    /Pearson correlation is undefined/,/Zero correlation does not generally imply independence/,/finite sample[^.]*nonzero sample correlation/,
    /population expectations/,/sample coefficient/,/does not establish causality/])assert.match(ind,pattern);
});

test('HW8 final original benchmark: all moments, both models and identity match independent rational references',()=>{
  api.resetDataset();const s=api.statistics,f=api.regressionYOnX,i=api.regressionXOnY,v=api.identity;
  for(const [key,expected]of Object.entries({n:8,meanX:4.5,meanY:5.5,Sxx:42,Syy:42,Sxy:40}))close(s[key],expected);
  close(api.pearson.r,20/21);close(f.a,17/14);close(f.b,20/21);close(i.c,-31/42);close(i.d,20/21);
  for(const m of [f,i]){
    assert.equal(m.status,'defined');close(m.SSE,82/21);close(m.SST,42);close(m.SSR,800/21);close(m.rSquared,400/441);
    close(m.SST,m.SSE+m.SSR);close(m.rSquared,api.pearson.r**2);
  }
  close(f.a+f.b*s.meanX,s.meanY);close(i.c+i.d*s.meanY,s.meanX);
  assert.equal(v.status,'Verified');close(v.slopeProduct,400/441);close(v.rSquared,400/441);close(v.reconstructedR,20/21);
  const yf=[91,131,171,211,251,291,331,371],rf=[-7,-5,39,-43,1,45,-37,7];
  const xi=[49,89,169,129,209,289,249,329],ri=[-7,-5,-43,39,1,-37,45,7];
  for(let n=0;n<8;n++){
    close(f.predictions[n],yf[n]/42);close(f.residuals[n],rf[n]/42);
    close(i.predictions[n],xi[n]/42);close(i.residuals[n],ri[n]/42);
  }
});

test('HW8 final examples: positive, negative and nonlinear fixtures verify both directions and line geometry',()=>{
  for(const [id,r,a,b,c,d]of [['A',20/21,17/14,20/21,-31/42,20/21],['B',1,1,2,-1/2,1/2],['C',-1,5,-3,5/3,-1/3],['D',0,2,0,0,0]]){
    api.loadExample(id);const f=api.regressionYOnX,i=api.regressionXOnY;
    close(api.pearson.r,r);close(f.a,a);close(f.b,b);close(i.c,c);close(i.d,d);assert.equal(api.identity.status,'Verified');
    close(api.identity.sqrtProduct,Math.abs(r));close(api.identity.reconstructedR,r);
    if(Math.abs(r)===1){close(f.SSE,0);close(i.SSE,0);for(const p of f.linePoints)close(c+d*p.y,p.x);}
    if(id==='A')assert.ok(Math.abs(c+d*f.linePoints[0].y-f.linePoints[0].x)>0.01);
    if(id==='D'){
      assert.deepEqual(JSON.parse(JSON.stringify(f.linePoints)),[{x:-2,y:2},{x:2,y:2}]);
      assert.deepEqual(JSON.parse(JSON.stringify(i.linePoints)),[{x:0,y:0},{x:0,y:4}]);
    }
  }
  api.resetDataset();
});

test('HW8 final technical structure: balanced HTML, resolved local assets/anchors and unchanged dependency set',()=>{
  const voidTags=new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
  for(const [file,markup]of [['index.html',home],['homework-09/index.html',html]]){
    const stack=[],ids=[...markup.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
    assert.equal(new Set(ids).size,ids.length);
    for(const [,closeTag,tag]of markup.replace(/<(style|script)\b[^>]*>[^]*?<\/\1>/g,'').matchAll(/<(\/?)([a-z][\w-]*)\b[^>]*>/gi)){
      const lower=tag.toLowerCase();if(voidTags.has(lower))continue;
      if(closeTag)assert.equal(stack.pop(),lower,file);else stack.push(lower);
    }
    assert.deepEqual(stack,[]);
    for(const [,refs]of markup.matchAll(/(?:for|aria-labelledby|aria-describedby)="([^"]+)"/g))for(const id of refs.split(/\s+/))assert.ok(ids.includes(id),id);
    for(const [,ref]of markup.matchAll(/(?:href|src)="([^"]+)"/g)){
      if(/^https?:/.test(ref))continue;
      const url=new URL(ref,new URL(file,root));
      if(url.hash){const target=readFileSync(url,'utf8');assert.ok(target.includes(`id="${url.hash.slice(1)}"`),ref);}
      else assert.ok(existsSync(url),ref);
    }
  }
  const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
  for(const [,id]of source.matchAll(/(?:byId|getElementById)\(['"]([^'"]+)['"]\)/g))assert.ok(ids.includes(id),id);
  assert.deepEqual([...html.matchAll(/<script src="([^"]+)"/g)].map(m=>m[1]),['https://cdn.jsdelivr.net/npm/chart.js@4.5.0/dist/chart.umd.min.js','script.js']);
  assert.doesNotMatch(html,/not yet implemented|data-placeholder=|\son\w+\s*=/i);
  assert.doesNotMatch(source,/\b(?:innerHTML|outerHTML|insertAdjacentHTML|eval)\b/);
  assert.equal([...html.matchAll(/<canvas\b/g)].length,1);
});
