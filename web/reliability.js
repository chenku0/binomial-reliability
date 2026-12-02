// GB/T 4087—2009，4.1 与附录 B。与项目根目录的 Python 实现使用相同的公式。
(() => {
  "use strict";

  function bisect(belowRoot, high) {
    let low = 0;
    while (true) {
      const middle = (low + high) / 2;
      if (middle === low || middle === high) return middle;
      if (belowRoot(middle)) low = middle;
      else high = middle;
    }
  }

  function logGamma(shape) {
    if (shape === 0.5) return Math.log(Math.PI) / 2;
    // 先递推到 16，再用斯特林展开（舍去项小于双精度舍入误差）。
    let shift = 0;
    let x = shape;
    while (x < 16) {
      shift += Math.log(x);
      x += 1;
    }
    const invSquare = 1 / (x * x);
    const correction = 1 / 12 + invSquare * (-1 / 360 + invSquare *
      (1 / 1260 + invSquare * (-1 / 1680 + invSquare / 1188)));
    return (x - 0.5) * Math.log(x) - x + Math.log(2 * Math.PI) / 2 + correction / x - shift;
  }

  function gammaQuantile(shape, logP, logQ) {
    const normalizer = logGamma(shape);
    function below(x) {
      const factor = shape * Math.log(x) - x - normalizer;
      if (x < shape + 1) {
        let term = 1 / shape;
        let sum = term;
        for (let j = 1; term > sum * 1e-16; j++) {
          term *= x / (shape + j);
          sum += term;
        }
        return factor + Math.log(sum) < logP;
      }
      // 以连分式直接计算上尾，可保留接近 1 的分位数精度。
      let b = x + 1 - shape;
      let c = Infinity;
      let d = 1 / b;
      let fraction = d;
      for (let j = 1; ; j++) {
        const numerator = j * (shape - j);
        b += 2;
        d = 1 / (b + numerator * d);
        c = b + numerator / c;
        const change = c * d;
        fraction *= change;
        if (Math.abs(change - 1) <= 1e-15) return factor + Math.log(fraction) > logQ;
      }
    }
    let high = Math.max(1, shape);
    while (below(high)) high *= 2;
    return bisect(below, high);
  }

  function normalQuantile(p) {
    if (p === 0.5) return 0;
    // 若 Z 为标准正态变量，则 Z² / 2 服从 Gamma(1/2, 1)。
    const tail = Math.min(p, 1 - p);
    const gamma = gammaQuantile(0.5, Math.log1p(-2 * tail), Math.log(2 * tail));
    return Math.sign(p - 0.5) * Math.sqrt(2 * gamma);
  }

  function logGammaBound(confidence, successes, total) {
    const failures = total - successes;
    const logRatio = Math.log1p((failures + 1) / successes);
    const delta = Math.log1p((failures + 1) / (successes * (total + 2))) /
      Math.log1p((failures + 1) / (successes + 1));
    const eta = (2 - delta) / (2 * delta - 0.355 * delta ** 3);
    const shape = logRatio / Math.log1p(1 / eta);
    const quantile = gammaQuantile(shape, Math.log(confidence), Math.log1p(-confidence));
    return Math.exp(-quantile / eta);
  }

  function logCurvature(x) {
    if (Math.abs(x) >= 0.02) return (x - Math.log1p(x)) / (x * x);
    let sum = 0;
    for (let j = 10; j >= 0; j--) sum = 1 / (j + 2) - x * sum;
    return sum;
  }

  function peizerPrattBound(confidence, successes, total) {
    const failures = total - successes;
    const a = failures + 0.5;
    const b = successes - 0.5;
    const quantile = normalQuantile(confidence);
    return bisect((r) => {
      const q = 1 - r;
      const t = r > 0.5 ? a - total * q : total * r - b;
      const correction = r / (failures + 1) - q / successes + (r - 0.5) / (total + 1);
      const d = t + 1 / 6 - q / 3 + 0.02 * correction;
      let curvature;
      if (Math.abs(t) <= 0.5 * Math.min(a, b)) {
        curvature = logCurvature(-t / a) / a + logCurvature(t / b) / b;
      } else {
        // 接近总体比例的一侧用 log1p，远端使用原式以避免 log1p(-1)。
        const logA = Math.abs(t) < a / 2 ? -Math.log1p(-t / a) : Math.log(a / total) - Math.log(q);
        const logB = Math.abs(t) < b / 2 ? -Math.log1p(t / b) : Math.log(b / total) - Math.log(r);
        curvature = (a * logA + b * logB) / (t * t);
      }
      const h = d * Math.sqrt(2 * curvature / (1 + 1 / (6 * total)));
      return h + quantile < 0;
    }, 1);
  }

  function lowerBound(confidence, successes, total) {
    if (!Number.isFinite(confidence) || confidence <= 0 || confidence >= 1) {
      throw new RangeError("置信水平须大于 0 且小于 1");
    }
    if (!Number.isSafeInteger(total) || total < 1) throw new RangeError("试验总数须为正的安全整数");
    if (!Number.isSafeInteger(successes) || successes < 0 || successes > total) {
      throw new RangeError("成功次数须为 0 到试验总数之间的整数");
    }
    if (successes === 0) return 0;
    if (successes === total) return Math.exp(Math.log1p(-confidence) / total);
    if (successes === 1) return -Math.expm1(Math.log(confidence) / total);
    if (total - successes <= 3) return logGammaBound(confidence, successes, total);
    return peizerPrattBound(confidence, successes, total);
  }

  globalThis.BinomialReliability = Object.freeze({lowerBound});
})();
