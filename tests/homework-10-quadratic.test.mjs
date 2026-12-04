import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
const api=vm.runInNewContext(readFileSync(new URL('../homework-10/script.js',import.meta.url),'utf8')+'\nPoissonQuadratic',{setTimeout});
const plain=x=>JSON.parse(JSON.stringify(x));
const near=(a,b,tol=2e-12)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=tol*Math.max(1,Math.abs(b)),`${a} != ${b}`);
const xs=[-2,-1,0,1,2],pairs=fn=>xs.map(x=>({x,y:fn(x)}));

test('HW9 quadratic parser: optional exact first header, signed/scientific decimals, whitespace and blank rows',()=>{
  const expected=[{x:-2,y:4},{x:0,y:0},{x:2,y:4}];
  assert.deepEqual(plain(api.parseQuadraticDataset(' \nx , y\r\n -2,4 \n\n0,0\n2,4')),expected);
  assert.deepEqual(plain(api.parseQuadraticDataset('-2e0,4.0\n+0,.0\n2.,4e0')),expected);
  assert.equal(api.parseQuadraticDataset('-1.5,2\n0,.5\n2.5,-1').length,3);
});
test('HW9 quadratic validation: malformed/nonfinite/lossy input, duplicate headers, rank and input bounds',()=>{
  for(const raw of ['', 'x,y\n1,2\n2,3','X,Y\n0,0\n1,1\n2,4','x,y\nx,y\n0,0\n1,1\n2,4',
    '0,0\n1,1,1\n2,4','0,0\n1,NaN\n2,4','0,0\n1,Infinity\n2,4','0,0\n0,1\n1,2',
    '0,0\n1e309,1\n2,4','0,0\n1e-999,1\n2,4','0,0\n1.0000000000000001,1\n2,4',
    '0,0\n9007199254740993,1\n2,4','"0",0\n1,1\n2,4','<img src=x>,0\n1,1\n2,4'])assert.throws(()=>api.parseQuadraticDataset(raw));
  assert.throws(()=>api.parseQuadraticDataset(' '.repeat(1000001)));
  assert.throws(()=>api.validateQuadraticDataset(Array.from({length:5001},(_,x)=>({x,y:x}))));
  for(const input of [[{x:0,y:0},{x:1,y:1},{x:Infinity,y:4}], [{x:0,y:0},{x:1,y:1},{x:2,y:Number.MIN_VALUE}]])assert.throws(()=>api.validateQuadraticDataset(input));
});
test('HW9 quadratic A: default exact parabola is solved, not predefined',()=>{
  const m=api.computeQuadraticRegression(api.quadraticDefaultDataset);assert.equal(m.status,'Valid');assert.equal(m.a,0);assert.equal(m.b,0);assert.equal(m.c,1);
  assert.equal(m.SSE,0);assert.equal(m.SST,14);assert.equal(m.SSR,14);assert.equal(m.rSquared,1);assert.equal(m.n,5);
  assert.deepEqual(plain(m.predictions),[4,1,0,1,4]);assert.deepEqual(plain(m.residuals),[0,0,0,0,0]);
  assert.equal(m.diagnostics.rank,3);assert.match(m.diagnostics.method,/Householder QR/);
});
test('HW9 quadratic B: general coefficients from independent exact data',()=>{
  const m=api.computeQuadraticRegression(pairs(x=>3-2*x+.5*x*x));assert.equal(m.status,'Valid');near(m.a,3);near(m.b,-2);near(m.c,.5);
  assert.ok(m.SSE<1e-25);near(m.SST,43.5);near(m.SSR,43.5);near(m.rSquared,1);
  m.predictions.forEach((v,i)=>near(v,3-2*xs[i]+.5*xs[i]**2));
});
test('HW9 quadratic C and D: linear and constant responses remain quadratic OLS cases',()=>{
  const linear=api.computeQuadraticRegression(pairs(x=>2*x+1));assert.equal(linear.status,'Valid');near(linear.a,1);near(linear.b,2);near(linear.c,0);assert.ok(linear.SSE<1e-25);
  const constant=api.computeQuadraticRegression(pairs(()=>5));assert.equal(constant.status,'Valid');assert.equal(constant.a,5);assert.equal(constant.b,0);assert.equal(constant.c,0);
  assert.equal(constant.SSE,0);assert.equal(constant.SST,0);assert.equal(constant.SSR,0);assert.equal(constant.rSquared,null);assert.equal(constant.rSquaredStatus,'Undefined');
});
test('HW9 quadratic E: insufficient observations and distinct values are Undefined without invented coefficients',()=>{
  for(const data of [[],[{x:1,y:2}],[{x:0,y:0},{x:1,y:1}],Array.from({length:5},(_,i)=>({x:1,y:i})),[{x:0,y:0},{x:0,y:1},{x:1,y:2}]]){
    const m=api.computeQuadraticRegression(data);assert.equal(m.status,'Undefined');assert.equal(m.a,null);assert.equal(m.b,null);assert.equal(m.c,null);
    assert.deepEqual(plain(m.predictions),[]);assert.deepEqual(plain(m.residuals),[]);
  }
});
test('HW9 noisy quadratic: manual rational coefficients, predictions, residuals and all metrics',()=>{
  const r=api.loadQuadraticExample('noisy'),m=r.model;near(m.a,17/35);near(m.b,-1/5);near(m.c,6/7);
  near(m.SSE,144/35);near(m.SST,74/5);near(m.SSR,374/35);near(m.rSquared,187/259);
  const expected=[151,54,17,40,123],residuals=[24,-54,18,30,-18];
  expected.forEach((v,i)=>{near(m.predictions[i],v/35);near(m.residuals[i],residuals[i]/35);});
  assert.ok(m.residuals.some(r=>r!==0));
});
test('HW9 quadratic OLS checks: residual orthogonality and SST decomposition use all observations',()=>{
  const {dataset,model:m}=api.loadQuadraticExample('noisy');
  const sum=a=>a.reduce((s,v)=>s+v,0);near(sum(m.residuals),0);
  near(sum(dataset.map((p,i)=>p.x*m.residuals[i])),0);near(sum(dataset.map((p,i)=>p.x*p.x*m.residuals[i])),0);
  near(m.SST,m.SSR+m.SSE);near(m.SSE,sum(m.residuals.map(r=>r*r)));near(m.SSR,sum(m.predictions.map(y=>(y-m.meanY)**2)));
  assert.ok(m.diagnostics.orthogonalityError<=m.diagnostics.checkTolerance);
});
test('HW9 quadratic normalization: independently expanded coefficients after translating and scaling X',()=>{
  const data=xs.map(x=>({x:1000+10*x,y:3-2*x+.5*x*x})),m=api.computeQuadraticRegression(data);
  assert.equal(m.status,'Valid');near(m.a,5203);near(m.b,-10.2);near(m.c,.005);
  assert.equal(m.normalization.center,1000);assert.equal(m.normalization.scale,20);data.forEach((p,i)=>near(m.predictions[i],p.y));
  const local=api.computeQuadraticRegression(xs.map(x=>({x:1000+x,y:x*x})));assert.equal(local.status,'Valid');near(local.a,1e6);near(local.b,-2000);near(local.c,1);assert.equal(local.SSE,0);
});
test('HW9 QR column pivoting: unbalanced predictor distribution recovers coefficients after permutation',()=>{
  const data=[...Array.from({length:1000},(_,i)=>-1+.3*i/999),1].map(x=>({x,y:3-2*x+.5*x*x}));
  const m=api.computeQuadraticRegression(data);assert.equal(m.status,'Valid');near(m.a,3);near(m.b,-2);near(m.c,.5);
  assert.notDeepEqual(plain(m.diagnostics.permutation),[0,1,2]);assert.equal(m.diagnostics.rank,3);
});
test('HW9 quadratic exact-rank cases: three points and repeated rows with three unique X values',()=>{
  for(const x of [[0,1,2],[0,0,1,1,2]]){
    const data=x.map(x=>({x,y:1+2*x+3*x*x})),m=api.computeQuadraticRegression(data);assert.equal(m.status,'Valid');near(m.a,1);near(m.b,2);near(m.c,3);
    assert.ok(m.SSE<1e-24);assert.equal(m.n,x.length);
  }
});
test('HW9 quadratic range: tiny X is normalized; coefficient overflow and metric underflow are explicit',()=>{
  const tiny=api.computeQuadraticRegression(xs.map(x=>({x:x*1e-150,y:x*x})));assert.equal(tiny.status,'Valid');near(tiny.c,1e300);assert.equal(tiny.SSE,0);
  for(const data of [xs.map(x=>({x:x*1e-200,y:x*x})),xs.map(x=>({x,y:x*x*1e-200})),[{x:0,y:0},{x:1,y:1},{x:2,y:Infinity}]]){
    const m=api.computeQuadraticRegression(data);assert.equal(m.status,'Unavailable');assert.equal(m.a,null);assert.ok(m.reason.length>0);
  }
});
test('HW9 quadratic reliability: numerical rank loss and extreme original-coordinate cancellation are Unavailable',()=>{
  for(const data of [[{x:0,y:0},{x:1e-16,y:1},{x:1,y:2}],xs.map(x=>({x:1+x*1e-12,y:x*x})),xs.map(x=>({x:1e12+x,y:x*x}))]){
    const m=api.computeQuadraticRegression(data);assert.equal(m.status,'Unavailable');assert.equal(m.a,null);assert.equal(m.rSquared,null);assert.deepEqual(plain(m.predictions),[]);
  }
  const far=api.computeQuadraticRegression(xs.map(x=>({x:1e12+x,y:x*x})));assert.match(far.reason,/reconstruction/);assert.equal(far.diagnostics.rank,3);
  const constant=api.computeQuadraticRegression(xs.map(x=>({x:1e15+x,y:5})));assert.equal(constant.status,'Valid');assert.equal(constant.a,5);
});
test('HW9 parabola grid: normalized predictions, observed bounds and no arbitrary interpolation',()=>{
  const m=api.computeQuadraticRegression(api.quadraticDefaultDataset),points=api.buildQuadraticCurve(m);
  assert.equal(points.length,201);assert.equal(points[0].x,-2);assert.equal(points.at(-1).x,2);
  points.forEach((p,i)=>{near(p.y,p.x*p.x);assert.equal(p.y,api.predictQuadratic(m,p.x));if(i)assert.ok(p.x>points[i-1].x);});
  assert.throws(()=>api.buildQuadraticCurve({status:'Undefined'}));assert.throws(()=>api.predictQuadratic(m,Infinity));
});
test('HW9 quadratic maximum dataset: 5000 observations participate in QR, metrics and full predictions',()=>{
  const data=Array.from({length:5000},(_,i)=>({x:xs[i%5],y:xs[i%5]**2})),m=api.computeQuadraticRegression(data);
  assert.equal(m.status,'Valid');assert.equal(m.n,5000);assert.equal(m.predictions.length,5000);assert.equal(m.residuals.length,5000);
  assert.equal(m.c,1);assert.equal(m.SSE,0);near(m.SST,14000);near(m.SSR,14000);
});
test('HW9 quadratic atomic state: invalid parsing/rank/precision preserves previous data and Poisson states',()=>{
  const p=api.resetSimulation(),w=api.resetInterarrivalExperiment(),a=api.resetArrivalExperiment(),initial=api.resetQuadraticDataset();
  for(const raw of ['0,0\n1,1','0,0\n0,1\n1,2','0,0\nNaN,1\n2,4',xs.map(x=>`${1e12+x},${x*x}`).join('\n')]){
    assert.throws(()=>api.applyQuadraticDataset(raw));assert.equal(api.lastQuadraticResult,initial);
  }
  const noisy=api.loadQuadraticExample('noisy');assert.equal(api.lastQuadraticResult,noisy);assert.equal(api.lastResult,p);assert.equal(api.lastInterarrivalResult,w);assert.equal(api.lastArrivalResult,a);
  api.resetSimulation();api.resetInterarrivalExperiment();api.resetArrivalExperiment();assert.equal(api.lastQuadraticResult,noisy);
  assert.deepEqual(plain(api.resetQuadraticDataset()),plain(initial));assert.ok(Object.isFrozen(noisy)&&Object.isFrozen(noisy.dataset)&&Object.isFrozen(noisy.model));
});
