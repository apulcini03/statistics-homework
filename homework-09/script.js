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
  let activeExample = 'A';
  function commit(pairs, exampleId) {
    const next = describeDataset(pairs); // Complete validation before changing any active state.
    const nextPearson = computePearsonCorrelation(next);
    dataset = Object.freeze(pairs.map(pair => Object.freeze({ x: pair.x, y: pair.y })));
    statistics = next;
    pearson = nextPearson;
    activeExample = exampleId;
    return statistics;
  }
  return Object.freeze({
    limits, defaultDataset, examples, pearsonTolerance,
    parseDataset, validateDataset, describeDataset, computePearsonCorrelation, formatNumber,
    get dataset() { return dataset; },
    get statistics() { return statistics; },
    get pearson() { return pearson; },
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
      chart = new Chart(canvas, {
        type: 'scatter',
        data: { datasets: [{ label: 'Active observations (X, Y)', data: api.dataset.map(p => ({ ...p })),
          showLine: false, pointRadius: 3, pointHoverRadius: 5, backgroundColor: '#174ea6' }] },
        options: {
          responsive: true, maintainAspectRatio: false, animation: false,
          scales: {
            x: { type: 'linear', title: { display: true, text: 'X' } },
            y: { type: 'linear', title: { display: true, text: 'Y' } }
          },
          plugins: { title: { display: true, text: 'Scatter plot — active paired observations' },
            tooltip: { callbacks: { label: item => `X: ${item.raw.x}, Y: ${item.raw.y}` } } }
        }
      });
    } catch {
      chart?.destroy();
      chart = null;
      if (typeof Chart !== 'undefined') Chart.getChart(canvas)?.destroy();
      byId('chart-warning').textContent = 'The scatter plot could not be rendered. The active observations and statistics remain available. Apply or reset the dataset to retry.';
    }
  }

  function render() {
    renderTable();
    renderStatistics();
    renderPearson();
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
    render();
    byId('example-feedback').textContent = '';
    byId('dataset-feedback').textContent = 'Restored the original Synthetic illustrative data (8 observations).';
  });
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
