import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../homework-09/script.js',import.meta.url),'utf8');
const html = readFileSync(new URL('../homework-09/index.html',import.meta.url),'utf8');
const fresh = () => vm.runInNewContext(source+'\nCorrelationRegression');
const plain = value => JSON.parse(JSON.stringify(value));
const close = (actual,expected,tolerance=3e-14) => {
  assert.ok(Number.isFinite(actual),`Expected a finite value, received ${actual}`);
  assert.ok(Math.abs(actual-expected)<=tolerance*Math.max(Math.abs(expected),Number.MIN_VALUE),`${actual} != ${expected}`);
};
const fixture = (r,bYX,bXY,Sxy=Math.sign(r)||0) => [
  {n:4,Sxx:1,Syy:1,Sxy}, {status:'defined',r},
  {status:'defined',n:4,b:bYX}, {status:'defined',n:4,d:bXY}
];
const verify = (api,args) => api.verifyCorrelationRegressionIdentity(...args);
const assertFiniteTree = value => {
  if(typeof value==='number') assert.ok(Number.isFinite(value),`Nonfinite value: ${value}`);
  else if(value&&typeof value==='object') for(const v of Object.values(value)) assertFiniteTree(v);
};

test('HW8 identity proof: complete algebra, sign cases, positive variances and centroid geometry',()=>{
  const section=html.split('aria-labelledby="identity">')[1].split('</section>')[0];
  const text=section.replace(/<[^>]+>/g,'').replaceAll('&gt;','>').replaceAll('&lt;','<').replaceAll('&amp;','&').replace(/\s+/g,' ');
  for(const formula of ['Sxx > 0 and Syy > 0','b_YX = Sxy / Sxx; b_XY = Sxy / Syy',
    'r = Sxy / √(Sxx × Syy)','b_YX × b_XY = (Sxy / Sxx) × (Sxy / Syy) = Sxy² / (Sxx × Syy) = r²',
    '√(b_YX × b_XY) = |r|','r = sign(Sxy) × √(b_YX × b_XY)','sign(0) = 0']) assert.ok(text.includes(formula),formula);
  for(const phrase of ['both slopes are positive','both slopes are negative','both slopes and r are zero',
    'cannot return a negative r on its own','does not obtain one regression by algebraically inverting the other',
    'exact identity in real arithmetic','floating-point consistency check','common rescaling',
    'centroid (x̄, ȳ)','|r| = 1','0 < |r| < 1','horizontal line Y = ȳ','vertical line X = x̄']) assert.ok(text.includes(phrase),phrase);
  assert.doesNotMatch(section,/not yet implemented|<canvas|<input/);
  const future=html.split('aria-labelledby="independence">')[1];
  assert.match(future,/id="independence-proof"/);
  assert.doesNotMatch(future,/not yet implemented/i);
});

test('HW8 identity: original 20/21 slopes independently give 400/441 and retain actual floating errors',()=>{
  const api=fresh(),v=api.identity;
  assert.equal(v.status,'Verified');close(v.r,20/21);close(v.bYX,20/21);close(v.bXY,20/21);
  close(v.rSquared,400/441);close(v.slopeProduct,400/441);close(v.sqrtProduct,20/21);close(v.reconstructedR,20/21);
  assert.equal(v.covarianceSign,1);assert.equal(v.slopeProduct,api.regressionYOnX.b*api.regressionXOnY.d);
  assert.equal(v.rSquared,api.pearson.r*api.pearson.r);
  assert.equal(v.absoluteError,Math.abs(v.rSquared-v.slopeProduct));
  assert.equal(v.reconstructionError,Math.abs(v.r-v.reconstructedR));
  assert.ok(v.absoluteError>0,'The product is not copied from r squared');
  assert.ok(v.productComparison.passed&&v.reconstructionComparison.passed);assertFiniteTree(v);
});

for(const [id,bYX,bXY,r] of [['B',2,.5,1],['C',-3,-1/3,-1]]){
  test(`HW8 identity: perfect example ${id} reconstructs the covariance sign rather than the positive root`,()=>{
    const api=fresh();api.loadExample(id);const v=api.identity;
    assert.equal(v.status,'Verified');close(v.bYX,bYX);close(v.bXY,bXY);close(v.r,r);
    assert.equal(v.slopeProduct,1);assert.equal(v.sqrtProduct,1);assert.equal(v.reconstructedR,r);
    assert.equal(v.covarianceSign,Math.sign(r));
    if(r<0) assert.notEqual(v.sqrtProduct,v.r);
  });
}

test('HW8 identity: nonlinear zero correlation with positive variances is Verified, not Undefined',()=>{
  const api=fresh();api.loadExample('D');const v=api.identity;
  assert.equal(api.statistics.Sxx,10);assert.equal(api.statistics.Syy,14);assert.equal(api.statistics.Sxy,0);
  assert.equal(v.status,'Verified');
  for(const key of ['r','rSquared','bYX','bXY','slopeProduct','sqrtProduct','reconstructedR','absoluteError','reconstructionError','covarianceSign']) assert.equal(v[key],0,key);
  assertFiniteTree(v);
});

for(const input of ['7,1\n7,3','1,7\n3,7','7,7\n7,7']){
  test(`HW8 identity: constant variable(s) produce Undefined and do not manufacture a zero product: ${JSON.stringify(input)}`,()=>{
    const api=fresh();api.applyDataset(input);const v=api.identity;
    assert.equal(v.status,'Undefined');assert.equal(v.slopeProduct,null);assert.equal(v.reconstructedR,null);
    assert.match(v.reason,/requires Sxx > 0 and Syy > 0/);assertFiniteTree(v);
  });
}

test('HW8 identity: two observations are nondegenerate and both lines pass through their centroid',()=>{
  const api=fresh();api.applyDataset('-1,4\n3,-2');const v=api.identity;
  assert.equal(v.status,'Verified');close(v.r,-1);close(v.bYX,-1.5);close(v.bXY,-2/3);close(v.slopeProduct,1);
  close(api.regressionYOnX.a+api.regressionYOnX.b,1);
  close(api.regressionXOnY.c+api.regressionXOnY.d,1);
});

test('HW8 identity: uses only supplied results, with no dataset access or recalculation of Pearson/slopes',()=>{
  const api=fresh();
  const stats={n:4,Sxx:1,Syy:1,Sxy:1,
    get meanX(){throw Error('Do not recompute');},get dataset(){throw Error('No observations');}};
  const p={status:'defined',r:.5,get absolute(){throw Error('Use r');}};
  const f={status:'defined',n:4,b:2,get a(){throw Error('No refit');}};
  const i={status:'defined',n:4,d:.125,get c(){throw Error('No refit');}};
  const v=api.verifyCorrelationRegressionIdentity(stats,p,f,i);
  assert.equal(v.status,'Verified');assert.equal(v.slopeProduct,.25);assert.equal(v.sqrtProduct,.5);
});

for(const sign of [-1,1]){
  test(`HW8 identity: very different normal slope magnitudes with sign ${sign} have representable product`,()=>{
    const api=fresh();
    for(const [b,d] of [[1e300,1e-300],[2**1000,2**-1000],[1e200,1e-200]]){
      const args=fixture(sign,sign*b,sign*d,sign);
      args[0].Sxx=1/b;args[0].Syy=1/d;
      const v=verify(api,args);
      assert.equal(v.status,'Verified');close(v.slopeProduct,1);close(v.sqrtProduct,1);close(v.reconstructedR,sign);assertFiniteTree(v);
    }
  });
}

test('HW8 identity: real dataset with extreme reciprocal slopes reuses the already computed OLS results',()=>{
  const api=fresh(),scale=2**-500;
  const input=[-2,-1,1,2].map(x=>`${x*scale},${x}`).join('\n');
  api.applyDataset(input);const v=api.identity;
  assert.equal(v.status,'Verified');close(v.bYX,2**500);close(v.bXY,scale);assert.equal(v.slopeProduct,1);
});

test('HW8 identity: scaled arithmetic preserves nonzero products when ordinary squares underflow',()=>{
  const api=fresh();
  // Direct scalar-result fixtures isolate the verifier beyond the current OLS metric range.
  for(const r of [1e-160,1e-200,2**-1022]){
    const args=fixture(r,r,r,r),v=verify(api,args);
    assert.equal(v.status,'Verified');assert.equal(v.rSquared,null);assert.equal(v.slopeProduct,null);
    assert.ok(v.productScaled.mantissa>0);assert.ok(v.productScaled.exponent < -1022);
    close(v.sqrtProduct,r);close(v.reconstructedR,r);assert.equal(v.absoluteError,0);
    assert.equal(v.usedScaledRepresentation,true);assertFiniteTree(v);
  }
});

test('HW8 identity: huge invalid slope product is reported in scaled form and never falsely verified',()=>{
  for(const slope of [1e300,Number.MAX_VALUE]){
    const v=verify(fresh(),fixture(1,slope,slope,1));
    assert.equal(slope*slope,Infinity);assert.equal(v.status,'Unavailable');assert.equal(v.slopeProduct,null);
    assert.ok(v.productScaled.exponent>1023);assert.ok(v.productComparison.relativeError>.9);
    assert.ok(v.errorScaled.mantissa>0);assertFiniteTree(v);
  }
});

test('HW8 identity: large relative discrepancies near zero fail despite tiny absolute errors',()=>{
  const api=fresh();
  for(const r of [1e-100,1e-200]){
    for(const factor of [1.01,2,.5]){
      const v=verify(api,fixture(r,r,r*factor,r));
      assert.equal(v.status,'Unavailable');assert.equal(v.productComparison.passed,false);
      assert.ok(v.productComparison.relativeError>.009);assertFiniteTree(v);
      if(r===1e-200){assert.equal(v.absoluteError,null);assert.ok(v.errorScaled.mantissa>0);}
    }
  }
});

test('HW8 identity: significant artificial slope or Pearson perturbations are not Verified',()=>{
  const api=fresh();
  for(const args of [fixture(.5,2,.13),fixture(.6,2,.125),fixture(.5,2,.5),fixture(.5,1,.125)]){
    const v=verify(api,args);assert.equal(v.status,'Unavailable');assert.match(v.reason,/beyond/);
    assert.equal(v.slopeProduct,args[2].b*args[3].d);
  }
});

test('HW8 identity: explicit normalized absolute/relative tolerance accepts rounding, never clamps coefficients',()=>{
  const api=fresh();
  assert.equal(api.identityTolerances.absolute,32*Number.EPSILON);assert.equal(api.identityTolerances.relative,128*Number.EPSILON);
  for(const ulps of [4,128,160]){
    const d=1+ulps*Number.EPSILON,v=verify(api,fixture(1,1,d));
    assert.equal(v.status,'Verified');assert.equal(v.bXY,d);assert.equal(v.slopeProduct,d);assert.ok(v.slopeProduct>1);
  }
  for(const ulps of [161,256,1024]) assert.equal(verify(api,fixture(1,1,1+ulps*Number.EPSILON)).status,'Unavailable');
});

test('HW8 identity: covariance determines reconstruction; wrong slope or Pearson signs cannot pass',()=>{
  const api=fresh();
  for(const args of [fixture(1,-1,-1,1),fixture(-1,1,1,-1),fixture(-1,-1,-1,1),fixture(1,1,-1,1)]){
    const v=verify(api,args);assert.equal(v.status,'Unavailable');assert.match(v.reason,/sign/);assertFiniteTree(v);
  }
  const negative=verify(api,fixture(-1,-3,-1/3,-1));
  assert.equal(negative.covarianceSign,-1);assert.equal(negative.sqrtProduct,1);assert.equal(negative.reconstructedR,-1);
  const opposite=verify(api,fixture(1,1,-1,1));assert.equal(opposite.slopeProduct,-1);assert.equal(opposite.sqrtProduct,null);
});

test('HW8 identity: exact structural zero rules reject false zeros without NaN during binary rescaling',()=>{
  const api=fresh();
  for(const args of [fixture(0,0,1e-200,0),fixture(1e-200,1e-200,1e-200,0),fixture(0,1e-200,1e-200,1e-200),
    fixture(1e-200,0,0,1e-200),fixture(0,0,0,1e-200)]){
    const v=verify(api,args);assert.equal(v.status,'Unavailable');assertFiniteTree(v);
  }
  assert.equal(verify(api,fixture(0,-0,0,0)).status,'Verified');
});

test('HW8 identity: Undefined and Unavailable dependencies propagate with an explanatory reason',()=>{
  const api=fresh();
  for(const index of [1,2,3]){
    for(const status of ['undefined','unavailable']){
      const args=fixture(1,1,1);args[index]={status,reason:'Source fixture limit'};
      const v=verify(api,args);assert.equal(v.status,status==='undefined'?'Undefined':'Unavailable');assert.match(v.reason,/Source fixture limit/);
    }
  }
  const mixed=fixture(1,1,1);mixed[2]={status:'undefined'};mixed[3]={status:'unavailable'};
  assert.equal(verify(api,mixed).status,'Unavailable');
});

test('HW8 identity: invalid summaries, counts, coefficients and unknown statuses return Unavailable',()=>{
  const api=fresh();
  const invalid=[];
  for(const stats of [null,{}, {n:4,Sxx:-1,Syy:1,Sxy:1},{n:4,Sxx:0,Syy:1,Sxy:1},
    {n:4,Sxx:1,Syy:Infinity,Sxy:1},{n:1,Sxx:1,Syy:1,Sxy:1}]){const args=fixture(1,1,1);args[0]=stats;invalid.push(args);}
  for(const [index,key,value] of [[1,'r',NaN],[1,'r',1.1],[2,'b',Infinity],[3,'d',Number.MIN_VALUE],[2,'n',5],[3,'status','Verified']]){
    const args=fixture(1,1,1);args[index]={...args[index],[key]:value};invalid.push(args);
  }
  const missing=fixture(1,1,1);missing[2]=null;invalid.push(missing);
  for(const args of invalid){const v=verify(api,args);assert.equal(v.status,'Unavailable');assert.ok(v.reason.length>0);assertFiniteTree(v);}
});

test('HW8 identity: actual producer numerical limits propagate instead of manufacturing a verification',()=>{
  const api=fresh();
  api.applyDataset('1000000000000000,1000000000000000\n1000000000000001,1000000000000002\n1000000000000003,1000000000000006');
  assert.equal(api.identity.status,'Unavailable');assert.match(api.identity.reason,/Unavailable/);
  assert.equal(api.identity.slopeProduct,null);assertFiniteTree(api.identity);
});

test('HW8 identity: pure immutable result, atomic example/apply/reset updates and preservation after invalid input',()=>{
  const api=fresh(),args=fixture(.5,2,.125),before=JSON.stringify(args),v=verify(api,args);
  assert.equal(JSON.stringify(args),before);assert.ok(Object.isFrozen(v));assert.ok(Object.isFrozen(v.productScaled));
  assert.throws(()=>{v.slopeProduct=1;});
  for(const id of ['C','D','B','A']){
    api.loadExample(id);assert.equal(api.identity.status,'Verified');
    assert.deepEqual(plain(api.identity),plain(api.verifyCorrelationRegressionIdentity(api.statistics,api.pearson,api.regressionYOnX,api.regressionXOnY)));
  }
  const old=api.identity,data=api.dataset;
  assert.throws(()=>api.applyDataset('NaN,2\n3,4'));assert.equal(api.identity,old);assert.equal(api.dataset,data);
  api.applyDataset('7,1\n7,3');assert.equal(api.identity.status,'Undefined');
  api.resetDataset();assert.equal(api.identity.status,'Verified');assert.equal(api.activeExample,'A');
});
