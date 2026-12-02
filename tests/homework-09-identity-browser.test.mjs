import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { startBrowser } from './browser-helper.mjs';

let browser;
before(async()=>{browser=await startBrowser();});
after(async()=>{
  if(browser){await browser.close();assert.deepEqual(browser.exceptions,[],'No unhandled JavaScript exceptions');}
});
const text=id=>browser.evaluate(`document.getElementById(${JSON.stringify(id)}).textContent`);
const load=async id=>{await browser.set('pearson-example',id);await browser.click('load-example');};
const apply=async input=>{await browser.set('dataset-input',input);await browser.click('apply-dataset');};
const snapshot=()=>browser.evaluate(`({
  data:CorrelationRegression.dataset,stats:CorrelationRegression.statistics,pearson:CorrelationRegression.pearson,
  forward:CorrelationRegression.regressionYOnX,inverse:CorrelationRegression.regressionXOnY,identity:CorrelationRegression.identity,
  panel:document.getElementById('identity-results').textContent,
  explanation:document.getElementById('identity-explanation').textContent,
  reason:document.getElementById('identity-reason').textContent,
  source:document.getElementById('active-dataset-source').textContent,
  chart:typeof Chart==='undefined'?null:(()=>{const c=Chart.getChart('dataset-scatter');return{
    id:c.id,count:Object.keys(Chart.instances).length,labels:c.data.datasets.map(d=>d.label),
    data:c.data.datasets.map(d=>d.data)};})()
})`);

test('HW8 identity UI: full stored values and actual errors are visible, with no extra chart',async()=>{
  await browser.navigate(9);
  await browser.waitFor("typeof Chart === 'function' && !!Chart.getChart('dataset-scatter')");
  const state=await snapshot(),v=state.identity;
  assert.equal(await text('identity-status'),'Verified');
  for(const [id,key] of [['r','r'],['rSquared','rSquared'],['bYX','bYX'],['bXY','bXY'],['product','slopeProduct'],
    ['root','sqrtProduct'],['reconstructed','reconstructedR'],['error','absoluteError'],['reconstruction-error','reconstructionError']]){
    assert.equal(await text('identity-'+id),String(v[key]));
  }
  assert.ok(Math.abs(v.slopeProduct-400/441)<1e-15);assert.ok(Math.abs(v.reconstructedR-20/21)<1e-15);
  assert.equal(v.absoluteError,Math.abs(v.rSquared-v.slopeProduct));assert.ok(v.absoluteError>0);
  assert.notEqual(await text('identity-rSquared'),await text('identity-product'),'Unrounded differences remain visible');
  assert.equal(await text('identity-sign'),'+1');assert.match(state.explanation,/Both slopes are positive/);
  assert.equal(state.chart.count,1);assert.equal(await browser.evaluate("document.querySelectorAll('canvas').length"),1);
  assert.match(await browser.evaluate("document.querySelector('section[aria-labelledby=\"identity\"]').textContent"),/exact identity in real arithmetic/);
});

test('HW8 identity UI: repeated positive, negative and zero examples update actual inputs and sign-corrected values',async()=>{
  for(const [id,root,reconstructed,sign] of [['B',1,1,'+1'],['C',1,-1,'-1'],['D',0,0,'0'],['A',20/21,20/21,'+1'],['C',1,-1,'-1']]){
    const old=(await snapshot()).chart.id;await load(id);const state=await snapshot(),v=state.identity;
    assert.equal(v.status,'Verified');assert.ok(Math.abs(v.sqrtProduct-root)<1e-15);assert.ok(Math.abs(v.reconstructedR-reconstructed)<1e-15);
    assert.equal(await text('identity-sign'),sign);assert.equal(v.bYX,state.forward.b);assert.equal(v.bXY,state.inverse.d);
    assert.equal(v.r,state.pearson.r);assert.equal(v.slopeProduct,state.forward.b*state.inverse.d);
    assert.notEqual(state.chart.id,old);assert.equal(state.chart.count,1);
    if(id==='C'){
      assert.equal(await text('identity-root'),'1');assert.equal(await text('identity-reconstructed'),'-1');
      assert.ok((await text('identity-r')).startsWith('-'));
      assert.match(state.explanation,/nonnegative square root \(1\)/);assert.match(state.explanation,/sign\(Sxy\) = −1/);
    }
    if(id==='D'){
      assert.ok(state.stats.Sxx>0&&state.stats.Syy>0);assert.equal(v.r,0);assert.equal(v.slopeProduct,0);
      assert.match(state.explanation,/Verified, not Undefined/);assert.match(state.explanation,/does not imply independence/);
    }
  }
});

test('HW8 identity geometry: verified cases share the centroid, coincide for |r|=1 and cross axis-parallel for r=0',async()=>{
  for(const id of ['A','B','C','D']){
    await load(id);const state=await snapshot(),s=state.stats,f=state.forward,i=state.inverse;
    assert.equal(state.identity.status,'Verified');
    assert.ok(Math.abs(f.a+f.b*s.meanX-s.meanY)<1e-14);
    assert.ok(Math.abs(i.c+i.d*s.meanY-s.meanX)<1e-14);
    const points=await browser.evaluate(`(()=>{const c=Chart.getChart('dataset-scatter');return['OLS Y on X','OLS X on Y'].map(label=>
      c.getDatasetMeta(c.data.datasets.findIndex(d=>d.label===label)).data.map(p=>({x:p.x,y:p.y})).sort((a,b)=>a.x-b.x));})()`);
    if(id==='B'||id==='C') for(let n=0;n<2;n++){
      assert.ok(Math.abs(points[0][n].x-points[1][n].x)<1e-8);assert.ok(Math.abs(points[0][n].y-points[1][n].y)<1e-8);
    }
    if(id==='A') assert.ok(Math.abs(points[0][0].x-points[1][0].x)>1e-3||Math.abs(points[0][0].y-points[1][0].y)>1e-3);
    if(id==='D'){
      assert.equal(points[0][0].y,points[0][1].y);assert.equal(points[1][0].x,points[1][1].x);
      assert.deepEqual(i.linePoints,[{x:0,y:0},{x:0,y:4}]);assert.deepEqual(f.linePoints,[{x:-2,y:2},{x:2,y:2}]);
    }
  }
});

test('HW8 identity UI: manual apply, two observations, residual toggles and reset retain one source of truth',async()=>{
  const previous=await snapshot();await browser.set('dataset-input','-1,4\n3,-2');assert.deepEqual(await snapshot(),previous);
  await browser.click('apply-dataset');let state=await snapshot();
  assert.equal(state.identity.status,'Verified');assert.ok(Math.abs(state.identity.r+1)<1e-15);
  assert.equal(state.identity.bYX,-1.5);assert.ok(Math.abs(state.identity.bXY+2/3)<1e-15);
  assert.match(state.source,/Custom data/);
  const identity=state.identity;
  await browser.click('show-residuals');await browser.click('show-horizontal-residuals');
  state=await snapshot();assert.deepEqual(state.identity,identity);assert.equal(state.chart.labels.length,5);assert.equal(state.chart.count,1);
  await browser.click('reset-dataset');state=await snapshot();
  assert.equal(state.identity.status,'Verified');assert.equal(state.stats.n,8);assert.ok(Math.abs(state.identity.slopeProduct-400/441)<1e-15);
  assert.match(state.source,/Synthetic example A/);assert.equal(state.chart.labels.length,3);
});

test('HW8 identity UI: malformed, overflowing and underflowing input preserves the last verification and chart',async()=>{
  const previous=await snapshot();
  for(const input of ['NaN,2\n3,4','x,y\nx,y\n1,2\n3,4','1e308,2\n3,4','1e-200,1\n-1e-200,2','1.0000000000000001,1\n2,3']){
    await apply(input);assert.deepEqual(await snapshot(),previous);
    assert.doesNotMatch(await text('dataset-feedback'),/^Applied/);
  }
});

test('HW8 identity UI: constant X, constant Y and both constant are Undefined without stale coefficients',async()=>{
  for(const input of ['7,1\n7,3','1,7\n3,7','7,7\n7,7']){
    await apply(input);const state=await snapshot(),v=state.identity;
    assert.equal(v.status,'Undefined');assert.equal(await text('identity-status'),'Undefined');
    assert.equal(v.slopeProduct,null);assert.equal(await text('identity-product'),'Undefined');
    assert.equal(await text('identity-r'),'Undefined');assert.equal(await text('identity-root'),'Undefined');
    assert.match(state.reason,/requires Sxx > 0 and Syy > 0/);
    assert.match(state.explanation,/cannot be treated as zero correlation/);
    assert.equal(state.chart.count,1);
  }
  await load('D');assert.equal(await text('identity-status'),'Verified');assert.equal(await text('identity-product'),'0');
  assert.doesNotMatch(await text('identity-explanation'),/constant variable cannot/);
});

test('HW8 identity UI: an actual unreliable OLS source becomes Unavailable and clears old compared slopes',async()=>{
  await apply('1000000000000000,1000000000000000\n1000000000000001,1000000000000002\n1000000000000003,1000000000000006');
  const state=await snapshot();assert.equal(state.identity.status,'Unavailable');
  assert.equal(await text('identity-status'),'Unavailable');assert.equal(await text('identity-bYX'),'Unavailable');
  assert.equal(await text('identity-product'),'Unavailable');assert.equal(state.identity.slopeProduct,null);
  assert.match(state.reason,/Unavailable/);assert.match(state.explanation,/do not support a reliable numerical verification/);
  await browser.click('reset-dataset');assert.equal(await text('identity-status'),'Verified');
});

test('HW8 identity UI: extremely different real OLS slope magnitudes remain Verified',async()=>{
  for(const input of ['-1e-150,-2\n1e-150,2','-2,-1e-150\n2,1e-150']){
    await apply(input);const state=await snapshot(),v=state.identity;
    assert.equal(v.status,'Verified');assert.ok(Math.abs(v.slopeProduct-1)<1e-14);assert.ok(Math.abs(v.reconstructedR-1)<1e-14);
    assert.ok(Math.max(Math.abs(v.bYX),Math.abs(v.bXY))>1e149);
    assert.ok(Math.min(Math.abs(v.bYX),Math.abs(v.bXY))<1e-149);
    assert.equal(await text('identity-status'),'Verified');assert.equal(state.chart.count,1);
  }
});

test('HW8 identity UI: blocked Chart.js preserves proof, verification, examples, manual apply and reset',async()=>{
  await browser.send('Network.enable');await browser.send('Network.setBlockedURLs',{urls:['*cdn.jsdelivr.net*']});await browser.navigate(9);
  assert.equal(await browser.evaluate('typeof Chart'),'undefined');assert.equal(await text('identity-status'),'Verified');
  for(const [id,reconstructed] of [['B','1'],['C','-1'],['D','0']]){
    await load(id);assert.equal(await text('identity-status'),'Verified');assert.equal(await text('identity-reconstructed'),reconstructed);
    assert.match(await text('chart-warning'),/Chart.js is unavailable/);
  }
  await apply('7,1\n7,3');assert.equal(await text('identity-status'),'Undefined');
  await browser.click('reset-dataset');assert.equal(await text('identity-status'),'Verified');
  assert.ok(Math.abs((await snapshot()).identity.slopeProduct-400/441)<1e-15);
  await browser.send('Network.setBlockedURLs',{urls:[]});await browser.navigate(9);
  await browser.waitFor("typeof Chart === 'function' && !!Chart.getChart('dataset-scatter')");assert.equal((await snapshot()).chart.count,1);
});

for(const width of [320,768,1440]){
  test(`HW8 identity UI: full-precision values and expanded proof limits fit ${width}px in every state`,async()=>{
    await browser.viewport(width);
    for(const id of ['A','B','C','D','constant','unavailable','reset']){
      if(id==='constant')await apply('7,1\n7,3');
      else if(id==='unavailable')await apply('1000000000000000,1000000000000000\n1000000000000001,1000000000000002\n1000000000000003,1000000000000006');
      else if(id==='reset')await browser.click('reset-dataset');else await load(id);
      await browser.evaluate(`document.getElementById('identity-numerics').open=${id==='D'||id==='unavailable'};void 0`);
      const state=await browser.evaluate(`(()=>{const width=document.documentElement.clientWidth;return{
        width,scroll:document.documentElement.scrollWidth,
        overflow:[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&
          (r.left < -1||r.right>width+1||e.scrollWidth>e.clientWidth+1);}).map(e=>e.tagName+'#'+e.id),
        clipped:[...document.querySelectorAll('main,section,#identity-results,#identity-numerics')]
          .some(e=>['hidden','clip'].includes(getComputedStyle(e).overflowX))};})()`);
      assert.ok(state.scroll<=state.width,JSON.stringify(state));assert.deepEqual(state.overflow,[],id);assert.equal(state.clipped,false);
    }
  });
}
