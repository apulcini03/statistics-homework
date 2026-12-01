import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../homework-09/script.js', import.meta.url), 'utf8');
const fresh = () => vm.runInNewContext(source + '\nCorrelationRegression');
const plain = value => JSON.parse(JSON.stringify(value));
const close = (actual, expected, tolerance = 3e-14) => {
  assert.ok(Number.isFinite(actual), `Expected a finite value, received ${actual}`);
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(Math.abs(expected), 1e-300), `${actual} != ${expected}`);
};
const fit = (api, points) => api.computeRegressionXOnY(points, api.describeDataset(points));
const predictedNumerators = [49, 89, 169, 129, 209, 289, 249, 329];
const residualNumerators = [-7, -5, -43, 39, 1, -37, 45, 7];

test('HW8 OLS XY: original c,d and all X metrics match independent rational references', () => {
  const api = fresh(), m = api.regressionXOnY;
  assert.equal(m.status, 'defined'); assert.equal(m.n, 8);
  close(m.c, -31 / 42); close(m.d, 20 / 21);
  close(m.SSE, 82 / 21); assert.equal(m.SST, 42); close(m.SSR, 800 / 21); close(m.rSquared, 400 / 441);
  assert.equal(m.rSquaredStatus, 'defined');
  for (let i=0;i<8;i++) {
    close(m.predictions[i], predictedNumerators[i] / 42);
    close(m.residuals[i], residualNumerators[i] / 42);
    close(m.predictions[i], m.c + m.d * api.dataset[i].y);
    assert.ok(Math.abs(m.residuals[i] - (api.dataset[i].x - m.predictions[i])) < 2e-15);
  }
  assert.notEqual(m.residuals[2], api.regressionYOnX.residuals[2], 'Horizontal and vertical residuals are different');
  assert.equal('a' in m, false); assert.equal('b' in m, false);
});

test('HW8 OLS XY: normal equations, centroid, variance decomposition and Pearson agreement', () => {
  const api = fresh(), m = api.regressionXOnY;
  assert.ok(Math.abs(m.residuals.reduce((sum,r)=>sum+r,0)) < 5e-15);
  assert.ok(Math.abs(m.residuals.reduce((sum,r,i)=>sum+(api.dataset[i].y-5.5)*r,0)) < 1e-14);
  close(m.c + m.d * 5.5, 4.5); close(m.SSE + m.SSR, 42);
  close(m.SSE, m.residuals.reduce((sum,r)=>sum+r*r,0)); close(m.rSquared, (20 / 21) ** 2);
  close(m.rSquared, api.pearson.r ** 2);
  assert.equal(m.checks.normalEquations, 'pass'); assert.equal(m.checks.decomposition, 'pass'); assert.equal(m.checks.pearson, 'pass');
});

test('HW8 OLS XY: plotting endpoints obey Y = (21/20)X + 31/40, without refitting Y', () => {
  const api = fresh(), m = api.regressionXOnY;
  assert.deepEqual(plain(m.linePoints.map(p=>p.y)), [2,9]);
  close(m.linePoints[0].x, 7 / 6); close(m.linePoints[1].x, 47 / 6);
  for (const p of m.linePoints) close(p.y, (21 / 20) * p.x + 31 / 40);
  assert.ok(Math.abs(m.d - 1 / api.regressionYOnX.b) > 0.05, 'Inverse OLS is not the algebraic inverse of forward OLS');
});

test('HW8 OLS XY: asymmetric manual example uses variation in X for SST, not variation in Y', () => {
  const m = fit(fresh(), [{x:0,y:0},{x:1,y:0},{x:3,y:2}]);
  assert.equal(m.status, 'defined'); close(m.c, 0.5); close(m.d, 1.25);
  close(m.SSE, 0.5); close(m.SST, 14 / 3); close(m.SSR, 25 / 6); close(m.rSquared, 25 / 28);
  for (const [i,value] of [0.5,0.5,3].entries()) close(m.predictions[i], value);
  for (const [i,value] of [-0.5,0.5,0].entries()) assert.ok(Math.abs(m.residuals[i]-value) < 1e-14);
});

for (const [id,c,d] of [['B',-0.5,0.5],['C',5/3,-1/3]]) {
  test(`HW8 OLS XY: perfect example ${id} has independent inverse coefficients and geometric coincidence`, () => {
    const api = fresh(); api.loadExample(id); const m = api.regressionXOnY, forward = api.regressionYOnX;
    close(m.c, c); close(m.d, d); assert.equal(m.SSE,0); assert.equal(m.SST,5); assert.equal(m.SSR,5); assert.equal(m.rSquared,1);
    assert.deepEqual(plain(m.predictions), plain(api.dataset.map(p=>p.x)));
    assert.deepEqual(plain(m.residuals), [0,0,0,0]);
    for (const point of m.linePoints) close(point.y, forward.a + forward.b * point.x);
    const inversePoints = plain(m.linePoints).sort((a,b)=>a.x-b.x);
    const forwardPoints = plain(forward.linePoints).sort((a,b)=>a.x-b.x);
    for (let i=0;i<2;i++) { close(inversePoints[i].x,forwardPoints[i].x); close(inversePoints[i].y,forwardPoints[i].y); }
  });
}

test('HW8 OLS XY: zero covariance yields X = meanX and horizontal residuals, not an undefined line', () => {
  const api = fresh(); api.loadExample('D'); const m = api.regressionXOnY;
  assert.equal(m.status,'defined'); assert.equal(m.c,0); assert.equal(m.d,0);
  assert.equal(m.SSE,10); assert.equal(m.SST,10); assert.equal(m.SSR,0); assert.equal(m.rSquared,0);
  assert.deepEqual(plain(m.predictions), [0,0,0,0,0]); assert.deepEqual(plain(m.residuals), [-2,-1,0,1,2]);
  assert.deepEqual(plain(m.linePoints), [{x:0,y:0},{x:0,y:4}]);
  assert.deepEqual(plain(api.regressionYOnX.linePoints), [{x:-2,y:2},{x:2,y:2}]);
});

test('HW8 OLS XY: constant X with varying Y is defined and vertical, while R²_X is undefined', () => {
  const m = fit(fresh(), [{x:7,y:-1},{x:7,y:1},{x:7,y:3}]);
  assert.equal(m.status,'defined'); assert.equal(m.c,7); assert.equal(m.d,0);
  assert.equal(m.SSE,0); assert.equal(m.SST,0); assert.equal(m.SSR,0);
  assert.equal(m.rSquared,null); assert.equal(m.rSquaredStatus,'undefined');
  assert.match(m.rSquaredReason,/X is constant/); assert.doesNotMatch(m.rSquaredReason,/Y is constant/);
  assert.deepEqual(plain(m.linePoints), [{x:7,y:-1},{x:7,y:3}]);
});

for (const points of [[{x:1,y:7},{x:3,y:7}],[{x:7,y:7},{x:7,y:7}]]) {
  test(`HW8 OLS XY: constant Y makes coefficients Undefined: ${JSON.stringify(points)}`, () => {
    const m = fit(fresh(),points);
    assert.equal(m.status,'undefined'); assert.equal(m.c,null); assert.equal(m.d,null);
    assert.equal(m.SSE,null); assert.equal(m.rSquared,null);
    assert.deepEqual(plain(m.linePoints),[]); assert.deepEqual(plain(m.predictions),[]);
    assert.match(m.reason,/Y is constant \(Syy = 0\)/);
  });
}

test('HW8 OLS XY: two distinct observations give coincidence with different directional equations', () => {
  const api = fresh(), points = [{x:-1,y:4},{x:3,y:-2}], stats = api.describeDataset(points);
  const m=api.computeRegressionXOnY(points,stats), f=api.computeRegressionYOnX(points,stats);
  close(m.c,5/3); close(m.d,-2/3); assert.equal(m.SSE,0); assert.equal(m.SST,8); assert.equal(m.rSquared,1);
  assert.deepEqual(plain(m.predictions),[-1,3]);
  for (const p of m.linePoints) close(p.y,f.a+f.b*p.x);
});

test('HW8 OLS XY: all 5,000 observations contribute to inverse predictions and metrics', () => {
  const points=Array.from({length:5000},(_,i)=>({x:2*(i+1)+1,y:i+1})), m=fit(fresh(),points);
  assert.equal(m.status,'defined'); assert.equal(m.c,1); assert.equal(m.d,2);
  assert.equal(m.n,5000); assert.equal(m.predictions.length,5000); assert.equal(m.predictions[4999],10001);
  assert.equal(m.residuals.length,5000); assert.equal(m.SSE,0); assert.equal(m.SST,41666665000); assert.equal(m.SSR,41666665000);
  assert.deepEqual(plain(m.linePoints),[{x:3,y:1},{x:10001,y:5000}]);
});

test('HW8 OLS XY: centered horizontal residuals retain rational precision at large offsets', () => {
  const api=fresh(), points=api.defaultDataset.map(p=>({x:p.x+1e15,y:p.y+1e15})), m=fit(api,points);
  assert.equal(m.status,'defined'); close(m.d,20/21); close(m.SSE,82/21);
  for (let i=0;i<8;i++) close(m.residuals[i],residualNumerators[i]/42);
  assert.ok(Math.abs(m.residuals[0]-(points[0].x-m.predictions[0]))>0.01);
  assert.ok(m.linePoints.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)));
});

test('HW8 OLS XY: tiny nonperfect data preserve the reference metrics without a direct variance product', () => {
  const api=fresh(), scale=2**-500;
  const m=fit(api,api.defaultDataset.map(p=>({x:p.x*scale,y:p.y*scale})));
  assert.equal(m.status,'defined'); close(m.c,(-31/42)*scale); close(m.d,20/21);
  close(m.SSE,(82/21)*scale*scale); close(m.rSquared,400/441);
});

for (const inverseSlope of [2**-500,2**500]) {
  test(`HW8 OLS XY: parameterized endpoints support extreme nonzero slope ${inverseSlope}`, () => {
    const small=2**-500;
    const points=[-2,-1,1,2].map(v=>inverseSlope<1?{x:v*small,y:v}:{x:v,y:v*small});
    const m=fit(fresh(),points);
    assert.equal(m.status,'defined'); assert.equal(m.c,0); close(m.d,inverseSlope);
    assert.notEqual(m.d,0); assert.equal(m.SSE,0);
    const ends=[points[0],points[3]];
    assert.deepEqual(plain(m.linePoints),ends);
  });
}

test('HW8 OLS XY: excessive mean rounding and underflowing metric terms are explicitly Unavailable', () => {
  const api=fresh();
  const offset=[0,1,3].map(y=>({x:1e15+2*y,y:1e15+y}));
  const badMean=fit(api,offset); assert.equal(badMean.status,'unavailable'); assert.match(badMean.reason,/normal equations/);
  const scale=2**-510;
  const tiny=fit(api,api.defaultDataset.map(p=>({x:p.x*scale,y:p.y*scale})));
  assert.equal(tiny.status,'unavailable'); assert.equal(tiny.SSE,null); assert.match(tiny.reason,/underflows|subnormal/);
});

test('HW8 OLS XY: invalid inputs and nonrepresentable coefficients/predictions never emit nonfinite geometry', () => {
  const api=fresh(), points=[{x:-1,y:-2},{x:1,y:2}], stats=api.describeDataset(points);
  for (const bad of [null,[],new Array(2),[{x:NaN,y:1},{x:2,y:3}],[{x:1e308,y:1},{x:2,y:3}]]) {
    assert.equal(api.computeRegressionXOnY(bad,stats).status,'unavailable');
  }
  for (const s of [null,{}, {...stats,n:3}, {...stats,Syy:-1}, {...stats,Sxy:Infinity},
    {n:2,meanX:0,meanY:0,Sxx:2,Syy:2**-1022,Sxy:10},
    {n:2,meanX:0,meanY:0,Sxx:2,Syy:2**-1022,Sxy:3},
    {n:2,meanX:0,meanY:0,Sxx:2,Syy:1e300,Sxy:1e-300}]) {
    const m=api.computeRegressionXOnY(points,s);
    assert.equal(m.status,'unavailable'); assert.equal(m.d,null); assert.deepEqual(plain(m.linePoints),[]);
    assert.ok(m.reason.length>0); assert.doesNotMatch(m.reason,/OLS Y on X/);
  }
});

test('HW8 OLS XY: reusing the forward kernel preserves direct residual SSE despite algebraic cancellation', () => {
  const api=fresh(), delta=2**-25;
  const points=[-2,-1,0,1,2].map(y=>({x:2*y+(y===0?delta:0),y}));
  const stats=api.describeDataset(points), m=api.computeRegressionXOnY(points,stats);
  assert.equal(m.status,'defined'); assert.ok(m.SSE>0); close(m.SSE,(4/5)*delta**2,1e-6);
  assert.ok(Math.abs(stats.Sxx-stats.Sxy**2/stats.Syy-m.SSE)>m.SSE/2);
});

test('HW8 OLS XY: pure computation, example changes, invalid apply and reset preserve one coherent dataset state', () => {
  const api=fresh(), input=plain(api.dataset), stats=plain(api.statistics), before=JSON.stringify({input,stats});
  const forward=api.regressionYOnX, m=api.computeRegressionXOnY(input,stats);
  assert.equal(JSON.stringify({input,stats}),before); assert.equal(api.regressionYOnX,forward);
  assert.ok(Object.isFrozen(m)); assert.ok(Object.isFrozen(m.predictions)); assert.ok(Object.isFrozen(m.linePoints[0]));
  assert.throws(()=>{m.predictions[0]=100;});
  for (const id of ['B','C','D','A']) {
    api.loadExample(id);
    assert.deepEqual(plain(api.regressionXOnY),plain(api.computeRegressionXOnY(api.dataset,api.statistics)));
  }
  const inverse=api.regressionXOnY, dataset=api.dataset;
  assert.throws(()=>api.applyDataset('NaN,2\n3,4')); assert.equal(api.regressionXOnY,inverse); assert.equal(api.dataset,dataset);
  api.applyDataset('7,1\n7,3'); assert.equal(api.regressionYOnX.status,'undefined'); assert.equal(api.regressionXOnY.status,'defined');
  api.resetDataset(); close(api.regressionXOnY.c,-31/42); assert.equal(api.activeExample,'A');
  assert.ok(!Object.keys(api).some(name=>/identity/i.test(name)));
});
