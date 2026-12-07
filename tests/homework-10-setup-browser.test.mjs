import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { startBrowser } from './browser-helper.mjs';

let browser,origin;
before(async()=>{browser=await startBrowser();await browser.navigate();origin=await browser.evaluate('location.origin');});
after(async()=>{if(browser){await browser.close();assert.deepEqual(browser.exceptions,[],'No unhandled JavaScript exceptions');}});
const openPage=async()=>{
  // The shared helper's legacy numeric route adds a leading zero; use the actual two-digit directory.
  await browser.send('Page.navigate',{url:origin+'/homework-10/'});
  await browser.waitFor("location.pathname==='/homework-10/'&&document.readyState==='complete'");
};
const sections=['poisson-theory','poisson-simulation','interarrival-distribution','arrival-distribution','cauchy-schwarz',
  'quadratic-theory','quadratic-experiment','r-squared-comparison','conclusions'];
async function screenshot(name,id){
  const directory=process.env.HW9_SETUP_SCREENSHOT_DIR;if(!directory)return;
  if(id)await browser.evaluate(`document.getElementById(${JSON.stringify(id)}).scrollIntoView();void 0`);
  await mkdir(directory,{recursive:true});const shot=await browser.send('Page.captureScreenshot',{format:'png'});
  await writeFile(path.join(directory,name),Buffer.from(shot.data,'base64'));
}

test('HW9 browser: real page, English content, blue shared header and existing sections plus Exercise 1.B',async()=>{
  await openPage();
  const state=await browser.evaluate(`({lang:document.documentElement.lang,title:document.title,
    header:getComputedStyle(document.querySelector('header')).backgroundImage,
    cards:[...document.querySelectorAll('section.card')].map(e=>e.getAttribute('aria-labelledby')),
    exercises:['exercise-1','exercise-2'].map(id=>document.getElementById(id).textContent),
    status:[...document.querySelectorAll('.status')].map(e=>e.textContent),
    script:[...document.scripts].map(e=>e.getAttribute('src')),api:typeof PoissonQuadratic.simulatePoissonEnsemble,frozen:Object.isFrozen(PoissonQuadratic),
    premature:document.querySelectorAll('section[aria-labelledby="r-squared-comparison"] canvas,section[aria-labelledby="r-squared-comparison"] input,section[aria-labelledby="r-squared-comparison"] button').length})`);
  assert.equal(state.lang,'en');assert.equal(state.title,'HW 9 — Poisson Processes & Quadratic Regression');
  assert.match(state.header,/linear-gradient/);assert.match(state.header,/22, 59, 115/);
  assert.deepEqual(state.cards,['assignment',...sections]);
  assert.deepEqual(state.exercises,['Exercise 1 — Poisson Process','Exercise 2 — Quadratic Regression']);
  assert.equal(state.status.length,0);assert.ok(state.status.every(s=>s.includes('not yet implemented')));
  assert.equal(state.api,'function');assert.equal(state.frozen,true);assert.equal(state.premature,0);assert.deepEqual(state.script,['https://cdn.jsdelivr.net/npm/chart.js@4.5.0/dist/chart.umd.min.js','script.js']);
});

test('HW9 browser: proofs, conditions and mathematical symbols survive actual HTML parsing',async()=>{
  const state=await browser.evaluate(`Object.fromEntries(['count-pmf','waiting-survival','conditional-wait','arrival-density','convolution-result',
    'arrival-cdf','normal-equation-c','matrix-normal-equations','quadratic-r-squared','quadratic-counterexample','pearson-relationship']
    .map(id=>[id,document.getElementById(id).textContent]))`);
  assert.match(state['count-pmf'],/exp\(−λt\)\(λt\)\^n \/ n!/);
  assert.match(state['waiting-survival'],/P\(N\(t\) = 0\)/);assert.match(state['conditional-wait'],/ℱ_Tₖ/);
  assert.match(state['arrival-density'],/λ\^k t\^\(k−1\)/);assert.match(state['convolution-result'],/\/ k!/);
  assert.match(state['arrival-cdf'],/Σ\[j=0,…,k−1\]/);
  assert.match(state['normal-equation-c'],/cΣxᵢ⁴ = Σxᵢ²yᵢ/);assert.equal(state['matrix-normal-equations'],'(XᵀX)β = Xᵀy');
  assert.match(state['quadratic-r-squared'],/Corr\(Y, ŷ\)²/);assert.match(state['pearson-relationship'],/Corr\(Y, ŷ\) is undefined/);
  assert.match(state['quadratic-counterexample'],/R²_quadratic = 1/);
});

test('HW9 browser: every section anchor and actual return-to-homepage navigation work',async()=>{
  for(const id of sections){
    await browser.evaluate(`document.querySelector('nav a[href="#${id}"]').click();void 0`);
    await browser.waitFor(`location.hash==='#${id}'`);
    assert.equal(await browser.evaluate(`document.getElementById('${id}').closest('section').getAttribute('aria-labelledby')`),id);
  }
  const point=await browser.evaluate(`(()=>{const e=document.querySelector('a[href="../index.html"]');e.scrollIntoView({block:'center'});
    const r=e.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2};})()`);
  for(const type of ['mousePressed','mouseReleased'])await browser.send('Input.dispatchMouseEvent',{type,button:'left',clickCount:1,...point});
  await browser.waitFor("location.pathname==='/index.html'&&document.readyState==='complete'");
  assert.equal(await browser.evaluate("document.querySelectorAll('a[href=\"homework-10/\"]').length"),1,'Completed academic HW9 maps to homework-10/');
  await openPage();
});

test('HW9 browser: static theory needs no CDN and remains readable when the scaffold script is blocked',async()=>{
  const text=await browser.evaluate('document.getElementById("quadratic-theory").textContent');
  await browser.send('Network.enable');await browser.send('Network.setBlockedURLs',{urls:['*cdn.jsdelivr.net*','*homework-10/script.js*']});await openPage();
  assert.equal(await browser.evaluate('typeof PoissonQuadratic'),'undefined');
  assert.equal(await browser.evaluate('document.getElementById("quadratic-theory").textContent'),text);
  await browser.send('Network.setBlockedURLs',{urls:[]});await openPage();
  assert.equal(await browser.evaluate('Object.isFrozen(PoissonQuadratic)'),true);
});

for(const width of [320,768,1440]){
  test(`HW9 browser: theory, long formulas and pending sections fit ${width}px without clipping`,async()=>{
    await browser.viewport(width);
    for(let repeat=0;repeat<2;repeat++){
      await openPage();
      const state=await browser.evaluate(`(()=>{const width=document.documentElement.clientWidth;return{
        width,scroll:document.documentElement.scrollWidth,
        overflow:[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&
          (r.left < -1||r.right>width+1||e.scrollWidth>e.clientWidth+1);}).map(e=>e.tagName+'#'+e.id),
        clipped:[...document.querySelectorAll('html,body,main,section,.formula')].some(e=>['hidden','clip'].includes(getComputedStyle(e).overflowX)),
        formulas:[...document.querySelectorAll('.formula')].every(e=>{const s=getComputedStyle(e);return e.getBoundingClientRect().height>0&&
          s.visibility==='visible'&&Number.parseFloat(s.fontSize)>=14;}),
        namespace:typeof PoissonQuadratic.simulatePoissonEnsemble};})()`);
      assert.ok(state.scroll<=state.width,JSON.stringify(state));assert.deepEqual(state.overflow,[]);assert.equal(state.clipped,false);
      assert.equal(state.formulas,true);assert.equal(state.namespace,'function');
    }
    for(const [name,id]of [['header',null],['waiting','iid-waits-proof'],['gamma','gamma-convolution-proof'],['quadratic','normal-equations-proof'],['comparison','pearson-relationship']]){
      await screenshot(`${name}-${width}.png`,id);
    }
  });
}
