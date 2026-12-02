import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const html=readFileSync(new URL('../homework-09/index.html',import.meta.url),'utf8');
const source=readFileSync(new URL('../homework-09/script.js',import.meta.url),'utf8');
const api=vm.runInNewContext(source+'\nCorrelationRegression');
const strip=value=>value.replace(/<[^>]*>/g,'').replaceAll('&gt;','>').replaceAll('&lt;','<').replaceAll('&amp;','&').replace(/\s+/g,' ').trim();
const compact=value=>strip(value).replace(/\s+/g,'').replaceAll('−','-');
const block=id=>{
  const found=html.match(new RegExp(`<div id="${id}">([\\s\\S]*?)<\\/div>`));
  assert.ok(found,`Missing scientific block ${id}`);return found[1];
};
const section=id=>html.split(`aria-labelledby="${id}">`)[1].split('</section>')[0];
const independence=section('independence'),conclusions=section('conclusions');
const close=(actual,expected)=>assert.ok(Number.isFinite(actual)&&Math.abs(actual-expected)<=16*Number.EPSILON*Math.max(1,Math.abs(expected)),`${actual} != ${expected}`);

// Model probabilities are specified independently of the application's dataset/API.
const model=[{x:-2,y:4,p:1/5},{x:-1,y:1,p:1/5},{x:0,y:0,p:1/5},{x:1,y:1,p:1/5},{x:2,y:4,p:1/5}];
// For this explicitly uniform model, sum integer numerators before dividing by five.
const expectation=fn=>model.reduce((sum,o)=>sum+fn(o),0)/model.length;
const ex=expectation(o=>o.x),ey=expectation(o=>o.y),exy=expectation(o=>o.x*o.y);
const vx=expectation(o=>(o.x-ex)**2),vy=expectation(o=>(o.y-ey)**2);
const px0=expectation(o=>Number(o.x===0));
const py0=expectation(o=>Number(o.y===0));
const joint0=expectation(o=>Number(o.x===0&&o.y===0));
const conditional0=joint0/px0;
const references=Object.fromEntries([...html.matchAll(/<data\b([^>]*)>([^<]*)<\/data>/g)].map(([,attrs,display])=>{
  const data=Object.fromEntries([...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].map(m=>[m[1],m[2]]));
  return[data['data-reference'],{value:Number(data.value),display:strip(display)}];
}));

test('HW8 scientific definitions: all measurable sets, covariance forms and positive Pearson denominators',()=>{
  assert.match(strip(independence),/\b(every|all)\b[^.]*measurable sets/i);
  assert.ok(compact(independence).includes('P(X∈A,Y∈B)=P(X∈A)P(Y∈B)'));
  const covariance=compact(independence);
  assert.ok(covariance.includes('Cov(X,Y)=E[(X-E[X])(Y-E[Y])]=E[XY]-E[X]E[Y]'));
  const conditions=strip(html.match(/<p id="population-correlation-conditions">([\s\S]*?)<\/p>/)[1]);
  for(const pattern of [/variances/i,/finite/i,/strictly positive/i,/constant/i,/covariance[^.]*zero/i,/Pearson[^.]*undefined/i]) assert.match(conditions,pattern);
  assert.match(strip(independence),/finite second moments[^.]*uncorrelated[^.]*Cov\(X, Y\) = 0/i);
});

test('HW8 scientific proof: independence and finite second moments justify factorization and zero covariance',()=>{
  const proof=block('independence-proof'),math=compact(proof),text=strip(proof);
  assert.ok(math.includes('E[X²]<∞')&&math.includes('E[Y²]<∞'));
  assert.ok(math.includes('E[|XY|]≤√(E[X²]E[Y²])<∞'));
  assert.ok(math.includes('E[XY]=E[X]E[Y]'));
  assert.ok(math.includes('Cov(X,Y)=E[XY]-E[X]E[Y]=E[X]E[Y]-E[X]E[Y]=0'));
  for(const pattern of [/independent/i,/integrab/i,/joint law[^.]*product/i,/uncorrelated/i,/variances[^.]*positive/i,/Corr\(X, Y\) = 0/]) assert.match(text,pattern);
  assert.match(text,/population/i);assert.match(text,/\bno\b[^.]*sample/i);
});

test('HW8 scientific counterexample: explicit uniform probability model and independently calculated expectations',()=>{
  const text=compact(block('nonlinear-counterexample'));
  assert.ok(text.includes('X~Uniform({-2,-1,0,1,2})'));assert.ok(text.includes('Y=X²'));
  assert.ok(text.includes('P(X=x)=1/5'));
  close(expectation(()=>1),1);assert.equal(ex,0);assert.equal(ey,2);assert.equal(exy,0);
  close(vx,2);close(vy,14/5);assert.equal(exy-ex*ey,0);
  assert.ok(vx>0&&vy>0);close(expectation(o=>o.y**2),34/5);
  for(const [key,value] of Object.entries({'counter-mean-x':ex,'counter-mean-y':ey,'counter-mean-xy':exy,
    'counter-covariance':exy-ex*ey,'counter-variance-x':vx,'counter-variance-y':vy})) close(references[key].value,value);
});

test('HW8 scientific counterexample: conditional probability disproves independence with a nonzero conditioning event',()=>{
  const text=compact(block('nonlinear-counterexample'));
  close(px0,1/5);close(py0,1/5);assert.equal(conditional0,1);assert.notEqual(conditional0,py0);
  assert.notEqual(joint0,px0*py0);
  assert.ok(text.includes('P(Y=0|X=0)=1')&&text.includes('P(Y=0)=1/5'));
  close(references['counter-probability-x-zero'].value,px0);
  close(references['counter-conditional-zero'].value,conditional0);
  close(references['counter-marginal-zero'].value,py0);
  assert.match(strip(block('nonlinear-counterexample')),/deterministic[^.]*nonconstant[^.]*nonlinear/i);
});

test('HW8 scientific method: population expectations and finite-sample covariance/correlation are explicitly separated',()=>{
  const text=strip(block('population-sample-distinction'));
  for(const pattern of [/Population covariance[^.]*expected value/i,/Sample covariance[^.]*observations/i,
    /displayed Pearson r[^.]*sample coefficient/i,/finite sample[^.]*independent[^.]*nonzero sample correlation/i,
    /zero sample correlation[^.]*not[^.]*population/i,/uniform discrete model/i,/1\/5/,
    /not[^.]*sample proves/i,/n − 1 = 4/]) assert.match(text,pattern);
  api.loadExample('D');
  assert.deepEqual(JSON.parse(JSON.stringify(api.dataset)),model.map(({x,y})=>({x,y})));
  assert.equal(api.statistics.meanX,ex);assert.equal(api.statistics.meanY,ey);
  assert.equal(api.statistics.varianceX,5/2);assert.equal(api.statistics.varianceY,7/2);
  assert.notEqual(api.statistics.varianceX,vx);assert.notEqual(api.statistics.varianceY,vy);
  assert.equal(api.pearson.r,0);api.resetDataset();
});

test('HW8 scientific interpretation: no converse-independence claim or causal conclusion',()=>{
  const text=strip(independence+conclusions);
  assert.doesNotMatch(text,/\buncorrelation\s+(?:implies|⇒)\s+independence\b/i);
  assert.match(text,/Zero correlation does not generally imply independence/i);
  assert.match(text,/Statistical association[^.]*not[^.]*causality/i);
  const regression=strip(block('population-regression-link'));
  assert.match(regression,/population least-squares slopes/i);
  assert.ok(compact(regression).includes('Cov(X,Y)/Var(X)')&&compact(regression).includes('Cov(X,Y)/Var(Y)'));
  assert.match(regression,/both[^.]*zero[^.]*independence/i);
  assert.match(regression,/not[^.]*sample OLS slopes[^.]*zero/i);
});

test('HW8 scientific references: all original values agree with independent rational values and existing APIs',()=>{
  api.resetDataset();const s=api.statistics,f=api.regressionYOnX,i=api.regressionXOnY;
  const expected={
    'original-sxx':[42,s.Sxx],'original-syy':[42,s.Syy],'original-sxy':[40,s.Sxy],
    'original-r':[20/21,api.pearson.r],'original-a':[17/14,f.a],'original-b':[20/21,f.b],
    'original-c':[-31/42,i.c],'original-d':[20/21,i.d],'original-mean-x':[4.5,s.meanX],'original-mean-y':[5.5,s.meanY],
    'original-r-squared':[400/441,f.rSquared],'original-slope-product':[400/441,api.identity.slopeProduct]
  };
  for(const [key,[rational,actual]] of Object.entries(expected)){
    assert.ok(references[key],key);close(actual,rational);close(references[key].value,rational);close(references[key].value,actual);
  }
  close(i.rSquared,400/441);close(api.identity.rSquared,400/441);close(f.b*i.d,400/441);
});

test('HW8 scientific annotations: complete unique references and exact displayed fractions, without invented values',()=>{
  const originalKeys=['sxx','syy','sxy','r','a','b','c','d','mean-x','mean-y','r-squared','slope-product'].map(k=>'original-'+k);
  const modelKeys=['mean-x','mean-y','mean-xy','covariance','variance-x','variance-y','probability-x-zero','conditional-zero','marginal-zero'].map(k=>'counter-'+k);
  assert.deepEqual(Object.keys(references).sort(),[...originalKeys,...modelKeys].sort());
  assert.equal([...html.matchAll(/<data\b/g)].length,Object.keys(references).length);
  for(const [key,{value,display}] of Object.entries(references)){
    const parts=display.replaceAll('−','-').split('/').map(Number);
    assert.ok(parts.length<=2&&parts.every(Number.isFinite),key);
    const displayed=parts.length===2?parts[0]/parts[1]:parts[0];close(displayed,value);
  }
});

test('HW8 conclusions: original synthetic scope, contextual association and both OLS objectives',()=>{
  const text=strip(conclusions),math=compact(conclusions);
  assert.match(text,/original eight[^.]*Synthetic illustrative data/i);assert.match(text,/regardless[^.]*loaded dataset/i);
  assert.match(text,/strong positive linear association[^.]*synthetic dataset/i);assert.match(text,/not a universal threshold/i);
  assert.ok(math.includes('Ŷ=17/14+(20/21)X'));assert.ok(math.includes('X̂=-31/42+(20/21)Y'));
  assert.match(text,/intercepts[^.]*vertical residuals[^.]*horizontal residuals/i);
  assert.match(text,/centroid[^.]*4.5[^.]*5.5/i);
  assert.match(text,/generally not algebraic inverses/i);
});

test('HW8 conclusions: R², signed slope identity and independence retain their applicability conditions',()=>{
  const text=strip(conclusions),math=compact(conclusions);
  assert.match(text,/simple OLS fit[^.]*intercept[^.]*positive variances[^.]*R² = r²/i);
  assert.match(text,/response[^.]*constant[^.]*R²[^.]*undefined/i);
  assert.ok(math.includes('b_YX×b_XY=400/441=r²'));
  assert.ok(math.includes('r=sign(Sxy)×√(b_YX×b_XY)'));
  assert.match(text,/negative correlation[^.]*square root[^.]*\|r\|/i);
  assert.ok(math.includes('Independence⇒E[XY]=E[X]E[Y]⇒Cov(X,Y)=0'));
  assert.match(text,/finite second moments/i);assert.match(text,/converse fails/i);
});

test('HW8 conclusions: limitations cover finite samples, nonlinear dependence, causality and floating point',()=>{
  const text=strip(conclusions);
  for(const pattern of [/finite datasets/i,/linear association/i,/nonlinear/i,/causality/i,/moment/i,
    /positive-variance/i,/sampling[^.]*model assumptions/i,/floating-point/i,/rounding[^.]*range limits/i]) assert.match(text,pattern);
  const headings=[...conclusions.matchAll(/<h3>([^<]+)<\/h3>/g)].map(m=>m[1]);
  assert.deepEqual(headings,['Correlation','Regression','Correlation–Regression Identity','Independence','Limitations']);
});

test('HW8 scientific completion: static content only, no executable additions or remaining placeholders',()=>{
  assert.doesNotMatch(independence+conclusions,/<(?:input|button|select|canvas|script|style|iframe|form)\b|\bon\w+\s*=/i);
  assert.doesNotMatch(html,/not yet implemented|remain reserved for Step 7|will summarize the calculated/i);
  assert.equal([...html.matchAll(/<canvas\b/g)].length,1);
  assert.deepEqual([...html.matchAll(/<script src="([^"]+)"/g)].map(m=>m[1]),
    ['https://cdn.jsdelivr.net/npm/chart.js@4.5.0/dist/chart.umd.min.js','script.js']);
});

test('HW8 HTML structure: balanced source elements, unique IDs and complete ARIA/local anchors',()=>{
  const sourceWithoutCode=html.replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/g,'');
  const voidTags=new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
  const stack=[];
  for(const match of sourceWithoutCode.matchAll(/<(\/?)([a-z][\w-]*)\b[^>]*>/gi)){
    const [,closing,tag]=match,lower=tag.toLowerCase();if(voidTags.has(lower))continue;
    if(closing)assert.equal(stack.pop(),lower,`Mismatched closing ${tag}`);else stack.push(lower);
  }
  assert.deepEqual(stack,[]);
  const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);assert.equal(new Set(ids).size,ids.length);
  for(const [,refs]of html.matchAll(/(?:aria-labelledby|aria-describedby|for)="([^"]+)"/g))for(const id of refs.split(/\s+/))assert.ok(ids.includes(id),id);
  for(const [,id]of html.matchAll(/href="#([^"]+)"/g))assert.ok(ids.includes(id),id);
});
