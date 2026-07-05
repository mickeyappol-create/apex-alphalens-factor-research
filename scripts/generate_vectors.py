import json
import math
from pathlib import Path

import pandas as pd
from alphalens import performance
import alphalens


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "vectors" / "alphalens_vectors.json"


def quantiles(values):
    ranked = sorted((value, index) for index, value in enumerate(values))
    out = [0] * len(values)
    for pos, (_, index) in enumerate(ranked):
        if pos < 2:
            out[index] = 1
        elif pos < len(values) - 2:
            out[index] = 2
        else:
            out[index] = 3
    return out


def build_records(dataset):
    if dataset == "dataset_a":
        dates = pd.bdate_range("2026-01-05", periods=5)
        assets = ["AAA", "BBB", "CCC", "DDD", "EEE"]
        groups = {"AAA": "Tech", "BBB": "Tech", "CCC": "Finance", "DDD": "Finance", "EEE": "Health"}
        factors = [
            [-1.2, 0.4, 1.1, -0.3, 0.8],
            [-0.8, 0.9, 0.1, 1.2, -0.5],
            [0.2, -1.0, 1.5, 0.7, -0.2],
            [1.1, -0.4, -0.9, 0.3, 1.4],
            [-0.5, 1.3, 0.6, -1.1, 0.2],
        ]
        one_day = [
            [-0.006, 0.004, 0.012, -0.002, 0.007],
            [-0.004, 0.008, 0.001, 0.010, -0.003],
            [0.002, -0.011, 0.015, 0.006, -0.001],
            [0.009, -0.002, -0.008, 0.004, 0.011],
            [-0.003, 0.013, 0.005, -0.010, 0.002],
        ]
        five_day = [
            [-0.010, 0.014, 0.030, 0.002, 0.020],
            [-0.008, 0.021, 0.005, 0.025, -0.006],
            [0.006, -0.024, 0.034, 0.015, 0.001],
            [0.024, -0.004, -0.019, 0.011, 0.027],
            [-0.006, 0.029, 0.013, -0.023, 0.004],
        ]
    elif dataset == "dataset_b":
        dates = pd.bdate_range("2026-02-02", periods=6)
        assets = ["A1", "A2", "A3", "B1", "B2", "B3"]
        groups = {"A1": "Growth", "A2": "Growth", "A3": "Growth", "B1": "Value", "B2": "Value", "B3": "Value"}
        factors = [
            [0.5, 0.5, -0.2, 1.3, -1.1, 0.0],
            [0.7, -0.4, 0.2, 1.0, -0.8, 0.1],
            [-0.3, 0.9, 0.4, -1.2, 1.4, -0.1],
            [1.1, 0.2, -0.6, 0.6, -0.7, 1.5],
            [-0.9, 1.2, 0.3, -0.4, 0.8, 0.8],
            [0.4, -1.0, 1.0, 0.2, -0.2, 1.6],
        ]
        one_day = [
            [0.004, 0.003, -0.002, 0.011, -0.009, 0.000],
            [0.006, -0.005, 0.002, 0.009, -0.006, 0.001],
            [-0.003, 0.010, 0.005, -0.011, 0.014, -0.001],
            [0.012, 0.001, -0.007, 0.005, -0.006, 0.015],
            [-0.008, 0.013, 0.003, -0.004, 0.007, 0.006],
            [0.005, -0.012, 0.011, 0.002, -0.001, 0.018],
        ]
        five_day = [
            [0.012, 0.010, -0.004, 0.030, -0.021, 0.002],
            [0.015, -0.009, 0.006, 0.025, -0.018, 0.004],
            [-0.007, 0.026, 0.011, -0.024, 0.031, -0.003],
            [0.029, 0.005, -0.016, 0.014, -0.019, 0.035],
            [-0.017, 0.032, 0.008, -0.010, 0.020, 0.018],
            [0.013, -0.027, 0.026, 0.006, -0.004, 0.041],
        ]
    else:
        raise ValueError(dataset)

    records = []
    for d_idx, date in enumerate(dates):
        qs = quantiles(factors[d_idx])
        for a_idx, asset in enumerate(assets):
            records.append(
                {
                    "date": date.date().isoformat(),
                    "asset": asset,
                    "factor": factors[d_idx][a_idx],
                    "factor_quantile": qs[a_idx],
                    "group": groups[asset],
                    "forward_returns": {
                        "1D": one_day[d_idx][a_idx],
                        "5D": five_day[d_idx][a_idx],
                    },
                }
            )
    return records


def frame(records):
    index = pd.MultiIndex.from_tuples(
        [(pd.Timestamp(r["date"]), r["asset"]) for r in records],
        names=["date", "asset"],
    )
    return pd.DataFrame(
        {
            "factor": [r["factor"] for r in records],
            "factor_quantile": [r["factor_quantile"] for r in records],
            "group": [r["group"] for r in records],
            "1D": [r["forward_returns"]["1D"] for r in records],
            "5D": [r["forward_returns"]["5D"] for r in records],
        },
        index=index,
    )


def scalar(value):
    if value is None:
        return None
    try:
        if pd.isna(value) or not math.isfinite(float(value)):
            return None
    except TypeError:
        return value
    rounded = round(float(value), 12)
    return 0.0 if rounded == 0 else rounded


def index_value(value):
    if isinstance(value, pd.Timestamp):
        return value.date().isoformat()
    if hasattr(value, "item"):
        value = value.item()
    return value


def index_object(names, key):
    if not isinstance(key, tuple):
        key = (key,)
    return {name or "index": index_value(value) for name, value in zip(names, key)}


def norm_series(series):
    series = series.sort_index()
    names = list(series.index.names)
    return [
        {"index": index_object(names, key), "value": scalar(value)}
        for key, value in series.items()
    ]


def norm_frame(df):
    df = df.sort_index()
    names = list(df.index.names)
    rows = []
    for key, row in df.iterrows():
        rows.append(
            {
                "index": index_object(names, key),
                "values": {str(col): scalar(row[col]) for col in df.columns},
            }
        )
    return rows


def clean_records(records):
    return json.loads(json.dumps(records, sort_keys=True))


def vector(function, dataset, case, input_body, expected):
    return {
        "id": f"{function}:{case}",
        "function": function,
        "dataset": dataset,
        "input": input_body,
        "expected": expected,
    }


def main():
    data = {name: build_records(name) for name in ["dataset_a", "dataset_b"]}
    frames = {name: frame(records) for name, records in data.items()}
    vectors = []

    weight_cases = [
        ("dataset_a", "demeaned_factor_weight", {"demeaned": True, "group_adjust": False, "equal_weight": False}),
        ("dataset_a", "raw_factor_weight", {"demeaned": False, "group_adjust": False, "equal_weight": False}),
        ("dataset_b", "group_equal_weight", {"demeaned": True, "group_adjust": True, "equal_weight": True}),
    ]
    for dataset, case, options in weight_cases:
        vectors.append(vector("factor_weights", dataset, case, {"records": clean_records(data[dataset]), "options": options}, norm_series(performance.factor_weights(frames[dataset], **options))))

    return_cases = [
        ("dataset_a", "date_portfolio", {"demeaned": True, "group_adjust": False, "equal_weight": False, "by_asset": False}),
        ("dataset_b", "group_adjusted", {"demeaned": True, "group_adjust": True, "equal_weight": False, "by_asset": False}),
        ("dataset_a", "by_asset_equal", {"demeaned": True, "group_adjust": False, "equal_weight": True, "by_asset": True}),
    ]
    for dataset, case, options in return_cases:
        vectors.append(vector("factor_returns", dataset, case, {"records": clean_records(data[dataset]), "options": options}, norm_frame(performance.factor_returns(frames[dataset], **options))))

    mean_cases = [
        ("dataset_a", "aggregate_demeaned", {"by_date": False, "by_group": False, "demeaned": True, "group_adjust": False}),
        ("dataset_a", "by_date_raw", {"by_date": True, "by_group": False, "demeaned": False, "group_adjust": False}),
        ("dataset_b", "by_group_group_adjusted", {"by_date": False, "by_group": True, "demeaned": True, "group_adjust": True}),
    ]
    for dataset, case, options in mean_cases:
        mean_ret, std_error = performance.mean_return_by_quantile(frames[dataset], **options)
        vectors.append(vector("mean_return_by_quantile", dataset, case, {"records": clean_records(data[dataset]), "options": options}, {"mean": norm_frame(mean_ret), "std_error": norm_frame(std_error)}))

    ic_cases = [
        ("dataset_a", "daily", {"group_adjust": False, "by_group": False}),
        ("dataset_b", "group_adjusted", {"group_adjust": True, "by_group": False}),
        ("dataset_b", "by_group", {"group_adjust": True, "by_group": True}),
    ]
    for dataset, case, options in ic_cases:
        vectors.append(vector("factor_information_coefficient", dataset, case, {"records": clean_records(data[dataset]), "options": options}, norm_frame(performance.factor_information_coefficient(frames[dataset], **options))))

    turnover_cases = [
        ("dataset_a", "quantile_1_period_1", 1, 1),
        ("dataset_a", "quantile_3_period_1", 3, 1),
        ("dataset_b", "quantile_2_period_2", 2, 2),
    ]
    for dataset, case, q, period in turnover_cases:
        expected = performance.quantile_turnover(frames[dataset]["factor_quantile"], q, period=period)
        vectors.append(vector("quantile_turnover", dataset, case, {"records": clean_records(data[dataset]), "quantile": q, "period": period}, norm_series(expected)))

    autocorr_cases = [
        ("dataset_a", "period_1", 1),
        ("dataset_a", "period_2", 2),
        ("dataset_b", "period_1", 1),
    ]
    for dataset, case, period in autocorr_cases:
        expected = performance.factor_rank_autocorrelation(frames[dataset], period=period)
        vectors.append(vector("factor_rank_autocorrelation", dataset, case, {"records": clean_records(data[dataset]), "period": period}, norm_series(expected)))

    payload = {
        "schema": "apex-test-vectors/1",
        "card_slug": "alphalens-factor-research",
        "source": {
            "name": "alphalens-reloaded",
            "version": alphalens.__version__,
            "license": "Apache-2.0",
            "package": "https://pypi.org/project/alphalens-reloaded/0.4.5/",
        },
        "functions": sorted(set(v["function"] for v in vectors)),
        "vector_count": len(vectors),
        "vectors": vectors,
    }
    OUT.write_text(json.dumps(payload, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(f"wrote {OUT} ({len(vectors)} vectors)")


if __name__ == "__main__":
    main()
