"""用表 A.1 的全部有效格检验四位小数一致率。"""

import csv
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
import unittest

from binomial_reliability import reliability_lower_bound


def four_places(value):
    return Decimal(str(value)).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)


def check_table():
    levels = ("0.50", "0.60", "0.70", "0.80", "0.90", "0.95", "0.99")
    sizes = (*range(1, 71), *range(75, 101, 5), *range(110, 141, 10),
             *range(160, 201, 20), *range(250, 1001, 50))
    remaining = {(level, n) for level in levels for n in sizes}
    matched = checked = 0
    with Path(__file__).with_name("table_a1.csv").open(encoding="utf-8", newline="") as data:
        rows = csv.reader(data)
        if next(rows, None) != ["confidence", "total", *map(str, range(21))]:
            raise ValueError("表 A.1 的失败数列应为 0 至 20")
        for level, total, *values in rows:
            n = int(total)
            if len(values) != 21 or (level, n) not in remaining:
                raise ValueError(f"表 A.1 数据行有误或重复：γ={level}, n={n}")
            remaining.remove((level, n))
            for failures, printed in enumerate(values):
                if failures > n:
                    if Decimal(printed) != 0:
                        raise ValueError(f"表 A.1 占位格应为零：γ={level}, n={n}, F={failures}")
                    continue
                value = reliability_lower_bound(Decimal(level), n - failures, n)
                matched += four_places(value) == four_places(printed)
                checked += 1
    if remaining:
        raise ValueError(f"表 A.1 缺少 {len(remaining)} 行")
    print(f"四位小数一致 {matched:,}/{checked:,}，差异 {checked - matched}，通过率 {matched/checked:.4%}")
    return matched == checked


class TableA1Test(unittest.TestCase):
    def test_four_decimal_agreement(self):
        self.assertTrue(check_table(), "部分计算值与原表在四位小数处不同")


if __name__ == "__main__":
    raise SystemExit(0 if check_table() else 1)
