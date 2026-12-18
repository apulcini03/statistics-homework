import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startBrowser } from './browser-helper.mjs';

let browser, origin;
const screenshots = process.env.UI_SCREENSHOT_DIR || await mkdtemp(path.join(tmpdir(), 'statistics-ui-'));
const widths = [320, 375, 768, 1024, 1440];
const measures = [];
before(async () => {
  await mkdir(screenshots, { recursive: true });
  browser = await startBrowser();
  await browser.navigate();
  origin = await browser.evaluate('location.origin');
});
after(async () => {
  if (!browser) return;
  await writeFile(screenshots + '/measurements.json', JSON.stringify(measures, null, 2));
  await browser.close();
  assert.deepEqual(browser.exceptions, [], 'No unhandled JavaScript exceptions across the whole site');
});
async function shot(name) {
  const result = await browser.send('Page.captureScreenshot', { format: 'png' });
  await writeFile(screenshots + '/' + name + '.png', Buffer.from(result.data, 'base64'));
}
async function layout(name, width, active = false) {
  const result = await browser.evaluate(`(() => {
    const main = document.querySelector('main'), header = document.querySelector('header');
    const visible = e => e.getBoundingClientRect().width && e.getBoundingClientRect().height;
    return {
      width: innerWidth, scroll: document.documentElement.scrollWidth,
      mainX: main.getBoundingClientRect().x + parseFloat(getComputedStyle(main).paddingLeft),
      titleX: header.querySelector('h1').getBoundingClientRect().x,
      buttons: [...document.querySelectorAll('button,.homework-button')].filter(visible).map(e => ({ id: e.id, height: e.getBoundingClientRect().height })),
      smallInputs: [...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=hidden]),select,textarea')].filter(visible).filter(e => parseFloat(getComputedStyle(e).fontSize) < 16).map(e => e.id),
      clipped: [...document.querySelectorAll('.formula')].filter(visible).filter(e => ['hidden','clip'].includes(getComputedStyle(e).overflowX)).map(e => e.id),
      cardTransform: getComputedStyle(document.querySelector('.card')).transform,
      charts: [...document.querySelectorAll('canvas')].filter(visible).map(e => ({ id:e.id, width:e.getBoundingClientRect().width, parent:e.parentElement.getBoundingClientRect().width }))
    };
  })()`);
  assert.ok(result.scroll <= result.width + 1, `${name}/${width}: page overflow ${result.scroll}`);
  assert.ok(Math.abs(result.mainX - result.titleX) < 2, `${name}: header aligns with content`);
  assert.deepEqual(result.smallInputs, [], 'Readable form controls without mobile input zoom');
  assert.deepEqual(result.clipped, [], 'No formula clipping');
  assert.equal(result.cardTransform, 'none', 'Reading and interacting never shifts cards');
  for (const b of result.buttons) assert.ok(b.height >= 44, `${name}/${b.id}: touch target ${b.height}`);
  for (const c of result.charts) assert.ok(c.width <= c.parent + 1, `${name}/${c.id}: chart fits its container`);
  measures.push({ name, width, active, ...result });
}

for (let page = 0; page <= 10; page++) {
  const name = page ? 'homework-' + String(page).padStart(2, '0') : 'homepage';
  test(`UI: ${name} navigation, five responsive widths, keyboard focus and active content`, async () => {
    await browser.navigate();
    if (page) {
      await browser.evaluate(`document.querySelector('a[href="${name}/"]').click()`);
      await browser.waitFor(`location.pathname==='/${name}/' && document.readyState==='complete'`);
      assert.equal(await browser.evaluate("document.querySelector('header .site-identity').textContent"), 'Statistics for Cybersecurity');
      assert.equal(await browser.evaluate("document.querySelector('header a.homework-button').getAttribute('href')"), '../index.html');
    }
    for (const width of widths) {
      await browser.viewport(width);
      await browser.evaluate('scrollTo(0,0)');
      await layout(name, width);
      if ([320, 768, 1440].includes(width)) await shot(name + '-' + width);
    }
    // Real keyboard focus must stay visible on blue headers and white cards.
    await browser.send('Input.dispatchKeyEvent', { type:'keyDown', key:'Tab', code:'Tab', windowsVirtualKeyCode:9 });
    await browser.send('Input.dispatchKeyEvent', { type:'keyUp', key:'Tab', code:'Tab', windowsVirtualKeyCode:9 });
    assert.equal(await browser.evaluate("document.activeElement.matches('a.homework-button')"), true, 'First keyboard stop is the existing navigation link');
    const focus = await browser.evaluate(`(() => {const e=document.activeElement,s=getComputedStyle(e);return {visible:e.matches(':focus-visible'),width:parseFloat(s.outlineWidth),style:s.outlineStyle};})()`);
    assert.equal(focus.visible, true); assert.ok(focus.width >= 2); assert.equal(focus.style, 'solid');

    const actions = {1:'generateBtn',2:'runWalletStatsBtn',3:'caesarEncryptBtn',4:'runStochasticSimulationBtn',5:'welfordRunAllBtn',6:'calculateRiemannBtn',7:'applyIndependenceDataset',8:'run-simulation'};
    if (actions[page]) await browser.click(actions[page]);
    if (page === 9) await browser.evaluate("document.getElementById('show-residuals').click();document.getElementById('show-horizontal-residuals').click()");
    if (page === 10) {
      await browser.set('quadratic-example', 'noisy'); await browser.click('quadratic-load-example');
      await browser.evaluate("document.getElementById('quadratic-residuals').click()");
    }
    const targets = {1:'#curveCanvas',2:'#walletBitChart',3:'#caesarEncryptResult',4:'#stochasticTrajectoriesChart',5:'#welfordSummary',6:'#riemannChart',7:'#independenceTableContainer',8:'#simulation-paths',9:'#dataset-scatter',10:'#quadratic-chart'};
    const target = targets[page] || 'main .card';
    for (const width of [320, 768, 1440]) {
      await browser.viewport(width);
      await browser.evaluate(`(document.querySelector(${JSON.stringify(target)}) || document.querySelector('main .card')).scrollIntoView({block:'center'})`);
      await layout(name, width, true);
      await shot(name + '-active-' + width);
    }
    await browser.viewport(320);
    if ([3,4,5,6,7].includes(page)) {
      const selector = page === 7 ? '#independenceTableContainer' : '.accounts-table-wrapper';
      await browser.evaluate(`document.querySelector('${selector}').scrollIntoView({block:'center'})`);
      if ([4,5,7].includes(page)) {
        const scroll = await browser.evaluate(`(() => {const e=document.querySelector('${selector}');e.scrollLeft=e.scrollWidth;const result={width:e.clientWidth,scroll:e.scrollWidth,left:e.scrollLeft};e.scrollLeft=0;return result;})()`);
        assert.ok(scroll.scroll > scroll.width && scroll.left > 0, 'Wide table columns remain readable through local horizontal scrolling');
      }
      if (page === 7) {
        assert.equal(await browser.evaluate("(()=>{const e=document.getElementById('independenceTableContainer');return e.querySelector('caption').getBoundingClientRect().width <= e.clientWidth+1;})()"), true, 'Table caption stays readable without scrolling');
      }
      await shot(name + '-table-320');
    }
    if ([8,9,10].includes(page)) {
      await browser.evaluate(`document.querySelector('${page===10?'#cs-expansion':'.formula'}').scrollIntoView({block:'center'})`);
      await shot(name + '-formula-320');
    }
    await browser.evaluate("document.querySelector('footer').scrollIntoView({block:'end'})");
    await shot(name + '-footer-320');
    if (page) {
      await browser.evaluate("document.querySelector('header .homework-button').click()");
      await browser.waitFor("location.pathname==='/index.html' && document.readyState==='complete'");
    }
    assert.equal(browser.exceptions.length, 0);
  });
}

test('UI: homepage card grid, completion badges, accessible contrast and reduced motion', async () => {
  await browser.navigate(); await browser.viewport(1440);
  const colors = await browser.evaluate(`(() => {
    const s=getComputedStyle(document.documentElement), card=document.querySelector('.card'), link=card.querySelector('a');
    return { columns:getComputedStyle(document.querySelector('.homework-section')).gridTemplateColumns.split(' ').length,
      primary:s.getPropertyValue('--color-primary').trim(), secondary:s.getPropertyValue('--color-text-secondary').trim(),
      badges:[...document.querySelectorAll('.status')].map(e=>e.textContent), transition:getComputedStyle(link).transitionDuration };
  })()`);
  assert.equal(colors.columns, 2); assert.deepEqual(colors.badges, Array(11).fill('Completed'));
  const luminance = hex => {
    const c = hex.match(/\w\w/g).map(v => parseInt(v,16)/255).map(v => v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);
    return c[0]*0.2126+c[1]*0.7152+c[2]*0.0722;
  };
  for (const color of [colors.primary, colors.secondary]) assert.ok(1.05/(luminance(color)+0.05) >= 4.5, 'Text on white meets normal-text AA contrast');
  await browser.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  assert.equal(await browser.evaluate("getComputedStyle(document.querySelector('.homework-button')).transitionDuration"), '0s');
  await browser.send('Emulation.setEmulatedMedia',{features:[]});
});
