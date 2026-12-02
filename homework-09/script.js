'use strict';

const CorrelationRegression = (() => {
  const limits = Object.freeze({ maxPairs: 5000, tableRows: 100, maxMagnitude: Number.MAX_SAFE_INTEGER });
  const minNormal = 2 ** -1022;
  // Synthetic illustrative data; never replace these with aggregate statistics.
  const defaultDataset = Object.freeze([
    { x: 1, y: 2 }, { x: 2, y: 3 }, { x: 3, y: 5 }, { x: 4, y: 4 },
    { x: 5, y: 6 }, { x: 6, y: 8 }, { x: 7, y: 7 }, { x: 8, y: 9 }
  ].map(pair => Object.freeze(pair)));
  const examples = Object.freeze({
    A: Object.freeze({ title: 'A — Positive correlation', dataset: defaultDataset,
      description: 'Synthetic illustrative data: the original eight paired observations.' }),
    B: Object.freeze({ title: 'B — Perfect positive correlation',
      dataset: Object.freeze([-1, 0, 1, 2].map(x => Object.freeze({ x, y: 2 * x + 1 }))),
      description: 'Synthetic illustrative data: Y = 2X + 1, an exact positive linear relationship.' }),
    C: Object.freeze({ title: 'C — Perfect negative correlation',
      dataset: Object.freeze([-1, 0, 1, 2].map(x => Object.freeze({ x, y: -3 * x + 5 }))),
      description: 'Synthetic illustrative data: Y = −3X + 5, an exact negative linear relationship.' }),
    D: Object.freeze({ title: 'D — Zero correlation with nonlinear dependence',
      dataset: Object.freeze([-2, -1, 0, 1, 2].map(x => Object.freeze({ x, y: x * x }))),
      description: 'Synthetic illustrative data: Y = X² is deterministic and nonconstant. These variables are dependent despite zero linear correlation. Uncorrelation does not imply independence; a zero sample coefficient alone does not establish a population property.' })
  });
  const pearsonTolerance = 32 * Number.EPSILON;
  const regressionTolerance = 256 * Number.EPSILON;
  const identityTolerances = Object.freeze({ absolute: 32 * Number.EPSILON, relative: 128 * Number.EPSILON });

  function numericalError() {
    return new RangeError('Numerical range or precision limit exceeded. Use less extreme values or rescale the input explicitly. The active dataset has not changed.');
  }

  function checked(value) {
    if (!Number.isFinite(value) || (value !== 0 && Math.abs(value) < minNormal)) throw numericalError();
    return value === 0 ? 0 : value;
  }

  function product(a, b) {
    const value = checked(a * b);
    if (a !== 0 && b !== 0 && value === 0) throw numericalError();
    return value;
  }

  function quotient(a, b) {
    const value = checked(a / b);
    if (a !== 0 && value === 0) throw numericalError();
    return value;
  }

  function validateDataset(pairs) {
    if (!Array.isArray(pairs) || pairs.length < 2 || pairs.length > limits.maxPairs) {
      throw new RangeError('Provide between 2 and 5,000 paired observations.');
    }
    return Array.from(pairs, (pair, index) => {
      for (const key of ['x', 'y']) {
        const value = pair?.[key];
        if (typeof value !== 'number' || !Number.isFinite(value)
          || Math.abs(value) > limits.maxMagnitude || (value !== 0 && Math.abs(value) < minNormal)) {
          throw new RangeError(`Observation ${index + 1}: ${key.toUpperCase()} must be a finite normal number or zero, with absolute value at most ${limits.maxMagnitude}.`);
        }
      }
      return { x: pair.x === 0 ? 0 : pair.x, y: pair.y === 0 ? 0 : pair.y };
    });
  }

  function parseDataset(raw) {
    if (typeof raw !== 'string') throw new TypeError('Dataset input must be text.');
    // Bound text before splitting; even a tiny dataset can otherwise contain unbounded whitespace.
    if (raw.length > 1000000) throw new RangeError('Input text must not exceed 1,000,000 characters.');
    const numeric = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
    const pairs = [];
    let first = true;
    for (const [index, rawLine] of raw.split(/\r?\n/).entries()) {
      const line = rawLine.trim();
      if (!line) continue;
      const columns = line.split(',').map(value => value.trim());
      if (first && columns.length === 2 && columns[0] === 'x' && columns[1] === 'y') {
        first = false;
        continue;
      }
      first = false;
      if (columns.length !== 2 || !columns.every(value => numeric.test(value))) {
        throw new SyntaxError(`Line ${index + 1}: use exactly two numeric comma-separated fields. Only the first nonempty line may be the optional lowercase header x,y. Quoted fields are not supported.`);
      }
      const values = columns.map(token => {
        const value = Number(token);
        // Number('1e-999') silently becomes zero; a zero mantissa is the only legitimate literal zero.
        if (value === 0 && /[1-9]/.test(token.split(/[eE]/)[0])) throw numericalError();
        // Reject text whose significant decimal digits disappear during conversion.
        // Compare equivalent decimal forms, not spellings such as 0.10 versus 1e-1.
        if (Number.isFinite(value) && decimalKey(token) !== decimalKey(String(value))) {
          throw new RangeError(`Line ${index + 1}: a coordinate loses significant decimal digits in JavaScript. Use a shorter, explicitly rounded value.`);
        }
        return value;
      });
      pairs.push({ x: values[0], y: values[1] });
      if (pairs.length > limits.maxPairs) throw new RangeError('Provide between 2 and 5,000 paired observations.');
    }
    return validateDataset(pairs);
  }

  function decimalKey(token) {
    const [mantissa, exponent = '0'] = token.toLowerCase().split('e');
    const [whole, fraction = ''] = mantissa.replace(/^[+-]/, '').split('.');
    const digits = (whole + fraction).replace(/^0+/, '');
    if (!digits) return '0';
    const significant = digits.replace(/0+$/, '');
    const power = Number(exponent) - fraction.length + digits.length - significant.length;
    return (mantissa.startsWith('-') ? '-' : '') + significant + 'e' + power;
  }

  // Neumaier compensated summation, with explicit representability checks.
  function compensatedSum(values) {
    let sum = 0, correction = 0;
    for (const value of values) {
      const next = checked(sum + value);
      const error = Math.abs(sum) >= Math.abs(value) ? (sum - next) + value : (value - next) + sum;
      correction = checked(correction + checked(error));
      sum = next;
    }
    return checked(sum + correction);
  }

  function describeDataset(input) {
    const pairs = validateDataset(input);
    const n = pairs.length;
    // Shift before computing means, then center in the shifted coordinates.
    // This preserves small dispersions around a large offset and avoids sum(x²) - n*mean².
    const originX = pairs[0].x, originY = pairs[0].y;
    const shiftedX = pairs.map(p => checked(p.x - originX));
    const shiftedY = pairs.map(p => checked(p.y - originY));
    const meanDeltaX = quotient(compensatedSum(shiftedX), n);
    const meanDeltaY = quotient(compensatedSum(shiftedY), n);
    const dx = shiftedX.map(x => checked(x - meanDeltaX));
    const dy = shiftedY.map(y => checked(y - meanDeltaY));
    const Sxx = compensatedSum(dx.map(x => product(x, x)));
    const Syy = compensatedSum(dy.map(y => product(y, y)));
    const Sxy = compensatedSum(dx.map((x, i) => product(x, dy[i])));
    if (Sxx < 0 || Syy < 0) throw numericalError();
    const varianceX = quotient(Sxx, n - 1), varianceY = quotient(Syy, n - 1);
    return Object.freeze({
      n, meanX: checked(originX + meanDeltaX), meanY: checked(originY + meanDeltaY),
      Sxx, Syy, Sxy, varianceX, varianceY, covariance: quotient(Sxy, n - 1),
      standardDeviationX: checked(Math.sqrt(varianceX)), standardDeviationY: checked(Math.sqrt(varianceY))
    });
  }

  function computePearsonCorrelation(stats) {
    const unavailable = reason => Object.freeze({ status: 'unavailable', r: null, absolute: null,
      sign: null, direction: 'Unavailable', reason, interpretation: reason, roundingCorrected: false });
    if (!stats || !Number.isSafeInteger(stats.n) || stats.n < 2
      || !['Sxx', 'Syy', 'Sxy'].every(key => typeof stats[key] === 'number' && Number.isFinite(stats[key])
        && (stats[key] === 0 || Math.abs(stats[key]) >= minNormal))
      || stats.Sxx < 0 || stats.Syy < 0) {
      return unavailable('Pearson correlation is unavailable: supply valid descriptive statistics for at least two observations, with finite, nonnegative centered sums of squares and no nonzero subnormal sums.');
    }
    const { Sxx, Syy, Sxy } = stats;
    if (Sxx === 0 || Syy === 0) {
      if (Sxy !== 0) return unavailable('The supplied centered sums are inconsistent: zero variability requires zero Sxy.');
      const constant = Sxx === 0 && Syy === 0 ? 'Both variables are constant'
        : Sxx === 0 ? 'X is constant' : 'Y is constant';
      const reason = `${constant}. Pearson correlation is undefined because both variables must have positive variability.`;
      return Object.freeze({ status: 'undefined', r: null, absolute: null, sign: null,
        direction: 'Undefined', reason, interpretation: reason, roundingCorrected: false });
    }
    // Divide by the smaller root first. For valid centered sums, the intermediate
    // magnitude is at most the larger root, avoiding a product of the variances.
    // Using the larger root first could underflow even when the final r is normal.
    const smallRoot = Math.sqrt(Math.min(Sxx, Syy));
    const largeRoot = Math.sqrt(Math.max(Sxx, Syy));
    const intermediate = Sxy / smallRoot;
    let r = intermediate / largeRoot;
    if (!Number.isFinite(intermediate) || !Number.isFinite(r)
      || (Sxy !== 0 && (intermediate === 0 || r === 0 || Math.abs(r) < minNormal))) {
      return unavailable('Pearson correlation is unavailable at reliable double precision: the calculation overflows, underflows or produces a nonzero subnormal coefficient.');
    }
    let roundingCorrected = false;
    if (Math.abs(r) > 1) {
      // 32 epsilon conservatively allows rounding in the supplied centered sums,
      // two square roots and two divisions. Only an outward boundary overshoot
      // is corrected; coefficients already inside the interval are never snapped.
      if (Math.abs(r) - 1 > pearsonTolerance) {
        return unavailable('The supplied centered sums produce |r| greater than 1 beyond the rounding tolerance; no coefficient is reported.');
      }
      r = Math.sign(r);
      roundingCorrected = true;
    }
    if (r === 0) r = 0; // Canonical zero, including an input Sxy of −0.
    const sign = Math.sign(r);
    const direction = sign > 0 ? 'Positive' : sign < 0 ? 'Negative' : 'No linear correlation';
    const interpretation = sign === 0
      ? 'The observed coefficient is zero: no linear association is detected by Pearson in these data. Nonlinear dependence may remain; r = 0 does not imply independence.'
      : `The observed linear association is ${sign > 0 ? 'positive' : 'negative'}: larger X values tend to accompany ${sign > 0 ? 'larger' : 'smaller'} Y values. The sign gives direction; |r| describes the intensity of the observed linear association, without a universal qualitative threshold.`;
    return Object.freeze({ status: 'defined', r, absolute: Math.abs(r), sign, direction,
      reason: '', interpretation: interpretation + ' Even a high absolute correlation does not establish causality.', roundingCorrected });
  }

  // Compensation terms may be subnormal: they are rounding corrections, not
  // reported statistics. Require finite arithmetic and normal final results.
  function regressionSum(values) {
    let sum = 0, correction = 0;
    for (const value of values) {
      const next = sum + value;
      correction += Math.abs(sum) >= Math.abs(value) ? (sum - next) + value : (value - next) + sum;
      if (!Number.isFinite(next) || !Number.isFinite(correction)) throw numericalError();
      sum = next;
    }
    return checked(sum + correction);
  }

  function computeRegressionYOnX(input, stats) {
    const empty = (status, reason, n = null, SST = null) => Object.freeze({
      status, reason, n, a: null, b: null, predictions: Object.freeze([]), residuals: Object.freeze([]),
      SSE: null, SST, SSR: null, rSquared: null, rSquaredStatus: status, rSquaredReason: reason,
      linePoints: Object.freeze([]), checks: Object.freeze({ decomposition: 'unavailable', pearson: 'unavailable' })
    });
    let points;
    try { points = validateDataset(input); }
    catch { return empty('unavailable', 'OLS Y on X requires a valid numeric dataset with at least two observations.'); }
    const n = points.length;
    if (!stats || stats.n !== n || !['meanX', 'meanY', 'Sxx', 'Syy', 'Sxy'].every(key =>
      typeof stats[key] === 'number' && Number.isFinite(stats[key])
      && (stats[key] === 0 || Math.abs(stats[key]) >= minNormal)) || stats.Sxx < 0 || stats.Syy < 0) {
      return empty('unavailable', 'Supply matching, finite descriptive statistics for the active observations.', n);
    }
    const { meanX, meanY, Sxx, Syy, Sxy } = stats;
    const minX = Math.min(...points.map(p => p.x)), maxX = Math.max(...points.map(p => p.x));
    const minY = Math.min(...points.map(p => p.y)), maxY = Math.max(...points.map(p => p.y));
    if (meanX < minX || meanX > maxX || meanY < minY || meanY > maxY
      || (Sxx === 0) !== (minX === maxX) || (Syy === 0) !== (minY === maxY)
      || ((Sxx === 0 || Syy === 0) && Sxy !== 0)) {
      return empty('unavailable', 'The supplied descriptive statistics are inconsistent with the observations.', n, Syy);
    }
    if (Sxx === 0) {
      return empty('undefined', 'X is constant (Sxx = 0). The ordinary OLS slope and intercept are not uniquely identifiable.', n, Syy);
    }
    try {
      const b = quotient(Sxy, Sxx);
      const a = checked(meanY - product(b, meanX));
      const dx = points.map(p => checked(p.x - meanX));
      const dy = points.map(p => checked(p.y - meanY));
      const fittedCentered = dx.map(x => product(b, x));
      // Algebraically a + b*x, evaluated around the means. Residuals are computed
      // before rounding the fitted value back onto a large response offset.
      const predictions = fittedCentered.map(value => checked(meanY + value));
      const residuals = dy.map((y, i) => checked(y - fittedCentered[i]));
      const SSE = regressionSum(residuals.map(value => product(value, value)));
      const SSR = regressionSum(fittedCentered.map(value => product(value, value)));
      const SST = Syy;
      const xScale = Math.max(...dx.map(Math.abs));
      const yScale = Math.max(...dy.map(Math.abs), ...fittedCentered.map(Math.abs), ...residuals.map(Math.abs));
      // Normal equations detect mismatched summaries or excessive mean rounding
      // without recomputing Sxx/Sxy. Normalize these diagnostics to avoid overflow.
      const residualMean = yScale === 0 ? 0 : regressionSum(residuals.map(r => r / yScale)) / n;
      const crossMean = yScale === 0 ? 0
        : regressionSum(dx.map((x, i) => (x / xScale) * (residuals[i] / yScale))) / n;
      if (Math.abs(residualMean) > regressionTolerance || Math.abs(crossMean) > regressionTolerance) {
        return empty('unavailable', 'The stored means and observations do not satisfy the OLS normal equations at reliable double precision. Check that the summaries match; large offsets may require explicit centering or rescaling.', n, SST);
      }
      const decompositionError = SST === 0 ? SSE + SSR : SSE / SST + SSR / SST - 1;
      if (!Number.isFinite(decompositionError) || Math.abs(decompositionError) > regressionTolerance) {
        return empty('unavailable', 'SST, SSR and residual SSE fail the OLS consistency check at reliable double precision.', n, SST);
      }
      const rSquared = SST === 0 ? null : checked(1 - SSE / SST);
      if (rSquared !== null && (rSquared < -regressionTolerance || rSquared > 1 + regressionTolerance)) {
        return empty('unavailable', 'R² is outside its OLS range beyond the numerical tolerance; no clipping is applied.', n, SST);
      }
      const correlation = computePearsonCorrelation(stats);
      const pearsonCheck = SST === 0 ? 'not-applicable' : correlation.status !== 'defined' ? 'unavailable'
        : Math.abs(rSquared - correlation.r * correlation.r) <= regressionTolerance ? 'pass' : 'fail';
      if (pearsonCheck === 'fail') {
        return empty('unavailable', 'Residual R² and Pearson r² disagree beyond the numerical tolerance.', n, SST);
      }
      const linePoints = [minX, maxX].map(x => Object.freeze({ x, y: predictions[points.findIndex(p => p.x === x)] }));
      return Object.freeze({ status: 'defined', reason: '', n, a, b,
        predictions: Object.freeze(predictions), residuals: Object.freeze(residuals), SSE, SST, SSR, rSquared,
        rSquaredStatus: SST === 0 ? 'undefined' : 'defined',
        rSquaredReason: SST === 0 ? 'R² is undefined because SST = 0 (Y is constant), even though the fitted line reproduces Y exactly.' : '',
        linePoints: Object.freeze(linePoints), checks: Object.freeze({ normalEquations: 'pass',
          decomposition: 'pass', pearson: pearsonCheck, relativeTolerance: regressionTolerance }) });
    } catch {
      return empty('unavailable', 'OLS Y on X is unavailable at reliable double precision: a coefficient, prediction, residual or squared-error calculation overflows, underflows or produces an unsupported subnormal result.', n, Syy);
    }
  }

  function computeRegressionXOnY(input, stats) {
    // Reuse the verified OLS kernel with explanatory/response roles exchanged.
    // No new means, Sxx, Syy or Sxy are computed here.
    const swapped = Array.isArray(input) ? Array.from(input, p => ({ x: p?.y, y: p?.x })) : input;
    const swappedStats = stats && typeof stats === 'object' ? {
      n: stats.n, meanX: stats.meanY, meanY: stats.meanX,
      Sxx: stats.Syy, Syy: stats.Sxx, Sxy: stats.Sxy
    } : null;
    const model = computeRegressionYOnX(swapped, swappedStats);
    const swapWords = text => text.replace(/\b(X|Y|Sxx|Syy)\b/g,
      word => ({ X: 'Y', Y: 'X', Sxx: 'Syy', Syy: 'Sxx' })[word]);
    // Parameterize by observed Y: (Xhat(Y), Y). This also draws d = 0
    // as X = meanX and avoids unstable algebraic inversion for tiny d.
    const linePoints = Object.freeze(model.linePoints.map(p => Object.freeze({ x: p.y, y: p.x })));
    return Object.freeze({ status: model.status, reason: swapWords(model.reason), n: model.n,
      c: model.a, d: model.b, predictions: model.predictions, residuals: model.residuals,
      SSE: model.SSE, SST: model.SST, SSR: model.SSR, rSquared: model.rSquared,
      rSquaredStatus: model.rSquaredStatus, rSquaredReason: swapWords(model.rSquaredReason),
      linePoints, checks: model.checks });
  }

  // Signed binary scientific notation preserves products beyond the normal
  // double range. Only bounded mantissas are multiplied; source coefficients
  // and Pearson r are never recomputed or replaced by an identity formula.
  function identityNormalize(mantissa, exponent = 0) {
    if (mantissa === 0) return Object.freeze({ mantissa: 0, exponent: 0 });
    const shift = Math.min(1023, Math.floor(Math.log2(Math.abs(mantissa))));
    let m = mantissa / (2 ** shift), e = exponent + shift;
    if (Math.abs(m) >= 2) { m /= 2; e++; }
    if (Math.abs(m) < 1) { m *= 2; e--; }
    return Object.freeze({ mantissa: m, exponent: e });
  }

  function identityProduct(left, right) {
    const a = identityNormalize(left), b = identityNormalize(right);
    return identityNormalize(a.mantissa * b.mantissa, a.exponent + b.exponent);
  }

  function identityNumber(value) {
    if (value.mantissa === 0) return 0;
    if (value.exponent < -1022 || value.exponent > 1023) return null;
    const number = value.mantissa * (2 ** value.exponent);
    return Number.isFinite(number) && Math.abs(number) >= minNormal ? number : null;
  }

  function identityCompare(left, right) {
    const exponent = left.mantissa === 0 ? right.exponent : right.mantissa === 0 ? left.exponent
      : Math.max(left.exponent, right.exponent);
    const a = left.mantissa === 0 ? 0 : left.mantissa * (2 ** (left.exponent - exponent));
    const b = right.mantissa === 0 ? 0 : right.mantissa * (2 ** (right.exponent - exponent));
    const error = Math.abs(a - b), magnitude = Math.max(Math.abs(a), Math.abs(b));
    // Both tolerances apply after the SAME binary rescaling. A fixed absolute
    // epsilon on the original values would wrongly accept large relative errors
    // for tiny correlations. Exact structural zeros are also checked separately.
    const tolerance = identityTolerances.absolute + identityTolerances.relative * magnitude;
    return Object.freeze({ passed: error <= tolerance, normalizedError: error,
      normalizedTolerance: tolerance, commonExponent: exponent,
      relativeError: magnitude === 0 ? 0 : error / magnitude,
      errorScaled: identityNormalize(error, exponent) });
  }

  function verifyCorrelationRegressionIdentity(stats, pearsonResult, forward, inverse) {
    const currentNumber = (result, key) => result?.status === 'defined' && Number.isFinite(result[key]) ? result[key] : null;
    const result = {
      r: currentNumber(pearsonResult, 'r'), rSquared: null,
      bYX: currentNumber(forward, 'b'), bXY: currentNumber(inverse, 'd'),
      slopeProduct: null, sqrtProduct: null, reconstructedR: null, covarianceSign: null,
      absoluteError: null, reconstructionError: null,
      rSquaredScaled: null, productScaled: null, errorScaled: null, reconstructionErrorScaled: null,
      productComparison: null, reconstructionComparison: null, usedScaledRepresentation: false,
      tolerances: identityTolerances
    };
    const finish = (status, reason) => Object.freeze({ ...result, status, reason });
    if (!stats || !Number.isSafeInteger(stats.n) || stats.n < 2
      || !['Sxx', 'Syy', 'Sxy'].every(key => typeof stats[key] === 'number' && Number.isFinite(stats[key])
        && (stats[key] === 0 || Math.abs(stats[key]) >= minNormal)) || stats.Sxx < 0 || stats.Syy < 0
      || ((stats.Sxx === 0 || stats.Syy === 0) && stats.Sxy !== 0)) {
      return finish('Unavailable', 'Valid, mutually consistent descriptive statistics are required.');
    }
    result.covarianceSign = Math.sign(stats.Sxy) || 0;
    const required = [['Pearson', pearsonResult], ['Y on X regression', forward], ['X on Y regression', inverse]];
    if (required.some(([, value]) => !value || !['defined', 'undefined', 'unavailable'].includes(value.status))) {
      return finish('Unavailable', 'A required Pearson or regression result is missing or has an invalid status.');
    }
    const unavailable = required.find(([, value]) => value.status === 'unavailable');
    if (unavailable) return finish('Unavailable', `${unavailable[0]} is Unavailable. ${unavailable[1].reason || ''}`.trim());
    if (stats.Sxx === 0 || stats.Syy === 0) {
      return finish('Undefined', 'The identity requires Sxx > 0 and Syy > 0. A constant variable makes Pearson or an ordinary OLS slope undefined; zero is not substituted.');
    }
    const undefinedResult = required.find(([, value]) => value.status === 'undefined');
    if (undefinedResult) return finish('Undefined', `${undefinedResult[0]} is Undefined. ${undefinedResult[1].reason || ''}`.trim());
    if (forward.n !== stats.n || inverse.n !== stats.n
      || ![result.r, result.bYX, result.bXY].every(value => typeof value === 'number'
        && Number.isFinite(value) && (value === 0 || Math.abs(value) >= minNormal)) || Math.abs(result.r) > 1) {
      return finish('Unavailable', 'The supplied coefficients must be finite normal numbers or zero, with matching observation counts and Pearson r in [−1, 1].');
    }
    // Two independent products of the actual supplied numbers, not r² copied
    // into the slope product. No Sxy/Sxx or Sxy/Syy divisions are performed here.
    result.rSquaredScaled = identityProduct(result.r, result.r);
    result.productScaled = identityProduct(result.bYX, result.bXY);
    result.rSquared = identityNumber(result.rSquaredScaled);
    result.slopeProduct = identityNumber(result.productScaled);
    result.productComparison = identityCompare(result.rSquaredScaled, result.productScaled);
    result.errorScaled = result.productComparison.errorScaled;
    result.absoluteError = identityNumber(result.errorScaled);
    if (result.productScaled.mantissa >= 0) {
      const e = Math.floor(result.productScaled.exponent / 2);
      const odd = result.productScaled.exponent - 2 * e;
      const root = Math.sqrt(result.productScaled.mantissa * (odd === 1 ? 2 : 1)) * (2 ** e);
      if (Number.isFinite(root) && (root === 0 || root >= minNormal)) {
        result.sqrtProduct = root;
        result.reconstructedR = result.covarianceSign * root || 0;
        result.reconstructionComparison = identityCompare(identityNormalize(result.r), identityNormalize(result.reconstructedR));
        result.reconstructionErrorScaled = result.reconstructionComparison.errorScaled;
        result.reconstructionError = identityNumber(result.reconstructionErrorScaled);
      }
    }
    result.usedScaledRepresentation = [[result.rSquared, result.rSquaredScaled], [result.slopeProduct, result.productScaled],
      [result.absoluteError, result.errorScaled], [result.reconstructionError, result.reconstructionErrorScaled]]
      .some(([value, scaled]) => value === null && scaled !== null);
    if (![result.r, result.bYX, result.bXY].every(value => (Math.sign(value) || 0) === result.covarianceSign)) {
      return finish('Unavailable', 'The signs of Pearson r and both slopes must match sign(Sxy); when Sxy = 0 all three must be exactly zero. The supplied results violate this condition.');
    }
    if (!result.productComparison.passed || !result.reconstructionComparison?.passed || result.sqrtProduct === null) {
      return finish('Unavailable', 'The supplied slope product or sign-corrected correlation disagrees with Pearson beyond the normalized absolute and relative tolerances.');
    }
    return finish('Verified', 'Both numerical comparisons pass using the actual stored slopes and sign(Sxy), without rounding the inputs or substituting r² for their product.');
  }

  function formatNumber(value) {
    if (!Number.isFinite(value)) throw numericalError();
    // Display precision only; calculations and state retain the original numbers.
    if (value === 0) return '0';
    const rounded = Number(value.toPrecision(12));
    return Number.isFinite(rounded) ? rounded.toString() : value.toString();
  }

  let dataset = defaultDataset;
  let statistics = describeDataset(dataset);
  let pearson = computePearsonCorrelation(statistics);
  let regressionYOnX = computeRegressionYOnX(dataset, statistics);
  let regressionXOnY = computeRegressionXOnY(dataset, statistics);
  let identity = verifyCorrelationRegressionIdentity(statistics, pearson, regressionYOnX, regressionXOnY);
  let activeExample = 'A';
  function commit(pairs, exampleId) {
    const next = describeDataset(pairs); // Complete validation before changing any active state.
    const nextPearson = computePearsonCorrelation(next);
    const nextRegression = computeRegressionYOnX(pairs, next);
    const nextInverse = computeRegressionXOnY(pairs, next);
    const nextIdentity = verifyCorrelationRegressionIdentity(next, nextPearson, nextRegression, nextInverse);
    dataset = Object.freeze(pairs.map(pair => Object.freeze({ x: pair.x, y: pair.y })));
    statistics = next;
    pearson = nextPearson;
    regressionYOnX = nextRegression;
    regressionXOnY = nextInverse;
    identity = nextIdentity;
    activeExample = exampleId;
    return statistics;
  }
  return Object.freeze({
    limits, defaultDataset, examples, pearsonTolerance, regressionTolerance, identityTolerances,
    parseDataset, validateDataset, describeDataset, computePearsonCorrelation, computeRegressionYOnX, computeRegressionXOnY, verifyCorrelationRegressionIdentity, formatNumber,
    get dataset() { return dataset; },
    get statistics() { return statistics; },
    get pearson() { return pearson; },
    get regressionYOnX() { return regressionYOnX; },
    get regressionXOnY() { return regressionXOnY; },
    get identity() { return identity; },
    get activeExample() { return activeExample; },
    applyDataset(text) { return commit(parseDataset(text), null); },
    resetDataset() { return commit(defaultDataset, 'A'); },
    loadExample(id) {
      if (!Object.hasOwn(examples, id)) throw new RangeError('Choose a synthetic example from A to D.');
      return commit(examples[id].dataset, id);
    }
  });
})();

// DOM and Chart.js are optional: the numerical API can run without either dependency.
if (typeof document !== 'undefined' && document.getElementById('dataset-form')) initializeDatasetUI();

function initializeDatasetUI() {
  const api = CorrelationRegression;
  const byId = id => document.getElementById(id);
  let chart = null;

  function renderTable() {
    const fragment = document.createDocumentFragment();
    for (const [index, pair] of api.dataset.slice(0, api.limits.tableRows).entries()) {
      const row = document.createElement('tr');
      for (const value of [index + 1, pair.x, pair.y]) {
        const cell = document.createElement('td');
        cell.textContent = String(value); // Show coordinates without display rounding.
        row.append(cell);
      }
      fragment.append(row);
    }
    byId('observations-body').replaceChildren(fragment);
    byId('table-note').textContent = `Showing ${Math.min(api.dataset.length, api.limits.tableRows)} of ${api.dataset.length} observations (first ${api.limits.tableRows} rows maximum). All observations are used for statistics and the scatter plot.`;
  }

  function renderStatistics() {
    for (const [key, value] of Object.entries(api.statistics)) {
      byId('stat-' + key).textContent = api.formatNumber(value);
    }
  }

  function renderPearson() {
    const result = api.pearson;
    const label = result.status === 'defined' ? 'Defined' : result.direction;
    byId('pearson-status').textContent = label;
    byId('pearson-r').textContent = result.r === null ? label : api.formatNumber(result.r);
    byId('pearson-absolute').textContent = result.absolute === null ? label : api.formatNumber(result.absolute);
    byId('pearson-direction').textContent = result.direction;
    byId('pearson-interpretation').textContent = result.interpretation;
    byId('pearson-rounding').textContent = result.roundingCorrected
      ? 'A small outward rounding overshoot was corrected to the boundary within 32 × machine epsilon.' : '';
    const example = api.examples[api.activeExample];
    byId('active-dataset-source').textContent = example
      ? `Active dataset: Synthetic example ${example.title}.` : 'Active dataset: Custom data applied from the editor.';
    byId('example-description').textContent = example?.description || 'These results describe the manually applied observations, not a previously loaded synthetic example.';
    byId('pearson-example').value = api.activeExample || '';
  }

  function renderScatter() {
    const canvas = byId('dataset-scatter');
    byId('chart-warning').textContent = '';
    try {
      chart?.destroy();
      chart = null;
      if (typeof Chart === 'undefined') {
        byId('chart-warning').textContent = 'Chart.js is unavailable. The active observations and statistics remain available. Apply or reset the dataset to retry.';
        return;
      }
      // Also recover from a constructor that registers an instance and then throws.
      Chart.getChart(canvas)?.destroy();
      const datasets = [{ label: 'Active observations (X, Y)', data: api.dataset.map(p => ({ ...p })),
        showLine: false, pointRadius: 3, pointHoverRadius: 5, backgroundColor: '#174ea6', order: 0 }];
      const model = api.regressionYOnX;
      if (model.status === 'defined') {
        datasets.push({ type: 'line', label: 'OLS Y on X', data: model.linePoints.map(p => ({ ...p })),
          showLine: true, pointRadius: 0, borderColor: '#b45309', borderWidth: 2, tension: 0, fill: false, order: 1 });
      }
      const inverse = api.regressionXOnY;
      if (inverse.status === 'defined') {
        datasets.push({ type: 'line', label: 'OLS X on Y', data: inverse.linePoints.map(p => ({ ...p })),
          showLine: true, pointRadius: 0, borderColor: '#0f766e', borderWidth: 3, borderDash: [6, 3],
          tension: 0, fill: false, order: 1 });
      }
      if (model.status === 'defined' && byId('show-residuals').checked) {
        datasets.push({ type: 'line', label: 'Vertical residuals',
          data: api.dataset.flatMap((p, i) => [{ x: p.x, y: p.y }, { x: p.x, y: model.predictions[i] }, { x: p.x, y: null }]),
          showLine: true, spanGaps: false, pointRadius: 0, borderColor: '#64748b', borderWidth: 1,
          borderDash: [3, 3], tension: 0, fill: false, order: 2 });
      }
      if (inverse.status === 'defined' && byId('show-horizontal-residuals').checked) {
        datasets.push({ type: 'line', label: 'Horizontal residuals',
          data: api.dataset.flatMap((p, i) => [{ x: p.x, y: p.y }, { x: inverse.predictions[i], y: p.y }, { x: null, y: p.y }]),
          showLine: true, spanGaps: false, pointRadius: 0, borderColor: '#7c3aed', borderWidth: 1,
          borderDash: [2, 3], tension: 0, fill: false, order: 2 });
      }
      chart = new Chart(canvas, {
        type: 'scatter',
        data: { datasets },
        options: {
          responsive: true, maintainAspectRatio: false, animation: false,
          scales: {
            x: { type: 'linear', title: { display: true, text: 'X' } },
            y: { type: 'linear', title: { display: true, text: 'Y' } }
          },
          plugins: { title: { display: true, text: 'Active observations and OLS fits' },
            tooltip: { filter: item => item.datasetIndex === 0,
              callbacks: { label: item => `X: ${item.raw.x}, Y: ${item.raw.y}` } } }
        }
      });
    } catch {
      chart?.destroy();
      chart = null;
      if (typeof Chart !== 'undefined') Chart.getChart(canvas)?.destroy();
      byId('chart-warning').textContent = 'The scatter plot could not be rendered. The active observations and statistics remain available. Apply or reset the dataset to retry.';
    }
  }

  function renderRegression() {
    const model = api.regressionYOnX;
    const label = model.status === 'defined' ? 'Defined' : model.status === 'undefined' ? 'Undefined' : 'Unavailable';
    byId('regression-status').textContent = label;
    for (const key of ['a', 'b', 'SSE', 'SST', 'SSR']) {
      byId('regression-' + key).textContent = model[key] === null ? label : api.formatNumber(model[key]);
    }
    byId('regression-rSquared').textContent = model.rSquared === null
      ? model.rSquaredStatus === 'undefined' ? 'Undefined' : 'Unavailable' : api.formatNumber(model.rSquared);
    byId('regression-equation').textContent = model.status !== 'defined' ? label
      : `Ŷ = ${api.formatNumber(model.a)} ${model.b < 0 ? '−' : '+'} ${api.formatNumber(Math.abs(model.b))} X`;
    byId('regression-interpretation').textContent = model.status !== 'defined' ? model.reason
      : `For a one-unit increase in X, predicted Y changes by ${api.formatNumber(model.b)} units. The intercept predicts Y at X = 0; this may have no practical meaning when zero is outside the observed X range. OLS minimizes squared vertical deviations. This statistical relationship does not establish causality. ${model.rSquaredReason}`;
    byId('regression-checks').textContent = model.status !== 'defined' ? 'Numerical checks are unavailable.'
      : `Numerical implementation checks: SST ≈ SSR + SSE: verified; R² ≈ r²: ${model.checks.pearson === 'pass' ? 'verified' : model.checks.pearson === 'not-applicable' ? 'not applicable (constant Y)' : 'unavailable at Pearson precision'}. These checks use a relative/normalized tolerance of 256 × machine epsilon; no R² clipping is applied.`;
    const fragment = document.createDocumentFragment();
    if (model.status === 'defined') {
      for (const [i, pair] of api.dataset.slice(0, api.limits.tableRows).entries()) {
        const row = document.createElement('tr');
        for (const [column, value] of [i + 1, pair.x, pair.y, model.predictions[i], model.residuals[i]].entries()) {
          const cell = document.createElement('td');
          cell.dataset.label = ['Observation', 'Observed X', 'Observed Y', 'Predicted Y', 'Residual'][column];
          cell.textContent = column === 1 || column === 2 ? String(value) : api.formatNumber(value);
          row.append(cell);
        }
        fragment.append(row);
      }
    }
    byId('regression-body').replaceChildren(fragment);
    byId('regression-table-note').textContent = model.status !== 'defined' ? 'No predictions or residuals are available for this model.'
      : `Showing ${Math.min(model.n, api.limits.tableRows)} of ${model.n} predictions and residuals (first ${api.limits.tableRows} rows maximum). All ${model.n} observations are used for every calculation and residual segment.`;
    byId('show-residuals').disabled = model.status !== 'defined';
    if (model.status !== 'defined') byId('show-residuals').checked = false;
    byId('regression-chart-note').textContent = model.status === 'defined'
      ? 'The Y on X line spans the observed X range. Optional segments show vertical residuals at the same X coordinate.'
      : 'The Y on X line and vertical residual segments are unavailable for this model; the active observations remain visible.';
  }

  function renderInverseRegression() {
    const model = api.regressionXOnY;
    const label = model.status === 'defined' ? 'Defined' : model.status === 'undefined' ? 'Undefined' : 'Unavailable';
    byId('inverse-regression-status').textContent = label;
    for (const key of ['c', 'd', 'SSE', 'SST', 'SSR']) {
      byId('inverse-regression-' + key).textContent = model[key] === null ? label : api.formatNumber(model[key]);
    }
    byId('inverse-regression-rSquared').textContent = model.rSquared === null
      ? model.rSquaredStatus === 'undefined' ? 'Undefined' : 'Unavailable' : api.formatNumber(model.rSquared);
    byId('inverse-regression-equation').textContent = model.status !== 'defined' ? label
      : `X̂ = ${api.formatNumber(model.c)} ${model.d < 0 ? '−' : '+'} ${api.formatNumber(Math.abs(model.d))} Y`;
    byId('inverse-regression-interpretation').textContent = model.status !== 'defined' ? model.reason
      : `For a one-unit increase in Y, predicted X changes by ${api.formatNumber(model.d)} units. The intercept predicts X at Y = 0; this may have no practical meaning when zero is outside the observed Y range. This fit minimizes squared horizontal deviations, not perpendicular distances. The relationship does not establish causality. ${model.rSquaredReason}`;
    byId('inverse-regression-checks').textContent = model.status !== 'defined' ? 'Numerical checks are unavailable.'
      : `Numerical implementation checks: SST_X ≈ SSR_X + SSE_X: verified; R²_X ≈ r²: ${model.checks.pearson === 'pass' ? 'verified' : model.checks.pearson === 'not-applicable' ? 'not applicable (constant X)' : 'unavailable at Pearson precision'}. The relative/normalized tolerance is 256 × machine epsilon; no R² clipping is applied.`;
    const fragment = document.createDocumentFragment();
    if (model.status === 'defined') {
      for (const [i, pair] of api.dataset.slice(0, api.limits.tableRows).entries()) {
        const row = document.createElement('tr');
        for (const [column, value] of [i + 1, pair.x, pair.y, model.predictions[i], model.residuals[i]].entries()) {
          const cell = document.createElement('td');
          cell.dataset.label = ['Observation', 'Observed X', 'Observed Y', 'Predicted X', 'Residual X'][column];
          cell.textContent = column === 1 || column === 2 ? String(value) : api.formatNumber(value);
          row.append(cell);
        }
        fragment.append(row);
      }
    }
    byId('inverse-regression-body').replaceChildren(fragment);
    byId('inverse-regression-table-note').textContent = model.status !== 'defined' ? 'No predicted X values or horizontal residuals are available for this model.'
      : `Showing ${Math.min(model.n, api.limits.tableRows)} of ${model.n} predicted X values and residuals (first ${api.limits.tableRows} rows maximum). All ${model.n} observations are used in every inverse-fit calculation and horizontal residual segment.`;
    byId('show-horizontal-residuals').disabled = model.status !== 'defined';
    if (model.status !== 'defined') byId('show-horizontal-residuals').checked = false;
    byId('inverse-regression-chart-note').textContent = model.status !== 'defined'
      ? 'The X on Y line and horizontal residuals are unavailable for this model; the active observations remain visible.'
      : model.d === 0
        ? `The X on Y fit is the vertical line X = ${api.formatNumber(model.c)}. Horizontal residuals keep Y constant; no division by d = 0 is used.`
        : 'The X on Y line is parameterized by the observed Y range using (predicted X, Y). Horizontal residuals keep Y constant.';
  }

  function renderIdentity() {
    const result = api.identity;
    const display = (number, scaled) => number !== null ? String(number) : scaled
      ? `${scaled.mantissa} × 2^${scaled.exponent} (scaled)` : result.status;
    byId('identity-status').textContent = result.status;
    for (const [id, key, scaledKey] of [
      ['r', 'r'], ['rSquared', 'rSquared', 'rSquaredScaled'], ['bYX', 'bYX'], ['bXY', 'bXY'],
      ['product', 'slopeProduct', 'productScaled'], ['root', 'sqrtProduct'], ['reconstructed', 'reconstructedR'],
      ['error', 'absoluteError', 'errorScaled'], ['reconstruction-error', 'reconstructionError', 'reconstructionErrorScaled']
    ]) byId('identity-' + id).textContent = display(result[key], result[scaledKey]);
    byId('identity-sign').textContent = result.covarianceSign === null ? result.status
      : result.covarianceSign > 0 ? '+1' : String(result.covarianceSign);
    byId('identity-reason').textContent = result.reason;
    byId('identity-explanation').textContent = result.status === 'Undefined'
      ? 'Pearson and both OLS slopes must be defined to verify this identity. A constant variable cannot be treated as zero correlation.'
      : result.status === 'Unavailable'
        ? 'The current results do not support a reliable numerical verification. Available values are shown for diagnosis; a discrepancy is not treated as Verified.'
      : result.covarianceSign < 0
        ? `Both slopes are negative because Sxy < 0. The nonnegative square root (${result.sqrtProduct}) gives |r|, not the negative r. Multiplying by sign(Sxy) = −1 reconstructs the negative correlation.`
        : result.covarianceSign > 0
          ? 'Both slopes are positive because Sxy > 0. The square root gives |r|; sign(Sxy) = +1 reconstructs the positive correlation.'
          : 'Both centered sums of squares are positive, while Sxy, r and both slopes are zero. The identity is Verified, not Undefined. Zero linear correlation does not imply independence.';
    byId('identity-scaled-note').textContent = result.usedScaledRepresentation
      ? 'Some values are shown as mantissa × 2^exponent because an ordinary normal double cannot represent them reliably. The comparison uses those scaled values; no nonzero product or error is replaced with zero.' : '';
  }

  function render() {
    renderTable();
    renderStatistics();
    renderPearson();
    renderRegression();
    renderInverseRegression();
    renderIdentity();
    renderScatter();
  }

  function setEditor() {
    byId('dataset-input').value = 'x,y\n' + api.dataset.map(p => `${p.x},${p.y}`).join('\n');
    byId('editor-state').textContent = 'The editor matches the active dataset.';
  }

  byId('dataset-input').addEventListener('input', () => {
    byId('editor-state').textContent = 'Unapplied editor changes. All displayed results still describe the active dataset.';
  });
  byId('dataset-form').addEventListener('submit', event => {
    event.preventDefault();
    try {
      api.applyDataset(byId('dataset-input').value);
    } catch (error) {
      byId('dataset-feedback').textContent = error.message;
      return;
    }
    render();
    byId('editor-state').textContent = 'The editor has been applied. All displayed results describe the active dataset.';
    byId('example-feedback').textContent = '';
    byId('dataset-feedback').textContent = `Applied ${api.statistics.n} observations. Values shown below describe the active dataset.`;
  });
  byId('reset-dataset').addEventListener('click', () => {
    api.resetDataset();
    setEditor();
    byId('show-residuals').checked = false;
    byId('show-horizontal-residuals').checked = false;
    render();
    byId('example-feedback').textContent = '';
    byId('dataset-feedback').textContent = 'Restored the original Synthetic illustrative data (8 observations).';
  });
  byId('show-residuals').addEventListener('change', renderScatter);
  byId('show-horizontal-residuals').addEventListener('change', renderScatter);
  byId('load-example').addEventListener('click', () => {
    try {
      api.loadExample(byId('pearson-example').value);
    } catch (error) {
      byId('example-feedback').textContent = error.message;
      return;
    }
    setEditor();
    render();
    const message = `Loaded Synthetic example ${api.examples[api.activeExample].title}. All displayed results describe the active dataset.`;
    byId('dataset-feedback').textContent = message;
    byId('example-feedback').textContent = message;
  });
  setEditor();
  render();
  byId('dataset-feedback').textContent = 'Loaded the original Synthetic illustrative data (8 observations). Editing the text does not change the active dataset until Apply Dataset succeeds.';
}
