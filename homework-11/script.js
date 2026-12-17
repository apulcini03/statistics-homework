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
  const ouDefaults = Object.freeze({initialValue:5,meanReversion:1.5,equilibrium:0,volatility:1,horizon:5,steps:500,pathCount:1000,seed:42});
  const ouLimits = Object.freeze({maxStateMagnitude:1e100,minMeanReversion:1e-8,maxMeanReversion:1e6,maxVolatility:1e100});
  function ouCore(initialValue,meanReversion,equilibrium,volatility){
    finite(initialValue,'Initial value');positive(meanReversion,'Mean-reversion speed');finite(equilibrium,'Equilibrium');
    finite(volatility,'Noise intensity');if(volatility<0)invalid('Noise intensity must be nonnegative.');
    normal(initialValue,'Initial value',true);normal(equilibrium,'Equilibrium',true);
  }
  /** OU parameter validation shares GBM's time-grid, workload and uint32 seed limits. */
  function validateOUParameters(p){
    if(!p||typeof p!=='object')invalid('OU parameters are required.');
    const {initialValue,meanReversion,equilibrium,volatility,horizon,steps,pathCount,seed}=p;
    ouCore(initialValue,meanReversion,equilibrium,volatility);positive(horizon,'Time horizon');
    if(Math.abs(initialValue)>ouLimits.maxStateMagnitude||Math.abs(equilibrium)>ouLimits.maxStateMagnitude)invalid('Initial value and equilibrium must lie between -1e100 and 1e100.');
    if(meanReversion<ouLimits.minMeanReversion||meanReversion>ouLimits.maxMeanReversion)invalid('Mean-reversion speed must lie between 1e-8 and 1e6.');
    if(volatility>ouLimits.maxVolatility)invalid('Noise intensity must not exceed 1e100.');
    if(horizon<limits.minHorizon||horizon>limits.maxHorizon)invalid('Time horizon must lie between 0.000001 and 100.');
    integer(steps,1,limits.maxSteps,'Time steps');integer(pathCount,1,limits.maxPaths,'Number of paths');integer(seed,0,0xffffffff,'Random seed');
    if(steps*pathCount>limits.maxTransitions)invalid('Number of paths × time steps must not exceed 1000000.');
    return Object.freeze({initialValue,meanReversion,equilibrium,volatility,horizon,steps,pathCount,seed});
  }
  // Stable convex relaxation: retain tiny changes near t=0 without subtracting nearly equal exponentials.
  function ouMean(current,theta,equilibrium,time){
    if(time===0||current===equilibrium)return current;
    const x=theta*time,decay=Math.exp(-x),relaxation=-Math.expm1(-x),difference=current-equilibrium;
    if(decay===0&&equilibrium===0&&current!==0)throw new NumericalError('The nonzero OU mean underflows the representable range.');
    const value=Number.isFinite(difference)
      ? (relaxation<0.5?current-relaxation*difference:equilibrium+decay*difference)
      : decay*current+relaxation*equilibrium;
    return normal(value,'OU conditional mean',true);
  }
  // q = sigma² * time * phi(2*theta*time). The small-x branch includes the x->0 limit;
  // the logarithmic large-x branch avoids squaring sigma or overflowing 2*theta.
  function ouVariance(theta,volatility,time){
    if(volatility===0||time===0)return 0;
    const x=theta*time;
    const logIntegral=x<0.25
      ? Math.log(time)+Math.log(x===0?1:-Math.expm1(-2*x)/(2*x))
      : Math.log(-Math.expm1(-2*x))-Math.LN2-Math.log(theta);
    return exponential(2*Math.log(volatility)+logIntegral,'OU variance');
  }
  function ouCoefficients(theta,volatility,dt){
    const variance=ouVariance(theta,volatility,dt);
    return Object.freeze({decay:Math.exp(-theta*dt),variance,standardDeviation:Math.sqrt(variance)});
  }
  function ouTransition(current,theta,equilibrium,dt,z,coefficients){
    const mean=ouMean(current,theta,equilibrium,dt);
    const noise=product(coefficients.standardDeviation,z,'OU innovation');
    return normal(mean+noise,'OU process value',true);
  }
  /** Pure exact transition with an externally supplied standard-normal draw; signed states are allowed. */
  function ouExactStep(current,meanReversion,equilibrium,volatility,dt,normalDraw){
    ouCore(current,meanReversion,equilibrium,volatility);positive(dt,'Time step');normal(dt,'Time step');finite(normalDraw,'Normal draw');
    return ouTransition(current,meanReversion,equilibrium,dt,normalDraw,ouCoefficients(meanReversion,volatility,dt));
  }
  /** Deterministic initial state; finite-time and stationary moments are deliberately distinct. */
  function ouTheoreticalMoments(initialValue,meanReversion,equilibrium,volatility,time){
    ouCore(initialValue,meanReversion,equilibrium,volatility);finite(time,'Time');if(time<0)invalid('Time must be nonnegative.');
    const mean=ouMean(initialValue,meanReversion,equilibrium,time),variance=ouVariance(meanReversion,volatility,time);
    const stationaryVariance=volatility===0?0:exponential(2*Math.log(volatility)-Math.LN2-Math.log(meanReversion),'OU stationary variance');
    return Object.freeze({mean,variance,standardDeviation:Math.sqrt(variance),equilibrium,stationaryVariance,
      stationaryStandardDeviation:Math.sqrt(stationaryVariance),halfLife:normal(Math.LN2/meanReversion,'OU half-life')});
  }
  function ouRoundingAllowance(current,theta,equilibrium,dt){
    const x=theta*dt;
    return 8*Number.EPSILON*Math.max(Math.abs(current*Math.exp(-x)),Math.abs(equilibrium*(-Math.expm1(-x))));
  }
  function ouResolution(p,coefficients){
    // Eight ulps of the state scale is a conservative operation-roundoff allowance,
    // not a variance clamp. Reject unresolved stochastic innovations before publishing.
    const dt=p.horizon/p.steps;
    const tolerance=ouRoundingAllowance(p.initialValue,p.meanReversion,p.equilibrium,dt);
    if(p.volatility>0&&coefficients.standardDeviation<=tolerance)throw new NumericalError('OU innovations are below the reliable state rounding resolution.');
    return tolerance;
  }
  function* generateOUPath(p,times,rng,id,coefficients){
    if(typeof rng!=='function')invalid('A random-number function is required.');
    const values=[p.initialValue],dt=p.horizon/p.steps;let normalDraws=0;
    for(let i=1;i<=p.steps;i++){
      let value;
      if(p.volatility===0)value=ouMean(p.initialValue,p.meanReversion,p.equilibrium,times[i]);
      else{
        const current=values[i-1];
        if(coefficients.standardDeviation<=ouRoundingAllowance(current,p.meanReversion,p.equilibrium,dt))throw new NumericalError('OU innovations are unresolved at the current state scale.');
        value=ouTransition(current,p.meanReversion,p.equilibrium,dt,sampleStandardNormal(rng),coefficients);normalDraws++;
      }
      values.push(value);if(i%limits.yieldEvery===0)yield;
    }
    return Object.freeze({id,parameters:p,times,values:Object.freeze(values),initialValue:p.initialValue,finalValue:values[values.length-1],
      diagnostics:Object.freeze({scheme:'exact OU transition',normalDraws,uniformDraws:2*normalDraws,conditionalVariance:coefficients.variance,decay:coefficients.decay})});
  }
  /** Pure path sampler; uses the same injected-RNG and immutable path conventions as GBM. */
  function simulateOUPath(initialValue,meanReversion,equilibrium,volatility,horizon,steps,rng){
    ouCore(initialValue,meanReversion,equilibrium,volatility);
    const times=grid(horizon,steps),p=Object.freeze({initialValue,meanReversion,equilibrium,volatility,horizon,steps});
    const coefficients=ouCoefficients(meanReversion,volatility,horizon/steps);ouResolution(p,coefficients);
    return drain(generateOUPath(p,times,rng,rng?.streamId??0,coefficients));
  }
  function signedMean(values){
    let scale=0;for(const value of values)scale=Math.max(scale,Math.abs(value));if(scale===0)return 0;
    const total=accumulator(),anchor=values[0];
    let minimum=anchor,maximum=anchor;for(const value of values){minimum=Math.min(minimum,value);maximum=Math.max(maximum,value);}
    if(maximum-minimum<=scale){
      for(const value of values)total.add((value-anchor)/scale);
      return normal(anchor+scale*(total.value/values.length),'OU empirical mean',true);
    }
    for(const value of values)total.add(value/scale-anchor/scale);
    return normal(scale*(anchor/scale+total.value/values.length),'OU empirical mean',true);
  }
  /** Complete-path validation and signed, scaled sample moments; no partial-path summaries. */
  function* generateOUSummary(paths,parameters){
    const p=validateOUParameters(parameters);if(!Array.isArray(paths)||paths.length!==p.pathCount)invalid('Paths must match the declared number of trajectories.');
    const values=[];let checked=0;
    for(let id=0;id<paths.length;id++){
      const path=paths[id];
      if(!path||path.id!==id||!path.parameters||!Array.isArray(path.values)||!Array.isArray(path.times)||path.values.length!==p.steps+1||path.times.length!==p.steps+1)invalid('Incomplete or inconsistent OU trajectory.');
      for(let i=0;i<path.values.length;i++){
        finite(path.values[i],'OU path value');normal(path.values[i],'OU path value',true);
        if(path.times[i] !== (i===p.steps?p.horizon:i*(p.horizon/p.steps)))invalid('OU trajectory time grid is inconsistent.');
        if(++checked%limits.yieldEvery===0)yield;
      }
      if(path.initialValue!==p.initialValue||path.values[0]!==p.initialValue||path.finalValue!==path.values[p.steps])invalid('OU trajectory endpoints are inconsistent.');
      for(const key of ['initialValue','meanReversion','equilibrium','volatility','horizon','steps'])if(path.parameters[key]!==p[key])invalid('OU trajectory parameters are inconsistent.');
      for(const key of ['seed','pathCount'])if(path.parameters[key]!==undefined&&path.parameters[key]!==p[key])invalid('OU trajectory metadata are inconsistent.');
      values.push(path.finalValue);
    }
    const mean=signedMean(values);let minimum=values[0],maximum=values[0],scale=0;
    for(const value of values){minimum=Math.min(minimum,value);maximum=Math.max(maximum,value);scale=Math.max(scale,Math.abs(value));}
    let variance=null,standardDeviation=null;
    if(values.length>1){
      const squares=accumulator();if(scale!==0)for(const value of values){const difference=value-mean,residual=Number.isFinite(difference)?difference/scale:value/scale-mean/scale;squares.add(product(residual,residual,'OU scaled squared residual'));}
      variance=squares.value===0?0:exponential(2*Math.log(scale)+Math.log(squares.value/(values.length-1)),'OU sample variance');standardDeviation=Math.sqrt(variance);
    }
    const theory=ouTheoreticalMoments(p.initialValue,p.meanReversion,p.equilibrium,p.volatility,p.horizon);
    return Object.freeze({pathCount:values.length,mean,variance,standardDeviation,minimum,maximum,
      theoreticalMean:theory.mean,theoreticalVariance:theory.variance,theoreticalStandardDeviation:theory.standardDeviation,
      equilibrium:p.equilibrium,stationaryVariance:theory.stationaryVariance,stationaryStandardDeviation:theory.stationaryStandardDeviation,halfLife:theory.halfLife,
      meanError:normal(mean-theory.mean,'OU mean error',true),varianceError:variance===null?null:normal(variance-theory.variance,'OU variance error',true),
      varianceConvention:'sample (M-1)',varianceStatus:variance===null?'Undefined':'Defined'});
  }
  const summarizeOUEnsemble=(paths,parameters)=>drain(generateOUSummary(paths,parameters));
  function* generateOUEnsemble(parameters){
    const p=validateOUParameters(parameters),times=grid(p.horizon,p.steps),paths=[];
    ouTheoreticalMoments(p.initialValue,p.meanReversion,p.equilibrium,p.volatility,p.horizon);
    const coefficients=ouCoefficients(p.meanReversion,p.volatility,p.horizon/p.steps),roundingAllowance=ouResolution(p,coefficients);
    for(let id=0;id<p.pathCount;id++){
      paths.push(yield* generateOUPath(p,times,createSeededRandom(p.seed,id),id,coefficients));
      if((id+1)%Math.max(1,Math.floor(limits.yieldEvery/p.steps))===0)yield;
    }
    yield;
    const summary=yield* generateOUSummary(paths,p),empiricalMeans=[],theoreticalMeans=[];
    for(let i=0;i<=p.steps;i++){
      empiricalMeans.push(signedMean(paths.map(path=>path.values[i])));theoreticalMeans.push(ouMean(p.initialValue,p.meanReversion,p.equilibrium,times[i]));
      if((i+1)%Math.max(1,Math.floor(limits.yieldEvery/p.pathCount))===0)yield;
    }
    const displayedPathCount=Math.min(limits.chartPaths,p.pathCount,Math.max(1,Math.floor(limits.chartPathPoints/(p.steps+1)))),series=[];
    for(let id=0;id<displayedPathCount;id++)series.push(Object.freeze({label:`Path ${id+1}`,role:'path',pathId:id,data:Object.freeze(times.map((x,i)=>Object.freeze({x,y:paths[id].values[i]})))}));
    for(const [label,role,values]of [['Theoretical mean','theory',theoreticalMeans],['Empirical mean (all paths)','empirical',empiricalMeans],['Equilibrium m','equilibrium',times.map(()=>p.equilibrium)]]){
      series.push(Object.freeze({label,role,data:Object.freeze(times.map((x,i)=>Object.freeze({x,y:values[i]})))}));
    }
    return Object.freeze({status:'Valid',complete:true,parameters:p,times,paths:Object.freeze(paths),summary,empiricalMeans:Object.freeze(empiricalMeans),
      theoreticalMeans:Object.freeze(theoreticalMeans),displayedPathCount,chartSeries:Object.freeze(series),diagnostics:Object.freeze({scheme:'exact OU transition',normalDraws:p.volatility===0?0:p.steps*p.pathCount,roundingAllowance,conditionalVariance:coefficients.variance,decay:coefficients.decay})});
  }
  /** Pure synchronous sampler; independent of both application state transactions. */
  const simulateOUEnsemble=parameters=>drain(generateOUEnsemble(parameters));
  let lastOUResult=null,ouRevision=0;
  /** OU-only atomic transaction; shares the yielding protocol, never GBM's revision or state. */
  async function runOUSimulationAsync(parameters,options={}){
    const token=++ouRevision,generator=generateOUEnsemble(parameters),schedule=options.yieldControl||(()=>new Promise(resolve=>setTimeout(resolve,0)));
    const check=()=>{if(token!==ouRevision||options.isCancelled?.())throw abortError();};let step;
    do{check();step=generator.next();if(!step.done)await schedule();}while(!step.done);
    check();lastOUResult=step.value;return step.value;
  }
  function cancelOUSimulation(){ouRevision++;return lastOUResult;}
  function resetOUSimulation(options){return runOUSimulationAsync(ouDefaults,options);}

  const comparisonLimits=Object.freeze({maxTransitions:limits.maxTransitions,maxDisplayedPairs:5,maxIndividualChartPoints:2*(limits.maxSteps+1)});
  const comparisonDefaults=Object.freeze({horizon:5,steps:500,pathCount:200,seed:42,
    gbm:Object.freeze({initialValue:100,drift:0.05,volatility:0.2}),
    ou:Object.freeze({initialValue:5,meanReversion:1.5,equilibrium:0,volatility:1})});
  const comparisonConfigurations=Object.freeze({default:comparisonDefaults,
    faster:Object.freeze({...comparisonDefaults,ou:Object.freeze({...comparisonDefaults.ou,meanReversion:3})})});
  /** Validate both model parameter sets and the COMBINED cost, 2*M*N <= maxTransitions. */
  function validateComparisonParameters(parameters){
    if(!parameters||typeof parameters!=='object'||!parameters.gbm||!parameters.ou)invalid('Common, GBM and OU parameters are required.');
    const {horizon,steps,pathCount,seed}=parameters,common={horizon,steps,pathCount,seed};
    const g=validateGBMParameters({...parameters.gbm,...common}),o=validateOUParameters({...parameters.ou,...common});
    if(2*steps*pathCount>limits.maxTransitions)invalid('The combined GBM and OU workload, 2 × paired paths × time steps, must not exceed 1000000 transitions.');
    return Object.freeze({...common,gbm:Object.freeze({initialValue:g.initialValue,drift:g.drift,volatility:g.volatility}),
      ou:Object.freeze({initialValue:o.initialValue,meanReversion:o.meanReversion,equilibrium:o.equilibrium,volatility:o.volatility})});
  }
  function comparisonModelParameters(p,kind){return Object.freeze({...p[kind],horizon:p.horizon,steps:p.steps,pathCount:p.pathCount,seed:p.seed});}
  /** Exact marginal moments; shared random inputs do not change either marginal law. */
  function compareTheoreticalMoments(parameters,time){
    const p=validateComparisonParameters(parameters);finite(time,'Time');if(time<0)invalid('Time must be nonnegative.');
    const g=p.gbm,o=p.ou;
    return Object.freeze({time,gbm:gbmTheoreticalMoments(g.initialValue,g.drift,g.volatility,time),
      ou:ouTheoreticalMoments(o.initialValue,o.meanReversion,o.equilibrium,o.volatility,time)});
  }
  function comparisonShape(result){
    if(!result||result.complete!==true)invalid('A complete paired simulation is required.');
    const p=validateComparisonParameters(result.parameters);
    if(!Array.isArray(result.times)||result.times.length!==p.steps+1||!Array.isArray(result.pairs)||result.pairs.length!==p.pathCount)invalid('Incomplete paired trajectories.');
    for(let i=0;i<result.times.length;i++)if(result.times[i] !== (i===p.steps?p.horizon:i*(p.horizon/p.steps)))invalid('The comparison grid is inconsistent.');
    for(let id=0;id<result.pairs.length;id++){
      const pair=result.pairs[id];if(!pair||pair.id!==id||!Array.isArray(pair.normals)||pair.normals.length!==p.steps)invalid('Incomplete or inconsistent paired innovations.');
      for(const kind of ['gbm','ou']){
        const path=pair[kind];if(!path||path.id!==id||!Array.isArray(path.values)||path.values.length!==p.steps+1||!Array.isArray(path.times)||path.times.length!==p.steps+1)invalid('Incomplete paired path.');
      }
    }
    return p;
  }
  function* generateComparisonSummary(result){
    const p=comparisonShape(result);let checked=0;
    for(const pair of result.pairs)for(const z of pair.normals){finite(z,'Paired normal draw');if(++checked%limits.yieldEvery===0)yield;}
    const g=yield* generateSummary(result.pairs.map(pair=>pair.gbm),comparisonModelParameters(p,'gbm'));
    const o=yield* generateOUSummary(result.pairs.map(pair=>pair.ou),comparisonModelParameters(p,'ou'));
    return Object.freeze({gbm:Object.freeze({...g,initialValue:p.gbm.initialValue}),ou:Object.freeze({...o,initialValue:p.ou.initialValue})});
  }
  /** Reuse the original model summaries, including their M-1 convention and M=1 nulls. */
  const summarizeGBMOUComparison=result=>drain(generateComparisonSummary(result));
  function* generateComparisonSeries(result){
    const p=comparisonShape(result),means={gbm:[],ou:[]},theory={gbm:[],ou:[]};
    for(let i=0;i<=p.steps;i++){
      const g=[],o=[];
      for(const pair of result.pairs){
        if(pair.gbm.times[i]!==result.times[i]||pair.ou.times[i]!==result.times[i])invalid('A paired path uses an inconsistent grid.');
        positive(pair.gbm.values[i],'GBM path value');normal(pair.gbm.values[i],'GBM path value');finite(pair.ou.values[i],'OU path value');normal(pair.ou.values[i],'OU path value',true);g.push(pair.gbm.values[i]);o.push(pair.ou.values[i]);
      }
      means.gbm.push(meanOf(g));means.ou.push(signedMean(o));
      const moments=compareTheoreticalMoments(p,result.times[i]);theory.gbm.push(moments.gbm.mean);theory.ou.push(moments.ou.mean);
      if((i+1)%Math.max(1,Math.floor(limits.yieldEvery/p.pathCount))===0)yield;
    }
    // Limit only the displayed pairs. Every point of each selected path is retained.
    const displayedPairCount=Math.min(comparisonLimits.maxDisplayedPairs,p.pathCount,Math.max(1,Math.floor(comparisonLimits.maxIndividualChartPoints/(2*(p.steps+1)))));
    const series={gbm:[],ou:[]};
    for(const kind of ['gbm','ou']){
      for(let id=0;id<displayedPairCount;id++)series[kind].push(Object.freeze({label:`Pair ${id+1}`,role:'path',pairId:id,
        data:Object.freeze(result.times.map((x,i)=>Object.freeze({x,y:result.pairs[id][kind].values[i]})))}));
      for(const [label,role,values]of [['Theoretical mean','theory',theory[kind]],['Empirical mean (all pairs)','empirical',means[kind]]]){
        series[kind].push(Object.freeze({label,role,data:Object.freeze(result.times.map((x,i)=>Object.freeze({x,y:values[i]})))}));
      }
      if(kind==='ou')series.ou.push(Object.freeze({label:'Equilibrium m',role:'equilibrium',data:Object.freeze(result.times.map(x=>Object.freeze({x,y:p.ou.equilibrium})))}));
      Object.freeze(series[kind]);Object.freeze(means[kind]);Object.freeze(theory[kind]);
    }
    const momentRows=Object.freeze([0,0.25,0.5,0.75,1].map(fraction=>compareTheoreticalMoments(p,fraction*p.horizon)));
    return Object.freeze({gbm:series.gbm,ou:series.ou,displayedPairCount,empiricalMeans:Object.freeze(means),theoreticalMeans:Object.freeze(theory),momentRows});
  }
  const buildGBMOUComparisonSeries=result=>drain(generateComparisonSeries(result));
  function* generatePairedGBMOU(parameters){
    const p=validateComparisonParameters(parameters),times=grid(p.horizon,p.steps),dt=p.horizon/p.steps;
    const g=comparisonModelParameters(p,'gbm'),o=comparisonModelParameters(p,'ou'),pairs=[];
    compareTheoreticalMoments(p,p.horizon);requireSpreadResolution(g.initialValue,g.drift,g.volatility,g.horizon);
    // Scalar exact-step evaluation needs resolvable innovations at EACH grid step.
    requireSpreadResolution(g.initialValue,g.drift,g.volatility,dt);
    const coefficients=ouCoefficients(o.meanReversion,o.volatility,dt);ouResolution(o,coefficients);
    for(let id=0;id<p.pathCount;id++){
      const rng=createSeededRandom(p.seed,id),normals=[],gv=[g.initialValue],ov=[o.initialValue];
      for(let i=1;i<=p.steps;i++){
        const z=sampleStandardNormal(rng);normals.push(z);
        if(o.volatility>0&&coefficients.standardDeviation<=ouRoundingAllowance(ov[i-1],o.meanReversion,o.equilibrium,dt))throw new NumericalError('OU innovations are unresolved at the current comparison state scale.');
        requireSpreadResolution(gv[i-1],g.drift,g.volatility,dt);
        gv.push(gbmExactStep(gv[i-1],g.drift,g.volatility,dt,z));
        ov.push(ouExactStep(ov[i-1],o.meanReversion,o.equilibrium,o.volatility,dt,z));
        if(i%Math.max(1,Math.floor(limits.yieldEvery/2))===0)yield;
      }
      const path=(parameters,values)=>Object.freeze({id,parameters,times,values:Object.freeze(values),initialValue:parameters.initialValue,finalValue:values[values.length-1],diagnostics:Object.freeze({scheme:'existing exact one-step API',sharedInnovations:true})});
      pairs.push(Object.freeze({id,normals:Object.freeze(normals),gbm:path(g,gv),ou:path(o,ov)}));
      if((id+1)%Math.max(1,Math.floor(limits.yieldEvery/(2*p.steps)))===0)yield;
    }
    const raw=Object.freeze({complete:true,parameters:p,times,pairs:Object.freeze(pairs)});yield;
    const summary=yield* generateComparisonSummary(raw),series=yield* generateComparisonSeries(raw);
    return Object.freeze({...raw,status:'Valid',summary,series,momentRows:series.momentRows,
      diagnostics:Object.freeze({coupling:'common random numbers: shared standard-normal grid innovations',normalDraws:p.steps*p.pathCount,uniformDraws:2*p.steps*p.pathCount,transitions:2*p.steps*p.pathCount})});
  }
  /** Pure paired sampler: original exact step APIs, one Gaussian per pair/step, no state writes. */
  const simulatePairedGBMOU=parameters=>drain(generatePairedGBMOU(parameters));
  let lastComparisonResult=null,comparisonRevision=0;
  /** Independent yielding transaction; GBM and OU standalone revisions are never touched. */
  async function runGBMOUComparisonAsync(parameters,options={}){
    const token=++comparisonRevision,generator=generatePairedGBMOU(parameters),schedule=options.yieldControl||(()=>new Promise(resolve=>setTimeout(resolve,0)));
    const check=()=>{if(token!==comparisonRevision||options.isCancelled?.())throw abortError();};let step;
    do{check();step=generator.next();if(!step.done)await schedule();}while(!step.done);
    check();lastComparisonResult=step.value;return step.value;
  }
  function cancelGBMOUComparison(){comparisonRevision++;return lastComparisonResult;}
  function resetGBMOUComparison(options){return runGBMOUComparisonAsync(comparisonDefaults,options);}

  const poissonLimitDefaults=Object.freeze({lambda1:2,lambda2:3,n:100,count1:1,count2:2});
  const poissonLimitLimits=Object.freeze({minLambda:1e-6,maxLambda:100,maxTrials:1000000000,maxCount:1000,maxRecurrenceTerms:100000});
  function pmfCount(count){return integer(count,0,Number.MAX_SAFE_INTEGER,'Count');}
  function pmfTrials(n){return integer(n,0,poissonLimitLimits.maxTrials,'Number of trials');}
  function logFactorialSmall(count){
    if(count>poissonLimitLimits.maxRecurrenceTerms)throw new NumericalError('PMF recurrence exceeds 100000 terms.');
    const sum=accumulator();for(let i=2;i<=count;i++)sum.add(Math.log(i));return sum.value;
  }
  /** Scalar Poisson supports the degenerate lambda=0 case; rare-category vectors require positive lambdas. */
  function logPoissonPMF(lambda,count){
    finite(lambda,'Poisson parameter');if(lambda<0)invalid('Poisson parameter must be nonnegative.');pmfCount(count);
    if(lambda===0)return count===0?0:-Infinity;
    return -lambda+(count===0?0:count*Math.log(lambda))-logFactorialSmall(count);
  }
  // Group n^k with p^k before summation; do not subtract huge log-factorials.
  // Reflect successes/failures so only min(j,n-j) recurrence terms are needed.
  function logBinomialPMF(n,probability,count){
    pmfTrials(n);finite(probability,'Binomial probability');pmfCount(count);
    if(probability<0||probability>1)invalid('Binomial probability must lie in [0,1].');
    if(count>n)return -Infinity;if(n===0)return 0;
    if(probability===0)return count===0?0:-Infinity;
    if(probability===1)return count===n?0:-Infinity;
    const reflect=count>n/2,k=reflect?n-count:count;
    const logSuccess=reflect?Math.log1p(-probability):Math.log(probability),logFailure=reflect?Math.log(probability):Math.log1p(-probability);
    const sum=accumulator();sum.add(k===0?0:k*(Math.log(n)+logSuccess)-logFactorialSmall(k));
    for(let r=0;r<k;r++)sum.add(Math.log1p(-r/n));
    sum.add((n-k)*logFailure);return sum.value;
  }
  function rareParameters(n,lambdas){
    pmfTrials(n);if(!Array.isArray(lambdas)||lambdas.length!==2)invalid('Exactly two positive rare-category parameters are required.');
    for(const lambda of lambdas){positive(lambda,'Rare-category lambda');if(lambda>n)invalid('Number of trials must be at least the sum of lambdas.');}
    const total=accumulator();for(const lambda of lambdas)total.add(lambda);const sum=total.value;
    if(sum>n)invalid('Number of trials must be at least lambda1 + lambda2.');
    if(sum===Math.max(...lambdas))throw new NumericalError('The positive rare-category sum is not resolved reliably.');
    const probabilities=lambdas.map(lambda=>lambda/n);if(probabilities.some(value=>value===0))throw new NumericalError('A positive category probability underflows.');
    return {sum,probabilities};
  }
  function rareCounts(counts){if(!Array.isArray(counts)||counts.length!==2)invalid('Exactly two counts are required.');for(const count of counts)pmfCount(count);}
  /** Joint finite-n mass via the centered falling-factor ratio, with explicit p0=0 handling. */
  function logMultinomialRareJointPMF(n,lambdas,counts){
    const {sum}=rareParameters(n,lambdas);rareCounts(counts);
    if(counts.some(count=>count>n)||counts[0]+counts[1]>n)return -Infinity;
    const totalCount=counts[0]+counts[1],residualCount=n-totalCount;
    if(sum===n&&residualCount>0)return -Infinity;
    if(totalCount>poissonLimitLimits.maxRecurrenceTerms)throw new NumericalError('Joint PMF recurrence exceeds 100000 terms.');
    const logMass=accumulator();
    for(let r=0;r<totalCount;r++)logMass.add(Math.log1p(-r/n));
    for(let i=0;i<2;i++)logMass.add(counts[i]===0?0:counts[i]*Math.log(lambdas[i])-logFactorialSmall(counts[i]));
    if(residualCount>0)logMass.add(residualCount*Math.log1p(-sum/n));
    return logMass.value;
  }
  function logPoissonLimitJointPMF(lambdas,counts){
    if(!Array.isArray(lambdas)||lambdas.length!==2)invalid('Exactly two positive lambdas are required.');rareCounts(counts);
    for(const lambda of lambdas)positive(lambda,'Rare-category lambda');
    const sum=accumulator();for(let i=0;i<2;i++)sum.add(logPoissonPMF(lambdas[i],counts[i]));return sum.value;
  }
  /** Finite logarithms preserve positive masses even when exp(logP) underflows.
   * A positive log no greater than 64 eps is corrected to zero as bounded rounding at P=1. */
  function probabilityRecord(logProbability){
    if(logProbability===-Infinity)return Object.freeze({value:0,logProbability,status:'Impossible'});
    if(!Number.isFinite(logProbability))throw new NumericalError('The log probability is not representable.');
    if(logProbability>0){if(logProbability<=64*Number.EPSILON)logProbability=0;else throw new NumericalError('A computed probability exceeds one beyond roundoff tolerance.');}
    const value=Math.exp(logProbability),status=value===0?'Underflow':value<minimumNormal?'Subnormal':'Represented';
    return Object.freeze({value,logProbability,status});
  }
  const poissonPMF=(lambda,count)=>probabilityRecord(logPoissonPMF(lambda,count)).value;
  const binomialPMF=(n,probability,count)=>probabilityRecord(logBinomialPMF(n,probability,count)).value;
  const multinomialRareJointPMF=(n,lambdas,counts)=>probabilityRecord(logMultinomialRareJointPMF(n,lambdas,counts)).value;
  const poissonLimitJointPMF=(lambdas,counts)=>probabilityRecord(logPoissonLimitJointPMF(lambdas,counts)).value;
  function multinomialRareMoments(n,lambdas){
    const {probabilities,sum}=rareParameters(n,lambdas),covariance=-(lambdas[0]/n)*lambdas[1];
    if(covariance===0)throw new NumericalError('The nonzero finite-n covariance underflows.');
    return Object.freeze({means:Object.freeze([...lambdas]),variances:Object.freeze(lambdas.map((lambda,i)=>lambda*(1-probabilities[i]))),
      covariance,covarianceLimit:0,probabilities:Object.freeze(probabilities),residualProbability:1-sum/n});
  }
  function validatePoissonLimitParameters(parameters){
    if(!parameters||typeof parameters!=='object')invalid('Poisson-limit parameters are required.');
    const {lambda1,lambda2,n,count1,count2}=parameters;
    for(const lambda of [lambda1,lambda2]){finite(lambda,'Lambda');if(lambda<poissonLimitLimits.minLambda||lambda>poissonLimitLimits.maxLambda)invalid('Each lambda must lie between 0.000001 and 100.');}
    integer(n,1,poissonLimitLimits.maxTrials,'Number of trials');integer(count1,0,poissonLimitLimits.maxCount,'First count');integer(count2,0,poissonLimitLimits.maxCount,'Second count');
    rareParameters(n,[lambda1,lambda2]);return Object.freeze({lambda1,lambda2,n,count1,count2});
  }
  function probabilityDifference(a,b){
    const high=Math.max(a.logProbability,b.logProbability),low=Math.min(a.logProbability,b.logProbability);
    const absoluteError=a.logProbability===b.logProbability?probabilityRecord(-Infinity):probabilityRecord(high+Math.log(-Math.expm1(low-high)));
    // Zero error is a represented numerical equality, not an impossible event.
    const error=absoluteError.status==='Impossible'?Object.freeze({...absoluteError,status:'Represented'}):absoluteError;
    const reliable=a.status==='Represented'||a.status==='Impossible';
    const relativeError=reliable&&b.status==='Represented'&&b.value>0?Math.exp(error.logProbability-b.logProbability):null;
    const ratio=a.status==='Represented'&&a.value>0&&b.status==='Represented'&&b.value>0?Math.exp(a.logProbability-b.logProbability):null;
    return {absoluteError:error,relativeError,ratio,
      relativeErrorStatus:relativeError!==null?'Defined':b.status==='Impossible'?'Undefined':'Unavailable',
      ratioStatus:ratio!==null?'Defined':b.status==='Impossible'?'Undefined':a.status==='Impossible'?'Not applicable':'Unavailable'};
  }
  function jointComparison(n,lambdas,counts){
    const multinomial=probabilityRecord(logMultinomialRareJointPMF(n,lambdas,counts)),poissonLimit=probabilityRecord(logPoissonLimitJointPMF(lambdas,counts));
    const marginalProduct=probabilityRecord(logBinomialPMF(n,lambdas[0]/n,counts[0])+logBinomialPMF(n,lambdas[1]/n,counts[1]));
    return Object.freeze({n,counts:Object.freeze([...counts]),lambdas:Object.freeze([...lambdas]),multinomial,poissonLimit,marginalProduct,...probabilityDifference(multinomial,poissonLimit),
      finiteFactorizationError:probabilityDifference(multinomial,marginalProduct).absoluteError});
  }
  function poissonLimitSummary(p){
    const lambdas=[p.lambda1,p.lambda2];return Object.freeze({moments:multinomialRareMoments(p.n,lambdas),selected:jointComparison(p.n,lambdas,[p.count1,p.count2])});
  }
  const summarizePoissonLimit=parameters=>poissonLimitSummary(validatePoissonLimitParameters(parameters));
  /** Deterministic analytical comparison: fixed lambdas/counts, no random sampling or renormalization. */
  function buildPoissonLimitComparison(parameters){
    const p=validatePoissonLimitParameters(parameters),lambdas=[p.lambda1,p.lambda2],counts=[p.count1,p.count2],summary=poissonLimitSummary(p);
    const minimum=Math.ceil(Math.max(p.lambda1+p.lambda2,p.count1+p.count2,1)),base=[10,20,50,100,500,1000];
    const compatible=base.filter(n=>n>=minimum),adapted=compatible.length!==base.length;
    if(adapted)for(const factor of [1,2,5,10,50,100])if(minimum*factor<=poissonLimitLimits.maxTrials)compatible.push(minimum*factor);
    if(p.n>=minimum)compatible.push(p.n);
    const ns=[...new Set(compatible)].sort((a,b)=>a-b);
    const convergenceRows=Object.freeze(ns.map(n=>Object.freeze({...jointComparison(n,lambdas,counts),p1:p.lambda1/n,p2:p.lambda2/n,covariance:-(p.lambda1/n)*p.lambda2})));
    const fixedCounts=[[0,0],[1,0],[0,1],[1,1],[2,1],counts],seen=new Set(),jointRows=[];
    for(const pair of fixedCounts){const key=pair.join(',');if(!seen.has(key)){seen.add(key);jointRows.push(jointComparison(p.n,lambdas,pair));}}
    const maximumCount=Math.ceil(p.lambda1+10*Math.sqrt(p.lambda1)+10),marginal=[];
    for(let count=0;count<=maximumCount;count++)marginal.push(Object.freeze({count,binomial:probabilityRecord(logBinomialPMF(p.n,p.lambda1/p.n,count)),poisson:probabilityRecord(logPoissonPMF(p.lambda1,count))}));
    const records=[summary.selected.multinomial,summary.selected.poissonLimit,summary.selected.marginalProduct,summary.selected.absoluteError,summary.selected.finiteFactorizationError,...convergenceRows.flatMap(row=>[row.multinomial,row.poissonLimit,row.absoluteError]),...jointRows.flatMap(row=>[row.multinomial,row.poissonLimit,row.absoluteError]),...marginal.flatMap(row=>[row.binomial,row.poisson])];
    return Object.freeze({status:'Valid',complete:true,parameters:p,summary,convergenceRows,jointRows:Object.freeze(jointRows),marginal:Object.freeze(marginal),maximumCount,
      grid:Object.freeze({minimum,adapted,selectedIncluded:p.n>=minimum}),numerical:Object.freeze({underflowCount:records.filter(record=>record.status==='Underflow').length,subnormalCount:records.filter(record=>record.status==='Subnormal').length})});
  }
  let lastPoissonLimitResult=null;
  function runPoissonLimitComparison(parameters){const result=buildPoissonLimitComparison(parameters);lastPoissonLimitResult=result;return result;}
  function resetPoissonLimitComparison(){return runPoissonLimitComparison(poissonLimitDefaults);}

  // Analytic probability bounds. These routines do not sample or modify simulation state.
  const inequalityDefaults=Object.freeze({distribution:'exponential',rate:1,probability:0.25,amplitude:2,center:0,threshold:2});
  const inequalityTolerance=64*Number.EPSILON;
  function nonnegative(value,name){finite(value,name);if(value<0)invalid(`${name} must be nonnegative.`);return value;}
  function probabilityParameter(p){finite(p,'Probability');if(p<0||p>1)invalid('Probability must lie in [0,1].');return p;}
  // Normal-range quantities are required for moments/bounds; probabilities retain log diagnostics.
  function boundResult(rawBound){normal(rawBound,'Raw bound',true);return Object.freeze({status:'Valid',rawBound,effectiveBound:Math.min(1,rawBound),informative:rawBound<1});}
  /** Markov requires a nonnegative random variable, not merely a nonnegative supplied mean. */
  function computeMarkovBound(mean,threshold){nonnegative(mean,'Mean');positive(threshold,'Threshold');if(mean===0)return boundResult(0);return boundResult(normal(mean/threshold,'Raw Markov bound'));}
  /** Reorder divisions before falling back to logarithms, avoiding a squared-threshold overflow. */
  function computeChebyshevBound(variance,threshold){
    nonnegative(variance,'Variance');positive(threshold,'Threshold');if(variance===0)return boundResult(0);
    let raw=(variance/threshold)/threshold;
    if(!Number.isFinite(raw)||raw<minimumNormal)raw=Math.exp(Math.log(variance)-2*Math.log(threshold));
    return boundResult(normal(raw,'Raw Chebyshev bound'));
  }
  function bernoulliMoments(probability){const p=probabilityParameter(probability),variance=p*(1-p);normal(variance,'Bernoulli variance',p===0||p===1);return Object.freeze({status:'Valid',mean:p,variance,standardDeviation:Math.sqrt(variance)});}
  function bernoulliUpperTail(probability,threshold){probabilityParameter(probability);positive(threshold,'Threshold');return threshold<=1?probability:0;}
  function bernoulliChebyshevTail(probability,threshold){
    const p=probabilityParameter(probability);positive(threshold,'Threshold');
    return (p>=threshold?1-p:0)+(1-p>=threshold?p:0);
  }
  function exponentialMoments(rate){positive(rate,'Rate');const mean=normal(1/rate,'Exponential mean'),variance=normal(mean*mean,'Exponential variance');return Object.freeze({status:'Valid',mean,variance,standardDeviation:mean});}
  function exponentialTailRecord(rate,threshold,centered){
    positive(rate,'Rate');positive(threshold,'Threshold');const q=rate*threshold;
    if(!Number.isFinite(q))throw new NumericalError('The exponential tail log probability is not representable.');
    if(q===0)throw new NumericalError('The scaled exponential threshold underflows.');
    if(!centered)return probabilityRecord(-q);
    if(q>=1)return probabilityRecord(-1-q);
    // F(1/rate-a) + S(1/rate+a); expm1 retains a small lower-tail probability.
    return probabilityRecord(Math.log(-Math.expm1(q-1)+Math.exp(-1-q)));
  }
  function exponentialUpperTail(rate,threshold){return exponentialTailRecord(rate,threshold,false).value;}
  function exponentialChebyshevTail(rate,threshold){return exponentialTailRecord(rate,threshold,true).value;}
  function validateInequalityParameters(parameters){
    if(!parameters||typeof parameters!=='object')invalid('Explicit experiment parameters are required.');
    const {distribution,threshold}=parameters;positive(threshold,'Threshold');
    if(!['bernoulli','exponential','sharp'].includes(distribution))invalid('Select a supported distribution.');
    const p={distribution,threshold};
    if(distribution==='exponential')p.rate=positive(parameters.rate,'Rate');
    else p.probability=probabilityParameter(parameters.probability);
    if(distribution==='sharp'){p.amplitude=positive(parameters.amplitude,'Support distance');p.center=finite(parameters.center===undefined?0:parameters.center,'Center');}
    return Object.freeze(p);
  }
  function analyticExperiment(parameters,chebyshev){
    const p=validateInequalityParameters(parameters);let moments,actual,support=null,description;
    if(p.distribution==='exponential'){
      moments=exponentialMoments(p.rate);actual=exponentialTailRecord(p.rate,p.threshold,chebyshev);
      description=`Exponential(rate=${p.rate}); scale=1/rate. `+(chebyshev?'For a < mean, actual probability is F(mean−a)+S(mean+a); otherwise only S(mean+a).':'Actual probability is exp(−rate × a).');
    }else if(p.distribution==='bernoulli'){
      moments=bernoulliMoments(p.probability);const value=chebyshev?bernoulliChebyshevTail(p.probability,p.threshold):bernoulliUpperTail(p.probability,p.threshold);
      actual=probabilityRecord(value===0?-Infinity:Math.log(value));support=Object.freeze([{value:0,probability:1-p.probability},{value:1,probability:p.probability}].map(Object.freeze));description=`Bernoulli(p=${p.probability}), support {0,1}. Inclusive event boundaries are used.`;
    }else{
      const w=p.probability,L=p.amplitude,center=chebyshev?p.center:0;
      if(chebyshev&&(!Number.isFinite(center-L)||!Number.isFinite(center+L)||Math.abs((center-(center-L))/L-1)>32*Number.EPSILON||Math.abs(((center+L)-center)/L-1)>32*Number.EPSILON))throw new NumericalError('The symmetric support is not distinguishable at this center.');
      const mean=chebyshev?center:(w===0?0:normal(w*L,'Sharp mean'));
      const variance=chebyshev?(w===0?0:exponential(Math.log(w)+2*Math.log(L),'Sharp variance')):(w===0||w===1?0:exponential(Math.log(w)+Math.log1p(-w)+2*Math.log(L),'Sharp variance'));
      moments=Object.freeze({status:'Valid',mean,variance,standardDeviation:Math.sqrt(variance)});
      support=Object.freeze((chebyshev?[{value:center-L,probability:w/2},{value:center,probability:1-w},{value:center+L,probability:w/2}]:[{value:0,probability:1-w},{value:L,probability:w}]).map(Object.freeze));
      const value=p.threshold<=L?w:0;actual=probabilityRecord(value===0?-Infinity:Math.log(value));
      description=chebyshev?'Symmetric law: masses p/2, 1−p, p/2 at μ−L, μ, μ+L. Their sum is 1; variance=pL². At a=L the raw bound is attained.':'Two-point law: masses 1−p and p at 0 and L. Their sum is 1; mean=pL. At a=L the raw bound is attained.';
    }
    const bound=chebyshev?computeChebyshevBound(moments.variance,p.threshold):computeMarkovBound(moments.mean,p.threshold);
    const gap=bound.effectiveBound-actual.value;
    // Relative precision matters for very small probabilities: no fixed absolute floor can certify a large relative violation.
    const tolerance=inequalityTolerance*Math.max(actual.value,bound.effectiveBound);
    if(gap < -tolerance)throw new NumericalError('The calculated probability exceeds the bound beyond floating-point tolerance.');
    const rawEquality=Math.abs(bound.rawBound-actual.value)<=inequalityTolerance*Math.max(bound.rawBound,actual.value);
    const effectiveEquality=Math.abs(gap)<=tolerance;
    return Object.freeze({status:'Valid',verificationStatus:'Verified',parameters:p,moments,actualProbability:actual.value,probabilityDiagnostics:actual,support,description,...bound,
      gap,rawEquality,effectiveEquality,tolerance,interpretation:(chebyshev?'Chebyshev requires finite variance and applies to signed variables. It follows by applying Markov to (X−μ)².':'Markov requires a nonnegative variable with finite expectation and uses only its mean.')+
      ` The raw bound is ${chebyshev?'variance/a²':'mean/a'}; the effective bound min(1, raw bound) also uses P ≤ 1. `+
      (bound.informative?'The bound improves on the universal bound 1. ':'The raw bound adds no information beyond P ≤ 1. ')+
      (rawEquality?'The raw bound is attained within the stated floating-point tolerance. ':effectiveEquality?'Only the effective bound is attained; the raw inequality is strict. ':'The bound is conservative for these parameters. ')+
      (actual.status==='Underflow'||actual.status==='Subnormal'?'The positive tail has limited numerical representation; consult its log probability and diagnostic. ':'')+
      'Probabilities are evaluated analytically, not estimated by simulation. This numerical comparison illustrates the existing proof; it does not replace it.'});
  }
  function buildMarkovExperiment(parameters){return analyticExperiment(parameters,false);}
  function buildChebyshevExperiment(parameters){return analyticExperiment(parameters,true);}
  let lastMarkovResult=null,lastChebyshevResult=null;
  function runMarkovExperiment(parameters){const result=buildMarkovExperiment(parameters);lastMarkovResult=result;return result;}
  function runChebyshevExperiment(parameters){const result=buildChebyshevExperiment(parameters);lastChebyshevResult=result;return result;}
  function resetMarkovExperiment(){return runMarkovExperiment(inequalityDefaults);}
  function resetChebyshevExperiment(){return runChebyshevExperiment(inequalityDefaults);}

  // Scientific synthesis orchestrates existing engines; it defines no new sampling or probability algorithm.
  const scientificConfigurations=Object.freeze([comparisonConfigurations.default,comparisonConfigurations.faster]);
  function* generateScientificComparisons(){
    const processes=[];
    for(const parameters of scientificConfigurations){
      const result=yield* generatePairedGBMOU(parameters);
      processes.push(Object.freeze({parameters:result.parameters,gbm:result.summary.gbm,ou:result.summary.ou}));yield;
    }
    const poisson=buildPoissonLimitComparison(poissonLimitDefaults);
    const thresholds=Object.freeze([0.5,1,2,3].map(threshold=>{
      const parameters={...inequalityDefaults,threshold};return Object.freeze({threshold,markov:buildMarkovExperiment(parameters),chebyshev:buildChebyshevExperiment(parameters)});
    }));
    const sharp={...inequalityDefaults,distribution:'sharp',probability:0.25,amplitude:2,threshold:2};
    return Object.freeze({status:'Valid',complete:true,processes:Object.freeze(processes),
      poisson:Object.freeze({parameters:poisson.parameters,rows:poisson.convergenceRows}),thresholds,
      equality:Object.freeze({markov:buildMarkovExperiment({...sharp,center:0}),chebyshev:buildChebyshevExperiment({...sharp,center:-1})})});
  }
  /** Pure fixed-configuration synthesis, using the same streams and exact transitions as Step 4. */
  const buildScientificComparisons=()=>drain(generateScientificComparisons());
  let lastScientificResult=null,scientificRevision=0;
  /** A separate atomic transaction reuses the established generator/scheduler protocol. */
  async function runScientificComparisonsAsync(options={}){
    const token=++scientificRevision,generator=generateScientificComparisons(),schedule=options.yieldControl||(()=>new Promise(resolve=>setTimeout(resolve,0)));
    const check=()=>{if(token!==scientificRevision||options.isCancelled?.())throw abortError();};let step;
    do{check();step=generator.next();if(!step.done)await schedule();}while(!step.done);
    check();lastScientificResult=step.value;return step.value;
  }
  function cancelScientificComparisons(){scientificRevision++;return lastScientificResult;}
  function resetScientificComparisons(){cancelScientificComparisons();lastScientificResult=null;return null;}

  return Object.freeze({academicHomework:10,step:7,totalSteps:8,limits,defaults,NumericalError,
    validateGBMParameters,createSeededRandom,sampleStandardNormal,gbmExactStep,simulateGBMPath,
    simulateGBMEnsemble,gbmTheoreticalMoments,summarizeGBMEnsemble,runGBMSimulationAsync,cancelGBMSimulation,resetGBMSimulation,
    ouDefaults,ouLimits,validateOUParameters,ouExactStep,simulateOUPath,simulateOUEnsemble,ouTheoreticalMoments,summarizeOUEnsemble,
    runOUSimulationAsync,cancelOUSimulation,resetOUSimulation,
    comparisonLimits,comparisonDefaults,comparisonConfigurations,validateComparisonParameters,simulatePairedGBMOU,summarizeGBMOUComparison,buildGBMOUComparisonSeries,compareTheoreticalMoments,
    runGBMOUComparisonAsync,cancelGBMOUComparison,resetGBMOUComparison,get lastComparisonResult(){return lastComparisonResult;},
    scientificConfigurations,buildScientificComparisons,runScientificComparisonsAsync,cancelScientificComparisons,resetScientificComparisons,get lastScientificResult(){return lastScientificResult;},
    inequalityDefaults,inequalityTolerance,computeMarkovBound,computeChebyshevBound,bernoulliMoments,bernoulliUpperTail,bernoulliChebyshevTail,exponentialMoments,exponentialUpperTail,exponentialChebyshevTail,validateInequalityParameters,buildMarkovExperiment,buildChebyshevExperiment,runMarkovExperiment,runChebyshevExperiment,resetMarkovExperiment,resetChebyshevExperiment,
    get lastMarkovResult(){return lastMarkovResult;},get lastChebyshevResult(){return lastChebyshevResult;},
    poissonLimitDefaults,poissonLimitLimits,validatePoissonLimitParameters,poissonPMF,binomialPMF,multinomialRareJointPMF,poissonLimitJointPMF,multinomialRareMoments,
    logPoissonPMF,logBinomialPMF,logMultinomialRareJointPMF,logPoissonLimitJointPMF,buildPoissonLimitComparison,summarizePoissonLimit,runPoissonLimitComparison,resetPoissonLimitComparison,
    get lastPoissonLimitResult(){return lastPoissonLimitResult;},get lastOUResult(){return lastOUResult;},get lastGBMResult(){return lastGBMResult;} });
})();

if(typeof document!=='undefined'){
  for(const kind of ['GBM','OU'])if(document.getElementById(kind.toLowerCase()+'-form'))initializeProcessUI(kind);
}

// Shared presentation only: each invocation owns its chart, controls and operation token.
function initializeProcessUI(kind){
  const api=StochasticProcessesHW10,isOU=kind==='OU',prefix=kind.toLowerCase(),chartId=prefix+'-chart';
  const byId=id=>document.getElementById(id.replace(/^gbm-/,prefix+'-'));
  const defaults=isOU?api.ouDefaults:api.defaults,validate=isOU?api.validateOUParameters:api.validateGBMParameters;
  const runSimulation=isOU?api.runOUSimulationAsync:api.runGBMSimulationAsync,cancelSimulation=isOU?api.cancelOUSimulation:api.cancelGBMSimulation;
  const fields=isOU?{initialValue:'ou-initial',meanReversion:'ou-theta',equilibrium:'ou-equilibrium',volatility:'ou-volatility',horizon:'ou-horizon',steps:'ou-steps',pathCount:'ou-paths',seed:'ou-seed'}:{initialValue:'gbm-initial',drift:'gbm-drift',volatility:'gbm-volatility',horizon:'gbm-horizon',steps:'gbm-steps',pathCount:'gbm-paths',seed:'gbm-seed'};
  const format=value=>value===null?'Undefined':Number(value.toPrecision(12)).toString();
  let chart=null,token=0,running=false;
  function controls(p){for(const [key,id]of Object.entries(fields))byId(id).value=p[key];}
  function busy(value){running=value;byId('gbm-run').disabled=value;byId('gbm-cancel').disabled=!value;byId('gbm-form').setAttribute('aria-busy',String(value));}
  function feedback(status,message){byId('gbm-operation-status').textContent=status;byId('gbm-feedback').textContent=message;}
  function read(){const p={};for(const [key,id]of Object.entries(fields)){
    const text=byId(id).value.trim();if(!text)throw Object.assign(new RangeError('Every parameter needs an explicit numeric value.'),{status:'Invalid'});p[key]=Number(text);
  }return validate(p);}
  function chartFor(result){
    byId('gbm-chart-warning').textContent='';
    try{
      chart?.destroy();chart=null;if(typeof Chart==='undefined')throw new Error('Chart.js is unavailable.');
      Chart.getChart(chartId)?.destroy();
      const datasets=result.chartSeries.map((s,i)=>({label:s.label,data:s.data.map(p=>({...p})),showLine:true,
        borderColor:s.role==='theory'?'#b42332':s.role==='empirical'?'#253044':s.role==='equilibrium'?'#256d50':`hsl(${i*137.508%360},65%,42%)`,
        borderWidth:s.role==='path'?1.5:3,borderDash:s.role==='theory'?[7,4]:s.role==='equilibrium'?[3,5]:[],pointRadius:0,pointHitRadius:4,tension:0}));
      chart=new Chart(byId('gbm-chart'),{type:'scatter',data:{datasets},options:{responsive:true,maintainAspectRatio:false,
        animation:false,parsing:false,normalized:true,plugins:{legend:{position:'top'},title:{display:true,text:kind+' paths and ensemble means'}},
        scales:{x:{type:'linear',title:{display:true,text:'Time'}},y:{type:'linear',title:{display:true,text:isOU?'Process value X_t':'Process value S_t'}}}}});
    }catch(error){
      chart?.destroy();chart=null;if(typeof Chart!=='undefined')Chart.getChart(chartId)?.destroy();
      byId('gbm-chart-warning').textContent='The chart is unavailable. Simulation results, statistics and tables remain available.';
    }
  }
  function table(bodyId,rows){const fragment=document.createDocumentFragment();for(const row of rows){const tr=document.createElement('tr');for(const value of row){const td=document.createElement('td');td.textContent=String(value);tr.append(td);}fragment.append(tr);}return [byId(bodyId),fragment];}
  function render(result){
    const p=result.parameters,s=result.summary,path=result.paths[0];
    const observations=path.values.slice(0,api.limits.tableRows).map((value,i)=>[i,format(result.times[i]),format(value)]);
    const terminals=result.paths.slice(0,api.limits.terminalRows).map(path=>[path.id+1,format(path.initialValue),format(path.finalValue)]);
    const fragments=[table('gbm-observations-body',observations),table('gbm-terminal-body',terminals)];
    for(const [key,value]of Object.entries(s)){const element=byId('gbm-stat-'+key);if(element)element.textContent=format(value);}
    byId('gbm-model-status').textContent=result.status;
    byId('gbm-active').textContent=isOU?`Active synthetic simulation: X₀=${format(p.initialValue)}, θ=${format(p.meanReversion)}, m=${format(p.equilibrium)}, σ=${format(p.volatility)}, T=${format(p.horizon)}, N=${p.steps}, M=${p.pathCount}, seed=${p.seed}.`:`Active synthetic simulation: S₀=${format(p.initialValue)}, μ=${format(p.drift)}, σ=${format(p.volatility)}, T=${format(p.horizon)}, N=${p.steps}, M=${p.pathCount}, seed=${p.seed}.`;
    byId('gbm-table-note').textContent=`Showing the first ${observations.length} of ${p.steps+1} grid observations for Path 1. All observations are retained.`;
    byId('gbm-terminal-note').textContent=`Showing the first ${terminals.length} of ${p.pathCount} terminal values. All ${p.pathCount} paths contribute to the statistics and empirical mean.`;
    byId('gbm-plot-note').textContent=`Showing the first ${result.displayedPathCount} of ${p.pathCount} paths and two ensemble mean curves${isOU?' plus the equilibrium level m':''}, with all ${p.steps+1} grid points per curve. The path display budget is 20000 points; the two mean curves are additional. Linear segments connect grid observations for display, not the exact continuous Brownian path between them. No spline interpolation is used.`;
    byId('gbm-interpretation').textContent=isOU
      ? (p.volatility===0?'Noise intensity is zero: every trajectory follows the same deterministic exponential relaxation toward m. No random variability is generated. The theoretical variance is zero; sample variance is Undefined for one path.':`OU is mean-reverting with additive noise and signed states. θ=${format(p.meanReversion)} controls relaxation speed; σ=${format(p.volatility)} controls fluctuations. The theoretical mean approaches m and the variance approaches its stationary value. Individual paths continue fluctuating when σ>0; they need not converge to m. Finite ensembles have sampling fluctuations. The half-life describes the mean deviation, not a certain hitting time. This simulation illustrates the formulas; it is not their proof.`)
      :p.volatility===0
      ? 'Volatility is zero: every path is the deterministic S₀ exp(μt), with no random variability. The sample variance is zero for multiple paths, and Undefined for one path. Relative variance error is Undefined because the theoretical variance is zero.'
      : 'GBM has multiplicative noise and positive states. Drift controls the theoretical mean; volatility controls dispersion. Log-returns over equal intervals are Gaussian in this model. Individual paths can differ substantially from the theoretical mean, and finite ensembles have sampling fluctuations. This simulation illustrates the formulas; it is not their proof.';
    for(const [body,fragment]of fragments)body.replaceChildren(fragment);
    chartFor(result);
  }
  async function run(p){
    const current=++token;busy(true);feedback('Running','Generating a complete ensemble. Previous results remain visible until the new run succeeds.');
    try{const result=await runSimulation(p);if(current!==token)return;render(result);feedback('Valid','Simulation completed. Statistics and both tables use the same complete ensemble.');}
    catch(error){if(current!==token)return;feedback(error.status||'Unavailable',`${error.status||'Unavailable'}: ${error.message} Previous valid results were preserved.`);}
    finally{if(current===token)busy(false);}
  }
  byId('gbm-form').addEventListener('submit',event=>{
    event.preventDefault();if(running)return;
    try{const p=read();void run(p);}catch(error){feedback(error.status||'Invalid',`${error.status||'Invalid'}: ${error.message} Previous valid results were preserved.`);}
  });
  byId('gbm-cancel').addEventListener('click',()=>{token++;cancelSimulation();busy(false);feedback('Cancelled','Simulation cancelled. Previous valid results were preserved.');});
  byId('gbm-reset').addEventListener('click',()=>{token++;cancelSimulation();controls(defaults);void run(defaults);});
  for(const id of Object.values(fields))byId(id).addEventListener('input',()=>{
    if(running){token++;cancelSimulation();busy(false);feedback('Cancelled','Parameters changed; pending work was cancelled. Displayed results still use the last valid parameters.');}
    else feedback('Pending','Parameter edits are not applied yet. Displayed results still use the last valid parameters.');
  });
  controls(defaults);void run(defaults);
}

if(typeof document!=='undefined'&&document.getElementById('comparison-form'))initializeComparisonUI();
function initializeComparisonUI(){
  const api=StochasticProcessesHW10,byId=id=>document.getElementById('comparison-'+id),format=value=>value===null?'Undefined':Number(value.toPrecision(12)).toString();
  const fields={horizon:'horizon',steps:'steps',pathCount:'paths',seed:'seed','gbm.initialValue':'gbm-initial','gbm.drift':'gbm-drift','gbm.volatility':'gbm-volatility',
    'ou.initialValue':'ou-initial','ou.meanReversion':'ou-theta','ou.equilibrium':'ou-equilibrium','ou.volatility':'ou-volatility'};
  const metrics=[['Number of paired paths','pathCount'],['Initial value','initialValue'],['Empirical mean at T','mean'],['Theoretical mean at T','theoreticalMean'],
    ['Sample variance at T (M−1)','variance'],['Theoretical variance at T','theoreticalVariance'],['Sample standard deviation','standardDeviation'],['Theoretical standard deviation','theoreticalStandardDeviation'],
    ['Minimum terminal value','minimum'],['Maximum terminal value','maximum'],['Equilibrium m','equilibrium'],['Stationary variance','stationaryVariance'],['Mean-deviation half-life','halfLife']];
  let token=0,running=false;const charts={gbm:null,ou:null};
  function controls(p){for(const [key,id]of Object.entries(fields)){const parts=key.split('.');byId(id).value=parts.length===1?p[key]:p[parts[0]][parts[1]];}}
  function read(){const p={gbm:{},ou:{}};for(const [key,id]of Object.entries(fields)){
    const raw=byId(id).value.trim();if(!raw)throw Object.assign(new RangeError('Every comparison parameter needs an explicit numeric value.'),{status:'Invalid'});
    const value=Number(raw);if(value===0&&/[1-9]/.test(raw.split(/[eE]/)[0]))throw new api.NumericalError('A comparison input underflows the representable range.');
    const parts=key.split('.');if(parts.length===1)p[key]=value;else p[parts[0]][parts[1]]=value;
  }return api.validateComparisonParameters(p);}
  function busy(value){running=value;byId('run').disabled=value;byId('cancel').disabled=!value;byId('form').setAttribute('aria-busy',String(value));}
  function feedback(status,message){byId('operation-status').textContent=status;byId('feedback').textContent=message;}
  function table(id,rows){const fragment=document.createDocumentFragment();for(const row of rows){const tr=document.createElement('tr');for(const value of row){const td=document.createElement('td');td.textContent=String(value);tr.append(td);}fragment.append(tr);}return[byId(id),fragment];}
  function renderChart(kind,result){
    const canvas=byId(kind+'-chart'),warning=byId(kind+'-warning');warning.textContent='';
    try{
      charts[kind]?.destroy();charts[kind]=null;
      if(typeof Chart!=='function')throw new Error('Chart.js is unavailable.');
      Chart.getChart?.(canvas)?.destroy();
      const datasets=result.series[kind].map((s,i)=>({label:s.label,data:s.data.map(point=>({...point})),showLine:true,
        borderColor:s.role==='theory'?'#b42332':s.role==='empirical'?'#253044':s.role==='equilibrium'?'#256d50':`hsl(${s.pairId*137.508%360},65%,42%)`,
        borderWidth:s.role==='path'?1.5:3,borderDash:s.role==='theory'?[7,4]:s.role==='equilibrium'?[3,5]:[],pointRadius:0,pointHitRadius:4,tension:0}));
      charts[kind]=new Chart(canvas,{type:'scatter',data:{datasets},options:{responsive:true,maintainAspectRatio:false,animation:false,parsing:false,normalized:true,
        plugins:{legend:{position:'top'},title:{display:true,text:kind.toUpperCase()+' — paired trajectories'}},
        scales:{x:{type:'linear',min:0,max:result.parameters.horizon,title:{display:true,text:'Time'}},y:{type:'linear',title:{display:true,text:kind==='gbm'?'Process value S_t':'Process value X_t'}}}}});
    }catch(error){
      try{charts[kind]?.destroy();if(typeof Chart==='function')Chart.getChart?.(canvas)?.destroy();}catch(cleanupError){/* Numerical results remain available even if a chart cannot be cleaned up. */}
      charts[kind]=null;warning.textContent='This chart is unavailable. Comparison statistics, moments and trajectory tables remain available.';
    }
  }
  function render(result){
    const p=result.parameters,s=result.summary,first=result.pairs[0];
    const statistics=metrics.map(([label,key])=>[label,...['gbm','ou'].map(kind=>s[kind][key]===undefined?'Not applicable':format(s[kind][key]))]);
    const moments=result.momentRows.map(row=>[format(row.time),format(row.gbm.mean),format(row.gbm.variance),format(row.ou.mean),format(row.ou.variance)]);
    const observations=result.times.slice(0,api.limits.tableRows).map((time,i)=>[i,format(time),i===0?'—':format(first.normals[i-1]),format(first.gbm.values[i]),format(first.ou.values[i])]);
    const terminals=result.pairs.slice(0,api.limits.terminalRows).map(pair=>[pair.id+1,format(pair.gbm.finalValue),format(pair.ou.finalValue)]);
    const fragments=[table('statistics-body',statistics),table('moments-body',moments),table('observations-body',observations),table('terminal-body',terminals)];
    byId('model-status').textContent=result.status;
    byId('active').textContent=`Active synthetic comparison: T=${format(p.horizon)}, N=${p.steps}, M=${p.pathCount}, seed=${p.seed}; GBM S₀=${format(p.gbm.initialValue)}, μ=${format(p.gbm.drift)}, σ=${format(p.gbm.volatility)}; OU X₀=${format(p.ou.initialValue)}, θ=${format(p.ou.meanReversion)}, m=${format(p.ou.equilibrium)}, σ=${format(p.ou.volatility)}.`;
    byId('plot-note').textContent=`Showing the first ${result.series.displayedPairCount} of ${p.pathCount} pairs, with all ${p.steps+1} grid points per displayed path. At most ${api.comparisonLimits.maxIndividualChartPoints} individual-path points are displayed across both panels; ensemble mean and equilibrium curves are additional. All pairs contribute to statistics and empirical means. Matching pair IDs and colors identify the coupled paths. Linear segments connect discrete grid observations, not the complete continuous paths. No spline interpolation is used.`;
    byId('table-note').textContent=`Showing the first ${observations.length} of ${p.steps+1} observations of Pair 1 and the first ${terminals.length} of ${p.pathCount} terminal pairs. All generated values and shared normal inputs remain available in the API.`;
    byId('interpretation').textContent=`GBM has multiplicative noise and positive values; μ=${format(p.gbm.drift)} controls its theoretical mean, with no restoring drift toward an equilibrium. OU has additive noise, permits negative values and has mean deviation (X₀−m) exp(−θt), with θ=${format(p.ou.meanReversion)} and m=${format(p.ou.equilibrium)}. Its mean-deviation half-life is ${format(s.ou.halfLife)}; its stationary variance is ${format(s.ou.stationaryVariance)}. Noisy OU paths can move away from m and need not approach it monotonically; ${p.gbm.volatility>0?'Individual GBM paths can rise or fall.':p.gbm.drift>0?'With zero volatility these GBM paths grow deterministically.':p.gbm.drift<0?'With zero volatility these GBM paths decay deterministically.':'With zero drift and volatility these GBM paths are constant.'} ${p.ou.volatility===0?'OU noise is zero, so its paths are deterministic. ':''}The two noise parameters have different units and are not interchangeable. Shared standard-normal grid inputs couple each pair and preserve the marginal transition laws; the two models within a pair are not independent in general. Distinct pseudorandom streams approximate independence between pairs. ${p.gbm.volatility>0||p.ou.volatility>0?'Finite-ensemble estimates fluctuate around theoretical moments.':'Both models are deterministic here: their sample variances are zero for multiple pairs and Undefined for one pair.'} Single paths do not prove asymptotic properties.`;
    for(const [body,fragment]of fragments)body.replaceChildren(fragment);
    for(const kind of ['gbm','ou'])renderChart(kind,result);
  }
  async function run(p){const current=++token;busy(true);feedback('Running','Generating both processes. The previous complete comparison remains visible.');
    try{const result=await api.runGBMOUComparisonAsync(p);if(current!==token)return;render(result);feedback('Valid','Comparison completed. Statistics and both charts use the same paired ensemble.');}
    catch(error){if(current!==token)return;feedback(error.status||'Unavailable',`${error.status||'Unavailable'}: ${error.message} Previous complete results were preserved.`);}
    finally{if(current===token)busy(false);}
  }
  function cancel(){token++;api.cancelGBMOUComparison();busy(false);feedback('Cancelled','Comparison cancelled. Previous complete results were preserved.');}
  byId('form').addEventListener('submit',event=>{event.preventDefault();if(running)return;try{void run(read());}catch(error){feedback(error.status||'Invalid',`${error.status||'Invalid'}: ${error.message} Previous complete results were preserved.`);}});
  byId('cancel').addEventListener('click',cancel);
  byId('reset').addEventListener('click',()=>{cancel();byId('configuration').value='default';controls(api.comparisonDefaults);void run(api.comparisonDefaults);});
  byId('load').addEventListener('click',()=>{const p=api.comparisonConfigurations[byId('configuration').value];if(!p){feedback('Invalid','Select a valid configuration. Previous results were preserved.');return;}cancel();controls(p);void run(p);});
  for(const id of Object.values(fields))byId(id).addEventListener('input',()=>{if(running)cancel();else feedback('Pending','Parameter edits are not applied. Displayed results retain the last complete parameters.');});
  controls(api.comparisonDefaults);
}

if(typeof document!=='undefined'&&document.getElementById('limit-form'))initializePoissonLimitUI();
function initializePoissonLimitUI(){
  const api=StochasticProcessesHW10,byId=id=>document.getElementById('limit-'+id),fields={lambda1:'lambda1',lambda2:'lambda2',n:'trials',count1:'count1',count2:'count2'};
  const format=value=>value===null?'Undefined':Number(value.toPrecision(12)).toString();
  const mass=record=>format(record.value)+(record.status==='Impossible'?' (impossible)':record.status==='Underflow'?' (underflow)':record.status==='Subnormal'?' (limited precision)':'');
  const logMass=record=>record.logProbability===-Infinity?'Not applicable (exact zero)':format(record.logProbability);
  let chart=null;
  function controls(p){for(const [key,id]of Object.entries(fields))byId(id).value=p[key];}
  function read(){const p={};for(const [key,id]of Object.entries(fields)){
    const raw=byId(id).value.trim();if(!raw)throw Object.assign(new RangeError('Every Poisson-limit parameter needs an explicit numeric value.'),{status:'Invalid'});
    p[key]=Number(raw);if(p[key]===0&&/[1-9]/.test(raw.split(/[eE]/)[0]))throw new api.NumericalError('A nonzero input underflows the representable range.');
  }return api.validatePoissonLimitParameters(p);}
  function table(id,rows){const fragment=document.createDocumentFragment();for(const row of rows){const tr=document.createElement('tr');for(const value of row){const td=document.createElement('td');td.textContent=String(value);tr.append(td);}fragment.append(tr);}return[byId(id),fragment];}
  function feedback(status,message){byId('operation-status').textContent=status;byId('feedback').textContent=message;}
  function renderChart(result){byId('chart-warning').textContent='';
    try{
      chart?.destroy();chart=null;if(typeof Chart!=='function')throw new Error('Chart.js is unavailable.');Chart.getChart?.('limit-chart')?.destroy();
      chart=new Chart(byId('chart'),{type:'bar',data:{labels:result.marginal.map(row=>String(row.count)),datasets:[
        {label:`Binomial(${result.parameters.n}, λ₁/n)`,data:result.marginal.map(row=>row.binomial.value),backgroundColor:'#2563a6'},
        {label:`Poisson(λ₁=${result.parameters.lambda1})`,data:result.marginal.map(row=>row.poisson.value),backgroundColor:'#b65e13'}]},
        options:{responsive:true,maintainAspectRatio:false,animation:false,plugins:{legend:{position:'top'},title:{display:true,text:'Binomial and Poisson PMFs'}},
          scales:{x:{type:'category',title:{display:true,text:'Event count'}},y:{type:'linear',min:0,title:{display:true,text:'Probability'}}}}});
    }catch(error){try{chart?.destroy();if(typeof Chart==='function')Chart.getChart?.('limit-chart')?.destroy();}catch(cleanupError){/* Mathematical results remain available. */}chart=null;byId('chart-warning').textContent='The marginal chart is unavailable. Probabilities, moments, covariance and all tables remain available.';}
  }
  function render(result){const p=result.parameters,s=result.summary.selected,m=result.summary.moments;
    const selected=[['Multinomial joint probability',mass(s.multinomial)],['Product of finite-n binomial marginals',mass(s.marginalProduct)],['Independent Poisson limit probability',mass(s.poissonLimit)],
      ['Absolute error from Poisson limit',mass(s.absoluteError)],['Relative error from Poisson limit',s.relativeError===null?s.relativeErrorStatus:format(s.relativeError)],['Finite joint / Poisson limit',s.ratio===null?s.ratioStatus:format(s.ratio)],
      ['Absolute finite-n factorization gap',mass(s.finiteFactorizationError)],['Log multinomial joint probability',logMass(s.multinomial)],['Log Poisson limit probability',logMass(s.poissonLimit)]];
    const moments=[['Mean N₁',format(m.means[0]),format(p.lambda1)],['Mean N₂',format(m.means[1]),format(p.lambda2)],['Variance N₁',format(m.variances[0]),format(p.lambda1)],['Variance N₂',format(m.variances[1]),format(p.lambda2)],['Covariance N₁,N₂',format(m.covariance),format(m.covarianceLimit)]];
    const convergence=result.convergenceRows.map(row=>[row.n,format(row.p1),format(row.p2),mass(row.multinomial),mass(row.poissonLimit),mass(row.absoluteError),row.relativeError===null?row.relativeErrorStatus:format(row.relativeError),format(row.covariance)]);
    const joint=result.jointRows.map(row=>[`(${row.counts.join(', ')})`,mass(row.multinomial),mass(row.poissonLimit),mass(row.absoluteError)]);
    const marginal=result.marginal.map(row=>[row.count,mass(row.binomial),mass(row.poisson)]);
    const fragments=[table('selected-body',selected),table('moments-body',moments),table('convergence-body',convergence),table('joint-body',joint),table('marginal-body',marginal)];
    byId('model-status').textContent=result.status;
    byId('active').textContent=`Active analytical comparison: λ₁=${format(p.lambda1)}, λ₂=${format(p.lambda2)}, n=${p.n}, selected counts (${p.count1}, ${p.count2}); p₁=${format(m.probabilities[0])}, p₂=${format(m.probabilities[1])}, p₀=${format(m.residualProbability)}.`;
    byId('grid-note').textContent=`Keeping all λᵢ fixed, the increasing-n table uses only n ≥ ${result.grid.minimum}, satisfying n ≥ λ₁+λ₂ and n ≥ j₁+j₂. ${result.grid.adapted?'Incompatible base values were removed and integer multiples of this minimum were added.':'All base values 10, 20, 50, 100, 500, 1000 are compatible.'} ${result.grid.selectedIncluded?'The selected n is included.':'The selected n is omitted from this grid because its selected total count is impossible; its zero probability is still shown above.'}`;
    byId('tail-note').textContent=`Showing counts 0–${result.maximumCount}, using ceil(λ₁ + 10√λ₁ + 10). Poisson has unbounded support, so its remaining tail is not displayed. Binomial support is 0–${p.n}; ${p.n<=result.maximumCount?'its full support is included, followed by exact zeros.':'its remaining upper tail is also omitted.'} Displayed probabilities are never renormalized. The complete displayed PMF values are available in the table below.`;
    byId('numerical-note').textContent=`Displayed probability/error records: ${result.numerical.underflowCount} underflow and ${result.numerical.subnormalCount} subnormal records. A zero labelled underflow represents a positive probability below floating-point resolution; its finite log probability is retained in the API. Subnormal values have limited relative precision. Relative errors and ratios are Unavailable when the necessary probabilities are not reliably represented; a ratio requiring positive masses is Not applicable for an impossible numerator event. An impossible event has an exact zero, distinct from underflow.`;
    byId('interpretation').textContent=`The multinomial models mutually exclusive categories in n=${p.n} trials. Rare probabilities scale as λᵢ/n while λ₁=${format(p.lambda1)} and λ₂=${format(p.lambda2)} stay fixed across the convergence table. Each rare marginal approaches Poisson; the joint law approaches independent Poisson variables. At finite n the rare counts remain dependent, with covariance ${format(m.covariance)}, tending to zero. Independence of the limit follows from joint PMF factorization in the proof, not from zero covariance alone. For fixed counts the discrepancies converge to zero, although a finite sequence of errors need not decrease monotonically. A selected event may have zero probability or an equal product by coincidence without establishing independence. These deterministic numerical comparisons illustrate the theorem; the charts are not its proof.`;
    for(const [body,fragment]of fragments)body.replaceChildren(fragment);renderChart(result);
  }
  function run(p){byId('run').disabled=true;byId('form').setAttribute('aria-busy','true');
    try{const result=api.runPoissonLimitComparison(p);render(result);feedback('Valid','Limit comparison completed. All displayed probabilities use the same fixed lambdas and selected parameters.');}
    catch(error){feedback(error.status||'Unavailable',`${error.status||'Unavailable'}: ${error.message} Previous complete results were preserved.`);}
    finally{byId('run').disabled=false;byId('form').setAttribute('aria-busy','false');}
  }
  byId('form').addEventListener('submit',event=>{event.preventDefault();try{run(read());}catch(error){feedback(error.status||'Invalid',`${error.status||'Invalid'}: ${error.message} Previous complete results were preserved.`);}});
  byId('reset').addEventListener('click',()=>{controls(api.poissonLimitDefaults);run(api.poissonLimitDefaults);});
  for(const id of Object.values(fields))byId(id).addEventListener('input',()=>feedback('Pending','Edits are not applied. Displayed results retain the last complete parameters.'));
  controls(api.poissonLimitDefaults);
}

if(typeof document!=='undefined')for(const kind of ['Markov','Chebyshev'])if(document.getElementById(kind.toLowerCase()+'-bound-form'))initializeInequalityUI(kind);
function initializeInequalityUI(kind){
  const api=StochasticProcessesHW10,prefix=kind.toLowerCase()+'-bound-',byId=id=>document.getElementById(prefix+id);
  const fields=['rate','probability','amplitude','center','threshold'],format=n=>Number(n.toPrecision(12)).toString();let chart=null;
  function controls(p){byId('distribution').value=p.distribution;for(const key of fields)byId(key).value=p[key];selection();}
  function selection(){const law=byId('distribution').value;for(const key of fields){const active=key==='threshold'||(key==='rate'?law==='exponential':key==='probability'?law!=='exponential':law==='sharp'&&(key!=='center'||kind==='Chebyshev'));byId(key).disabled=!active;byId(key).parentElement.hidden=!active;}}
  function feedback(status,message){byId('operation-status').textContent=status;byId('feedback').textContent=message;}
  function read(){const p={distribution:byId('distribution').value};for(const key of fields){if(byId(key).disabled)continue;const raw=byId(key).value.trim();if(!raw)throw Object.assign(new RangeError('Every active parameter needs an explicit numeric value.'),{status:'Invalid'});p[key]=Number(raw);if(p[key]===0&&/[1-9]/.test(raw.split(/[eE]/)[0]))throw new api.NumericalError('A nonzero input underflows the representable range.');}return p;}
  function renderChart(r){byId('chart-warning').textContent='';try{
    chart?.destroy();chart=null;if(typeof Chart!=='function')throw new Error('Chart.js is unavailable.');Chart.getChart?.(byId('chart'))?.destroy();
    chart=new Chart(byId('chart'),{type:'bar',data:{labels:['Actual probability','Effective upper bound'],datasets:[{label:kind+' comparison',data:[r.actualProbability,r.effectiveBound],backgroundColor:['#2563a6','#b65e13']}]},options:{responsive:true,maintainAspectRatio:false,animation:false,plugins:{legend:{display:false}},scales:{y:{min:0,max:1,title:{display:true,text:'Probability'}}}}});
  }catch(error){try{chart?.destroy();if(typeof Chart==='function')Chart.getChart?.(byId('chart'))?.destroy();}catch(cleanupError){/* Analytic results remain available. */}chart=null;byId('chart-warning').textContent='Chart.js rendering is unavailable. All analytic probabilities, bounds and distribution details remain available.';}}
  function render(r){const rows=[['Distribution',r.parameters.distribution],['Threshold a',format(r.parameters.threshold)],['Theoretical mean',format(r.moments.mean)],['Theoretical variance',format(r.moments.variance)],['Theoretical standard deviation',format(r.moments.standardDeviation)],['Actual probability',format(r.actualProbability)],['Raw '+kind+' bound',format(r.rawBound)],['Effective upper bound',format(r.effectiveBound)],['Effective bound − actual probability',format(r.gap)],['Verification status',r.verificationStatus],['Raw bound attained',r.rawEquality?'Yes (within tolerance)':'No'],['Tail representation',r.probabilityDiagnostics.status],['Log actual probability',r.probabilityDiagnostics.logProbability===-Infinity?'Not applicable (exact zero)':format(r.probabilityDiagnostics.logProbability)],['Comparison tolerance',format(r.tolerance)]];
    const fragment=document.createDocumentFragment();for(const [label,value]of rows){const tr=document.createElement('tr'),th=document.createElement('th'),td=document.createElement('td');th.scope='row';th.textContent=label;td.textContent=value;tr.append(th,td);fragment.append(tr);}byId('results-body').replaceChildren(fragment);
    byId('active').textContent=r.description;byId('interpretation').textContent=r.interpretation;
    byId('support').textContent=r.support?'Support (value: probability): '+r.support.map(point=>format(point.value)+': '+format(point.probability)).join('; ')+'. Total probability = 1.':'Continuous exponential law: exact probabilities use F(x)=−expm1(−λx) and S(x)=exp(−λx) on x ≥ 0. The existing integral proof applies without numerical integration.';
    renderChart(r);
  }
  function run(p){try{const result=api['run'+kind+'Experiment'](p);render(result);feedback('Valid','Complete analytic comparison. All displayed values use the active parameters.');}catch(error){feedback(error.status||'Unavailable',`${error.status||'Unavailable'}: ${error.message} Previous complete results were preserved.`);}}
  byId('form').addEventListener('submit',event=>{event.preventDefault();try{run(read());}catch(error){feedback(error.status||'Invalid',`${error.status||'Invalid'}: ${error.message} Previous complete results were preserved.`);}});
  byId('reset').addEventListener('click',()=>{controls(api.inequalityDefaults);run(api.inequalityDefaults);});
  byId('equality').addEventListener('click',()=>{const p={...api.inequalityDefaults,distribution:'sharp',probability:0.25,amplitude:2,threshold:2,center:kind==='Chebyshev'?-1:0};controls(p);run(p);});
  byId('distribution').addEventListener('change',selection);
  byId('form').addEventListener('input',()=>feedback('Pending','Edits are not applied. The last complete comparison remains displayed.'));
  controls(api.inequalityDefaults);feedback('Not run','Choose parameters and evaluate the analytic bound. No random sampling is used.');
}

if(typeof document!=='undefined'&&document.getElementById('scientific-run'))initializeScientificUI();
function initializeScientificUI(){
  const api=StochasticProcessesHW10,byId=id=>document.getElementById('scientific-'+id),format=x=>x===null?'Undefined':Number(x.toPrecision(12)).toString();
  let token=0,running=false;
  function busy(value){running=value;byId('run').disabled=value;byId('cancel').disabled=!value;byId('tables').setAttribute('aria-busy',String(value));}
  function feedback(status,message){byId('operation-status').textContent=status;byId('feedback').textContent=message;}
  function table(name,rows){const fragment=document.createDocumentFragment();for(const row of rows){const tr=document.createElement('tr');for(const value of row){const td=document.createElement('td');td.textContent=typeof value==='number'?format(value):value;tr.append(td);}fragment.append(tr);}return[byId(name+'-body'),fragment];}
  function render(r){const rows=[];
    for(const [i,result]of r.processes.entries())for(const kind of ['gbm','ou']){const s=result[kind];rows.push([i===0?'A: θ=1.5':'B: θ=3',kind.toUpperCase(),s.mean,s.theoreticalMean,s.variance,s.theoreticalVariance]);}
    const fragments=[table('processes',rows),table('reversion',r.processes.map(r=>[r.parameters.ou.meanReversion,r.ou.halfLife,r.ou.theoreticalMean,r.ou.theoreticalVariance,r.ou.stationaryVariance,r.ou.mean,r.ou.variance])),
      table('poisson',r.poisson.rows.map(row=>[row.n,row.multinomial.value,row.poissonLimit.value,row.absoluteError.value,row.covariance])),
      ...['markov','chebyshev'].map(kind=>table(kind,r.thresholds.map(row=>[row.threshold,row[kind].actualProbability,row[kind].rawBound,row[kind].effectiveBound,row[kind].gap]))),
      table('equality',['markov','chebyshev'].map(kind=>{const x=r.equality[kind];return[kind==='markov'?'Markov: {0,2}':'Chebyshev: {−3,−1,1}',x.actualProbability,x.rawBound,x.effectiveBound,x.verificationStatus];}))];
    for(const [body,fragment]of fragments)body.replaceChildren(fragment);
    const errors=r.poisson.rows.map(row=>row.absoluteError.value),decreases=errors.slice(1).every((e,i)=>e<errors[i]);
    byId('observations').textContent=`For these fixed parameters, the absolute joint-PMF error ${decreases?'decreases at every listed n':'does not decrease at every listed n'}. This observation is specific to this grid and is not a universal monotonicity theorem. The two GBM rows use identical parameters and streams; only OU θ changes. Empirical moment differences are finite-ensemble fluctuations, not identities or a distributional test. Threshold and equality rows contain analytic probabilities, not Monte Carlo estimates.`;
  }
  byId('run').addEventListener('click',async()=>{if(running)return;const current=++token;busy(true);feedback('Running','Computing fixed comparisons. The previous complete tables remain visible.');
    try{const r=await api.runScientificComparisonsAsync();if(current!==token)return;render(r);feedback('Valid','All six tables use one complete, reproducible comparison.');}
    catch(error){if(current!==token)return;feedback(error.status||'Unavailable',`${error.status||'Unavailable'}: ${error.message} Previous complete results were preserved.`);}
    finally{if(current===token)busy(false);}
  });
  byId('cancel').addEventListener('click',()=>{token++;api.cancelScientificComparisons();busy(false);feedback('Cancelled','Scientific comparisons cancelled. Previous complete results were preserved.');});
  byId('reset').addEventListener('click',()=>{token++;api.resetScientificComparisons();busy(false);for(const name of ['processes','reversion','poisson','markov','chebyshev','equality'])byId(name+'-body').replaceChildren();byId('observations').textContent='No numerical comparisons have been run. The scientific conclusions remain available above.';feedback('Not run','Fixed comparisons have been reset. Original experiments are unchanged.');});
  busy(false);
}
