'use strict';

const PoissonQuadratic = (() => {
  const minNormal = 2 ** -1022;
  const limits = Object.freeze({ minParameter: 1e-6, maxParameter: 1e6, maxPaths: 5000,
    maxExpectedEvents: 100000, maxEvents: 200000, maxDraws: 300000,
    streamStride: 524288, zeroRetries: 16, chartPaths: 5, chartPoints: 20000, tableRows: 100 });
  const defaults = Object.freeze({ rate: 2, horizon: 10, pathCount: 100, seed: 42 });

  function positive(value, name) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < minNormal) {
      throw new RangeError(`${name} must be a positive finite normal number.`);
    }
    return value;
  }
  function integer(value, low, high, name) {
    if (!Number.isSafeInteger(value) || value < low || value > high) throw new RangeError(`${name} must be an integer from ${low} to ${high}.`);
    return value;
  }
  function validateParameters(rate, horizon, pathCount, seed) {
    for (const [name, value] of [['Rate', rate], ['Time horizon', horizon]]) {
      positive(value, name);
      if (value < limits.minParameter || value > limits.maxParameter) throw new RangeError(`${name} must be between 0.000001 and 1000000.`);
    }
    integer(pathCount, 1, limits.maxPaths, 'Number of paths');
    integer(seed, 0, 0xffffffff, 'Random seed');
    if (!Number.isFinite(rate * horizon * pathCount) || rate * horizon * pathCount > limits.maxExpectedEvents) {
      throw new RangeError('Expected total events (rate × horizon × paths) must not exceed 100000.');
    }
    return Object.freeze({ rate, horizon, pathCount, seed });
  }

  // Counter-based 32-bit permutation, not a cryptographic generator. Each path
  // owns a disjoint block of 524288 counters; the total draw cap is smaller.
  // Pseudorandom streams approximate independence, not mathematical randomness.
  function createSeededRandom(seed, streamId = 0) {
    integer(seed, 0, 0xffffffff, 'Random seed');
    integer(streamId, 0, limits.maxPaths - 1, 'Stream identifier');
    let counter = streamId * limits.streamStride, used = 0;
    return () => {
      if (used++ >= limits.streamStride) throw new RangeError('Pseudorandom stream block exhausted.');
      let word = (seed + counter++) >>> 0;
      word = Math.imul(word ^ (word >>> 16), 0x21f0aaad);
      word = Math.imul(word ^ (word >>> 15), 0x735a2d97);
      return ((word ^ (word >>> 15)) >>> 0) / 4294967296;
    };
  }
  function sampleExponential(rate, rng) {
    positive(rate, 'Rate');
    if (typeof rng !== 'function') throw new TypeError('A random-number function is required.');
    for (let attempt = 0; attempt < limits.zeroRetries; attempt++) {
      const u = rng();
      if (typeof u !== 'number' || !Number.isFinite(u) || u < 0 || u >= 1) throw new RangeError('RNG output must be finite and in [0, 1).');
      // Reject the exactly zero finite-grid endpoint instead of fabricating a gap.
      if (u === 0) continue;
      const gap = -Math.log1p(-u) / rate;
      if (!Number.isFinite(gap) || gap < minNormal) throw new RangeError('An interarrival time overflows, underflows or is subnormal.');
      return gap;
    }
    throw new RangeError('RNG repeatedly returned zero; a positive waiting time cannot be represented.');
  }
  function makeBudget(options = {}) {
    const maxEvents = options.maxEvents ?? limits.maxEvents, maxDraws = options.maxDraws ?? limits.maxDraws;
    integer(maxEvents, 1, limits.maxEvents, 'Event budget');integer(maxDraws, 1, limits.maxDraws, 'Draw budget');
    return { events: 0, draws: 0, lastYield: 0, maxEvents, maxDraws };
  }
  function* generatePath(rate, horizon, rng, id, budget) {
    const arrivalTimes = [], interarrivalTimes = [];
    let time = 0, nextInterarrival = null, nextArrivalTime = null;
    const boundedRng = () => {
      if (++budget.draws > budget.maxDraws) throw new RangeError('Total random-draw limit exceeded; no partial simulation was committed.');
      return rng();
    };
    while (time < horizon) {
      const gap = sampleExponential(rate, boundedRng), next = time + gap;
      if (!Number.isFinite(next) || !(next > time)) throw new RangeError('Arrival times cannot advance reliably at double precision.');
      if (next > horizon) { nextInterarrival = gap; nextArrivalTime = next; break; }
      if (++budget.events > budget.maxEvents) throw new RangeError('Total event limit exceeded; no partial simulation was committed.');
      interarrivalTimes.push(gap);arrivalTimes.push(next);time = next;
      if (budget.draws - budget.lastYield >= 1024) { budget.lastYield = budget.draws;yield; }
    }
    return Object.freeze({ id, rate, horizon, mode: 'horizon', complete: true,
      interarrivalTimes: Object.freeze(interarrivalTimes), arrivalTimes: Object.freeze(arrivalTimes),
      observedCount: arrivalTimes.length,
      censoring: Object.freeze({ type: 'right', lastArrivalTime: time, exposure: horizon - time,
        nextInterarrival, nextArrivalTime }) });
  }
  function drain(generator) {
    let step = generator.next();while (!step.done) step = generator.next();return step.value;
  }
  function simulatePoissonPath(rate, horizon, rng, options = {}) {
    validateParameters(rate, horizon, 1, 0);
    if (typeof rng !== 'function') throw new TypeError('A random-number function is required.');
    return drain(generatePath(rate, horizon, rng, 0, makeBudget(options)));
  }
  function* generateEnsemble(parameters, options = {}) {
    const { rate, horizon, pathCount, seed } = parameters, budget = makeBudget(options), paths = [];
    for (let id = 0; id < pathCount; id++) {
      paths.push(yield* generatePath(rate, horizon, createSeededRandom(seed, id), id, budget));
      if (id % 64 === 63) yield;
    }
    return Object.freeze({ ...parameters, mode: 'horizon', complete: true, paths: Object.freeze(paths),
      totalEvents: budget.events, totalDraws: budget.draws });
  }
  function simulatePoissonEnsemble(rate, horizon, pathCount, seed, options = {}) {
    return drain(generateEnsemble(validateParameters(rate, horizon, pathCount, seed), options));
  }
  function validateArrivals(arrivalTimes) {
    if (!Array.isArray(arrivalTimes) || arrivalTimes.length > limits.maxEvents) throw new RangeError('Invalid arrival array.');
    let previous = 0;
    for (const time of arrivalTimes) {
      if (typeof time !== 'number' || !Number.isFinite(time) || !(time > previous)) throw new RangeError('Arrivals must be finite, positive and strictly increasing.');
      previous = time;
    }
  }
  function countArrivalsAt(arrivalTimes, time) {
    validateArrivals(arrivalTimes);
    if (typeof time !== 'number' || !Number.isFinite(time) || time < 0) throw new RangeError('Count time must be finite and nonnegative.');
    let low = 0, high = arrivalTimes.length;
    while (low < high) { const mid = Math.floor((low + high) / 2);if (arrivalTimes[mid] <= time) low = mid + 1;else high = mid; }
    return low;
  }
  function validatePath(path, rate, horizon) {
    if (!path || path.rate !== rate || path.horizon !== horizon || path.mode !== 'horizon' || path.complete !== true) throw new RangeError('Complete paths with matching parameters are required.');
    validateArrivals(path.arrivalTimes);
    if (path.observedCount !== path.arrivalTimes.length || !Array.isArray(path.interarrivalTimes) || path.interarrivalTimes.length !== path.observedCount) throw new RangeError('Inconsistent event counts or waiting times.');
    let previous = 0;
    path.arrivalTimes.forEach((time, i) => {
      const gap = positive(path.interarrivalTimes[i], 'Interarrival time'), reconstructed = previous + gap;
      if (time > horizon || Math.abs(reconstructed - time) > 8 * Number.EPSILON * time) throw new RangeError('Inconsistent arrival/waiting times.');
      previous = time;
    });
  }
  function summarizePoissonCounts(paths, rate, horizon) {
    if (!Array.isArray(paths)) throw new TypeError('An array of paths is required.');
    validateParameters(rate, horizon, paths.length, 0);
    let totalEvents = 0;
    for (const path of paths) { validatePath(path, rate, horizon);totalEvents += path.observedCount; }
    if (!Number.isSafeInteger(totalEvents) || totalEvents > limits.maxEvents) throw new RangeError('Impossible or unsupported total count.');
    const pathCount = paths.length, empiricalMean = totalEvents / pathCount;
    // Centered sum on bounded integer counts; use the sample n-1 convention.
    const squares = paths.reduce((sum, p) => sum + (p.observedCount - empiricalMean) ** 2, 0);
    const empiricalVariance = pathCount === 1 ? null : squares / (pathCount - 1), theoreticalMean = rate * horizon;
    if (!Number.isFinite(squares) || !Number.isFinite(theoreticalMean)) throw new RangeError('Count statistics cannot be represented reliably.');
    return Object.freeze({ pathCount, totalEvents, empiricalMean, empiricalVariance,
      varianceConvention: 'sample (n-1)', varianceStatus: pathCount === 1 ? 'undefined' : 'defined',
      theoreticalMean, theoreticalVariance: theoreticalMean, meanDifference: empiricalMean - theoreticalMean,
      varianceDifference: empiricalVariance === null ? null : empiricalVariance - theoreticalMean });
  }
  function buildCountingPoints(path) {
    validateParameters(path?.rate, path?.horizon, 1, 0);
    validatePath(path, path?.rate, path?.horizon);
    const points = [{ x: 0, y: 0 }, ...path.arrivalTimes.map((x, i) => ({ x, y: i + 1 }))];
    if (points[points.length - 1].x !== path.horizon) points.push({ x: path.horizon, y: path.observedCount });
    return points;
  }
  const finish = ensemble => Object.freeze({ ...ensemble, summary: summarizePoissonCounts(ensemble.paths, ensemble.rate, ensemble.horizon) });
  let lastResult = null;
  function runSimulation(parameters, options = {}) {
    const { rate, horizon, pathCount, seed } = parameters || {};
    const next = finish(simulatePoissonEnsemble(rate, horizon, pathCount, seed, options));
    lastResult = next;return next;
  }
  function cancelled() { const error = new Error('Simulation cancelled. The previous valid results were preserved.');error.name = 'AbortError';return error; }
  async function runSimulationAsync(parameters, options = {}) {
    const { rate, horizon, pathCount, seed } = parameters || {};
    const generator = generateEnsemble(validateParameters(rate, horizon, pathCount, seed), options);
    let step;
    do {
      if (options.isCancelled?.()) throw cancelled();
      step = generator.next();
      if (!step.done) await new Promise(resolve => setTimeout(resolve, 0));
    } while (!step.done);
    const next = finish(step.value);
    if (options.isCancelled?.()) throw cancelled();
    lastResult = next;return next;
  }
  const interarrivalLimits = Object.freeze({ maxSampleSize: 50000, maxBins: 200 });
  const interarrivalDefaults = Object.freeze({ rate: 2, sampleSize: 5000, seed: 42, binCount: 30 });
  function validateInterarrivalParameters(rate, sampleSize, seed, binCount) {
    positive(rate, 'Rate');
    if (rate < limits.minParameter || rate > limits.maxParameter) throw new RangeError('Rate must be between 0.000001 and 1000000.');
    integer(sampleSize, 1, interarrivalLimits.maxSampleSize, 'Sample size');
    integer(seed, 0, 0xffffffff, 'Random seed');integer(binCount, 1, interarrivalLimits.maxBins, 'Number of bins');
    return Object.freeze({ rate, sampleSize, seed, binCount });
  }
  function finiteValue(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new RangeError('The evaluation value must be finite.');
  }
  function exponentialPDF(rate, value) {
    positive(rate, 'Rate');finiteValue(value);
    if (value < 0) return 0;
    if (value === 0) return rate;
    // Log-density avoids losing a representable product when exp(-rate*value)
    // alone is below range. Far tails may round to zero at IEEE-754 limits.
    return Math.exp(Math.log(rate) - rate * value);
  }
  function exponentialCDF(rate, value) {
    positive(rate, 'Rate');finiteValue(value);
    return value <= 0 ? 0 : -Math.expm1(-rate * value);
  }
  function exponentialSurvival(rate, value) {
    positive(rate, 'Rate');finiteValue(value);
    return value <= 0 ? 1 : Math.exp(-rate * value);
  }
  function normalResult(value, name, nonzero = false) {
    if (!Number.isFinite(value) || (value !== 0 && Math.abs(value) < minNormal) || (nonzero && value === 0)) {
      throw new RangeError(`${name} is outside reliable normal-double range. No new sample was committed.`);
    }
    return value === 0 ? 0 : value;
  }
  function exponentialMoments(rate) {
    positive(rate, 'Rate');const mean = normalResult(1 / rate, 'Theoretical mean', true);
    return Object.freeze({ mean, variance: normalResult(mean * mean, 'Theoretical variance', true), standardDeviation: mean });
  }
  function* generateInterarrivals(parameters) {
    const rng = createSeededRandom(parameters.seed), values = [];
    // No time horizon, arrival-time stopping rule or filtering of completed gaps.
    for (let i = 0; i < parameters.sampleSize; i++) {
      values.push(sampleExponential(parameters.rate, rng));if ((i + 1) % 1024 === 0) yield;
    }
    return Object.freeze(values);
  }
  function simulateInterarrivalSample(rate, sampleSize, seed) {
    const parameters = validateInterarrivalParameters(rate, sampleSize, seed, interarrivalDefaults.binCount);
    return drain(generateInterarrivals(parameters));
  }
  function validateInterarrivalSample(sample) {
    if (!Array.isArray(sample) || sample.length < 1 || sample.length > interarrivalLimits.maxSampleSize) throw new RangeError('Provide 1–50000 complete interarrival observations.');
    for (const value of sample) {
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || (value !== 0 && value < minNormal)) throw new RangeError('Interarrival observations must be finite nonnegative normal numbers or zero.');
    }
  }
  function accurateSum(values) {
    let sum = 0, correction = 0;
    for (const value of values) {
      const next = sum + value;
      correction += Math.abs(sum) >= Math.abs(value) ? (sum - next) + value : (value - next) + sum;sum = next;
      if (!Number.isFinite(sum) || !Number.isFinite(correction)) throw new RangeError('A statistical intermediate result overflowed.');
    }
    return sum + correction;
  }
  function summarizeInterarrivalSample(sample, rate) {
    validateInterarrivalSample(sample);const theoretical = exponentialMoments(rate), size = sample.length, origin = sample[0];
    const shifted = sample.map(x => x - origin), meanDelta = accurateSum(shifted.map(x => x / size));
    const mean = normalResult(origin + meanDelta, 'Empirical mean', sample.some(x => x > 0));
    let minimum = sample[0], maximum = sample[0], scale = 0;
    const centered = shifted.map((x, i) => { minimum = Math.min(minimum, sample[i]);maximum = Math.max(maximum, sample[i]);const d = x - meanDelta;scale = Math.max(scale, Math.abs(d));return d; });
    let variance = null, standardDeviation = null;
    if (size > 1) {
      standardDeviation = scale === 0 ? 0 : normalResult(scale * Math.sqrt(accurateSum(centered.map(x => (x / scale) ** 2)) / (size - 1)), 'Empirical standard deviation', true);
      variance = normalResult(standardDeviation * standardDeviation, 'Empirical variance', scale !== 0);
    }
    return Object.freeze({ size, mean, variance, standardDeviation, minimum, maximum,
      theoreticalMean: theoretical.mean, theoreticalVariance: theoretical.variance, theoreticalStandardDeviation: theoretical.standardDeviation,
      relativeMeanError: normalResult((mean - theoretical.mean) / theoretical.mean, 'Relative mean error'),
      relativeVarianceError: variance === null ? null : normalResult((variance - theoretical.variance) / theoretical.variance, 'Relative variance error'),
      varianceConvention: 'sample (M-1)', varianceStatus: size === 1 ? 'undefined' : 'defined' });
  }
  function buildEmpiricalCDF(sample) {
    validateInterarrivalSample(sample);const sorted = [...sample].sort((a, b) => a - b), points = [];
    for (let start = 0; start < sorted.length;) {
      let end = start + 1;while (end < sorted.length && sorted[end] === sorted[start]) end++;
      points.push(Object.freeze({ x: sorted[start], left: start / sorted.length, right: end / sorted.length, count: end - start }));start = end;
    }
    return Object.freeze({ size: sorted.length, points: Object.freeze(points) });
  }
  function distanceFromECDF(ecdf, rate, cdf = x => exponentialCDF(rate, x)) {
    let dPlus = 0, dMinus = 0;
    for (const point of ecdf.points) {
      const theory = cdf(point.x);
      dPlus = Math.max(dPlus, point.right - theory);dMinus = Math.max(dMinus, theory - point.left);
    }
    return Object.freeze({ D: Math.max(dPlus, dMinus), dPlus, dMinus });
  }
  function computeExponentialCDFDistance(sample, rate) {
    positive(rate, 'Rate');return distanceFromECDF(buildEmpiricalCDF(sample), rate);
  }
  function buildDensityHistogram(sample, binCount) {
    validateInterarrivalSample(sample);integer(binCount, 1, interarrivalLimits.maxBins, 'Number of bins');
    let maximum = 0;for (const value of sample) maximum = Math.max(maximum, value);
    const upper = maximum === 0 ? 1 : maximum, edges = Array.from({ length: binCount + 1 }, (_, i) => upper * (i / binCount));
    const bins = Array.from({ length: binCount }, (_, i) => ({ lower: edges[i], upper: edges[i + 1], width: normalResult(edges[i + 1] - edges[i], 'Histogram width', true), count: 0 }));
    for (const value of sample) {
      let low = 0, high = binCount;
      while (low < high) { const mid = Math.floor((low + high) / 2);if (value >= edges[mid + 1]) low = mid + 1;else high = mid; }
      bins[Math.min(low, binCount - 1)].count++;
    }
    for (const bin of bins) {
      bin.probability = bin.count / sample.length;
      // Equivalent to count/(M*width), without an overflowing temporary M*width.
      bin.density = normalResult(bin.probability / bin.width, 'Histogram density', bin.count !== 0);Object.freeze(bin);
    }
    const area = accurateSum(bins.map(b => b.density * b.width));
    if (Math.abs(area - 1) > 64 * Number.EPSILON * binCount) throw new RangeError('Histogram normalization cannot be represented reliably.');
    return Object.freeze({ size: sample.length, binCount, lower: 0, upper, edges: Object.freeze(edges), bins: Object.freeze(bins), area,
      rangeReason: maximum === 0 ? 'All observations are zero; unit plotting range used.' : 'Full observed range; no observations excluded.' });
  }
  function assembleInterarrivalResult(parameters, sample) {
    const summary = summarizeInterarrivalSample(sample, parameters.rate), histogram = buildDensityHistogram(sample, parameters.binCount), ecdf = buildEmpiricalCDF(sample);
    const theory = Array.from({ length: 501 }, (_, i) => {
      const x = histogram.upper * (i / 500);
      return Object.freeze({ x, pdf: exponentialPDF(parameters.rate, x), cdf: exponentialCDF(parameters.rate, x) });
    });
    return Object.freeze({ ...parameters, mode: 'fixed-sample', censored: false, sample, summary, histogram, ecdf,
      distance: distanceFromECDF(ecdf, parameters.rate), theory: Object.freeze(theory), theoreticalTail: exponentialSurvival(parameters.rate, histogram.upper) });
  }
  let lastInterarrivalResult = null;
  function runInterarrivalExperiment(parameters) {
    const { rate, sampleSize, seed, binCount } = parameters || {}, validated = validateInterarrivalParameters(rate, sampleSize, seed, binCount);
    const next = assembleInterarrivalResult(validated, drain(generateInterarrivals(validated)));
    lastInterarrivalResult = next;return next;
  }
  async function runInterarrivalExperimentAsync(parameters, options = {}) {
    const { rate, sampleSize, seed, binCount } = parameters || {}, validated = validateInterarrivalParameters(rate, sampleSize, seed, binCount);
    const generator = generateInterarrivals(validated);let step;
    do {
      if (options.isCancelled?.()) throw cancelled();step = generator.next();
      if (!step.done) await new Promise(resolve => setTimeout(resolve, 0));
    } while (!step.done);
    if (options.isCancelled?.()) throw cancelled();
    const next = assembleInterarrivalResult(validated, step.value);
    if (options.isCancelled?.()) throw cancelled();lastInterarrivalResult = next;return next;
  }

  const arrivalLimits = Object.freeze({ maxIndex: 30, maxReplicas: 5000, maxGeneratedGaps: 100000, maxTheoryShape: 1000 });
  const arrivalDefaults = Object.freeze({ rate: 2, arrivalIndex: 5, sampleSize: 5000, seed: 42, binCount: 30 });
  function validateErlang(shape, rate, time) {
    integer(shape, 1, arrivalLimits.maxTheoryShape, 'Erlang shape');positive(rate, 'Rate');
    if (time !== undefined) finiteValue(time);
  }
  function integerLogFactorial(n) {
    return accurateSum(Array.from({ length: Math.max(0, n - 1) }, (_, i) => Math.log(i + 2)));
  }
  function erlangPDF(shape, rate, time) {
    validateErlang(shape, rate, time);finiteValue(time);
    if (shape === 1) return exponentialPDF(rate, time);
    if (time <= 0) return 0;
    const z = rate * time;if (!Number.isFinite(z)) return 0;
    const logZ = z > 0 ? Math.log(z) : Math.log(rate) + Math.log(time);
    const density = Math.exp(Math.log(rate) + (shape - 1) * logZ - z - integerLogFactorial(shape - 1));
    if (!Number.isFinite(density) || density < 0) throw new RangeError('Erlang density cannot be represented reliably.');
    return density;
  }
  function erlangProbabilityPair(shape, rate, time) {
    validateErlang(shape, rate, time);finiteValue(time);
    if (shape === 1) return { cdf: exponentialCDF(rate, time), survival: exponentialSurvival(rate, time) };
    if (time <= 0) return { cdf: 0, survival: 1 };
    const z = rate * time;
    if (z === 0) return { cdf: 0, survival: 1 };
    if (!Number.isFinite(z)) return { cdf: 1, survival: 0 };
    const logFactorial = integerLogFactorial(shape - 1);let logTail, lower;
    if (z < shape + 1) {
      // Positive lower-gamma series. The decreasing term ratios bound the
      // uncomputed remainder by a geometric tail, avoiding 1-Q cancellation.
      let term = 1 / shape, sum = term, correction = 0, converged = false;
      for (let n = 1; n <= 10000; n++) {
        term *= z / (shape + n);const next = sum + term;
        correction += Math.abs(sum) >= Math.abs(term) ? (sum - next) + term : (term - next) + sum;sum = next;
        const ratio = z / (shape + n + 1), remainder = term * ratio / (1 - ratio);
        if (remainder <= 4 * Number.EPSILON * (sum + correction)) { converged = true;break; }
      }
      if (!converged) throw new RangeError('Erlang CDF series did not converge within its iteration limit.');
      logTail = shape * Math.log(z) - z - logFactorial + Math.log(sum + correction);lower = true;
    } else {
      // Q(k,z) is the finite Poisson sum. Scale by its largest (last) term;
      // reverse ratios are below one, even when exp(-z) itself underflows.
      let term = 1;const terms = [term];
      for (let j = shape - 1; j >= 1; j--) { term *= j / z;terms.push(term); }
      logTail = (shape - 1) * Math.log(z) - z - logFactorial + Math.log(accurateSum(terms));lower = false;
    }
    if (Number.isNaN(logTail) || logTail > 0) throw new RangeError('Erlang probability lost numerical reliability; no clipping is applied.');
    const tail = Math.exp(logTail), complement = -Math.expm1(logTail);
    if (![tail, complement].every(p => Number.isFinite(p) && p >= 0 && p <= 1)) throw new RangeError('Erlang probability is outside [0,1].');
    return lower ? { cdf: tail, survival: complement } : { cdf: complement, survival: tail };
  }
  function erlangCDF(shape, rate, time) { return erlangProbabilityPair(shape, rate, time).cdf; }
  function erlangSurvival(shape, rate, time) { return erlangProbabilityPair(shape, rate, time).survival; }
  function erlangMoments(shape, rate) {
    validateErlang(shape, rate);
    if (shape === 1) return Object.freeze({ ...exponentialMoments(rate), coefficientOfVariation: 1 });
    const mean = normalResult(shape / rate, 'Erlang mean', true);
    const standardDeviation = normalResult(Math.sqrt(shape) / rate, 'Erlang standard deviation', true);
    return Object.freeze({ mean, variance: normalResult(mean / rate, 'Erlang variance', true),
      standardDeviation, coefficientOfVariation: 1 / Math.sqrt(shape) });
  }
  function validateArrivalParameters(rate, arrivalIndex, sampleSize, seed, binCount) {
    validateInterarrivalParameters(rate, sampleSize, seed, binCount);
    integer(arrivalIndex, 1, arrivalLimits.maxIndex, 'Arrival index');integer(sampleSize, 1, arrivalLimits.maxReplicas, 'Number of trajectories');
    if (sampleSize * arrivalIndex > arrivalLimits.maxGeneratedGaps) throw new RangeError('Trajectories × arrival index must not exceed 100000 generated intervals.');
    return Object.freeze({ rate, arrivalIndex, sampleSize, seed, binCount });
  }
  function* generateFixedArrivalPath(rate, arrivalIndex, rng, id, budget) {
    const arrivalTimes = [], interarrivalTimes = [];let time = 0;
    const bounded = () => {
      if (++budget.draws > limits.maxDraws) throw new RangeError('Arrival-sample random-draw budget exceeded; no partial sample was committed.');return rng();
    };
    for (let j = 0; j < arrivalIndex; j++) {
      const gap = sampleExponential(rate, bounded), next = time + gap;
      if (!Number.isFinite(next) || !(next > time)) throw new RangeError('Fixed-order arrival sum overflows or cannot advance at double precision.');
      interarrivalTimes.push(gap);arrivalTimes.push(next);time = next;
      if (++budget.gaps % 1024 === 0) yield;
    }
    return Object.freeze({ id, rate, arrivalIndex, mode: 'fixed-arrival', censored: false, complete: true,
      interarrivalTimes: Object.freeze(interarrivalTimes), arrivalTimes: Object.freeze(arrivalTimes), arrivalTime: time });
  }
  function simulateFixedArrivalPath(rate, arrivalIndex, rng) {
    positive(rate, 'Rate');integer(arrivalIndex, 1, arrivalLimits.maxIndex, 'Arrival index');
    if (typeof rng !== 'function') throw new TypeError('A random-number function is required.');
    return drain(generateFixedArrivalPath(rate, arrivalIndex, rng, 0, { draws: 0, gaps: 0 }));
  }
  function* generateArrivalSample(parameters) {
    const sample = [], budget = { draws: 0, gaps: 0 };let firstPath = null;
    for (let id = 0; id < parameters.sampleSize; id++) {
      const path = yield* generateFixedArrivalPath(parameters.rate, parameters.arrivalIndex, createSeededRandom(parameters.seed, id), id, budget);
      if (id === 0) firstPath = path;
      sample.push(path.arrivalTime);if (id % 64 === 63) yield;
    }
    return Object.freeze({ ...parameters, mode: 'fixed-arrival', censored: false, complete: true, sample: Object.freeze(sample),
      diagnostics: Object.freeze({ generatedGaps: budget.gaps, totalDraws: budget.draws, completedReplicas: sample.length, firstPath }) });
  }
  function simulateArrivalTimeSample(rate, arrivalIndex, sampleSize, seed) {
    return drain(generateArrivalSample(validateArrivalParameters(rate, arrivalIndex, sampleSize, seed, interarrivalDefaults.binCount)));
  }
  function summarizeArrivalTimeSample(sample, shape, rate) {
    validateInterarrivalSample(sample);validateArrivalParameters(rate, shape, sample.length, 0, 1);
    // Reuse the unchanged empirical-moment kernel, replacing only the
    // exponential reference fields with the appropriate Erlang moments.
    const empirical = summarizeInterarrivalSample(sample, rate), theory = erlangMoments(shape, rate);
    return Object.freeze({ ...empirical, theoreticalMean: theory.mean, theoreticalVariance: theory.variance,
      theoreticalStandardDeviation: theory.standardDeviation, coefficientOfVariation: theory.coefficientOfVariation,
      relativeMeanError: normalResult((empirical.mean - theory.mean) / theory.mean, 'Arrival relative mean error'),
      relativeVarianceError: empirical.variance === null ? null : normalResult((empirical.variance - theory.variance) / theory.variance, 'Arrival relative variance error') });
  }
  function computeErlangCDFDistance(sample, shape, rate) {
    validateErlang(shape, rate);return distanceFromECDF(buildEmpiricalCDF(sample), rate, t => erlangCDF(shape, rate, t));
  }
  function assembleArrivalResult(generated) {
    const { rate, arrivalIndex, sample, binCount } = generated;
    const summary = summarizeArrivalTimeSample(sample, arrivalIndex, rate), histogram = buildDensityHistogram(sample, binCount), ecdf = buildEmpiricalCDF(sample);
    const theory = Array.from({ length: 501 }, (_, i) => {
      const x = histogram.upper * (i / 500);return Object.freeze({ x, pdf: erlangPDF(arrivalIndex, rate, x), cdf: erlangCDF(arrivalIndex, rate, x) });
    });
    return Object.freeze({ ...generated, summary, histogram, ecdf, theory: Object.freeze(theory),
      distance: distanceFromECDF(ecdf, rate, t => erlangCDF(arrivalIndex, rate, t)), theoreticalTail: erlangSurvival(arrivalIndex, rate, histogram.upper) });
  }
  let lastArrivalResult = null;
  function runArrivalExperiment(parameters) {
    const { rate, arrivalIndex, sampleSize, seed, binCount } = parameters || {};
    const next = assembleArrivalResult(drain(generateArrivalSample(validateArrivalParameters(rate, arrivalIndex, sampleSize, seed, binCount))));
    lastArrivalResult = next;return next;
  }
  async function runArrivalExperimentAsync(parameters, options = {}) {
    const { rate, arrivalIndex, sampleSize, seed, binCount } = parameters || {};
    const generator = generateArrivalSample(validateArrivalParameters(rate, arrivalIndex, sampleSize, seed, binCount));let step;
    do {
      if (options.isCancelled?.()) throw cancelled();step = generator.next();
      if (!step.done) await new Promise(resolve => setTimeout(resolve, 0));
    } while (!step.done);
    if (options.isCancelled?.()) throw cancelled();const next = assembleArrivalResult(step.value);
    if (options.isCancelled?.()) throw cancelled();lastArrivalResult = next;return next;
  }

  const quadraticLimits = Object.freeze({ maxObservations: 5000, maxInputCharacters: 1000000,
    maxMagnitude: Number.MAX_SAFE_INTEGER, tableRows: 100, curvePoints: 201,
    relativePrecisionLimit: Math.sqrt(Number.EPSILON) });
  const freezePairs = pairs => Object.freeze(pairs.map(p => Object.freeze({ x: p.x, y: p.y })));
  // Synthetic illustrative data; coefficients and metrics are always computed.
  const quadraticDefaultDataset = freezePairs([-2, -1, 0, 1, 2].map(x => ({ x, y: x * x })));
  const quadraticExamples = Object.freeze({
    exact: Object.freeze({ label: 'Synthetic exact parabola: Y = X²', dataset: quadraticDefaultDataset }),
    noisy: Object.freeze({ label: 'Synthetic imperfect quadratic data', dataset: freezePairs([
      { x: -2, y: 5 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 2 }, { x: 2, y: 3 }
    ]) }),
    linearPositive: Object.freeze({ label: 'Synthetic perfect positive line: Y = 2X + 1', dataset: freezePairs([-2, -1, 0, 1, 2].map(x => ({ x, y: 2 * x + 1 }))) }),
    linearNegative: Object.freeze({ label: 'Synthetic perfect negative line: Y = −3X + 5', dataset: freezePairs([-2, -1, 0, 1, 2].map(x => ({ x, y: -3 * x + 5 }))) }),
    constantResponse: Object.freeze({ label: 'Synthetic constant response: Y = 5', dataset: freezePairs([-2, -1, 0, 1, 2].map(x => ({ x, y: 5 }))) }),
    // These residuals have zero dot products with 1, X and X², but positive SST.
    constantFit: Object.freeze({ label: 'Synthetic varying Y with constant OLS predictions', dataset: freezePairs([-2, -1, 0, 1, 2].map((x, i) => ({ x, y: [-1, 2, 0, -2, 1][i] }))) })
  });
  function quadraticNumber(value, name, nonzero = false) {
    if (!Number.isFinite(value) || (value !== 0 && Math.abs(value) < minNormal) || (nonzero && value === 0)) {
      throw new RangeError(`${name} is outside reliable normal-double range.`);
    }
    return value === 0 ? 0 : value;
  }
  function quadraticPairs(input) {
    if (!Array.isArray(input) || input.length > quadraticLimits.maxObservations) throw new RangeError('Provide at most 5000 paired observations.');
    return input.map((point, index) => {
      for (const key of ['x', 'y']) {
        const v = point?.[key];
        if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > quadraticLimits.maxMagnitude || (v !== 0 && Math.abs(v) < minNormal)) {
          throw new RangeError(`Observation ${index + 1}: ${key.toUpperCase()} must be a finite normal number or zero, with magnitude at most 9007199254740991.`);
        }
      }
      return { x: point.x === 0 ? 0 : point.x, y: point.y === 0 ? 0 : point.y };
    });
  }
  function validateQuadraticDataset(input) {
    const pairs = quadraticPairs(input);
    if (pairs.length < 3 || new Set(pairs.map(p => p.x)).size < 3) throw new RangeError('Undefined: at least three observations with three distinct X values are required.');
    return pairs;
  }
  function quadraticDecimalKey(token) {
    const [mantissa, exponent = '0'] = token.toLowerCase().split('e');
    const [whole, fraction = ''] = mantissa.replace(/^[+-]/, '').split('.');
    const digits = (whole + fraction).replace(/^0+/, '');if (!digits) return '0';
    const significant = digits.replace(/0+$/, '');
    return (mantissa.startsWith('-') ? '-' : '') + significant + 'e' + (Number(exponent) - fraction.length + digits.length - significant.length);
  }
  function parseQuadraticDataset(raw) {
    if (typeof raw !== 'string') throw new TypeError('Dataset input must be text.');
    if (raw.length > quadraticLimits.maxInputCharacters) throw new RangeError('Dataset input must not exceed 1000000 characters.');
    const numeric = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/, pairs = [];let first = true;
    for (const [index, rawLine] of raw.split(/\r?\n/).entries()) {
      const line = rawLine.trim();if (!line) continue;
      const fields = line.split(',').map(s => s.trim());
      if (first && fields.length === 2 && fields[0] === 'x' && fields[1] === 'y') { first = false;continue; }
      first = false;
      if (fields.length !== 2 || !fields.every(v => numeric.test(v))) throw new SyntaxError(`Line ${index + 1}: use exactly two numeric comma-separated fields; only the first nonempty line may be the lowercase header x,y.`);
      const values = fields.map(token => {
        const v = Number(token);
        if (!Number.isFinite(v) || quadraticDecimalKey(token) !== quadraticDecimalKey(String(v))) throw new RangeError(`Line ${index + 1}: a value overflows, underflows or loses significant decimal digits. Use explicitly rounded input.`);
        return v;
      });
      pairs.push({ x: values[0], y: values[1] });
      if (pairs.length > quadraticLimits.maxObservations) throw new RangeError('Provide at most 5000 paired observations.');
    }
    return validateQuadraticDataset(pairs);
  }
  function solveQuadraticQR(z, response) {
    const n = z.length, columns = [z.map(() => 1), [...z], z.map(x => quadraticNumber(x * x, 'Squared normalized predictor', x !== 0))];
    const rhs = [...response], permutation = [0, 1, 2], norm = a => Math.sqrt(accurateSum(a.map(x => x * x)));
    const initialNorm = Math.sqrt(n), rankTolerance = 64 * Number.EPSILON * Math.max(n, 3);
    for (let k = 0; k < 3; k++) {
      let pivot = k, largest = norm(columns[k].slice(k));
      for (let j = k + 1; j < 3; j++) { const candidate = norm(columns[j].slice(k));if (candidate > largest) { largest = candidate;pivot = j; } }
      if (largest <= rankTolerance * initialNorm) return { rank: k, rankTolerance, reason: 'The normalized design is numerically rank deficient despite distinct X values.' };
      [columns[k], columns[pivot]] = [columns[pivot], columns[k]];
      [permutation[k], permutation[pivot]] = [permutation[pivot], permutation[k]];
      const v = columns[k].slice(k), alpha = -(v[0] >= 0 ? 1 : -1) * largest;v[0] -= alpha;
      const vnorm = norm(v);for (let i = 0; i < v.length; i++) v[i] /= vnorm;
      const reflect = vector => {
        const projection = 2 * accurateSum(v.map((value, i) => value * vector[k + i]));
        for (let i = 0; i < v.length; i++) vector[k + i] -= v[i] * projection;
      };
      for (let j = k; j < 3; j++) reflect(columns[j]);reflect(rhs);
      // Keep the computed diagonal. Only entries analytically eliminated by
      // the Householder reflector are set to zero; fitted coefficients are not.
      for (let i = k + 1; i < n; i++) columns[k][i] = 0;
    }
    const R = Array.from({ length: 3 }, (_, i) => columns.map(c => c[i]));
    const backsolve = vector => {
      const result = [0, 0, 0];
      for (let i = 2; i >= 0; i--) result[i] = (vector[i] - accurateSum(result.slice(i + 1).map((v, j) => R[i][i + 1 + j] * v))) / R[i][i];
      return result;
    };
    // The triangular inverse is used only to estimate conditioning, never to
    // solve normal equations or form an inverse of the design Gram matrix.
    const inverseColumns = [0, 1, 2].map(j => backsolve([0, 1, 2].map(i => Number(i === j))));
    const rNorm = Math.max(...R.map(row => accurateSum(row.map(Math.abs))));
    const inverseNorm = Math.max(...[0, 1, 2].map(i => accurateSum(inverseColumns.map(c => Math.abs(c[i])))));
    const conditionEstimate = quadraticNumber(rNorm * inverseNorm, 'Triangular condition estimate', true);
    const coefficients = [0, 0, 0], solved = backsolve(rhs.slice(0, 3));
    permutation.forEach((original, j) => { coefficients[original] = quadraticNumber(solved[j], 'Normalized coefficient'); });
    return { rank: 3, rankTolerance, conditionEstimate, permutation: Object.freeze(permutation), coefficients, diagonal: Object.freeze(R.map((row, i) => row[i])) };
  }
  function quadraticSquares(values, name) {
    let scale = 0;for (const v of values) scale = Math.max(scale, Math.abs(v));if (scale === 0) return 0;
    const root = quadraticNumber(scale * Math.sqrt(accurateSum(values.map(v => (v / scale) ** 2))), name, true);
    return quadraticNumber(root * root, name, true);
  }
  function computeQuadraticRegression(input) {
    let n = Array.isArray(input) ? input.length : null, diagnostics = {};
    const unavailable = (status, reason) => Object.freeze({ status, reason, n, a: null, b: null, c: null,
      predictions: Object.freeze([]), residuals: Object.freeze([]), SSE: null, SST: null, SSR: null, rSquared: null,
      rSquaredStatus: status, meanY: null, normalization: null, diagnostics: Object.freeze({ ...diagnostics }) });
    try {
      const pairs = quadraticPairs(input);n = pairs.length;const distinct = new Set(pairs.map(p => p.x)).size;
      diagnostics = { distinctX: distinct, method: 'Householder QR with column pivoting' };
      if (n < 3 || distinct < 3) { diagnostics.rank = Math.min(distinct, 3);return unavailable('Undefined', 'At least three observations with three distinct X values are required for unique quadratic coefficients.'); }
      const minX = Math.min(...pairs.map(p => p.x)), maxX = Math.max(...pairs.map(p => p.x));
      const center = minX + (maxX - minX) / 2;
      const scale = quadraticNumber(Math.max(...pairs.map(p => Math.abs(p.x - center))), 'Predictor scale', true);
      const z = pairs.map(p => quadraticNumber((p.x - center) / scale, 'Normalized predictor', p.x !== center));
      const responseOrigin = Math.min(...pairs.map(p => p.y)), shifts = pairs.map(p => p.y - responseOrigin);
      const responseScale = Math.max(...shifts) || 1, response = shifts.map(v => v / responseScale);
      const solved = solveQuadraticQR(z, response);diagnostics = { ...diagnostics, ...solved };delete diagnostics.coefficients;
      if (solved.rank < 3) return unavailable('Unavailable', solved.reason);
      const qrErrorBound = 128 * Number.EPSILON * Math.max(n, 3) * solved.conditionEstimate;
      diagnostics.qrErrorBound = qrErrorBound;diagnostics.relativePrecisionLimit = quadraticLimits.relativePrecisionLimit;
      if (qrErrorBound > quadraticLimits.relativePrecisionLimit) return unavailable('Unavailable', 'The normalized QR condition estimate does not support approximately eight significant digits. Rescale or use better-spread X values.');
      const [alpha, beta, gamma] = solved.coefficients;
      const originalLinear = quadraticNumber(responseScale * beta / scale, 'Original linear contribution', beta !== 0);
      const c = quadraticNumber((responseScale * gamma / scale) / scale, 'Original quadratic coefficient', gamma !== 0);
      const muC = quadraticNumber(center * c, 'Coefficient transformation');
      const b = quadraticNumber(originalLinear - 2 * muC, 'Original linear coefficient');
      const a = quadraticNumber((responseOrigin + responseScale * alpha) - center * originalLinear + muC * center, 'Original intercept');
      const back = [(a - responseOrigin) + center * b + muC * center, scale * (b + 2 * muC), (c * scale) * scale];
      const target = solved.coefficients.map(v => responseScale * v);
      const reconstructionError = accurateSum(back.map((v, i) => Math.abs(v - target[i])));
      const roundingBound = 16 * Number.EPSILON * ((a === responseOrigin ? 0 : Math.abs(a) + Math.abs(responseOrigin)) + Math.abs(center * b) + Math.abs(muC * center)
        + scale * (Math.abs(b) + 2 * Math.abs(muC)) + Math.abs(back[2]));
      diagnostics.reconstructionError = reconstructionError;diagnostics.reconstructionRoundingBound = roundingBound;
      if (!Number.isFinite(roundingBound + reconstructionError) || roundingBound + reconstructionError > quadraticLimits.relativePrecisionLimit * responseScale) {
        return unavailable('Unavailable', 'Original-coordinate coefficient reconstruction is too sensitive at double precision, although the normalized fit may be stable. Explicitly center/rescale the input X values.');
      }
      const fittedShifts = z.map(x => quadraticNumber(responseScale * (alpha + x * (beta + x * gamma)), 'Fitted response'));
      const predictions = fittedShifts.map(v => quadraticNumber(responseOrigin + v, 'Prediction'));
      const residuals = shifts.map((y, i) => quadraticNumber(y - fittedShifts[i], 'Residual'));
      const meanShift = accurateSum(shifts.map(y => y / n)), meanY = quadraticNumber(responseOrigin + meanShift, 'Response mean');
      const SSE = quadraticSquares(residuals, 'Residual sum of squares'), SST = quadraticSquares(shifts.map(y => y - meanShift), 'Total sum of squares');
      const SSR = quadraticSquares(fittedShifts.map(y => y - meanShift), 'Explained sum of squares');
      const normalizedResiduals = residuals.map(v => v / responseScale);
      const orthogonalityError = Math.max(...[0, 1, 2].map(power => Math.abs(accurateSum(z.map((x, i) => x ** power * normalizedResiduals[i])) / n)));
      const checkTolerance = 2048 * Number.EPSILON * Math.max(n, 3) * solved.conditionEstimate;
      const decompositionError = SST === 0 ? SSE + SSR : Math.abs(SSE / SST + SSR / SST - 1);
      const rSquared = SST === 0 ? null : quadraticNumber(1 - SSE / SST, 'R squared');
      diagnostics = { ...diagnostics, orthogonalityError, decompositionError, checkTolerance };
      if (orthogonalityError > checkTolerance || decompositionError > checkTolerance || (rSquared !== null && (rSquared < -checkTolerance || rSquared > 1 + checkTolerance))) {
        return unavailable('Unavailable', 'OLS residual orthogonality or sum-of-squares consistency failed; no coefficient or R² clipping is applied.');
      }
      return Object.freeze({ status: 'Valid', reason: '', n, a, b, c, meanY, predictions: Object.freeze(predictions), residuals: Object.freeze(residuals),
        SSE, SST, SSR, rSquared, rSquaredStatus: SST === 0 ? 'Undefined' : 'Valid',
        normalization: Object.freeze({ center, scale, responseOrigin, responseScale, alpha, beta, gamma, minX, maxX }), diagnostics: Object.freeze(diagnostics) });
    } catch (error) { return unavailable('Unavailable', error.message); }
  }
  function predictQuadratic(model, x) {
    if (model?.status !== 'Valid') throw new RangeError('A Valid quadratic model is required.');
    if (typeof x !== 'number' || !Number.isFinite(x)) throw new RangeError('Prediction X must be finite.');
    const p = model.normalization, z = (x - p.center) / p.scale;
    return quadraticNumber(p.responseOrigin + p.responseScale * (p.alpha + z * (p.beta + z * p.gamma)), 'Prediction');
  }
  function buildQuadraticCurve(model, pointCount = quadraticLimits.curvePoints) {
    if (model?.status !== 'Valid') throw new RangeError('A Valid quadratic model is required.');integer(pointCount, 2, 1001, 'Curve points');
    const { minX, maxX } = model.normalization, points = [];
    for (let i = 0; i < pointCount; i++) {
      const x = i === pointCount - 1 ? maxX : minX + (maxX - minX) * (i / (pointCount - 1));
      if (!points.length || x > points[points.length - 1].x) points.push(Object.freeze({ x, y: predictQuadratic(model, x) }));
    }
    return Object.freeze(points);
  }
  // Center and scale before accumulating products; never subtract raw square sums.
  function centerComparisonVector(values) {
    const origin = Math.min(...values), span = Math.max(...values) - origin, scale = span || 1;
    quadraticNumber(scale, 'Centered-vector scale', true);
    const shifted = values.map(v => quadraticNumber((v - origin) / scale, 'Comparison normalized value', v !== origin));
    const mean = accurateSum(shifted.map(v => v / values.length));
    const centered = shifted.map(v => v - mean), ss = accurateSum(centered.map(v => v * v));
    return { origin, scale, mean, shifted, centered, ss, constant: span === 0 };
  }
  function comparisonRatioProduct(a, b, denominator, name) {
    if (a === 0 || b === 0) return 0;
    for (const candidate of [(a / denominator) * b, (b / denominator) * a, (a * b) / denominator]) {
      if (Number.isFinite(candidate) && Math.abs(candidate) >= minNormal) return candidate;
    }
    throw new RangeError(`${name} is outside reliable normal-double range.`);
  }
  function comparisonCenteredCross(x, y) {
    return accurateSum(x.map((v, i) => quadraticNumber(v * y[i], 'Centered normalized cross-product', v !== 0 && y[i] !== 0)));
  }
  const correlationState = (status, reason) => Object.freeze({ status, reason, r: null, rSquared: null, absR: null, direction: null });
  function pearsonFromVectors(x, y) {
    try {
      const cx = centerComparisonVector(x), cy = centerComparisonVector(y);
      if (cx.constant || cy.constant) return correlationState('Undefined', 'Pearson correlation requires positive variation in both vectors.');
      const cross = comparisonCenteredCross(cx.centered, cy.centered);
      let r = quadraticNumber(cross / Math.sqrt(cx.ss) / Math.sqrt(cy.ss), 'Pearson correlation', cross !== 0);
      const tolerance = 64 * Number.EPSILON * x.length;
      if (!Number.isFinite(r) || Math.abs(r) > 1 + tolerance) return correlationState('Unavailable', 'Centered-product correlation failed its floating-point range check.');
      // Correct only a documented, epsilon-scaled overshoot of the endpoints.
      if (Math.abs(r) > 1) r = Math.sign(r);
      const rSquared = quadraticNumber(r * r, 'Squared correlation', r !== 0);
      return Object.freeze({ status: 'Valid', reason: '', r: r === 0 ? 0 : r, rSquared, absR: Math.abs(r),
        direction: r > 0 ? 'Positive' : r < 0 ? 'Negative' : 'No linear correlation', tolerance });
    } catch (error) { return correlationState('Unavailable', error.message); }
  }
  function computePearsonCorrelation(dataset) {
    try {
      const pairs = quadraticPairs(dataset);
      if (pairs.length < 2) return correlationState('Undefined', 'At least two paired observations are required.');
      return pearsonFromVectors(pairs.map(p => p.x), pairs.map(p => p.y));
    } catch (error) { return correlationState('Unavailable', error.message); }
  }
  function computeLinearRegression(dataset) {
    let n = Array.isArray(dataset) ? dataset.length : null;
    const unavailable = (status, reason) => Object.freeze({ status, reason, n, alpha: null, beta: null,
      predictions: Object.freeze([]), residuals: Object.freeze([]), SSE: null, SST: null, SSR: null,
      rSquared: null, rSquaredStatus: status, normalization: null });
    try {
      const pairs = quadraticPairs(dataset);n = pairs.length;
      if (n < 2) return unavailable('Undefined', 'At least two observations are required for linear OLS.');
      const x = centerComparisonVector(pairs.map(p => p.x)), y = centerComparisonVector(pairs.map(p => p.y));
      if (x.constant) return unavailable('Undefined', 'Linear OLS coefficients are not uniquely identifiable when X is constant.');
      const cross = comparisonCenteredCross(x.centered, y.centered);
      const normalizedSlope = quadraticNumber(cross / x.ss, 'Normalized linear slope', cross !== 0);
      const beta = comparisonRatioProduct(y.scale, normalizedSlope, x.scale, 'Linear slope');
      const meanX = x.origin + x.scale * x.mean, meanY = y.origin + y.scale * y.mean;
      const alpha = quadraticNumber(meanY - beta * meanX, 'Linear intercept');
      const target = y.scale * (y.mean - normalizedSlope * x.mean);
      const reconstructionError = Math.abs((alpha - y.origin) + beta * x.origin - target);
      const roundingBound = 16 * Number.EPSILON * ((alpha === y.origin ? 0 : Math.abs(alpha) + Math.abs(y.origin)) + Math.abs(beta * x.origin) + Math.abs(beta * x.scale));
      if (!Number.isFinite(roundingBound + reconstructionError) || roundingBound + reconstructionError > quadraticLimits.relativePrecisionLimit * y.scale) {
        return unavailable('Unavailable', 'Original linear coefficients are too sensitive to rounding; explicitly center/rescale the input.');
      }
      const fittedShifts = x.centered.map(v => quadraticNumber(y.scale * (y.mean + normalizedSlope * v), 'Linear fitted response'));
      const predictions = fittedShifts.map(v => quadraticNumber(y.origin + v, 'Linear prediction'));
      const residuals = y.shifted.map((v, i) => quadraticNumber(y.scale * v - fittedShifts[i], 'Linear residual'));
      const SSE = quadraticSquares(residuals, 'Linear SSE');
      const SST = quadraticSquares(y.centered.map(v => y.scale * v), 'Linear SST');
      const SSR = quadraticSquares(fittedShifts.map(v => v - y.scale * y.mean), 'Linear SSR');
      const tolerance = 256 * Number.EPSILON * n;
      const orthogonalityError = Math.max(Math.abs(accurateSum(residuals.map(v => v / y.scale)) / n),
        Math.abs(accurateSum(residuals.map((v, i) => v / y.scale * x.centered[i])) / n));
      const decompositionError = SST === 0 ? SSE + SSR : Math.abs(SSE / SST + SSR / SST - 1);
      const rSquared = SST === 0 ? null : quadraticNumber(1 - SSE / SST, 'Linear R squared');
      if (orthogonalityError > tolerance || decompositionError > tolerance || (rSquared !== null && (rSquared < -tolerance || rSquared > 1 + tolerance))) {
        return unavailable('Unavailable', 'Linear residual orthogonality or sum-of-squares consistency failed.');
      }
      return Object.freeze({ status: 'Valid', reason: '', n, alpha, beta, meanX, meanY,
        predictions: Object.freeze(predictions), residuals: Object.freeze(residuals), SSE, SST, SSR, rSquared,
        rSquaredStatus: SST === 0 ? 'Undefined' : 'Valid',
        normalization: Object.freeze({ originX: x.origin, scaleX: x.scale, meanX: x.mean,
          originY: y.origin, scaleY: y.scale, meanY: y.mean, slope: normalizedSlope }),
        diagnostics: Object.freeze({ orthogonalityError, decompositionError, tolerance, reconstructionError, roundingBound }) });
    } catch (error) { return unavailable('Unavailable', error.message); }
  }
  function predictLinear(model, value) {
    if (model?.status !== 'Valid' || !Number.isFinite(value)) throw new RangeError('A Valid linear model and finite predictor are required.');
    const p = model.normalization;
    return quadraticNumber(p.originY + p.scaleY * (p.meanY + p.slope * ((value - p.originX) / p.scaleX - p.meanX)), 'Linear prediction');
  }
  function comparisonCheck(left, right, tolerance, reason) {
    const error = Number.isFinite(left) && Number.isFinite(right) ? Math.abs(left - right) : null;
    const bound = tolerance + tolerance * Math.max(Math.abs(left ?? 0), Math.abs(right ?? 0));
    const status = error !== null && error <= bound ? 'Verified' : 'Unavailable';
    return Object.freeze({ status, reason: status === 'Verified' ? reason : 'The actual values disagree beyond the absolute-plus-relative tolerance or are unavailable.', left, right, error, bound });
  }
  function compareRegressionModels(dataset, quadraticModel = computeQuadraticRegression(dataset)) {
    const linear = computeLinearRegression(dataset), pearson = computePearsonCorrelation(dataset), q = quadraticModel;
    const condition = q.diagnostics?.conditionEstimate || 1;
    // Epsilon, row count and QR conditioning set both absolute and relative
    // tolerances, capped at the existing approximately-eight-digit budget.
    const tolerance = Math.min(quadraticLimits.relativePrecisionLimit, 128 * Number.EPSILON * Math.max(dataset?.length || 0, 3) * Math.max(1, condition));
    const state = (status, reason) => Object.freeze({ status, reason, left: null, right: null, error: null, bound: null });
    const unavailableStatus = [linear.status, q.status, pearson.status].includes('Unavailable') ? 'Unavailable' : 'Undefined';
    let fittedPearson = correlationState(q.status === 'Undefined' ? 'Undefined' : 'Unavailable', q.reason || 'A reliable quadratic fit is required.');
    let linearIdentity = state(unavailableStatus, 'Varying X and Y and a reliable linear OLS fit on the same observations are required.');
    let fittedIdentity = state(unavailableStatus, 'Varying observed and fitted responses and a reliable quadratic OLS fit are required.');
    let nested = state(unavailableStatus, 'Identifiable linear and quadratic OLS models with a common positive SST are required.');
    let equality = state(unavailableStatus, 'Equality cannot be evaluated for unavailable or undefined R² values.');
    let deltaRSquared = null, linearCurve = Object.freeze([]), fittedResolution = null;
    if (linear.status === 'Valid') {
      const minX = Math.min(...dataset.map(p => p.x)), maxX = Math.max(...dataset.map(p => p.x));
      try { linearCurve = Object.freeze([minX, maxX].map(x => Object.freeze({ x, y: predictLinear(linear, x) }))); }
      catch (error) { linearCurve = Object.freeze([]); }
    }
    if (linear.status === 'Valid' && pearson.status === 'Valid' && linear.rSquared !== null) {
      linearIdentity = comparisonCheck(linear.rSquared, pearson.rSquared, tolerance, 'In-sample simple linear OLS with an intercept: R² is compared with Corr(X,Y)².');
    }
    if (q.status === 'Valid' && q.predictions.length === dataset.length) {
      fittedResolution = 64 * Number.EPSILON * q.n * condition * q.normalization.responseScale;
      const span = Math.max(...q.predictions) - Math.min(...q.predictions);
      fittedPearson = span <= fittedResolution
        ? correlationState('Undefined', 'Fitted responses are constant or indistinguishable from constant at the QR rounding resolution; correlating rounding noise is not meaningful. Coefficients and predictions are not altered.')
        : pearsonFromVectors(dataset.map(p => p.y), q.predictions);
      if (fittedPearson.status === 'Valid' && q.rSquared !== null) {
        fittedIdentity = comparisonCheck(q.rSquared, fittedPearson.rSquared, tolerance, 'In-sample quadratic OLS with an intercept: R² is compared with Corr(Y,Ŷ)².');
      } else fittedIdentity = state(fittedPearson.status, fittedPearson.reason);
    }
    if (linear.status === 'Valid' && q.status === 'Valid' && linear.rSquared !== null && q.rSquared !== null) {
      deltaRSquared = q.rSquared - linear.rSquared;
      const sharedSST = comparisonCheck(linear.SST / q.SST, 1, tolerance, 'Both models use the same total sum of squares, compared in relative variance units.');
      // Check the inequality in response-variance units as well as R² units.
      const sseGap = (linear.SSE - q.SSE) / q.SST;
      const passed = sharedSST.status === 'Verified' && sseGap >= -tolerance && deltaRSquared >= -tolerance;
      nested = Object.freeze({ status: passed ? 'Verified' : 'Unavailable',
        reason: passed ? 'The quadratic model contains the line (c=0); its training SSE cannot increase. Both actual SSE and R² inequalities were checked.' : 'The common-SST or nested-model inequalities failed the numerical tolerance.',
        left: q.SSE, right: linear.SSE, error: sseGap, bound: tolerance });
      const curvature = Math.abs(q.normalization.gamma), equivalent = Math.abs(deltaRSquared) <= tolerance && curvature <= tolerance;
      const improved = deltaRSquared > tolerance && curvature > tolerance;
      equality = Object.freeze({ status: passed && (equivalent || improved) ? 'Verified' : 'Unavailable',
        reason: equivalent ? 'Equivalent within floating-point resolution: both ΔR² and the response-scaled normalized quadratic coefficient are within tolerance.'
          : improved ? 'Resolved improvement: ΔR² is positive and the normalized quadratic contribution is nonzero at this tolerance.'
            : 'R² gain and quadratic contribution do not resolve a consistent equality/improvement classification at this precision.',
        equivalent: passed && equivalent, improved: passed && improved, delta: deltaRSquared, normalizedCurvature: curvature, tolerance });
    }
    return Object.freeze({ linear, quadratic: q, pearson, fittedPearson, deltaRSquared, linearCurve, tolerance, fittedResolution,
      identities: Object.freeze({ linear: linearIdentity, fitted: fittedIdentity, nested, equality }) });
  }

  let lastQuadraticResult = null;
  function commitQuadraticDataset(dataset, example) {
    const pairs = validateQuadraticDataset(dataset), model = computeQuadraticRegression(pairs);
    if (model.status !== 'Valid') throw new RangeError(`${model.status}: ${model.reason}`);
    const curve = buildQuadraticCurve(model);
    const comparison = compareRegressionModels(pairs, model);
    const next = Object.freeze({ dataset: freezePairs(pairs), model, curve, example, comparison });lastQuadraticResult = next;return next;
  }
  function applyQuadraticDataset(raw) { return commitQuadraticDataset(parseQuadraticDataset(raw), null); }
  function loadQuadraticExample(id) {
    if (!Object.hasOwn(quadraticExamples, id)) throw new RangeError('Choose an available synthetic quadratic example.');
    return commitQuadraticDataset(quadraticExamples[id].dataset, id);
  }

  const scientificComparisonPlan = Object.freeze({ seed: 42, horizon: 10, pathCount: 1000,
    rates: Object.freeze([0.5, 1, 2, 4]),
    interarrivals: Object.freeze([[1, 500], [1, 5000], [2, 500], [2, 5000]].map(([rate, sampleSize]) => Object.freeze({ rate, sampleSize }))),
    arrivalRate: 2, arrivalSampleSize: 5000, arrivalIndices: Object.freeze([1, 2, 5, 10]),
    regressionCases: Object.freeze([
      ['A', 'Perfect quadratic relationship', 'exact'], ['B+', 'Perfect positive linear relationship', 'linearPositive'],
      ['B−', 'Perfect negative linear relationship', 'linearNegative'], ['C', 'Imperfect quadratic relationship', 'noisy'],
      ['D', 'Constant response', 'constantResponse'], ['E', 'Constant fitted predictions', 'constantFit']
    ].map(([id, label, example]) => Object.freeze({ id, label, example }))) });
  // Orchestration only: reuse the existing generators, summaries, distances and
  // OLS comparison. No interactive experiment state is read or overwritten.
  function* generateScientificComparisons() {
    const plan = scientificComparisonPlan, counts = [], interarrivals = [], arrivals = [], regressions = [];
    for (const rate of plan.rates) {
      yield `Counting process: rate ${rate}`;
      const ensemble = yield* generateEnsemble(validateParameters(rate, plan.horizon, plan.pathCount, plan.seed));
      counts.push(Object.freeze({ rate, horizon: plan.horizon, pathCount: plan.pathCount, seed: plan.seed,
        summary: summarizePoissonCounts(ensemble.paths, rate, plan.horizon),
        counts: Object.freeze(ensemble.paths.map(path => path.observedCount)),
        diagnostics: Object.freeze({ complete: ensemble.complete, totalEvents: ensemble.totalEvents, totalDraws: ensemble.totalDraws }) }));
    }
    for (const { rate, sampleSize } of plan.interarrivals) {
      yield `Complete interarrival sample: rate ${rate}, M=${sampleSize}`;
      const sample = yield* generateInterarrivals(validateInterarrivalParameters(rate, sampleSize, plan.seed, 30));
      interarrivals.push(Object.freeze({ rate, sampleSize, seed: plan.seed, mode: 'fixed-sample', censored: false, sample,
        summary: summarizeInterarrivalSample(sample, rate), distance: computeExponentialCDFDistance(sample, rate) }));
    }
    for (const arrivalIndex of plan.arrivalIndices) {
      yield `Fixed-order arrivals: k=${arrivalIndex}`;
      const generated = yield* generateArrivalSample(validateArrivalParameters(plan.arrivalRate, arrivalIndex, plan.arrivalSampleSize, plan.seed, 30));
      arrivals.push(Object.freeze({ ...generated, summary: summarizeArrivalTimeSample(generated.sample, arrivalIndex, plan.arrivalRate),
        distance: computeErlangCDFDistance(generated.sample, arrivalIndex, plan.arrivalRate) }));
    }
    for (const item of plan.regressionCases) {
      yield `Regression case ${item.id}`;
      const dataset = quadraticExamples[item.example].dataset;
      regressions.push(Object.freeze({ ...item, dataset, comparison: compareRegressionModels(dataset) }));
    }
    return Object.freeze({ plan, complete: true, counts: Object.freeze(counts), interarrivals: Object.freeze(interarrivals),
      arrivals: Object.freeze(arrivals), regressions: Object.freeze(regressions) });
  }
  function computeScientificComparisons() { return drain(generateScientificComparisons()); }
  let lastScientificComparisons = null, scientificRevision = 0;
  async function runScientificComparisonsAsync(options = {}) {
    const revision = ++scientificRevision, generator = generateScientificComparisons();
    const check = () => { if (revision !== scientificRevision || options.isCancelled?.()) throw cancelled(); };
    let step;
    do {
      check();step = generator.next();
      if (!step.done) {
        if (typeof step.value === 'string') options.onProgress?.(step.value);
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    } while (!step.done);
    check();lastScientificComparisons = step.value;return step.value;
  }
  function cancelScientificComparisons() { scientificRevision++;return lastScientificComparisons; }
  function resetScientificComparisons() { scientificRevision++;lastScientificComparisons = null;return null; }

  return Object.freeze({ limits, defaults, validateParameters, createSeededRandom, sampleExponential,
    simulatePoissonPath, simulatePoissonEnsemble, countArrivalsAt, summarizePoissonCounts, buildCountingPoints,
    runSimulation, runSimulationAsync, resetSimulation: () => runSimulation(defaults), get lastResult() { return lastResult; },
    interarrivalLimits, interarrivalDefaults, validateInterarrivalParameters, exponentialPDF, exponentialCDF, exponentialSurvival, exponentialMoments,
    simulateInterarrivalSample, summarizeInterarrivalSample, buildEmpiricalCDF, buildDensityHistogram, computeExponentialCDFDistance,
    runInterarrivalExperiment, runInterarrivalExperimentAsync, resetInterarrivalExperiment: () => runInterarrivalExperiment(interarrivalDefaults),
    get lastInterarrivalResult() { return lastInterarrivalResult; },
    arrivalLimits, arrivalDefaults, validateArrivalParameters, erlangPDF, erlangCDF, erlangSurvival, erlangMoments,
    simulateFixedArrivalPath, simulateArrivalTimeSample, summarizeArrivalTimeSample, computeErlangCDFDistance,
    runArrivalExperiment, runArrivalExperimentAsync, resetArrivalExperiment: () => runArrivalExperiment(arrivalDefaults),
    get lastArrivalResult() { return lastArrivalResult; },
    quadraticLimits, quadraticDefaultDataset, quadraticExamples, validateQuadraticDataset, parseQuadraticDataset,
    computeQuadraticRegression, predictQuadratic, buildQuadraticCurve, applyQuadraticDataset, loadQuadraticExample,
    resetQuadraticDataset: () => loadQuadraticExample('exact'), get lastQuadraticResult() { return lastQuadraticResult; },
    computeLinearRegression, computePearsonCorrelation, predictLinear, compareRegressionModels,
    scientificComparisonPlan, computeScientificComparisons, runScientificComparisonsAsync, cancelScientificComparisons, resetScientificComparisons,
    get lastScientificComparisons() { return lastScientificComparisons; } });
})();

if (typeof document !== 'undefined' && document.getElementById('poisson-form')) initializePoissonUI();

function initializePoissonUI() {
  const api = PoissonQuadratic, byId = id => document.getElementById(id);
  let chart = null, revision = 0;
  const format = value => value === null ? 'Undefined' : Number(value.toPrecision(12)).toString();
  function renderChart(result) {
    byId('poisson-chart-warning').textContent = '';
    try {
      chart?.destroy();chart = null;
      if (typeof Chart === 'undefined') throw new Error('Chart.js is unavailable.');
      Chart.getChart('poisson-count-chart')?.destroy();
      const paths = result.paths.slice(0, api.limits.chartPaths), points = paths.map(api.buildCountingPoints);
      if (points.reduce((sum, p) => sum + p.length, 0) > api.limits.chartPoints) {
        throw new Error('The complete displayed paths exceed the 20000-point chart limit. No partial paths are drawn.');
      }
      const colors = ['#174ea6', '#b45309', '#0f766e', '#7c3aed', '#b91c1c'];
      chart = new Chart(byId('poisson-count-chart'), {
        type: 'line', data: { datasets: points.map((data, i) => ({ label: `Path ${paths[i].id + 1}`, data,
          stepped: 'before', tension: 0, pointRadius: 0, pointHoverRadius: 3, borderWidth: 2, borderColor: colors[i], fill: false })) },
        options: { animation: false, responsive: true, maintainAspectRatio: false,
          scales: { x: { type: 'linear', min: 0, max: result.horizon, title: { display: true, text: 'Time t' } },
            y: { type: 'linear', min: 0, suggestedMax: 1, ticks: { precision: 0 }, title: { display: true, text: 'Count N(t)' } } },
          plugins: { title: { display: true, text: 'Poisson counting paths — N(t)' },
            tooltip: { callbacks: { label: item => `Path ${paths[item.datasetIndex].id + 1}: N(${format(item.parsed.x)}) = ${item.parsed.y}` } } }
        }
      });
    } catch (error) {
      chart?.destroy();chart = null;
      if (typeof Chart !== 'undefined') Chart.getChart('poisson-count-chart')?.destroy();
      byId('poisson-chart-warning').textContent = `${error.message} Statistics and the event table remain available. Run again or reset to retry.`;
    }
  }
  function render() {
    const result = api.lastResult, summary = result.summary;
    byId('poisson-active').textContent = `Active simulation: rate ${format(result.rate)}, horizon ${format(result.horizon)}, ${result.pathCount} paths, seed ${result.seed}. All paths completed successfully.`;
    for (const [key, value] of Object.entries(summary)) {
      const target = byId('poisson-stat-' + key);if (target) target.textContent = typeof value === 'number' || value === null ? format(value) : value;
    }
    byId('poisson-chart-note').textContent = `Showing the first ${Math.min(result.pathCount, api.limits.chartPaths)} complete paths (up to 20000 plotted points). Statistics use all ${result.pathCount} paths and ${result.totalEvents} observed events. No events are subsampled.`;
    const first = result.paths[0], fragment = document.createDocumentFragment();
    first.arrivalTimes.slice(0, api.limits.tableRows).forEach((time, i) => {
      const row = document.createElement('tr');
      for (const [column, value] of [i + 1, first.interarrivalTimes[i], time, i + 1].entries()) {
        const cell = document.createElement('td');cell.dataset.label = ['Arrival', 'Completed interarrival time', 'Arrival time', 'N(t) after arrival'][column];
        cell.textContent = String(value);row.append(cell);
      }
      fragment.append(row);
    });
    byId('poisson-events-body').replaceChildren(fragment);
    byId('poisson-table-note').textContent = `Path 1: showing ${Math.min(first.observedCount, api.limits.tableRows)} of ${first.observedCount} completed events (first 100 rows maximum). All arrays remain available through PoissonQuadratic.lastResult.paths.`;
    byId('poisson-censoring').textContent = `Path 1: the final waiting time is right-censored after ${format(first.censoring.exposure)} time units since its last event. The overshooting generated gap is separate from completed interarrival times. No event is added at the horizon.`;
    renderChart(result);
  }
  function reset() {
    revision++;
    for (const [key, value] of Object.entries(api.defaults)) byId('poisson-' + key).value = String(value);
    api.resetSimulation();render();byId('poisson-run').disabled = false;
    byId('poisson-feedback').textContent = 'Initial seeded simulation restored.';
  }
  byId('poisson-form').addEventListener('input', () => {
    revision++;byId('poisson-run').disabled = false;
    byId('poisson-feedback').textContent = 'Unapplied parameter changes. Displayed results still describe the active simulation; any pending run was cancelled.';
  });
  byId('poisson-form').addEventListener('submit', async event => {
    event.preventDefault();const token = ++revision;
    const read = key => {
      const raw = byId('poisson-' + key).value.trim();
      if (!raw) throw new RangeError('All simulation parameters are required.');
      return Number(raw);
    };
    try {
      const parameters = Object.fromEntries(['rate', 'horizon', 'pathCount', 'seed'].map(key => [key, read(key)]));
      api.validateParameters(parameters.rate, parameters.horizon, parameters.pathCount, parameters.seed);
      byId('poisson-run').disabled = true;byId('poisson-feedback').textContent = 'Simulation running; previous results remain visible until completion.';
      await api.runSimulationAsync(parameters, { isCancelled: () => token !== revision });
      if (token !== revision) return;
      render();byId('poisson-feedback').textContent = 'Simulation complete. All paths and results updated together.';
    } catch (error) {
      if (token === revision) byId('poisson-feedback').textContent = `${error.message} The previous valid simulation is unchanged.`;
    } finally { if (token === revision) byId('poisson-run').disabled = false; }
  });
  byId('poisson-reset').addEventListener('click', reset);
  reset();
}

if (typeof document !== 'undefined' && document.getElementById('interarrival-form')) initializeInterarrivalUI();

function initializeInterarrivalUI() {
  const api = PoissonQuadratic, byId = id => document.getElementById(id);
  const charts = { density: null, cdf: null };let revision = 0;
  const format = value => value === null ? 'Undefined' : Number(value.toPrecision(12)).toString();
  function draw(name, configuration) {
    const id = name === 'density' ? 'interarrival-density-chart' : 'interarrival-cdf-chart';
    const warning = byId('interarrival-' + name + '-warning');warning.textContent = '';
    try {
      charts[name]?.destroy();charts[name] = null;
      if (typeof Chart === 'undefined') throw new Error('Chart.js is unavailable.');
      Chart.getChart(id)?.destroy();charts[name] = new Chart(byId(id), configuration);
    } catch (error) {
      charts[name]?.destroy();charts[name] = null;
      if (typeof Chart !== 'undefined') Chart.getChart(id)?.destroy();
      warning.textContent = `${error.message} All sample statistics and the numerical CDF distance remain available. Generate or reset to retry.`;
    }
  }
  function renderCharts(result) {
    const horizontal = { type: 'linear', min: 0, max: result.histogram.upper, offset: false, title: { display: true, text: 'Interarrival time' } };
    const common = { responsive: true, maintainAspectRatio: false, animation: false, parsing: false,
      plugins: { decimation: { enabled: false } } };
    draw('density', { type: 'bar', data: { datasets: [
      { label: 'Empirical density', data: result.histogram.bins.map(b => ({ x: b.lower + b.width / 2, y: b.density })),
        backgroundColor: 'rgba(23,78,166,0.35)', borderWidth: 0, barThickness: 'flex', barPercentage: 1, categoryPercentage: 1, inflateAmount: 0, order: 2 },
      { type: 'line', label: 'Exponential PDF', data: result.theory.map(p => ({ x: p.x, y: p.pdf })),
        borderColor: '#b45309', borderWidth: 2, pointRadius: 0, tension: 0, fill: false, order: 0 }
    ] }, options: { ...common, scales: { x: { ...horizontal }, y: { type: 'linear', min: 0, title: { display: true, text: 'Density' } } } } });
    draw('cdf', { type: 'line', data: { datasets: [
      { label: 'Empirical CDF', data: [{ x: 0, y: 0 }, ...result.ecdf.points.map(p => ({ x: p.x, y: p.right }))],
        stepped: 'before', borderColor: '#174ea6', borderWidth: 2, pointRadius: 0, tension: 0, fill: false },
      { label: 'Exponential CDF', data: result.theory.map(p => ({ x: p.x, y: p.cdf })),
        borderColor: '#b45309', borderWidth: 2, borderDash: [6, 3], pointRadius: 0, tension: 0, fill: false }
    ] }, options: { ...common, scales: { x: { ...horizontal }, y: { type: 'linear', min: 0, max: 1, title: { display: true, text: 'Cumulative probability' } } } } });
  }
  function render() {
    const result = api.lastInterarrivalResult;
    byId('interarrival-active').textContent = `Active sample: ${result.sampleSize} complete intervals, rate ${format(result.rate)}, seed ${result.seed}, ${result.binCount} bins. Fixed sample size; no horizon and no censored observations.`;
    for (const [key, value] of Object.entries(result.summary)) {
      const target = byId('interarrival-stat-' + key);if (target) target.textContent = typeof value === 'number' || value === null ? format(value) : value;
    }
    for (const [key, value] of Object.entries(result.distance)) byId('interarrival-stat-' + key).textContent = format(value);
    byId('interarrival-stat-histogramArea').textContent = format(result.histogram.area);
    byId('interarrival-stat-theoreticalTail').textContent = format(result.theoreticalTail);
    byId('interarrival-range').textContent = `All ${result.sampleSize} values are used. The plot spans [0, ${format(result.histogram.upper)}], the full observed range. No observations or ECDF jumps are omitted. The theoretical tail beyond this range has probability ${format(result.theoreticalTail)}; theoretical curves are not renormalized.`;
    byId('interarrival-interpretation').textContent = `Theoretical waiting times are nonnegative; all generated intervals are strictly positive. Exponential density decreases with time. Rate ${format(result.rate)} corresponds to scale and mean ${format(result.summary.theoreticalMean)}; a larger rate gives shorter mean waits. The sample mean is ${format(result.summary.mean)} and sample variance is ${format(result.summary.variance)}. ${result.sampleSize === 1 ? 'The sample variance and standard deviation are Undefined because M − 1 = 0. ' : ''}With more observations, sampling fluctuations in estimates generally shrink and the ECDF tends to approach the theoretical CDF; this need not improve monotonically in every run. The waiting-time variance itself remains 1/λ². D = ${format(result.distance.D)} is descriptive, not a p-value or an inferential KS test.`;
    renderCharts(result);
  }
  function reset() {
    revision++;
    for (const [key, value] of Object.entries(api.interarrivalDefaults)) byId('interarrival-' + key).value = String(value);
    api.resetInterarrivalExperiment();render();byId('interarrival-generate').disabled = false;
    byId('interarrival-feedback').textContent = 'Initial fixed-size seeded sample restored. The Poisson path simulation is unchanged.';
  }
  byId('interarrival-form').addEventListener('input', () => {
    revision++;byId('interarrival-generate').disabled = false;
    byId('interarrival-feedback').textContent = 'Unapplied sample parameters. Previous sample results remain active; any pending sample generation was cancelled.';
  });
  byId('interarrival-form').addEventListener('submit', async event => {
    event.preventDefault();const token = ++revision;
    try {
      const parameters = Object.fromEntries(['rate', 'sampleSize', 'seed', 'binCount'].map(key => {
        const raw = byId('interarrival-' + key).value.trim();if (!raw) throw new RangeError('All interarrival parameters are required.');
        return [key, Number(raw)];
      }));
      api.validateInterarrivalParameters(parameters.rate, parameters.sampleSize, parameters.seed, parameters.binCount);
      byId('interarrival-generate').disabled = true;byId('interarrival-feedback').textContent = 'Generating a complete fixed-size sample; previous results remain visible.';
      await api.runInterarrivalExperimentAsync(parameters, { isCancelled: () => token !== revision });
      if (token !== revision) return;
      render();byId('interarrival-feedback').textContent = 'Sample complete. Statistics, histogram and both CDFs updated together.';
    } catch (error) {
      if (token === revision) byId('interarrival-feedback').textContent = `${error.message} The previous valid sample is unchanged.`;
    } finally { if (token === revision) byId('interarrival-generate').disabled = false; }
  });
  byId('interarrival-reset').addEventListener('click', reset);reset();
}

if (typeof document !== 'undefined' && document.getElementById('arrival-form')) initializeArrivalUI();

function initializeArrivalUI() {
  const api = PoissonQuadratic, byId = id => document.getElementById(id), charts = { density: null, cdf: null };let revision = 0;
  const format = value => value === null ? 'Undefined' : Number(value.toPrecision(12)).toString();
  function draw(name, configuration) {
    const id = 'arrival-' + name + '-chart', warning = byId('arrival-' + name + '-warning');warning.textContent = '';
    try {
      charts[name]?.destroy();charts[name] = null;
      if (typeof Chart === 'undefined') throw new Error('Chart.js is unavailable.');
      Chart.getChart(id)?.destroy();charts[name] = new Chart(byId(id), configuration);
    } catch (error) {
      charts[name]?.destroy();charts[name] = null;
      if (typeof Chart !== 'undefined') Chart.getChart(id)?.destroy();
      warning.textContent = `${error.message} All arrival statistics, sample diagnostics and the descriptive CDF distance remain available. Generate or reset to retry.`;
    }
  }
  function renderCharts(result) {
    const horizontal = { type: 'linear', min: 0, max: result.histogram.upper, offset: false, title: { display: true, text: 'Time of the k-th arrival' } };
    const title = `Erlang arrival time: k = ${result.arrivalIndex}, rate λ = ${format(result.rate)}`;
    const common = { responsive: true, maintainAspectRatio: false, animation: false, parsing: false,
      plugins: { title: { display: true, text: title }, decimation: { enabled: false } } };
    draw('density', { type: 'bar', data: { datasets: [
      { label: 'Empirical arrival density', data: result.histogram.bins.map(b => ({ x: b.lower + b.width / 2, y: b.density })),
        backgroundColor: 'rgba(15,118,110,0.35)', borderWidth: 0, barThickness: 'flex', barPercentage: 1, categoryPercentage: 1, inflateAmount: 0, order: 2 },
      { type: 'line', label: 'Erlang PDF', data: result.theory.map(p => ({ x: p.x, y: p.pdf })),
        borderColor: '#b45309', borderWidth: 2, pointRadius: 0, tension: 0, fill: false, order: 0 }
    ] }, options: { ...common, scales: { x: { ...horizontal }, y: { type: 'linear', min: 0, title: { display: true, text: 'Density' } } } } });
    draw('cdf', { type: 'line', data: { datasets: [
      { label: 'Empirical arrival CDF', data: [{ x: 0, y: 0 }, ...result.ecdf.points.map(p => ({ x: p.x, y: p.right }))],
        stepped: 'before', borderColor: '#0f766e', borderWidth: 2, pointRadius: 0, tension: 0, fill: false },
      { label: 'Erlang CDF', data: result.theory.map(p => ({ x: p.x, y: p.cdf })),
        borderColor: '#b45309', borderWidth: 2, borderDash: [6, 3], pointRadius: 0, tension: 0, fill: false }
    ] }, options: { ...common, scales: { x: { ...horizontal }, y: { type: 'linear', min: 0, max: 1, title: { display: true, text: 'Cumulative probability' } } } } });
  }
  function render() {
    const result = api.lastArrivalResult;
    byId('arrival-active').textContent = `Active arrival sample: rate ${format(result.rate)}, fixed index k = ${result.arrivalIndex}, ${result.sampleSize} independent-stream trajectories, seed ${result.seed}, ${result.binCount} bins. One T_k per trajectory; no horizon and no censoring.`;
    for (const [key, value] of Object.entries(result.summary)) {
      const target = byId('arrival-stat-' + key);if (target) target.textContent = typeof value === 'number' || value === null ? format(value) : value;
    }
    for (const [key, value] of Object.entries(result.distance)) byId('arrival-stat-' + key).textContent = format(value);
    byId('arrival-stat-histogramArea').textContent = format(result.histogram.area);byId('arrival-stat-theoreticalTail').textContent = format(result.theoreticalTail);
    byId('arrival-diagnostics').textContent = `Completed replicas: ${result.diagnostics.completedReplicas}; generated gaps: ${result.diagnostics.generatedGaps}; PRNG draws: ${result.diagnostics.totalDraws}. The first trajectory contributes only T_${result.arrivalIndex} = ${format(result.sample[0])}; its ${result.arrivalIndex} intermediate arrival times are diagnostic data, not additional sample observations.`;
    byId('arrival-range').textContent = `All ${result.sampleSize} arrival observations and every ECDF jump are retained. The plots cover [0, ${format(result.histogram.upper)}], the full observed range. Empirical histogram area is ${format(result.histogram.area)}. The theoretical probability beyond this range is ${format(result.theoreticalTail)}; the density is not renormalized.`;
    const kind = result.arrivalIndex === 1 ? 'For k = 1, this is exactly the exponential distribution.' : 'For k > 1, this is an Erlang distribution: its density starts at zero and rises to a peak before decreasing.';
    byId('arrival-interpretation').textContent = `${kind} At fixed rate, theoretical mean k/λ and variance k/λ² grow linearly with k; standard deviation grows as √k/λ. Relative variability decreases: coefficient of variation = 1/√k = ${format(result.summary.coefficientOfVariation)}. Increasing absolute variance is therefore consistent with decreasing relative variability. The sample mean is ${format(result.summary.mean)} versus theoretical ${format(result.summary.theoreticalMean)}; sample variance is ${format(result.summary.variance)} versus theoretical ${format(result.summary.theoreticalVariance)}. ${result.sampleSize === 1 ? 'With M = 1, sample variance and standard deviation are Undefined. ' : ''}D = ${format(result.distance.D)} compares both sides of ECDF jumps and is descriptive, not a p-value or an inferential KS test.`;
    renderCharts(result);
  }
  function reset() {
    revision++;
    for (const [key, value] of Object.entries(api.arrivalDefaults)) byId('arrival-' + key).value = String(value);
    api.resetArrivalExperiment();render();byId('arrival-generate').disabled = false;
    byId('arrival-feedback').textContent = 'Initial fixed-order seeded sample restored. Counting paths and interarrival results are unchanged.';
  }
  byId('arrival-form').addEventListener('input', () => {
    revision++;byId('arrival-generate').disabled = false;
    byId('arrival-feedback').textContent = 'Unapplied arrival parameters. The previous arrival sample remains active; any pending arrival generation was cancelled.';
  });
  byId('arrival-form').addEventListener('submit', async event => {
    event.preventDefault();const token = ++revision;
    try {
      const parameters = Object.fromEntries(['rate', 'arrivalIndex', 'sampleSize', 'seed', 'binCount'].map(key => {
        const raw = byId('arrival-' + key).value.trim();if (!raw) throw new RangeError('All arrival experiment parameters are required.');return [key, Number(raw)];
      }));
      api.validateArrivalParameters(parameters.rate, parameters.arrivalIndex, parameters.sampleSize, parameters.seed, parameters.binCount);
      byId('arrival-generate').disabled = true;byId('arrival-feedback').textContent = 'Generating complete fixed-order trajectories; previous results remain visible.';
      await api.runArrivalExperimentAsync(parameters, { isCancelled: () => token !== revision });
      if (token !== revision) return;
      render();byId('arrival-feedback').textContent = 'Arrival sample complete. Statistics, histogram and both CDFs updated together.';
    } catch (error) {
      if (token === revision) byId('arrival-feedback').textContent = `${error.message} The previous valid arrival sample is unchanged.`;
    } finally { if (token === revision) byId('arrival-generate').disabled = false; }
  });
  byId('arrival-reset').addEventListener('click', reset);reset();
}

if (typeof document !== 'undefined' && document.getElementById('quadratic-form')) initializeQuadraticUI();

function initializeQuadraticUI() {
  const api = PoissonQuadratic, byId = id => document.getElementById(id);let chart = null;
  const format = value => value === null ? 'Undefined' : Number(value.toPrecision(12)).toString();
  function renderChart() {
    const result = api.lastQuadraticResult;byId('quadratic-chart-warning').textContent = '';
    try {
      chart?.destroy();chart = null;if (typeof Chart === 'undefined') throw new Error('Chart.js is unavailable.');
      Chart.getChart('quadratic-chart')?.destroy();
      const datasets = [
        { label: 'Observed pairs', data: result.dataset.map(p => ({ ...p })), showLine: false, pointRadius: 3, backgroundColor: '#174ea6', order: 0 },
        { type: 'line', label: 'Quadratic OLS fit', data: result.curve.map(p => ({ ...p })), showLine: true,
          pointRadius: 0, borderColor: '#b45309', borderWidth: 2, tension: 0, fill: false, order: 1 }
      ];
      if (result.comparison.linearCurve.length) datasets.push({ type: 'line', label: 'Linear OLS fit',
        data: result.comparison.linearCurve.map(p => ({ ...p })), showLine: true, pointRadius: 0,
        borderColor: '#15803d', borderDash: [8, 4], borderWidth: 2, tension: 0, fill: false, order: 1 });
      if (byId('quadratic-residuals').checked) datasets.push({ type: 'line', label: 'Quadratic vertical residuals',
        data: result.dataset.flatMap((p, i) => [{ x: p.x, y: p.y }, { x: p.x, y: result.model.predictions[i] }, { x: p.x, y: null }]),
        pointRadius: 0, borderColor: '#64748b', borderWidth: 1, borderDash: [3, 3], tension: 0, spanGaps: false, fill: false, order: 2 });
      chart = new Chart(byId('quadratic-chart'), { type: 'scatter', data: { datasets }, options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        scales: { x: { type: 'linear', min: result.model.normalization.minX, max: result.model.normalization.maxX, title: { display: true, text: 'X' } }, y: { type: 'linear', title: { display: true, text: 'Y' } } },
        plugins: { title: { display: true, text: 'Observed pairs, linear and quadratic OLS fits' }, tooltip: { filter: item => item.datasetIndex === 0,
          callbacks: { label: item => `X: ${item.raw.x}, Y: ${item.raw.y}` } } }
      } });
    } catch (error) {
      chart?.destroy();chart = null;if (typeof Chart !== 'undefined') Chart.getChart('quadratic-chart')?.destroy();
      byId('quadratic-chart-warning').textContent = `${error.message} Coefficients, metrics and the prediction table remain available. Apply or reset to retry.`;
    }
  }
  function renderComparison(comparison) {
    const { linear, quadratic: q, pearson, fittedPearson, identities } = comparison;
    const modelValue = (model, key) => model.status !== 'Valid' ? model.status : format(model[key]);
    const linearEquation = linear.status === 'Valid'
      ? `Ŷ = ${format(linear.alpha)} ${linear.beta < 0 ? '−' : '+'} ${format(Math.abs(linear.beta))} X` : linear.status;
    const rows = [
      ['Model status', linear.status, q.status], ['Model equation', linearEquation, byId('quadratic-equation').textContent],
      ...['SSE', 'SST', 'SSR', 'rSquared'].map(key => [key === 'rSquared' ? 'R²' : key, modelValue(linear, key), modelValue(q, key)]),
      ['Number of parameters', '2', '3']
    ];
    const fragment = document.createDocumentFragment();
    for (const [label, left, right] of rows) {
      const row = document.createElement('tr'), header = document.createElement('th');header.scope = 'row';header.textContent = label;row.append(header);
      [left, right].forEach((value, i) => { const cell = document.createElement('td');cell.textContent = value;cell.dataset.label = ['Linear Regression', 'Quadratic Regression'][i];row.append(cell); });
      fragment.append(row);
    }
    byId('comparison-body').replaceChildren(fragment);
    const correlationValue = (result, key) => result.status === 'Valid' ? format(result[key]) : result.status;
    byId('comparison-pearson').textContent = correlationValue(pearson, 'r');
    byId('comparison-pearson-squared').textContent = correlationValue(pearson, 'rSquared');
    byId('comparison-fitted').textContent = correlationValue(fittedPearson, 'r');
    byId('comparison-fitted-squared').textContent = correlationValue(fittedPearson, 'rSquared');
    byId('comparison-delta').textContent = comparison.deltaRSquared === null ? identities.nested.status : format(comparison.deltaRSquared);
    for (const [name, title] of [['linear', 'Linear R² = Corr(X,Y)²'], ['fitted', 'Quadratic R² = Corr(Y,Ŷ)²']]) {
      const check = identities[name];
      byId('comparison-' + name + '-check').textContent = `${title}: ${check.status}. ${check.left === null ? '' : `Actual values ${format(check.left)} and ${format(check.right)}; absolute difference ${format(check.error)}; allowed absolute-plus-relative error ${format(check.bound)}. `}${check.reason}`;
    }
    const nested = identities.nested, equality = identities.equality;
    byId('comparison-nested-check').textContent = `Nested-model inequalities: ${nested.status}. ${nested.left === null ? '' : `SSE quadratic ${format(nested.left)} versus SSE linear ${format(nested.right)}; ΔR² ${format(comparison.deltaRSquared)}. `}${nested.reason}`;
    byId('comparison-equality-check').textContent = `Equality versus improvement: ${equality.status}. ${equality.reason}`;
    byId('comparison-interpretation').textContent = `Pearson r(X,Y) measures linear association only. R² describes the fraction of sample response variation explained by the fitted OLS model with an intercept. ${
      linear.status !== 'Valid' ? `${linear.status}: ${linear.reason} ` : ''}${
      pearson.status === 'Valid' ? `Observed r(X,Y) = ${format(pearson.r)}; linear R² = ${format(linear.rSquared)} and quadratic R² = ${format(q.rSquared)}. ` : `${pearson.status}: ${pearson.reason} `}${
      equality.improved ? 'The quadratic term gives a resolved improvement on these training observations. ' : equality.equivalent ? 'The two fits have equivalent R² within the stated numerical resolution. ' : 'Model equality or improvement cannot be resolved under the required conditions. '}${
      fittedPearson.status !== 'Valid' ? `${fittedPearson.status}: ${fittedPearson.reason} R² can remain defined even when this fitted-response correlation is not. ` : 'The fitted-response correlation is distinct from the raw-predictor correlation. '}
      A higher training R² does not guarantee better prediction on new data. Neither R² nor correlation establishes causality.`;
    byId('comparison-diagnostics').textContent = `Absolute and relative base tolerance: ${format(comparison.tolerance)}. Quadratic fitted-response rounding resolution: ${format(comparison.fittedResolution)}. ${
      equality.normalizedCurvature === undefined ? '' : `Absolute normalized quadratic coefficient: ${format(equality.normalizedCurvature)}; ΔR²: ${format(equality.delta)}.`}`;
  }

  function render() {
    const r = api.lastQuadraticResult, m = r.model;
    byId('quadratic-active').textContent = r.example ? `Active dataset: ${api.quadraticExamples[r.example].label}.` : 'Active dataset: Custom paired data applied from the editor.';
    byId('quadratic-status').textContent = m.status;
    for (const key of ['n', 'a', 'b', 'c', 'SSE', 'SST', 'SSR', 'rSquared']) byId('quadratic-stat-' + key).textContent = format(m[key]);
    byId('quadratic-equation').textContent = `Ŷ = ${format(m.a)} ${m.b < 0 ? '−' : '+'} ${format(Math.abs(m.b))} X ${m.c < 0 ? '−' : '+'} ${format(Math.abs(m.c))} X²`;
    byId('quadratic-interpretation').textContent = `The intercept a predicts Y at X = 0; interpret it cautiously when zero is outside the observed range. Coefficient b controls the linear contribution and c controls curvature; the local slope is b + 2cX, not a constant change determined by b alone. This model is linear in its parameters. OLS minimizes squared vertical deviations and does not establish causality. ${m.rSquared === null ? 'R² is Undefined because Y is constant (SST = 0).' : 'R² is a descriptive in-sample fit measure; section 7 compares both models and the relevant correlations.'}`;
    const fragment = document.createDocumentFragment();
    r.dataset.slice(0, api.quadraticLimits.tableRows).forEach((p, i) => {
      const row = document.createElement('tr');
      for (const [j, value] of [i + 1, p.x, p.y, m.predictions[i], m.residuals[i]].entries()) {
        const cell = document.createElement('td');cell.dataset.label = ['Observation', 'Observed X', 'Observed Y', 'Predicted Y', 'Residual'][j];
        cell.textContent = j === 1 || j === 2 ? String(value) : format(value);row.append(cell);
      }
      fragment.append(row);
    });
    byId('quadratic-body').replaceChildren(fragment);
    byId('quadratic-table-note').textContent = `Showing ${Math.min(m.n, api.quadraticLimits.tableRows)} of ${m.n} observations, predictions and residuals (first 100 rows maximum). All ${m.n} observations are used for QR, metrics, plotted observations and residual segments.`;
    byId('quadratic-checks').textContent = `SST ≈ SSR + SSE: verified; normalized residual orthogonality: verified. No coefficient or R² clipping is applied.`;
    byId('quadratic-diagnostics').textContent = `Method: ${m.diagnostics.method}; normalized rank ${m.diagnostics.rank}; triangular-factor condition estimate ${format(m.diagnostics.conditionEstimate)}. QR error bound ${format(m.diagnostics.qrErrorBound)}; reconstruction discrepancy ${format(m.diagnostics.reconstructionError)} and rounding bound ${format(m.diagnostics.reconstructionRoundingBound)} in response units.`;
    byId('quadratic-chart-note').textContent = `The fitted curve uses ${r.curve.length} distinct representable grid points within the observed X range only. It uses normalized-coordinate predictions and straight segments, without spline interpolation. The dashed green line is the linear OLS fit. Residuals belong only to the quadratic model and connect each observation vertically to its quadratic prediction at the same X.`;
    byId('quadratic-example').value = r.example || '';renderComparison(r.comparison);renderChart();
  }
  function setEditor() { byId('quadratic-input').value = 'x,y\n' + api.lastQuadraticResult.dataset.map(p => `${p.x},${p.y}`).join('\n'); }
  function reset() {
    api.resetQuadraticDataset();byId('quadratic-residuals').checked = false;setEditor();render();
    byId('quadratic-feedback').textContent = 'Initial synthetic dataset restored. All three Poisson experiments are unchanged.';
  }
  byId('quadratic-input').addEventListener('input', () => { byId('quadratic-feedback').textContent = 'Unapplied editor changes. All displayed coefficients, metrics and plots still describe the active dataset.'; });
  byId('quadratic-form').addEventListener('submit', event => {
    event.preventDefault();
    try { api.applyQuadraticDataset(byId('quadratic-input').value);render();byId('quadratic-feedback').textContent = 'Dataset applied. The quadratic model and all results updated together.'; }
    catch (error) { byId('quadratic-feedback').textContent = `${error.message} The previous valid dataset and results are unchanged.`; }
  });
  byId('quadratic-load-example').addEventListener('click', () => {
    try { api.loadQuadraticExample(byId('quadratic-example').value);setEditor();render();byId('quadratic-feedback').textContent = 'Synthetic example loaded; all quadratic results updated.'; }
    catch (error) { byId('quadratic-feedback').textContent = `${error.message} The previous valid dataset and results are unchanged.`; }
  });
  byId('quadratic-reset').addEventListener('click', reset);byId('quadratic-residuals').addEventListener('change', renderChart);reset();
}

if (typeof document !== 'undefined' && document.getElementById('scientific-run')) initializeScientificUI();
function initializeScientificUI() {
  const api = PoissonQuadratic, byId = id => document.getElementById(id);let revision = 0;
  const format = value => value === null ? 'Undefined' : Number(value.toPrecision(8)).toString();
  const tableIds = ['scientific-count', 'scientific-wait', 'scientific-arrival', 'scientific-regression'];
  function rowsFragment(id, rows) {
    const labels = [...byId(id + '-table').querySelectorAll('thead th')].map(cell => cell.textContent);
    const fragment = document.createDocumentFragment();
    for (const values of rows) {
      const row = document.createElement('tr');
      values.forEach((value, i) => { const cell = document.createElement('td');cell.textContent = typeof value === 'number' || value === null ? format(value) : value;cell.dataset.label = labels[i];row.append(cell); });
      fragment.append(row);
    }
    return fragment;
  }
  function render(result) {
    if (!result) {
      for (const id of tableIds) byId(id + '-body').replaceChildren();
      byId('scientific-active').textContent = 'No completed comparative results.';
      byId('scientific-run-interpretation')?.remove();return;
    }
    const countRows = result.counts.map(r => [r.rate, r.summary.theoreticalMean, r.summary.theoreticalVariance,
      r.summary.empiricalMean, r.summary.empiricalVariance, r.summary.meanDifference, r.summary.varianceDifference]);
    const waitRows = result.interarrivals.map(r => [r.rate, r.sampleSize, r.summary.mean, r.summary.theoreticalMean,
      r.summary.variance, r.summary.theoreticalVariance, r.distance.D]);
    const arrivalRows = result.arrivals.map(r => [r.arrivalIndex, r.summary.theoreticalMean, r.summary.mean,
      r.summary.theoreticalVariance, r.summary.variance, r.distance.D, r.summary.coefficientOfVariation]);
    const correlationValue = (r, key) => r.status === 'Valid' ? r[key] : r.status;
    const regressionRows = result.regressions.map(r => {
      const c = r.comparison;
      return [`${r.id} — ${r.label}`, correlationValue(c.pearson, 'r'), c.linear.rSquared, c.quadratic.rSquared,
        c.deltaRSquared, correlationValue(c.fittedPearson, 'rSquared'),
        `Linear: ${c.identities.linear.status}; Fitted response: ${c.identities.fitted.status}; Nested models: ${c.identities.nested.status}; Equality/improvement: ${c.identities.equality.status}`];
    });
    // Prepare all four tables and the interpretation before touching displayed results.
    const fragments = [countRows, waitRows, arrivalRows, regressionRows].map((rows, i) => rowsFragment(tableIds[i], rows));
    const observations = [1, 2].map(rate => {
      const small = result.interarrivals.find(r => r.rate === rate && r.sampleSize === 500);
      const large = result.interarrivals.find(r => r.rate === rate && r.sampleSize === 5000);
      const direction = large.distance.D < small.distance.D ? 'decreases' : large.distance.D > small.distance.D ? 'increases' : 'is unchanged';
      return `At rate ${rate}, D ${direction} from ${format(small.distance.D)} (M=500) to ${format(large.distance.D)} (M=5000).`;
    }).join(' ');
    let interpretation = byId('scientific-run-interpretation');
    if (!interpretation) { interpretation = document.createElement('p');interpretation.id = 'scientific-run-interpretation'; }
    interpretation.textContent = `Observed fixed-seed comparisons: ${observations} This observation is specific to these coupled samples, not a monotonic convergence guarantee or an inferential test.`;
    tableIds.forEach((id, i) => byId(id + '-body').replaceChildren(fragments[i]));
    byId('scientific-active').textContent = 'Completed fixed-seed comparisons: 4 count configurations, 4 complete-wait configurations, 4 fixed-order arrival configurations and 5 regression cases (including both signs of case B). Seed 42; all rows come from the existing APIs.';
    byId('scientific-wait-interpretation').after(interpretation);
  }
  function busy(value) { byId('scientific-run').disabled = value;byId('scientific-cancel').disabled = !value; }
  byId('scientific-run').addEventListener('click', async () => {
    const current = ++revision;busy(true);
    byId('scientific-feedback').textContent = 'Running comparisons. Any displayed rows belong to the previous completed run until all configurations finish.';
    try {
      const result = await api.runScientificComparisonsAsync({ isCancelled: () => current !== revision,
        onProgress: phase => { if (current === revision) byId('scientific-feedback').textContent = `Running: ${phase}. Previous complete results are retained; partial rows are not published.`; } });
      if (current !== revision) return;render(result);byId('scientific-feedback').textContent = 'All comparative experiments completed successfully. Tables were updated together; interactive experiment states are unchanged.';
    } catch (error) {
      if (current === revision) byId('scientific-feedback').textContent = `${error.message} No partial comparison was published.`;
    } finally { if (current === revision) busy(false); }
  });
  byId('scientific-cancel').addEventListener('click', () => {
    revision++;api.cancelScientificComparisons();busy(false);
    byId('scientific-feedback').textContent = 'Comparisons cancelled. The previous completed run and all interactive experiments are unchanged.';
  });
  byId('scientific-reset').addEventListener('click', () => {
    revision++;api.resetScientificComparisons();busy(false);render(null);
    byId('scientific-feedback').textContent = 'Comparison tables cleared and pending work cancelled. Fixed parameters remain unchanged; all interactive experiments are preserved.';
  });
  render(api.lastScientificComparisons);
}
