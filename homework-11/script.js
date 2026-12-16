'use strict';

const StochasticProcessesHW10 = (() => {
  const minimumNormal = 2 ** -1022;
  const limits = Object.freeze({ minInitialValue: 1e-100, maxInitialValue: 1e100,
    minDrift: -10, maxDrift: 10, maxVolatility: 5, minHorizon: 1e-6, maxHorizon: 100,
    maxSteps: 10000, maxPaths: 5000, maxTransitions: 1000000, streamStride: 32768,
    yieldEvery: 2048, chartPaths: 10, chartPathPoints: 20000, tableRows: 100, terminalRows: 50 });
  const defaults = Object.freeze({ initialValue: 100, drift: 0.05, volatility: 0.20,
    horizon: 1, steps: 252, pathCount: 1000, seed: 42 });
  class NumericalError extends Error {
    constructor(message) { super(message); this.name = 'GBMNumericalError'; this.status = 'Unavailable'; }
  }
  function invalid(message) { const e = new RangeError(message); e.status = 'Invalid'; throw e; }
  function finite(value, name) {
    if (typeof value !== 'number' || !Number.isFinite(value)) invalid(`${name} must be finite.`);
    return value;
  }
  function positive(value, name) {
    finite(value, name); if (value <= 0) invalid(`${name} must be strictly positive.`);
    return value;
  }
  function normal(value, name, allowZero = false) {
    if (!Number.isFinite(value) || (!allowZero && value === 0) || (value !== 0 && Math.abs(value) < minimumNormal)) {
      throw new NumericalError(`${name} is outside the reliable normal floating-point range.`);
    }
    return value;
  }
  function product(a, b, name) { return normal(a * b, name, a === 0 || b === 0); }
  function integer(value, low, high, name) {
    if (!Number.isSafeInteger(value) || value < low || value > high) invalid(`${name} must be an integer from ${low} to ${high}.`);
    return value;
  }
  function core(initialValue, drift, volatility) {
    positive(initialValue, 'Initial value'); normal(initialValue, 'Initial value'); finite(drift, 'Drift');
    finite(volatility, 'Volatility'); if (volatility < 0) invalid('Volatility must be nonnegative.');
  }
  /** Validate explicit numeric fields against UI/resource limits; return frozen parameters or an Invalid error. */
  function validateGBMParameters(p) {
    if (!p || typeof p !== 'object') invalid('GBM parameters are required.');
    const { initialValue, drift, volatility, horizon, steps, pathCount, seed } = p;
    core(initialValue, drift, volatility); positive(horizon, 'Time horizon');
    for (const [value,low,high,name] of [[initialValue,limits.minInitialValue,limits.maxInitialValue,'Initial value'],
      [drift,limits.minDrift,limits.maxDrift,'Drift'],[volatility,0,limits.maxVolatility,'Volatility'],
      [horizon,limits.minHorizon,limits.maxHorizon,'Time horizon']]) {
      if (value < low || value > high) invalid(`${name} must be between ${low} and ${high}.`);
    }
    integer(steps,1,limits.maxSteps,'Time steps');integer(pathCount,1,limits.maxPaths,'Number of paths');integer(seed,0,0xffffffff,'Random seed');
    if (steps * pathCount > limits.maxTransitions) invalid('Number of paths × time steps must not exceed 1000000.');
    return Object.freeze({ initialValue, drift, volatility, horizon, steps, pathCount, seed });
  }

  // Counter permutation inspired by HW9, with independent per-path counter blocks.
  // The stride exceeds 2 * maxSteps (Box–Muller uses two uniforms per draw).
  // Streams approximate independence; this PRNG is not cryptographically secure.
  /** seed: uint32; streamId: 0..4999. Returned function yields [0,1) and exposes read-only draw diagnostics. */
  function createSeededRandom(seed, streamId = 0) {
    integer(seed,0,0xffffffff,'Random seed');integer(streamId,0,limits.maxPaths-1,'Stream identifier');
    let counter = streamId * limits.streamStride, used = 0;
    const rng = () => {
      if (used >= limits.streamStride) invalid('Pseudorandom stream block exhausted.');
      used++;let word = (seed + counter++) >>> 0;
      word = Math.imul(word ^ (word >>> 16), 0x21f0aaad);
      word = Math.imul(word ^ (word >>> 15), 0x735a2d97);
      return ((word ^ (word >>> 15)) >>> 0) / 4294967296;
    };
    Object.defineProperties(rng,{ seed:{value:seed}, streamId:{value:streamId}, draws:{get:()=>used} });
    return rng;
  }
  // Stateless Box–Muller: discard the sine partner, avoiding cross-generator caches.
  // 1-u lies in (0,1], so log1p(-u) never evaluates log(0) for valid uniforms.
  // Explicit RNG injection and gbmExactStep's normalDraw support future coupling.
  /** Consume two valid uniforms from rng; return one finite N(0,1) approximation. */
  function sampleStandardNormal(rng) {
    if (typeof rng !== 'function') invalid('A random-number function is required.');
    const u = rng(), v = rng();
    for (const x of [u,v]) if (typeof x !== 'number' || !Number.isFinite(x) || x < 0 || x >= 1) invalid('Uniform draws must be finite and in [0,1).');
    const z = Math.sqrt(-2 * Math.log1p(-u)) * Math.cos(2 * Math.PI * v);
    if (!Number.isFinite(z)) throw new NumericalError('The normal draw is not finite.');
    return z === 0 ? 0 : z;
  }
  function accumulator() {
    let sum = 0, correction = 0;
    return { add(value) { const adjusted = value-correction, next = sum+adjusted; correction = (next-sum)-adjusted;sum=next;
      if (!Number.isFinite(sum)) throw new NumericalError('Compensated accumulation overflowed.'); }, get value() { return sum; } };
  }
  function exponential(logValue, name) {
    if (!Number.isFinite(logValue) || logValue < Math.log(minimumNormal) || logValue > Math.log(Number.MAX_VALUE)) {
      throw new NumericalError(`${name} cannot be represented reliably (overflow or underflow).`);
    }
    return normal(Math.exp(logValue),name);
  }
  function relativeValue(initialValue, logReturn) {
    if (!Number.isFinite(logReturn)) throw new NumericalError('The log-return is not finite.');
    if (logReturn === 0) return initialValue;
    const multiplier = Math.exp(logReturn);
    if (Number.isFinite(multiplier) && multiplier >= minimumNormal) {
      return normal(initialValue * multiplier,'Process value');
    }
    // Only the intermediate multiplier is unavailable; the combined log may still be safe.
    return exponential(Math.log(initialValue)+logReturn,'Process value');
  }
  function increment(drift, volatility, dt, normalDraw) {
    const varianceRate = product(volatility,volatility,'Squared volatility');
    const deterministic = product(drift-varianceRate/2,dt,'Drift increment');
    const noise = product(product(volatility,Math.sqrt(dt),'Noise scale'),normalDraw,'Noise increment');
    return normal(deterministic+noise,'Log-return increment',true);
  }
  /** Pure exact one-step transition; normalDraw is supplied rather than sampled here. */
  function gbmExactStep(current, drift, volatility, dt, normalDraw) {
    core(current,drift,volatility);positive(dt,'Time step');normal(dt,'Time step');finite(normalDraw,'Normal draw');
    return relativeValue(current,increment(drift,volatility,dt,normalDraw));
  }
  /** Pure shape/mean/variance calculation, with time >= 0 and no simulation. */
  function gbmTheoreticalMoments(initialValue, drift, volatility, time) {
    core(initialValue,drift,volatility);finite(time,'Time');if(time<0)invalid('Time must be nonnegative.');
    const mean = relativeValue(initialValue,product(drift,time,'Mean log-growth'));
    if (volatility === 0 || time === 0) return Object.freeze({ mean, variance:0, standardDeviation:0 });
    const x = product(product(volatility,volatility,'Squared volatility'),time,'Integrated volatility');
    const logExcess = x < 0.5 ? Math.log(Math.expm1(x)) : x + Math.log1p(-Math.exp(-x));
    const variance = exponential(2*Math.log(mean)+logExcess,'Theoretical variance');
    return Object.freeze({ mean, variance, standardDeviation:Math.sqrt(variance) });
  }
  function grid(horizon, steps) {
    positive(horizon,'Time horizon');integer(steps,1,limits.maxSteps,'Time steps');
    const dt = normal(horizon/steps,'Time step'), times=[0];
    for(let i=1;i<=steps;i++) {
      const time=i===steps?horizon:i*dt;
      if (!Number.isFinite(time) || time<=times[i-1]) throw new NumericalError('The time grid does not advance strictly.');
      times.push(time);
    }
    return Object.freeze(times);
  }
  function requireSpreadResolution(initialValue, drift, volatility, horizon) {
    if(volatility===0)return 0;
    // A conservative eight-epsilon allowance for logarithms, exponentiation and
    // log-state accumulation; unlike a clamp, failure leaves the model unpublished.
    const logMagnitude=1+Math.abs(Math.log(initialValue))+Math.abs(product(drift-product(volatility,volatility,'Squared volatility')/2,horizon,'Median log-growth'));
    const tolerance=8*Number.EPSILON*logMagnitude;
    if(product(volatility,Math.sqrt(horizon),'Terminal log-return spread')<=tolerance) {
      throw new NumericalError('Nonzero stochastic dispersion is below the reliable log-state rounding resolution.');
    }
    return tolerance;
  }
  function* generatePath(p, times, rng, id) {
    if(typeof rng!=='function')invalid('A random-number function is required.');
    const values=[p.initialValue], total=accumulator(), dt=p.horizon/p.steps;
    let normalDraws=0;
    for(let i=1;i<=p.steps;i++) {
      let logReturn;
      if(p.volatility===0) logReturn=product(p.drift,times[i],'Deterministic log-growth');
      else { total.add(increment(p.drift,p.volatility,dt,sampleStandardNormal(rng)));normalDraws++;logReturn=total.value; }
      values.push(relativeValue(p.initialValue,logReturn));
      if(i % limits.yieldEvery===0)yield;
    }
    return Object.freeze({ id, parameters:p, times, values:Object.freeze(values), initialValue:p.initialValue,
      finalValue:values[values.length-1], diagnostics:Object.freeze({ normalDraws, uniformDraws:2*normalDraws, scheme:'exact log transition' }) });
  }
  const drain = generator => { let step;do{step=generator.next();}while(!step.done);return step.value; };
  /** Pure path sampler: frozen {id,parameters,times,values,initialValue,finalValue,diagnostics}.
   * A supplied RNG owns its state; no application state is read. Its streamId supplies the path ID. */
  function simulateGBMPath(initialValue, drift, volatility, horizon, steps, rng) {
    core(initialValue,drift,volatility);
    const times=grid(horizon,steps), p=Object.freeze({initialValue,drift,volatility,horizon,steps});
    requireSpreadResolution(initialValue,drift,volatility,horizon);
    return drain(generatePath(p,times,rng,rng?.streamId??0));
  }
  function meanOf(values) {
    let min=values[0],max=values[0];for(const x of values){min=Math.min(min,x);max=Math.max(max,x);}
    if(min===max)return min;
    const sum=accumulator();
    // Center nearby states before summing; positive scaling avoids cancellation for wide ranges.
    if(min>max/2){const anchor=values[0];for(const x of values)sum.add((x-anchor)/max);return normal(anchor+max*(sum.value/values.length),'Empirical mean');}
    for(const x of values)sum.add(x/max);
    return normal(max*(sum.value/values.length),'Empirical mean');
  }
  /** Pure terminal summary; sample variance uses M-1, and is null for M=1. */
  function* generateSummary(paths, parameters) {
    const p=validateGBMParameters(parameters);
    if(!Array.isArray(paths)||paths.length!==p.pathCount)invalid('Paths must match the declared number of trajectories.');
    const values=[];let checked=0;
    for(let id=0;id<paths.length;id++){
      const path=paths[id];
      if(!path||!path.parameters||path.id!==id||!Array.isArray(path.values)||path.values.length!==p.steps+1||!Array.isArray(path.times)||path.times.length!==p.steps+1)invalid('Incomplete or inconsistent trajectory.');
      for(let i=0;i<path.values.length;i++) {
        positive(path.values[i],'Path value');normal(path.values[i],'Path value');
        if(path.times[i] !== (i===p.steps?p.horizon:i*(p.horizon/p.steps)))invalid('Trajectory time grid is inconsistent.');
        if(++checked%limits.yieldEvery===0)yield;
      }
      if(path.values[0]!==p.initialValue||path.initialValue!==p.initialValue||path.finalValue!==path.values[p.steps])invalid('Trajectory endpoints are inconsistent.');
      for(const key of ['initialValue','drift','volatility','horizon','steps'])if(path.parameters[key]!==p[key])invalid('Trajectory parameters are inconsistent.');
      for(const key of ['seed','pathCount'])if(path.parameters[key]!==undefined&&path.parameters[key]!==p[key])invalid('Trajectory metadata are inconsistent.');
      values.push(path.finalValue);
    }
    const mean=meanOf(values);let minimum=values[0],maximum=values[0];
    for(const x of values){minimum=Math.min(minimum,x);maximum=Math.max(maximum,x);}
    let variance=null,standardDeviation=null;
    if(values.length>1){
      const sum=accumulator();for(const x of values){const deviation=(x-mean)/maximum;sum.add(product(deviation,deviation,'Scaled squared residual'));}
      variance=sum.value===0?0:exponential(2*Math.log(maximum)+Math.log(sum.value/(values.length-1)),'Sample variance');
      standardDeviation=Math.sqrt(variance);
    }
    const theory=gbmTheoreticalMoments(p.initialValue,p.drift,p.volatility,p.horizon);
    const relativeMeanError=normal((mean-theory.mean)/theory.mean,'Relative mean error',true);
    const relativeVarianceError=variance===null||theory.variance===0?null:normal((variance-theory.variance)/theory.variance,'Relative variance error',true);
    return Object.freeze({pathCount:values.length,mean,variance,standardDeviation,minimum,maximum,
      theoreticalMean:theory.mean,theoreticalVariance:theory.variance,theoreticalStandardDeviation:theory.standardDeviation,
      relativeMeanError,relativeVarianceError,varianceConvention:'sample (M-1)',varianceStatus:variance===null?'Undefined':'Defined'});
  }
  const summarizeGBMEnsemble = (paths, parameters) => drain(generateSummary(paths, parameters));
  function* generateEnsemble(parameters) {
    const p=validateGBMParameters(parameters),times=grid(p.horizon,p.steps),paths=[];
    gbmTheoreticalMoments(p.initialValue,p.drift,p.volatility,p.horizon);
    const logResolution=requireSpreadResolution(p.initialValue,p.drift,p.volatility,p.horizon);
    for(let id=0;id<p.pathCount;id++){
      paths.push(yield* generatePath(p,times,createSeededRandom(p.seed,id),id));
      // Bound the uninterrupted work even when paths have few time steps.
      if((id+1)%Math.max(1,Math.floor(limits.yieldEvery/p.steps))===0)yield;
    }
    yield;
    const summary=yield* generateSummary(paths,p),empiricalMeans=[],theoreticalMeans=[];
    for(let i=0;i<=p.steps;i++){
      empiricalMeans.push(meanOf(paths.map(path=>path.values[i])));
      theoreticalMeans.push(relativeValue(p.initialValue,product(p.drift,times[i],'Theoretical mean log-growth')));
      if((i+1)%Math.max(1,Math.floor(limits.yieldEvery/p.pathCount))===0)yield;
    }
    const displayedPathCount=Math.min(limits.chartPaths,p.pathCount,Math.max(1,Math.floor(limits.chartPathPoints/(p.steps+1))));
    const series=[];
    for(let id=0;id<displayedPathCount;id++)series.push(Object.freeze({label:`Path ${id+1}`,role:'path',pathId:id,data:Object.freeze(times.map((x,i)=>Object.freeze({x,y:paths[id].values[i]})))}));
    for(const [label,role,values]of [['Theoretical mean','theory',theoreticalMeans],['Empirical mean (all paths)','empirical',empiricalMeans]]) {
      series.push(Object.freeze({label,role,data:Object.freeze(times.map((x,i)=>Object.freeze({x,y:values[i]})))}));
    }
    return Object.freeze({status:'Valid',complete:true,parameters:p,times,paths:Object.freeze(paths),summary,
      empiricalMeans:Object.freeze(empiricalMeans),theoreticalMeans:Object.freeze(theoreticalMeans),displayedPathCount,
      chartSeries:Object.freeze(series),diagnostics:Object.freeze({scheme:'exact log transition',normalDraws:p.volatility===0?0:p.steps*p.pathCount,logResolution})});
  }
  /** Pure synchronous ensemble sampler: Valid complete paths, terminal summary, both mean grids and chart series.
   * Never commits application state. Failures throw Invalid or Unavailable errors without partial results. */
  const simulateGBMEnsemble = parameters => drain(generateEnsemble(parameters));
  let lastGBMResult=null,revision=0;
  function abortError(){const error=new Error('Simulation cancelled. The previous valid results were preserved.');error.name='AbortError';error.status='Cancelled';return error;}
  /** Yielding state transaction. Results commit only after generation, statistics and chart preparation.
   * options.yieldControl: optional async scheduler; options.isCancelled: optional predicate.
   * Cancellation rejects with AbortError. lastGBMResult changes only on a complete Valid result. */
  async function runGBMSimulationAsync(parameters, options={}) {
    const token=++revision,generator=generateEnsemble(parameters),schedule=options.yieldControl||(()=>new Promise(resolve=>setTimeout(resolve,0)));
    const check=()=>{if(token!==revision||options.isCancelled?.())throw abortError();};let step;
    do{check();step=generator.next();if(!step.done)await schedule();}while(!step.done);
    check();lastGBMResult=step.value;return step.value;
  }
  function cancelGBMSimulation(){revision++;return lastGBMResult;}
  function resetGBMSimulation(options){return runGBMSimulationAsync(defaults,options);}
  return Object.freeze({academicHomework:10,step:2,totalSteps:8,limits,defaults,NumericalError,
    validateGBMParameters,createSeededRandom,sampleStandardNormal,gbmExactStep,simulateGBMPath,
    simulateGBMEnsemble,gbmTheoreticalMoments,summarizeGBMEnsemble,runGBMSimulationAsync,cancelGBMSimulation,resetGBMSimulation,
    get lastGBMResult(){return lastGBMResult;} });
})();

if(typeof document!=='undefined'&&document.getElementById('gbm-form'))initializeGBMUI();

function initializeGBMUI(){
  const api=StochasticProcessesHW10,byId=id=>document.getElementById(id);
  const fields={initialValue:'gbm-initial',drift:'gbm-drift',volatility:'gbm-volatility',horizon:'gbm-horizon',steps:'gbm-steps',pathCount:'gbm-paths',seed:'gbm-seed'};
  const format=value=>value===null?'Undefined':Number(value.toPrecision(12)).toString();
  let chart=null,token=0,running=false;
  function controls(p){for(const [key,id]of Object.entries(fields))byId(id).value=p[key];}
  function busy(value){running=value;byId('gbm-run').disabled=value;byId('gbm-cancel').disabled=!value;byId('gbm-form').setAttribute('aria-busy',String(value));}
  function feedback(status,message){byId('gbm-operation-status').textContent=status;byId('gbm-feedback').textContent=message;}
  function read(){const p={};for(const [key,id]of Object.entries(fields)){
    const text=byId(id).value.trim();if(!text)throw Object.assign(new RangeError('Every parameter needs an explicit numeric value.'),{status:'Invalid'});p[key]=Number(text);
  }return api.validateGBMParameters(p);}
  function chartFor(result){
    byId('gbm-chart-warning').textContent='';
    try{
      chart?.destroy();chart=null;if(typeof Chart==='undefined')throw new Error('Chart.js is unavailable.');
      Chart.getChart('gbm-chart')?.destroy();
      const datasets=result.chartSeries.map((s,i)=>({label:s.label,data:s.data.map(p=>({...p})),showLine:true,
        borderColor:s.role==='theory'?'#b42332':s.role==='empirical'?'#253044':`hsl(${i*137.508%360},65%,42%)`,
        borderWidth:s.role==='path'?1.5:3,borderDash:s.role==='theory'?[7,4]:[],pointRadius:0,pointHitRadius:4,tension:0}));
      chart=new Chart(byId('gbm-chart'),{type:'scatter',data:{datasets},options:{responsive:true,maintainAspectRatio:false,
        animation:false,parsing:false,normalized:true,plugins:{legend:{position:'top'},title:{display:true,text:'GBM paths and ensemble means'}},
        scales:{x:{type:'linear',title:{display:true,text:'Time'}},y:{type:'linear',title:{display:true,text:'Process value S_t'}}}}});
    }catch(error){
      chart?.destroy();chart=null;if(typeof Chart!=='undefined')Chart.getChart('gbm-chart')?.destroy();
      byId('gbm-chart-warning').textContent='The chart is unavailable. Simulation results, statistics and tables remain available.';
    }
  }
  function table(bodyId,rows){const fragment=document.createDocumentFragment();for(const row of rows){const tr=document.createElement('tr');for(const value of row){const td=document.createElement('td');td.textContent=String(value);tr.append(td);}fragment.append(tr);}return [byId(bodyId),fragment];}
  function render(result){
    const p=result.parameters,s=result.summary,path=result.paths[0];
    const observations=path.values.slice(0,api.limits.tableRows).map((value,i)=>[i,format(result.times[i]),format(value)]);
    const terminals=result.paths.slice(0,api.limits.terminalRows).map(path=>[path.id+1,format(path.initialValue),format(path.finalValue)]);
    const fragments=[table('gbm-observations-body',observations),table('gbm-terminal-body',terminals)];
    for(const key of ['pathCount','mean','variance','standardDeviation','minimum','maximum','theoreticalMean','theoreticalVariance','theoreticalStandardDeviation','relativeMeanError','relativeVarianceError'])byId('gbm-stat-'+key).textContent=format(s[key]);
    byId('gbm-model-status').textContent=result.status;
    byId('gbm-active').textContent=`Active synthetic simulation: S₀=${format(p.initialValue)}, μ=${format(p.drift)}, σ=${format(p.volatility)}, T=${format(p.horizon)}, N=${p.steps}, M=${p.pathCount}, seed=${p.seed}.`;
    byId('gbm-table-note').textContent=`Showing the first ${observations.length} of ${p.steps+1} grid observations for Path 1. All observations are retained.`;
    byId('gbm-terminal-note').textContent=`Showing the first ${terminals.length} of ${p.pathCount} terminal values. All ${p.pathCount} paths contribute to the statistics and empirical mean.`;
    byId('gbm-plot-note').textContent=`Showing the first ${result.displayedPathCount} of ${p.pathCount} paths and two ensemble mean curves, with all ${p.steps+1} grid points per curve. The path display budget is 20000 points; the two mean curves are additional. Linear segments connect grid observations for display, not the exact continuous Brownian path between them. No spline interpolation is used.`;
    byId('gbm-interpretation').textContent=p.volatility===0
      ? 'Volatility is zero: every path is the deterministic S₀ exp(μt), with no random variability. The sample variance is zero for multiple paths, and Undefined for one path. Relative variance error is Undefined because the theoretical variance is zero.'
      : 'GBM has multiplicative noise and positive states. Drift controls the theoretical mean; volatility controls dispersion. Log-returns over equal intervals are Gaussian in this model. Individual paths can differ substantially from the theoretical mean, and finite ensembles have sampling fluctuations. This simulation illustrates the formulas; it is not their proof.';
    for(const [body,fragment]of fragments)body.replaceChildren(fragment);
    chartFor(result);
  }
  async function run(p){
    const current=++token;busy(true);feedback('Running','Generating a complete ensemble. Previous results remain visible until the new run succeeds.');
    try{const result=await api.runGBMSimulationAsync(p);if(current!==token)return;render(result);feedback('Valid','Simulation completed. Statistics and both tables use the same complete ensemble.');}
    catch(error){if(current!==token)return;feedback(error.status||'Unavailable',`${error.status||'Unavailable'}: ${error.message} Previous valid results were preserved.`);}
    finally{if(current===token)busy(false);}
  }
  byId('gbm-form').addEventListener('submit',event=>{
    event.preventDefault();if(running)return;
    try{const p=read();void run(p);}catch(error){feedback(error.status||'Invalid',`${error.status||'Invalid'}: ${error.message} Previous valid results were preserved.`);}
  });
  byId('gbm-cancel').addEventListener('click',()=>{token++;api.cancelGBMSimulation();busy(false);feedback('Cancelled','Simulation cancelled. Previous valid results were preserved.');});
  byId('gbm-reset').addEventListener('click',()=>{token++;api.cancelGBMSimulation();controls(api.defaults);void run(api.defaults);});
  for(const id of Object.values(fields))byId(id).addEventListener('input',()=>{
    if(running){token++;api.cancelGBMSimulation();busy(false);feedback('Cancelled','Parameters changed; pending work was cancelled. Displayed results still use the last valid parameters.');}
    else feedback('Pending','Parameter edits are not applied yet. Displayed results still use the last valid parameters.');
  });
  controls(api.defaults);void run(api.defaults);
}
