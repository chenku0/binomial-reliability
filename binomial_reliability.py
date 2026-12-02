"""按 GB/T 4087—2009 附录 B 计算二项分布可靠度单侧置信下限。"""

import argparse
import math
from decimal import MAX_EMAX, MIN_EMIN, Context, Decimal, InvalidOperation, localcontext
from statistics import NormalDist


def _bisect(below_root, high):
    low = 0.0
    while True:
        mid = (low + high) / 2
        if mid == low or mid == high:
            return mid
        if below_root(mid):
            low = mid
        else:
            high = mid


def _gamma_quantile(shape, probability):
    """自由度为 2Z 的卡方分位数等于 Gamma(Z, 1) 分位数的两倍。"""
    log_p = math.log(probability)
    log_q = math.log1p(-probability)
    log_gamma = math.lgamma(shape)

    def below(x):
        factor = shape * math.log(x) - x - log_gamma
        if x < shape + 1:  # 下尾的不完全伽玛级数
            total = term = 1 / shape
            j = 0
            while term > total * 1e-16:
                j += 1
                term *= x / (shape + j)
                total += term
            return factor + math.log(total) < log_p

        # 上尾的不完全伽玛连分式，直接比较上尾以免 1 - P 丢失精度。
        b = x + 1 - shape
        c = math.inf
        fraction = d = 1 / b
        j = 0
        while True:
            j += 1
            numerator = j * (shape - j)
            b += 2
            d = 1 / (b + numerator * d)
            c = b + numerator / c
            change = c * d
            fraction *= change
            if abs(change - 1) <= 1e-15:
                return factor + math.log(fraction) > log_q

    high = max(1.0, shape)
    while below(high):
        high *= 2
    return _bisect(below, high)


def _log_gamma_bound(confidence, failures, n):
    """附录 B.1.1，式（B.1）至（B.4）。"""
    k = n - failures
    log_ratio = math.log1p((failures + 1) / k)
    # 两个对数的差可化简为 log1p((F+1)/(k*(n+2)))，保留 c-1 的精度。
    delta = math.log1p((failures + 1) / (k * (n + 2))) / math.log1p((failures + 1) / (k + 1))
    eta = (2 - delta) / (2 * delta - 0.355 * delta**3)
    z = log_ratio / math.log1p(1 / eta)
    return math.exp(-_gamma_quantile(z, confidence) / eta)


def _log_curvature(x):
    """(x - log(1+x))/x² 的连续延拓，其零点极限为 1/2。"""
    if abs(x) < 0.02:
        return sum((-x) ** j / (j + 2) for j in range(11))
    return (x - math.log1p(x)) / (x * x)


def _peizer_pratt_bound(confidence, failures, n):
    """附录 B.1.2，二分求解式（B.5）的 h(R) + Uγ = 0。"""
    a, b = failures + 0.5, n - failures - 0.5
    quantile = NormalDist().inv_cdf(confidence)

    def below(r):
        q = 1 - r
        t = n * r - b
        correction = r / (failures + 1) - q / (n - failures) + (r - 0.5) / (n + 1)
        d = t + 1 / 6 - q / 3 + 0.02 * correction
        if abs(t) <= 0.5 * min(a, b):
            # 将对数和除以 t² 后展开，避免 t 接近零时相消或出现 0/0。
            curvature = _log_curvature(-t / a) / a + _log_curvature(t / b) / b
        else:
            divergence = a * (math.log(a / n) - math.log(q)) + b * (math.log(b / n) - math.log(r))
            curvature = divergence / (t * t)
        h = d * math.sqrt(2 * curvature / (1 + 1 / (6 * n)))
        return h + quantile < 0

    return _bisect(below, 1.0)


def reliability_lower_bound(confidence, successes, total):
    """给定置信水平（0 到 1）、成功次数、试验总数，返回单侧置信下限。"""
    if isinstance(confidence, bool) or not isinstance(confidence, (int, float, Decimal)):
        raise TypeError("置信水平须为数值")
    confidence = Decimal(confidence)
    if not confidence.is_finite() or not 0 < confidence < 1:
        raise ValueError("置信水平必须大于 0 且小于 1")
    if any(not isinstance(count, int) or isinstance(count, bool) for count in (successes, total)):
        raise TypeError("成功次数和总次数须为整数")
    if total < 1 or not 0 <= successes <= total:
        raise ValueError("总次数必须为正，成功次数必须在 0 到总次数之间")

    if successes == 0:
        return 0.0
    if successes == total or successes == 1:  # 正文 4.1 式（1）、（3）
        with localcontext(Context(prec=40, Emin=MIN_EMIN, Emax=MAX_EMAX)) as ctx:
            alpha = 1 - confidence
            ctx.prec = max(40, 25 + Decimal(total).adjusted() - alpha.adjusted())
            if successes == total:
                return float((alpha.ln() / total).exp())
            return float(1 - (confidence.ln() / total).exp())

    confidence = float(confidence)
    if not 0 < confidence < 1:
        raise ValueError("置信水平超出近似公式的浮点表示范围")
    failures = total - successes
    try:
        if failures <= 3:
            return _log_gamma_bound(confidence, failures, total)
        return _peizer_pratt_bound(confidence, failures, total)
    except (ArithmeticError, ValueError) as error:
        raise ValueError("输入超出近似公式的浮点计算范围") from error


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("confidence", metavar="置信水平")
    parser.add_argument("successes", metavar="成功次数", type=int)
    parser.add_argument("total", metavar="总次数", type=int)
    args = parser.parse_args()
    try:
        print(reliability_lower_bound(Decimal(args.confidence), args.successes, args.total))
    except (InvalidOperation, ValueError) as error:
        parser.error(str(error))
