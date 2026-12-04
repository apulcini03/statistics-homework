import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
const api=vm.runInNewContext(readFileSync(new URL('../homework-10/script.js',import.meta.url),'utf8')+'\nPoissonQuadratic',{setTimeout});
const xs=[-2,-1,0,1,2],pairs=fn=>xs.map((x,i)=>({x,y:fn(x,i)}));
const near=(a,b,tol=2e-12)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=tol*Math.max(1,Math.abs(b)),`${a} != ${b}`);
const plain=x=>JSON.parse(JSON.stringify(x));

test('HW9 comparison A: independent exact references for Pearson, both fits and identities',()=>{
  const r=api.compareRegressionModels(api.quadraticDefaultDataset),l=r.linear,q=r.quadratic;
  assert.equal(l.status,'Valid');assert.equal(l.alpha,2);assert.equal(l.beta,0);assert.deepEqual(plain(l.predictions),[2,2,2,2,2]);
  assert.deepEqual(plain(l.residuals),[2,-1,-2,-1,2]);assert.equal(l.SSE,14);assert.equal(l.SST,14);assert.equal(l.SSR,0);assert.equal(l.rSquared,0);
  assert.equal(r.pearson.r,0);assert.equal(r.pearson.rSquared,0);assert.equal(q.SSE,0);assert.equal(q.SST,14);assert.equal(q.SSR,14);assert.equal(q.rSquared,1);
  assert.equal(r.fittedPearson.rSquared,1);assert.equal(r.deltaRSquared,1);assert.equal(r.identities.equality.improved,true);
  for(const check of Object.values(r.identities))assert.equal(check.status,'Verified');
  assert.deepEqual(plain(r.linearCurve),[{x:-2,y:2},{x:2,y:2}]);
});
test('HW9 comparison B: positive and negative perfect lines have coincident curves and equal R²',()=>{
  for(const [name,alpha,beta,rho]of [['linearPositive',1,2,1],['linearNegative',5,-3,-1]]){
    const data=api.quadraticExamples[name].dataset,r=api.compareRegressionModels(data);
    near(r.linear.alpha,alpha);near(r.linear.beta,beta);near(r.pearson.r,rho);near(r.pearson.rSquared,1);
    near(r.linear.rSquared,1);near(r.quadratic.rSquared,1);near(r.quadratic.c,0);near(r.deltaRSquared,0);
    assert.ok(r.linear.SSE<1e-24&&r.quadratic.SSE<1e-24);assert.equal(r.identities.equality.equivalent,true);
    r.linearCurve.forEach(p=>near(p.y,api.predictQuadratic(r.quadratic,p.x)));
    for(const check of Object.values(r.identities))assert.equal(check.status,'Verified');
  }
});
test('HW9 comparison C: imperfect data have independently calculated linear fractions and a resolved gain',()=>{
  const r=api.compareRegressionModels(api.quadraticExamples.noisy.dataset),l=r.linear,q=r.quadratic;
  near(l.alpha,11/5);near(l.beta,-1/5);near(l.SSE,72/5);near(l.SST,74/5);near(l.SSR,2/5);near(l.rSquared,1/37);
  near(r.pearson.r,-1/Math.sqrt(37));near(r.pearson.rSquared,1/37);
  near(q.a,17/35);near(q.b,-1/5);near(q.c,6/7);near(q.SSE,144/35);near(q.SSR,374/35);near(q.rSquared,187/259);
  near(r.deltaRSquared,180/259);near(r.fittedPearson.rSquared,187/259);
  for(const check of Object.values(r.identities))assert.equal(check.status,'Verified');
});
test('HW9 comparison D: constant Y has valid fits but Undefined Pearson and centered R²',()=>{
  const r=api.compareRegressionModels(api.quadraticExamples.constantResponse.dataset);
  for(const m of [r.linear,r.quadratic]){assert.equal(m.status,'Valid');assert.equal(m.SSE,0);assert.equal(m.SST,0);assert.equal(m.SSR,0);assert.equal(m.rSquared,null);assert.equal(m.rSquaredStatus,'Undefined');}
  assert.equal(r.pearson.status,'Undefined');assert.equal(r.fittedPearson.status,'Undefined');assert.equal(r.deltaRSquared,null);
  for(const check of Object.values(r.identities))assert.equal(check.status,'Undefined');
});
test('HW9 comparison E: deterministic residuals orthogonal to 1, X, X² give constant predictions and Undefined fitted correlation',()=>{
  const data=api.quadraticExamples.constantFit.dataset;
  for(const power of [0,1,2])assert.equal(data.reduce((s,p)=>s+p.x**power*p.y,0),0);
  assert.equal(data.reduce((s,p)=>s+p.y*p.y,0),10);
  const r=api.compareRegressionModels(data);
  assert.equal(r.pearson.r,0);assert.equal(r.linear.rSquared,0);near(r.quadratic.rSquared,0);near(r.quadratic.c,0);
  r.quadratic.predictions.forEach(v=>near(v,0));assert.equal(r.deltaRSquared,0);
  assert.equal(r.fittedPearson.status,'Undefined');assert.equal(r.fittedPearson.rSquared,null);assert.equal(r.identities.fitted.status,'Undefined');
  assert.equal(r.identities.linear.status,'Verified');assert.equal(r.identities.nested.status,'Verified');assert.equal(r.identities.equality.equivalent,true);
  // The precision decision does not overwrite the actual QR coefficients or predictions.
  assert.deepEqual(plain(r.quadratic),plain(api.computeQuadraticRegression(data)));
});
test('HW9 centered linear OLS: manual predictions, residual orthogonality and sum-of-squares decomposition',()=>{
  const data=[{x:1,y:2},{x:2,y:4},{x:3,y:5}],m=api.computeLinearRegression(data);
  near(m.alpha,2/3);near(m.beta,3/2);near(m.SSE,1/6);near(m.SST,14/3);near(m.SSR,9/2);near(m.rSquared,27/28);
  [13/6,11/3,31/6].forEach((v,i)=>near(m.predictions[i],v));[-1/6,1/3,-1/6].forEach((v,i)=>near(m.residuals[i],v));
  near(m.residuals.reduce((s,v)=>s+v,0),0);near(data.reduce((s,p,i)=>s+(p.x-m.meanX)*m.residuals[i],0),0);
  near(m.SST,m.SSE+m.SSR);near(api.predictLinear(m,m.meanX),m.meanY);
});
test('HW9 Pearson: sign, symmetry, translations and rescalings use independently centered reference',()=>{
  const data=api.quadraticExamples.noisy.dataset,r=api.computePearsonCorrelation(data);
  near(r.r,-1/Math.sqrt(37));near(api.computePearsonCorrelation(data.map(p=>({x:p.y,y:p.x}))).r,r.r);
  near(api.computePearsonCorrelation(data.map(p=>({x:1000+3*p.x,y:-500+2*p.y}))).r,r.r);
  near(api.computePearsonCorrelation(data.map(p=>({x:-p.x,y:p.y}))).r,-r.r);
  assert.equal(r.direction,'Negative');assert.equal(api.computePearsonCorrelation(api.quadraticDefaultDataset).direction,'No linear correlation');
});
test('HW9 linear/Pearson degeneracy: constant X, constant Y and both constant remain distinct',()=>{
  for(const data of [[{x:1,y:1},{x:1,y:2},{x:1,y:3}],[{x:1,y:5},{x:1,y:5},{x:1,y:5}]]){
    assert.equal(api.computeLinearRegression(data).status,'Undefined');assert.equal(api.computePearsonCorrelation(data).status,'Undefined');
    const r=api.compareRegressionModels(data);assert.equal(r.quadratic.status,'Undefined');assert.equal(r.identities.nested.status,'Undefined');
  }
  assert.equal(api.computeLinearRegression(api.quadraticExamples.constantResponse.dataset).status,'Valid');
});
test('HW9 two observations/two distinct X: linear reference works while quadratic rank remains Undefined',()=>{
  const data=[{x:1,y:3},{x:2,y:5}],r=api.compareRegressionModels(data);
  assert.equal(r.linear.alpha,1);assert.equal(r.linear.beta,2);near(r.pearson.r,1);assert.equal(r.linear.rSquared,1);
  assert.equal(r.quadratic.status,'Undefined');assert.equal(r.identities.linear.status,'Verified');assert.equal(r.identities.nested.status,'Undefined');
  assert.equal(api.compareRegressionModels([...data,{x:1,y:4}]).quadratic.status,'Undefined');
});
test('HW9 Pearson extreme scales: normalized products avoid overflow and underflow of raw centered sums',()=>{
  for(const scale of [1e-150,1e-300,1e15]){
    const data=[-1,0,1].map(x=>({x:x*scale,y:2*x*scale})),p=api.computePearsonCorrelation(data);
    assert.equal(p.status,'Valid');near(p.r,1);near(p.rSquared,1);
  }
  const p=api.computePearsonCorrelation([-1,0,1].map(x=>({x:x*1e-300,y:-x*1e15})));assert.equal(p.status,'Valid');near(p.r,-1);
});
test('HW9 linear numeric scales: moderate offsets, tiny X and unchanged normalized predictions',()=>{
  const shifted=api.computeLinearRegression(pairs(x=>2*x+1).map(p=>({x:p.x+1000,y:p.y})));
  assert.equal(shifted.status,'Valid');near(shifted.alpha,-1999);near(shifted.beta,2);assert.equal(shifted.SSE,0);
  const tiny=api.computeLinearRegression(xs.map(x=>({x:x*1e-150,y:2*x+1})));assert.equal(tiny.status,'Valid');near(tiny.beta/1e150,2);assert.equal(tiny.SSE,0);
  tiny.predictions.forEach((v,i)=>near(v,2*xs[i]+1));
});
test('HW9 unavailable numerics: invalid input, coefficient overflow, metric underflow and extreme cancellation are explicit',()=>{
  for(const data of [null,[{x:0,y:0},{x:NaN,y:1}], [{x:0,y:0},{x:1,y:Infinity}],Array.from({length:5001},(_,x)=>({x,y:x}))]){
    assert.equal(api.computeLinearRegression(data).status,'Unavailable');assert.equal(api.computePearsonCorrelation(data).status,'Unavailable');
    assert.equal(api.compareRegressionModels(data).identities.nested.status,'Unavailable');
  }
  for(const data of [[{x:0,y:0},{x:1e-300,y:1e15}],xs.map(x=>({x,y:x*1e-200})),xs.map(x=>({x:x+1e12,y:2*x+1}))]){
    const m=api.computeLinearRegression(data);assert.equal(m.status,'Unavailable');assert.equal(m.alpha,null);assert.ok(m.reason);
  }
  const unrepresentableNormalization=[{x:0,y:0},{x:1e-300,y:1},{x:1e15,y:2}];
  assert.equal(api.computeLinearRegression(unrepresentableNormalization).status,'Unavailable');
  assert.equal(api.computePearsonCorrelation(unrepresentableNormalization).status,'Unavailable');
  assert.equal(api.computeLinearRegression([]).status,'Undefined');assert.equal(api.computePearsonCorrelation([]).status,'Undefined');
});
test('HW9 verification compares actual values: artificial R², SSE and SST inconsistencies never pass',()=>{
  const data=api.quadraticDefaultDataset,q=api.computeQuadraticRegression(data);
  const wrongR2=api.compareRegressionModels(data,{...q,rSquared:.5});assert.equal(wrongR2.identities.fitted.status,'Unavailable');
  const wrongSSE=api.compareRegressionModels(data,{...q,SSE:30,rSquared:-1});assert.equal(wrongSSE.identities.nested.status,'Unavailable');assert.equal(wrongSSE.identities.equality.status,'Unavailable');
  const wrongSST=api.compareRegressionModels(data,{...q,SST:28});assert.equal(wrongSST.identities.nested.status,'Unavailable');
  const within=api.compareRegressionModels(data,{...q,rSquared:1+Number.EPSILON});assert.equal(within.identities.fitted.status,'Verified');
});
test('HW9 near-identical models: a resolved curvature with unresolvable ΔR² is not called equivalent',()=>{
  const r=api.compareRegressionModels(pairs(x=>2*x+1+1e-8*x*x));
  assert.ok(Math.abs(r.deltaRSquared)<=r.tolerance);assert.ok(Math.abs(r.quadratic.normalization.gamma)>r.tolerance);
  assert.equal(r.identities.equality.status,'Unavailable');assert.equal(r.identities.equality.equivalent,false);
});
test('HW9 identity tolerances: epsilon/row/condition scaling is bounded and nonzero',()=>{
  const r=api.compareRegressionModels(api.quadraticDefaultDataset);
  assert.ok(r.tolerance>Number.EPSILON&&r.tolerance<=Math.sqrt(Number.EPSILON));
  for(const name of ['linear','fitted']){const c=r.identities[name];assert.ok(c.error<=c.bound);near(c.bound,r.tolerance*(1+Math.max(Math.abs(c.left),Math.abs(c.right))));}
});
test('HW9 maximum comparison: all 5000 data participate and state remains immutable',()=>{
  const data=Array.from({length:5000},(_,i)=>({x:xs[i%5],y:xs[i%5]**2})),copy=JSON.stringify(data),r=api.compareRegressionModels(data);
  assert.equal(r.linear.n,5000);assert.equal(r.linear.predictions.length,5000);assert.equal(r.linear.residuals.length,5000);near(r.linear.SSE,14000);
  near(r.quadratic.SST,14000);near(r.deltaRSquared,1);assert.equal(r.identities.nested.status,'Verified');
  assert.equal(JSON.stringify(data),copy);assert.ok(Object.isFrozen(r)&&Object.isFrozen(r.linear)&&Object.isFrozen(r.identities));
});
test('HW9 active comparison is atomic and reuses the already computed quadratic result',()=>{
  const p=api.resetSimulation(),w=api.resetInterarrivalExperiment(),a=api.resetArrivalExperiment(),initial=api.resetQuadraticDataset();
  assert.equal(initial.comparison.quadratic,initial.model);assert.equal(initial.comparison.deltaRSquared,1);
  assert.throws(()=>api.applyQuadraticDataset('0,0\n1,1'));assert.equal(api.lastQuadraticResult,initial);
  const changed=api.loadQuadraticExample('constantFit');assert.equal(changed.comparison.fittedPearson.status,'Undefined');assert.equal(changed.comparison.quadratic,changed.model);
  assert.equal(api.lastResult,p);assert.equal(api.lastInterarrivalResult,w);assert.equal(api.lastArrivalResult,a);
  api.resetArrivalExperiment();api.resetInterarrivalExperiment();api.resetSimulation();assert.equal(api.lastQuadraticResult,changed);
  const before=api.lastQuadraticResult;api.computeLinearRegression(api.quadraticDefaultDataset);api.computePearsonCorrelation(api.quadraticDefaultDataset);assert.equal(api.lastQuadraticResult,before);
  assert.equal(api.resetQuadraticDataset().comparison.deltaRSquared,1);
});
