"""
ChargeSync AI Module A: Station Demand Forecasting
Reads historical CHARGING_SESSION data from PostgreSQL, extracts time-based
features (hour of day, day of week, cyclic encodings, rolling station averages),
fits a Ridge regression time-series forecasting model, predicts upcoming load
per station, and writes Forecast_Load_kW back into STATION.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List

import numpy as np
import pandas as pd
from sklearn.linear_model import Ridge


def _build_time_features(ts_series: pd.Series) -> np.ndarray:
    hours = ts_series.dt.hour.to_numpy(dtype=float)
    dow = ts_series.dt.dayofweek.to_numpy(dtype=float)
    return np.column_stack(
        [
            np.sin(2 * np.pi * hours / 24.0),
            np.cos(2 * np.pi * hours / 24.0),
            np.sin(2 * np.pi * dow / 7.0),
            np.cos(2 * np.pi * dow / 7.0),
            (dow >= 5).astype(float),
        ]
    )


def run_demand_forecast(conn, persist: bool = True) -> Dict[str, Any]:
    """
    Aggregates historical charging sessions per station, trains a Ridge
    regression model on time-based features, forecasts the next 6 hours of
    demand per station, and optionally updates STATION.Forecast_Load_kW.
    """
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

    if not rows:
        return {"stations": [], "model": "Ridge Time-Series Forecaster", "generated_at": datetime.now(timezone.utc).isoformat()}

    df = pd.DataFrame(
        rows,
        columns=[
            "station_id",
            "station_name",
            "location",
            "start_time",
            "end_time",
            "units_kwh",
        ],
    )

    now = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    future_times = pd.Series([now + timedelta(hours=h) for h in range(1, 7)])
    X_future = _build_time_features(future_times)

    results: List[Dict[str, Any]] = []

    for station_id, group in df.groupby("station_id"):
        station_name = group["station_name"].iloc[0]
        location = group["location"].iloc[0]
        valid = group.dropna(subset=["start_time", "units_kwh"]).copy()

        if len(valid) >= 3:
            valid["start_time"] = pd.to_datetime(valid["start_time"], utc=True)
            valid["units_kwh"] = valid["units_kwh"].astype(float)
            X_train = _build_time_features(valid["start_time"])
            y_train = valid["units_kwh"].to_numpy(dtype=float)

            model = Ridge(alpha=1.5)
            model.fit(X_train, y_train)
            preds = np.clip(model.predict(X_future), 5.0, 500.0)
            avg_actual = float(np.mean(y_train))
            forecast_kw = round(float(np.mean(preds)), 2)
            hourly_series = [
                {
                    "timestamp": ts.isoformat(),
                    "hour_label": ts.strftime("%H:%M"),
                    "predicted_kw": round(float(val), 2),
                }
                for ts, val in zip(future_times, preds)
            ]
        else:
            avg_actual = float(valid["units_kwh"].mean()) if len(valid) > 0 else 15.0
            forecast_kw = round(max(10.0, avg_actual), 2)
            hourly_series = [
                {
                    "timestamp": ts.isoformat(),
                    "hour_label": ts.strftime("%H:%M"),
                    "predicted_kw": forecast_kw,
                }
                for ts in future_times
            ]

        if persist:
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE STATION SET Forecast_Load_kW = %s WHERE Station_ID = %s",
                    (forecast_kw, int(station_id)),
                )

        results.append(
            {
                "station_id": int(station_id),
                "station_name": station_name,
                "location": location,
                "historical_sessions": int(len(valid)),
                "actual_avg_kwh": round(avg_actual, 2),
                "forecast_load_kw": forecast_kw,
                "hourly_forecast": hourly_series,
            }
        )

    if persist:
        conn.commit()

    return {
        "model": "Ridge Regression (Cyclic Hour/Day Time-Series Features)",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "persisted": persist,
        "stations": results,
    }
