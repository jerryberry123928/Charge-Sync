"""
ChargeSync AI Module A: EV Charging Demand Forecasting (v2.1)
- Normalizes historical CHARGING_SESSION energy by session duration to compute
  actual average station power draw (kW), avoiding kWh vs kW conflation.
- Incorporates cyclic temporal features (hour, day-of-week, weekend), station
  historical baseline power, and reservation density.
- Uses strict CHRONOLOGICAL train/test split (oldest 75% train, newest 25% test)
  and compares RandomForestRegressor against a Station-Mean Baseline (MAE & RMSE).
- Honestly reports dataset size limitations when fewer than 50 sessions exist.
- Persists model runs and hourly predictions to AI_MODEL_RUN, AI_DEMAND_PREDICTION,
  and STATION.Forecast_Load_kW.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score

MODEL_VERSION = "v2.1-chronological-rf"


def _build_features(ts_series: pd.Series, station_avg_kw: np.ndarray, res_counts: np.ndarray) -> np.ndarray:
    hours = ts_series.dt.hour.to_numpy(dtype=float)
    dow = ts_series.dt.day_of_week.to_numpy(dtype=float)
    return np.column_stack(
        [
            np.sin(2 * np.pi * hours / 24.0),
            np.cos(2 * np.pi * hours / 24.0),
            np.sin(2 * np.pi * dow / 7.0),
            np.cos(2 * np.pi * dow / 7.0),
            (dow >= 5).astype(float),
            station_avg_kw,
            res_counts,
        ]
    )


def _evaluate_chronological(df_valid: pd.DataFrame, res_map: Dict[int, int]) -> Dict[str, Any]:
    """Chronological 75/25 holdout evaluation comparing ML model vs Station-Mean baseline."""
    n = len(df_valid)
    limitation = (
        f"Dataset contains only {n} completed sessions (< 50 recommended for seasonal generalization). "
        "Metrics reflect chronological holdout on available records and should be re-evaluated as volume grows."
        if n < 50
        else None
    )
    if n < 8:
        return {
            "mae": None,
            "rmse": None,
            "r2_score": None,
            "baseline_mae": None,
            "baseline_rmse": None,
            "training_rows": int(n),
            "test_rows": 0,
            "evaluation_method": "Chronological 75/25 holdout (insufficient rows)",
            "model_version": MODEL_VERSION,
            "limitation": limitation,
        }

    ordered = df_valid.sort_values("start_time").reset_index(drop=True)
    split_idx = max(4, int(n * 0.75))
    train_df = ordered.iloc[:split_idx].copy()
    test_df = ordered.iloc[split_idx:].copy()

    train_means = train_df.groupby("station_id")["power_kw"].mean().to_dict()
    global_mean = float(train_df["power_kw"].mean())

    X_train = _build_features(
        train_df["start_time"],
        train_df["station_id"].map(lambda sid: train_means.get(sid, global_mean)).to_numpy(dtype=float),
        train_df["station_id"].map(lambda sid: float(res_map.get(sid, 0))).to_numpy(dtype=float),
    )
    y_train = train_df["power_kw"].to_numpy(dtype=float)

    X_test = _build_features(
        test_df["start_time"],
        test_df["station_id"].map(lambda sid: train_means.get(sid, global_mean)).to_numpy(dtype=float),
        test_df["station_id"].map(lambda sid: float(res_map.get(sid, 0))).to_numpy(dtype=float),
    )
    y_test = test_df["power_kw"].to_numpy(dtype=float)

    # Baseline: predict station historical training mean
    y_base = test_df["station_id"].map(lambda sid: train_means.get(sid, global_mean)).to_numpy(dtype=float)
    base_mae = round(float(mean_absolute_error(y_test, y_base)), 3)
    base_rmse = round(float(np.sqrt(mean_squared_error(y_test, y_base))), 3)

    rf = RandomForestRegressor(n_estimators=80, max_depth=6, random_state=42)
    rf.fit(X_train, y_train)
    y_pred = rf.predict(X_test)

    mae = round(float(mean_absolute_error(y_test, y_pred)), 3)
    rmse = round(float(np.sqrt(mean_squared_error(y_test, y_pred))), 3)
    r2 = round(float(r2_score(y_test, y_pred)), 4) if len(y_test) >= 2 else None

    return {
        "mae": mae,
        "rmse": rmse,
        "r2_score": r2,
        "baseline_mae": base_mae,
        "baseline_rmse": base_rmse,
        "training_rows": int(len(train_df)),
        "test_rows": int(len(test_df)),
        "evaluation_method": "Chronological 75/25 holdout vs Station-Mean Baseline",
        "model_version": MODEL_VERSION,
        "limitation": limitation,
    }


def run_demand_forecast(conn, persist: bool = True) -> Dict[str, Any]:
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT
                s.Station_ID,
                s.Station_Name,
                s.Location,
                cs.Start_Time,
                cs.End_Time,
                cs.Units_Consumed_kWh
            FROM STATION s
            LEFT JOIN CHARGER c ON c.Station_ID = s.Station_ID
            LEFT JOIN CHARGING_SESSION cs ON cs.Charger_ID = c.Charger_ID
            ORDER BY s.Station_ID, cs.Start_Time
            """
        )
        rows = cur.fetchall()

        cur.execute(
            """
            SELECT c.Station_ID, COUNT(*) AS cnt
            FROM RESERVATION r
            JOIN CHARGER c ON c.Charger_ID = r.Charger_ID
            WHERE r.Status IN ('Pending', 'Confirmed', 'Active', 'Completed')
            GROUP BY c.Station_ID
            """
        )
        res_rows = cur.fetchall()

    res_map: Dict[int, int] = {}
    for rr in res_rows:
        sid = rr["station_id"] if isinstance(rr, dict) else rr[0]
        cnt = rr["cnt"] if isinstance(rr, dict) else rr[1]
        res_map[int(sid)] = int(cnt)

    now_utc = datetime.now(timezone.utc)
    if not rows:
        return {
            "model": "RandomForestRegressor (Chronological Holdout + Reservation Features)",
            "model_version": MODEL_VERSION,
            "generated_at": now_utc.isoformat(),
            "persisted": persist,
            "metrics": {"mae": None, "rmse": None, "r2_score": None, "training_rows": 0},
            "stations": [],
        }

    if isinstance(rows[0], dict):
        df = pd.DataFrame(rows).rename(columns={"units_consumed_kwh": "units_kwh"})
    else:
        df = pd.DataFrame(
            rows,
            columns=["station_id", "station_name", "location", "start_time", "end_time", "units_kwh"],
        )

    valid_all = df.dropna(subset=["start_time", "end_time", "units_kwh"]).copy()
    if len(valid_all) > 0:
        valid_all["start_time"] = pd.to_datetime(valid_all["start_time"], utc=True)
        valid_all["end_time"] = pd.to_datetime(valid_all["end_time"], utc=True)
        valid_all["units_kwh"] = valid_all["units_kwh"].astype(float)
        dur_hrs = ((valid_all["end_time"] - valid_all["start_time"]).dt.total_seconds() / 3600.0).clip(lower=0.1)
        # True average power in kW = kWh / hours
        valid_all["power_kw"] = (valid_all["units_kwh"] / dur_hrs).clip(lower=1.0, upper=350.0)
    else:
        valid_all["power_kw"] = pd.Series(dtype=float)

    metrics = _evaluate_chronological(valid_all, res_map)

    global_rf = None
    if len(valid_all) >= 6:
        s_means = valid_all.groupby("station_id")["power_kw"].transform("mean").to_numpy(dtype=float)
        r_cnts = valid_all["station_id"].map(lambda sid: float(res_map.get(int(sid), 0))).to_numpy(dtype=float)
        X_all = _build_features(valid_all["start_time"], s_means, r_cnts)
        y_all = valid_all["power_kw"].to_numpy(dtype=float)
        global_rf = RandomForestRegressor(n_estimators=80, max_depth=6, random_state=42)
        global_rf.fit(X_all, y_all)

    base_hour = now_utc.replace(minute=0, second=0, microsecond=0)
    future_times = pd.Series([base_hour + timedelta(hours=h) for h in range(1, 7)])

    run_id = None
    if persist:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO AI_MODEL_RUN (Task_Type, Model_Name, Model_Version, Training_Rows, MAE, RMSE, R2_Score, Notes)
                VALUES ('DEMAND_FORECAST', %s, %s, %s, %s, %s, %s, %s)
                RETURNING Run_ID
                """,
                (
                    "RandomForestRegressor (Chronological Holdout)",
                    MODEL_VERSION,
                    int(len(valid_all)),
                    metrics["mae"],
                    metrics["rmse"],
                    metrics["r2_score"],
                    f"Chronological 75/25 holdout. Baseline MAE/RMSE: {metrics.get('baseline_mae')}/{metrics.get('baseline_rmse')}.",
                ),
            )
            r = cur.fetchone()
            run_id = r["run_id"] if isinstance(r, dict) else r[0]

    results: List[Dict[str, Any]] = []
    for station_id, group in df.groupby("station_id"):
        sid = int(station_id)
        station_name = group["station_name"].iloc[0]
        location = group["location"].iloc[0]
        st_valid = valid_all[valid_all["station_id"] == sid].copy()

        avg_kw = float(st_valid["power_kw"].mean()) if len(st_valid) > 0 else 20.0
        avg_kwh = float(st_valid["units_kwh"].mean()) if len(st_valid) > 0 else 20.0
        X_future = _build_features(
            future_times,
            np.full(len(future_times), avg_kw, dtype=float),
            np.full(len(future_times), float(res_map.get(sid, 0)), dtype=float),
        )

        if global_rf is not None and len(st_valid) >= 1:
            tree_preds = np.array([t.predict(X_future) for t in global_rf.estimators_])
            preds = np.clip(tree_preds.mean(axis=0), 5.0, 350.0)
            stds = tree_preds.std(axis=0)
            lowers = np.clip(preds - 1.28 * stds, 2.0, 350.0)
            uppers = np.clip(preds + 1.28 * stds, 5.0, 350.0)
        else:
            preds = np.full(len(future_times), round(avg_kw, 2))
            lowers = np.full(len(future_times), round(avg_kw * 0.85, 2))
            uppers = np.full(len(future_times), round(avg_kw * 1.15, 2))

        forecast_kw = round(float(np.mean(preds)), 2)
        hourly_series = []
        for ts, val, lo, hi in zip(future_times, preds, lowers, uppers):
            p_val, lo_val, hi_val = round(float(val), 2), round(float(lo), 2), round(float(hi), 2)
            hourly_series.append(
                {
                    "timestamp": ts.isoformat(),
                    "hour_label": ts.strftime("%H:%M"),
                    "predicted_kw": p_val,
                    "lower_bound_kw": lo_val,
                    "upper_bound_kw": hi_val,
                }
            )
            if persist and run_id is not None:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        INSERT INTO AI_DEMAND_PREDICTION
                            (Run_ID, Station_ID, Target_Timestamp, Predicted_Load_kW, Lower_Bound_kW, Upper_Bound_kW)
                        VALUES (%s, %s, %s, %s, %s, %s)
                        """,
                        (run_id, sid, ts.to_pydatetime(), p_val, lo_val, hi_val),
                    )

        if persist:
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE STATION SET Forecast_Load_kW = %s WHERE Station_ID = %s",
                    (forecast_kw, sid),
                )

        results.append(
            {
                "station_id": sid,
                "station_name": station_name,
                "location": location,
                "historical_sessions": int(len(st_valid)),
                "actual_avg_kwh": round(avg_kwh, 2),
                "actual_avg_kw": round(avg_kw, 2),
                "forecast_load_kw": forecast_kw,
                "demand_level": "High" if forecast_kw >= 45.0 else "Moderate" if forecast_kw >= 30.0 else "Low",
                "hourly_forecast": hourly_series,
            }
        )

    if persist:
        conn.commit()

    peak = max(results, key=lambda s: s["forecast_load_kw"]) if results else None
    return {
        "model": "RandomForestRegressor (Chronological Holdout + Reservation Features)",
        "model_version": MODEL_VERSION,
        "run_id": run_id,
        "generated_at": now_utc.isoformat(),
        "persisted": persist,
        "metrics": metrics,
        "peak_station": (
            {
                "station_id": peak["station_id"],
                "station_name": peak["station_name"],
                "forecast_load_kw": peak["forecast_load_kw"],
                "reason": (
                    f"{peak['station_name']} leads predicted power demand at {peak['forecast_load_kw']} kW "
                    f"(historical average {peak['actual_avg_kw']} kW across {peak['historical_sessions']} sessions)."
                ),
            }
            if peak
            else None
        ),
        "stations": results,
    }
