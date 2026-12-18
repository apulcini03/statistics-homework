import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { startBrowser } from './browser-helper.mjs';

let browser, origin;
const sections=['stochastic-theory','gbm-simulation','ou-simulation','trajectory-comparison','poisson-limit','markov-inequality','chebyshev-inequality','conclusions'];
before(async()=>{browser=await startBrowser();await browser.navigate();origin=await browser.evaluate('location.origin');await openPage();});
after(async()=>{if(browser){await browser.close();assert.deepEqual(browser.exceptions,[],'No unhandled JavaScript exceptions');}});
async function openPage(){
  // Use the actual directory: the shared helper's older numeric route adds a leading zero.
  await browser.send('Page.navigate',{url:origin+'/homework-11/'});
  await browser.waitFor("location.pathname==='/homework-11/'&&document.readyState==='complete'");
}
async function pointerClick(selector){
  const point=await browser.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  for(const type of ['mousePressed','mouseReleased'])await browser.send('Input.dispatchMouseEvent',{type,button:'left',clickCount:1,...point});
}
async function screenshot(name){
  const directory=process.env.HW10_SETUP_SCREENSHOT_DIR;if(!directory)return;
  await mkdir(directory,{recursive:true});const shot=await browser.send('Page.captureScreenshot',{format:'png'});
  await writeFile(path.join(directory,name+'.png'),Buffer.from(shot.data,'base64'));
}

test('HW10 browser: English semantic page, shared design system and stochastic simulations, comparison and Poisson-limit implementation',async()=>{
  const state=await browser.evaluate(`({lang:document.documentElement.lang,title:document.title,
    identity:document.querySelector('header .site-identity').textContent,
    header:getComputedStyle(document.querySelector('header')).backgroundImage,
    links:[...document.querySelectorAll('nav a')].map(e=>e.hash.slice(1)),
    styles:[...document.querySelectorAll('link[rel=stylesheet]')].map(e=>e.getAttribute('href')),
    scripts:[...document.scripts].map(e=>e.getAttribute('src')),frozen:Object.isFrozen(StochasticProcessesHW10),
    api:{academicHomework:StochasticProcessesHW10.academicHomework,step:StochasticProcessesHW10.step,totalSteps:StochasticProcessesHW10.totalSteps},premature:[...document.querySelectorAll('canvas,input,select,textarea,button,form')].filter(e=>!e.closest('section[aria-labelledby="gbm-simulation"],section[aria-labelledby="ou-simulation"],section[aria-labelledby="trajectory-comparison"],section[aria-labelledby="poisson-limit"],section[aria-labelledby="markov-inequality"],section[aria-labelledby="chebyshev-inequality"],section[aria-labelledby="conclusions"]')).length})`);
  assert.equal(state.lang,'en');assert.equal(state.title,'HW 10 — Stochastic Processes, Poisson Limit & Probability Inequalities');
  assert.equal(state.identity,'Statistics for Cybersecurity');assert.match(state.header,/linear-gradient.*22, 59, 115/);
  assert.deepEqual(state.links,sections);assert.deepEqual(state.styles,['../css/style.css','style.css']);assert.deepEqual(state.scripts,['https://cdn.jsdelivr.net/npm/chart.js@4.5.0/dist/chart.umd.min.js','script.js']);
  assert.equal(state.frozen,true);assert.deepEqual(state.api,{academicHomework:10,step:8,totalSteps:8});
  assert.equal(state.premature,0);
});

test('HW10 browser: first keyboard stop is the existing Back link with visible focus',async()=>{
  for(const type of ['keyDown','keyUp'])await browser.send('Input.dispatchKeyEvent',{type,key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
  const focus=await browser.evaluate(`(()=>{const e=document.activeElement,s=getComputedStyle(e);return{href:e.getAttribute('href'),visible:e.matches(':focus-visible'),outline:parseFloat(s.outlineWidth),height:e.getBoundingClientRect().height};})()`);
  assert.equal(focus.href,'../index.html');assert.equal(focus.visible,true);assert.ok(focus.outline>=2);assert.ok(focus.height>=44);
});

test('HW10 browser: mathematical symbols and complete proofs survive real HTML parsing',async()=>{
  const proof=await browser.evaluate(`Object.fromEntries(['gbm-ito','gbm-solution','ou-solution','ou-transition','joint-rearranged','joint-poisson-limit','markov-pointwise','chebyshev-events','continuous-chebyshev'].map(id=>[id,document.getElementById(id).textContent]))`);
  assert.match(proof['gbm-ito'],/μ−σ²\/2/);assert.match(proof['gbm-solution'],/σW_t/);
  assert.match(proof['ou-solution'],/σ∫₀ᵗ/);assert.match(proof['ou-transition'],/√\(\(1−exp\(−2θΔt\)\)/);
  assert.match(proof['joint-rearranged'],/\(n−J\)! n\^J/);assert.match(proof['joint-poisson-limit'],/∏\[i=1,…,k\]/);
  assert.match(proof['markov-pointwise'],/X ≥ a 1_/);assert.equal(proof['chebyshev-events'],'{Y ≥ a²} = {|X−μ| ≥ a}');
  assert.match(proof['continuous-chebyshev'],/≥ a² P/);
});

test('HW10 browser: every internal anchor and actual Back navigation work',async()=>{
  for(const id of sections){
    await pointerClick(`nav a[href="#${id}"]`);await browser.waitFor(`location.hash==='#${id}'`);
    const visible=await browser.evaluate(`(()=>{const r=document.getElementById('${id}').getBoundingClientRect();return r.bottom>0&&r.top<innerHeight;})()`);
    assert.equal(visible,true,id);
  }
  await pointerClick('header a.homework-button');await browser.waitFor("location.pathname==='/index.html'&&document.readyState==='complete'");
  assert.equal(await browser.evaluate("document.querySelectorAll('a[href=\"homework-10/\"]').length"),1);
  assert.equal(await browser.evaluate("document.querySelectorAll('a[href=\"homework-11/\"]').length"),1,'Completed HW10 is linked from the homepage in Step 8');
  await openPage();
});

test('HW10 browser: complete static theory remains available with the scaffold script blocked',async()=>{
  const theory=()=>browser.evaluate("[...document.querySelectorAll('section.card')].filter(e=>!['gbm-simulation','ou-simulation'].includes(e.getAttribute('aria-labelledby'))&&e.getAttribute('aria-labelledby')!=='assignment').map(e=>e.textContent)");
  const before=await theory();
  await browser.send('Network.enable');await browser.send('Network.setBlockedURLs',{urls:['*homework-11/script.js*','*cdn.jsdelivr.net*']});await openPage();
  assert.equal(await browser.evaluate('typeof StochasticProcessesHW10'),'undefined');
  assert.deepEqual(await theory(),before);
  assert.equal(browser.exceptions.length,0);
  await browser.send('Network.setBlockedURLs',{urls:[]});await openPage();
  assert.equal(await browser.evaluate('Object.isFrozen(StochasticProcessesHW10)'),true);
});

for(const width of [320,375,768,1024,1440]){
  test(`HW10 browser: theory comparison, proofs and pending sections fit ${width}px without clipping`,async()=>{
    await browser.viewport(width);
    for(let repeat=0;repeat<2;repeat++){
      await openPage();
      await browser.waitFor('StochasticProcessesHW10.lastGBMResult !== null && StochasticProcessesHW10.lastOUResult !== null');
      const layout=await browser.evaluate(`(()=>{
        const insideScroll=e=>!!e.closest('.accounts-table-wrapper');
        const visible=e=>e.getBoundingClientRect().width>0;
        return{width:innerWidth,scroll:document.documentElement.scrollWidth,
          overflow:[...document.querySelectorAll('body *')].filter(e=>visible(e)&&!insideScroll(e)).filter(e=>{const r=e.getBoundingClientRect();return r.left< -1||r.right>innerWidth+1||e.scrollWidth>e.clientWidth+1;}).map(e=>e.id||e.tagName),
          formulas:[...document.querySelectorAll('.formula')].map(e=>({id:e.id,font:parseFloat(getComputedStyle(e).fontSize),overflow:getComputedStyle(e).overflowX})),
          hidden:[document.documentElement,document.body,document.querySelector('main')].some(e=>['hidden','clip'].includes(getComputedStyle(e).overflowX))};})()`);
      assert.equal(layout.width,width);assert.ok(layout.scroll<=width);assert.deepEqual(layout.overflow,[]);assert.equal(layout.hidden,false);
      assert.ok(layout.formulas.length>=25);for(const f of layout.formulas){assert.ok(f.font>=14,f.id);assert.ok(!['hidden','clip'].includes(f.overflow),f.id);}
    }
    await browser.evaluate('scrollTo(0,0)');await screenshot('header-'+width);
    for(const id of ['gbm-ito','ou-transition','joint-rearranged','continuous-chebyshev']){
      await browser.evaluate(`document.getElementById('${id}').scrollIntoView({block:'center'})`);await screenshot(id+'-'+width);
    }
    const table=await browser.evaluate(`(()=>{const e=document.querySelector('section[aria-labelledby="trajectory-comparison"] .accounts-table-wrapper');e.scrollIntoView({block:'center'});e.scrollLeft=e.scrollWidth;const r=e.getBoundingClientRect(),result={left:r.left,right:r.right,scroll:e.scrollLeft,caption:e.querySelector('caption').getBoundingClientRect().width,width:e.clientWidth};e.scrollLeft=0;return result;})()`);
    assert.ok(table.left>=0&&table.right<=width+1);assert.ok(table.caption<=table.width+1);
    if(width<=375)assert.ok(table.scroll>0,'All comparison columns remain available through local scrolling');
    await screenshot('comparison-'+width);
    assert.deepEqual(await browser.evaluate('({academicHomework:StochasticProcessesHW10.academicHomework,step:StochasticProcessesHW10.step,totalSteps:StochasticProcessesHW10.totalSteps})'),{academicHomework:10,step:8,totalSteps:8});
    assert.equal(browser.exceptions.length,0);
  });
}
