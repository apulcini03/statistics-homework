import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { startBrowser } from './browser-helper.mjs';

let browser;
before(async()=>{browser=await startBrowser();});
after(async()=>{if(browser){await browser.close();assert.deepEqual(browser.exceptions,[],'No unhandled JavaScript exceptions');}});
const text=id=>browser.evaluate(`document.getElementById(${JSON.stringify(id)}).textContent`);
const load=async id=>{await browser.set('pearson-example',id);await browser.click('load-example');};
const apply=async input=>{await browser.set('dataset-input',input);await browser.click('apply-dataset');};
const close=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=64*Number.EPSILON*Math.max(1,Math.abs(b)),`${a} != ${b}`);
// Numerical panels show 12 significant digits; this bound concerns display text only.
const displayed=(value,expected)=>{
  assert.ok(Number.isFinite(Number(value)),value);
  assert.ok(Math.abs(Number(value)-expected)<=6e-12*Math.abs(expected)||Number(value)===expected,`${value} != ${expected}`);
};
const state=()=>browser.evaluate(`(()=>{
  const api=CorrelationRegression,c=typeof Chart==='undefined'?null:Chart.getChart('dataset-scatter');
  const rows=id=>[...document.getElementById(id).rows].map(r=>[...r.cells].map(c=>c.textContent));
  return{data:api.dataset,s:api.statistics,p:api.pearson,f:api.regressionYOnX,i:api.regressionXOnY,v:api.identity,
    observations:rows('observations-body'),forwardRows:rows('regression-body'),inverseRows:rows('inverse-regression-body'),
    editor:document.getElementById('dataset-input').value,source:document.getElementById('active-dataset-source').textContent,
    equations:['regression-equation','inverse-regression-equation'].map(id=>document.getElementById(id).textContent),
    vertical:document.getElementById('show-residuals').checked,horizontal:document.getElementById('show-horizontal-residuals').checked,
    chart:c?{id:c.id,count:Object.keys(Chart.instances).length,axes:[c.scales.x.type,c.scales.y.type],
      sets:c.data.datasets.map(d=>({label:d.label,data:d.data})),
      finite:c.data.datasets.every((_,n)=>c.getDatasetMeta(n).data.every(p=>p.skip||Number.isFinite(p.x)&&Number.isFinite(p.y)))}:null};
})()`);
const residuals=async(v,h)=>{
  for(const [id,value]of [['show-residuals',v],['show-horizontal-residuals',h]]){
    const control=await browser.evaluate(`({checked:document.getElementById('${id}').checked,disabled:document.getElementById('${id}').disabled})`);
    if(!control.disabled&&control.checked!==value)await browser.click(id);
  }
};

async function checkCoherence(){
  const a=await state(),n=a.data.length;
  assert.equal(a.s.n,n);assert.equal(a.observations.length,Math.min(n,100));
  assert.deepEqual(a.observations,a.data.slice(0,100).map((p,i)=>[String(i+1),String(p.x),String(p.y)]));
  for(const [key,value]of Object.entries(a.s))displayed(await text('stat-'+key),value);
  if(a.p.status==='defined')displayed(await text('pearson-r'),a.p.r);
  else assert.equal(await text('pearson-r'),a.p.status==='undefined'?'Undefined':'Unavailable');
  for(const [model,prefix,rows,predicted,coefficient,variable,symbol]of [
    [a.f,'regression',a.forwardRows,'Y','b','X','Ŷ'],[a.i,'inverse-regression',a.inverseRows,'X','d','Y','X̂']]){
    const intercept=coefficient==='b'?'a':'c',label=model.status==='defined'?'Defined':model.status==='undefined'?'Undefined':'Unavailable';
    assert.equal(await text(prefix+'-status'),label);
    for(const key of [intercept,coefficient,'SSE','SST','SSR']){
      const output=await text(prefix+'-'+key);if(model[key]===null)assert.equal(output,label);else displayed(output,model[key]);
    }
    if(model.rSquared!==null)displayed(await text(prefix+'-rSquared'),model.rSquared);
    else assert.equal(await text(prefix+'-rSquared'),model.rSquaredStatus==='undefined'?'Undefined':'Unavailable');
    if(model.status==='defined'){
      assert.equal(model.n,n);assert.equal(model.predictions.length,n);assert.equal(model.residuals.length,n);assert.equal(rows.length,Math.min(n,100));
      rows.forEach((row,j)=>{assert.deepEqual(row.slice(0,3),[String(j+1),String(a.data[j].x),String(a.data[j].y)]);
        displayed(row[3],model.predictions[j]);displayed(row[4],model.residuals[j]);});
      const eq=await text(prefix+'-equation'),parts=eq.match(new RegExp(`^${symbol} = (\\S+) ([+−]) (\\S+) ${variable}$`));
      assert.ok(parts,eq);displayed(parts[1],model[intercept]);displayed(String(Number(parts[3])*(parts[2]==='−'?-1:1)),model[coefficient]);
    }else{assert.deepEqual(rows,[]);assert.equal(await text(prefix+'-equation'),label);}
  }
  assert.equal(await text('identity-status'),a.v.status);
  for(const [id,key]of [['r','r'],['bYX','bYX'],['bXY','bXY'],['product','slopeProduct'],['rSquared','rSquared'],['root','sqrtProduct'],['reconstructed','reconstructedR']]){
    if(a.v[key]!==null)assert.equal(await text('identity-'+id),String(a.v[key]));
  }
  if(a.chart){
    assert.equal(a.chart.count,1);assert.deepEqual(a.chart.axes,['linear','linear']);assert.equal(a.chart.finite,true);
    assert.deepEqual(a.chart.sets[0].data,a.data);
    for(const [model,label]of [[a.f,'OLS Y on X'],[a.i,'OLS X on Y']]){
      const line=a.chart.sets.find(d=>d.label===label);
      if(model.status==='defined')assert.deepEqual(line.data,model.linePoints);else assert.equal(line,undefined);
    }
    for(const [checked,model,label,axis]of [[a.vertical,a.f,'Vertical residuals','x'],[a.horizontal,a.i,'Horizontal residuals','y']]){
      const segments=a.chart.sets.find(d=>d.label===label);
      if(!checked||model.status!=='defined'){assert.equal(segments,undefined);continue;}
      assert.equal(segments.data.length,3*n);
      for(let j=0;j<n;j++){
        const [start,end,gap]=segments.data.slice(3*j,3*j+3);assert.deepEqual(start,a.data[j]);assert.equal(start[axis],end[axis]);
        assert.equal(end[axis==='x'?'y':'x'],model.predictions[j]);assert.equal(gap[axis==='x'?'y':'x'],null);
      }
    }
  }
  const outputs=await browser.evaluate(`[...document.querySelectorAll('dd,#regression-body td,#inverse-regression-body td')].map(e=>e.textContent)`);
  assert.ok(outputs.every(t=>!/(?:NaN|Infinity)/.test(t)));
  return a;
}

async function pointerClick(selector){
  const point=await browser.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.scrollIntoView({block:'center'});
    const r=e.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2};})()`);
  for(const type of ['mousePressed','mouseReleased'])await browser.send('Input.dispatchMouseEvent',{type,button:'left',clickCount:1,...point});
}
async function screenshot(name,id){
  const directory=process.env.HW8_FINAL_SCREENSHOT_DIR;if(!directory)return;
  if(id)await browser.evaluate(`document.getElementById(${JSON.stringify(id)}).scrollIntoView();void 0`);
  await mkdir(directory,{recursive:true});const shot=await browser.send('Page.captureScreenshot',{format:'png'});
  await writeFile(path.join(directory,name),Buffer.from(shot.data,'base64'));
}

test('HW8 final navigation: unique Completed card opens by actual pointer and returns to homepage',async()=>{
  await browser.navigate();
  assert.deepEqual(await browser.evaluate(`(()=>{const links=document.querySelectorAll('a[href="homework-09/"]'),card=links[0].closest('.card');
    return{count:links.length,title:card.querySelector('h3').textContent,status:card.querySelector('.status').textContent};})()`),
    {count:1,title:'Homework 8 — Correlation & Linear Regression',status:'Completed'});
  await pointerClick('a[href="homework-09/"]');await browser.waitFor("location.pathname==='/homework-09/'&&document.readyState==='complete'");
  await browser.waitFor("typeof Chart==='function'&&!!Chart.getChart('dataset-scatter')");
  await checkCoherence();await pointerClick('a[href="../index.html"]');
  await browser.waitFor("location.pathname==='/index.html'&&document.readyState==='complete'");
  await pointerClick('a[href="homework-09/"]');await browser.waitFor("location.pathname==='/homework-09/'&&document.readyState==='complete'");
});

test('HW8 final original integration: displayed equations, metrics, tables and actual rendered lines agree',async()=>{
  await browser.click('reset-dataset');const a=await checkCoherence();
  close(a.p.r,20/21);close(a.f.a,17/14);close(a.f.b,20/21);close(a.i.c,-31/42);close(a.i.d,20/21);
  for(const m of [a.f,a.i]){close(m.SSE,82/21);close(m.SST,42);close(m.SSR,800/21);close(m.rSquared,400/441);}
  close(a.v.slopeProduct,400/441);assert.equal(a.v.status,'Verified');
  const lines=await browser.evaluate(`(()=>{const c=Chart.getChart('dataset-scatter');return[1,2].map(n=>{
    const m=c.getDatasetMeta(n);return{segments:m.dataset.segments.length,points:m.data.map(p=>({x:p.x,y:p.y,skip:p.skip}))};});})()`);
  assert.ok(lines.every(l=>l.segments===1&&l.points.every(p=>!p.skip)));assert.notDeepEqual(lines[0].points,lines[1].points);
});

test('HW8 final examples: repeated A–D loads update every component and preserve required geometry',async()=>{
  for(const [id,r]of [['B',1],['C',-1],['D',0],['A',20/21],['C',-1],['D',0]]){
    const old=(await state()).chart.id;await load(id);const a=await checkCoherence();
    close(a.p.r,r);assert.equal(a.v.status,'Verified');close(a.v.sqrtProduct,Math.abs(r));close(a.v.reconstructedR,r);
    assert.notEqual(a.chart.id,old);assert.match(a.source,new RegExp('Synthetic example '+id));
    if(Math.abs(r)===1){close(a.f.SSE,0);close(a.i.SSE,0);}
    const points=await browser.evaluate(`(()=>{const c=Chart.getChart('dataset-scatter');return[1,2].map(n=>c.getDatasetMeta(n).data.map(p=>({x:p.x,y:p.y})).sort((a,b)=>a.x-b.x));})()`);
    if(Math.abs(r)===1)for(let j=0;j<2;j++){assert.ok(Math.abs(points[0][j].x-points[1][j].x)<1e-8);assert.ok(Math.abs(points[0][j].y-points[1][j].y)<1e-8);}
    if(id==='D'){assert.equal(points[0][0].y,points[0][1].y);assert.equal(points[1][0].x,points[1][1].x);assert.equal(a.s.Sxy,0);}
  }
});

test('HW8 final residual integration: independent controls keep correct vertical and horizontal pixel segments',async()=>{
  await load('A');const initial=await state();
  for(const [v,h]of [[true,false],[false,true],[true,true],[false,false]]){
    await residuals(v,h);const a=await checkCoherence();assert.equal(a.chart.sets.length,3+Number(v)+Number(h));
    assert.deepEqual(a.f,initial.f);assert.deepEqual(a.i,initial.i);assert.deepEqual(a.v,initial.v);
    const geometry=await browser.evaluate(`(()=>{const c=Chart.getChart('dataset-scatter');return c.data.datasets.flatMap((d,n)=>{
      if(!/residuals/.test(d.label))return[];const m=c.getDatasetMeta(n);return[{label:d.label,segments:m.dataset.segments.length,
        pairs:Array.from({length:8},(_,j)=>({x0:m.data[3*j].x,x1:m.data[3*j+1].x,y0:m.data[3*j].y,y1:m.data[3*j+1].y,gap:m.data[3*j+2].skip}))}];});})()`);
    for(const g of geometry){assert.equal(g.segments,8);for(const p of g.pairs){assert.ok(p.gap);assert.equal(g.label==='Vertical residuals'?p.x0:p.y0,g.label==='Vertical residuals'?p.x1:p.y1);}}
  }
});

test('HW8 final custom integration: signs, constants, two observations, permitted extremes and Unavailable states',async()=>{
  for(const [input,r,f,i,status]of [
    ['0,0\n1,2\n2,1',.5,'defined','defined','Verified'],['0,2\n1,0\n2,1',-.5,'defined','defined','Verified'],
    ['-1,1\n0,0\n1,1',0,'defined','defined','Verified'],['7,1\n7,3',null,'undefined','defined','Undefined'],
    ['1,7\n3,7',null,'defined','undefined','Undefined'],['7,7\n7,7',null,'undefined','undefined','Undefined'],
    ['-1,4\n3,-2',-1,'defined','defined','Verified'],['-1e-150,-2\n1e-150,2',1,'defined','defined','Verified'],
    ['-2,-1e-150\n2,1e-150',1,'defined','defined','Verified'],['-1e-150,-2e-150\n1e-150,2e-150',1,'defined','defined','Verified'],
    ['1000000000000000,1000000000000000\n1000000000000001,1000000000000002\n1000000000000003,1000000000000006',1,'unavailable','unavailable','Unavailable']]){
    await apply(input);await residuals(true,true);const a=await checkCoherence();
    if(r===null)assert.equal(a.p.status,'undefined');else close(a.p.r,r);
    assert.equal(a.f.status,f);assert.equal(a.i.status,i);assert.equal(a.v.status,status);assert.match(a.source,/Custom data/);
    if(a.s.Sxy===0&&a.i.status==='defined')assert.ok(a.i.linePoints.every(p=>p.x===a.s.meanX));
  }
  const ys=[2,3,5,4,6,8,7,9];await apply(ys.map((y,j)=>`${1e15+j+1},${1e15+y}`).join('\n'));
  const offset=await checkCoherence();close(offset.f.SSE,82/21);close(offset.i.SSE,82/21);assert.equal(offset.v.status,'Verified');
});

test('HW8 final invalid inputs preserve the entire valid result and chart; reset restores the original dataset',async()=>{
  await load('C');await residuals(true,true);const previous=await state();
  const resultOnly=({editor,...rest})=>rest;
  for(const input of ['', 'x,y\n1,2','x,y\nx,y\n1,2\n3,4','NaN,2\n3,4','Infinity,2\n3,4','1,2,3\n4,5',
    '1e308,2\n3,4','1e-200,1\n-1e-200,2','1e-999,1\n1,2','1.0000000000000001,1\n2,3',
    Array.from({length:5001},(_,n)=>`${n},${n}`).join('\n')]){
    await apply(input);assert.deepEqual(resultOnly(await state()),resultOnly(previous));
    assert.ok((await text('dataset-feedback')).length>0);
  }
  await browser.click('reset-dataset');const a=await checkCoherence();assert.equal(a.data.length,8);
  assert.equal(a.vertical,false);assert.equal(a.horizontal,false);assert.equal(a.chart.sets.length,3);close(a.v.slopeProduct,400/441);
});

test('HW8 final maximum dataset: all 5,000 pairs update both fits, Pearson, identity and residuals with bounded tables',async()=>{
  await apply(Array.from({length:5000},(_,j)=>`${j+1},${2*(j+1)+1}`).join('\n'));await residuals(true,true);
  const a=await checkCoherence();assert.equal(a.s.n,5000);close(a.s.Sxx,10416666250);close(a.s.Syy,41666665000);
  close(a.f.a,1);close(a.f.b,2);close(a.i.c,-.5);close(a.i.d,.5);close(a.p.r,1);assert.equal(a.v.status,'Verified');
  assert.equal(a.chart.sets[0].data.length,5000);assert.equal(a.forwardRows.length,100);assert.equal(a.inverseRows.length,100);
  assert.match(await text('regression-table-note'),/Showing 100 of 5000/);assert.match(await text('inverse-regression-table-note'),/Showing 100 of 5000/);
  await browser.click('reset-dataset');await checkCoherence();
});

test('HW8 final CDN fallback: real blocked Chart.js preserves all numerical results and recovers without duplicates',async()=>{
  await browser.send('Network.enable');await browser.send('Network.setBlockedURLs',{urls:['*cdn.jsdelivr.net*']});await browser.navigate(9);
  assert.equal(await browser.evaluate('typeof Chart'),'undefined');
  for(const id of ['A','B','C','D']){await load(id);await residuals(true,true);const a=await checkCoherence();assert.equal(a.chart,null);assert.equal(a.v.status,'Verified');}
  await apply('0,2\n1,0\n2,1');await checkCoherence();assert.match(await text('chart-warning'),/Chart.js is unavailable/);
  await browser.click('reset-dataset');close((await checkCoherence()).p.r,20/21);
  await browser.send('Network.setBlockedURLs',{urls:[]});await browser.navigate(9);
  await browser.waitFor("typeof Chart==='function'&&!!Chart.getChart('dataset-scatter')");assert.equal((await checkCoherence()).chart.count,1);
});

test('HW8 final responsive publication: homepage, both lines, residuals, formulas and tables fit 320/768/1440px',async()=>{
  const layout=async()=>{
    const value=await browser.evaluate(`(()=>{const w=document.documentElement.clientWidth;return{
      overflow:document.documentElement.scrollWidth>w,
      elements:[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&
        (r.left < -1||r.right>w+1||e.scrollWidth>e.clientWidth+1);}).map(e=>e.tagName+'#'+e.id),
      hidden:[...document.querySelectorAll('html,body,main,section,table')].some(e=>['hidden','clip'].includes(getComputedStyle(e).overflowX))};})()`);
    assert.deepEqual(value,{overflow:false,elements:[],hidden:false});
  };
  for(const width of [320,768,1440]){
    await browser.viewport(width);await browser.navigate();await layout();
    await browser.evaluate(`document.querySelector('a[href="homework-09/"]').scrollIntoView({block:'center'});void 0`);
    await screenshot(`homepage-${width}.png`);await pointerClick('a[href="homework-09/"]');
    await browser.waitFor("location.pathname==='/homework-09/'&&document.readyState==='complete'");
    for(const id of ['A','B','C','D','constant','unavailable']){
      if(id==='constant')await apply('7,1\n7,3');
      else if(id==='unavailable')await apply('1000000000000000,1000000000000000\n1000000000000001,1000000000000002\n1000000000000003,1000000000000006');
      else await load(id);
      await residuals(true,true);await layout();
    }
    await browser.click('reset-dataset');await residuals(true,true);await checkCoherence();await layout();
    await screenshot(`scatter-${width}.png`,'residual-control');await screenshot(`table-${width}.png`,'regression-table');
    await screenshot(`identity-${width}.png`,'identity');await screenshot(`independence-${width}.png`,'independence-proof');
    await screenshot(`conclusions-${width}.png`,'conclusions');
  }
});
