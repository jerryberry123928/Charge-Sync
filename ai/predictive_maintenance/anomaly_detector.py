"""
ChargeSync AI Module B: Predictive Maintenance & Anomaly Detection
Queries semi-structured JSONB telemetry from CHARGER_TELEMETRY, extracts
sensor features (voltage, current, temp_c, fault_count), applies Scikit-learn
IsolationForest combined with physical threshold guards, updates
CHARGER_TELEMETRY.Is_Anomaly_Flag and CHARGER.Failure_Prob_Score.

Academic Note:
The resulting Failure_Prob_Score in [0, 1] is a heuristic risk index derived
from Isolation Forest decision scores and hardware fault indicators—not a
scientifically calibrated survival probability.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest


def run_predictive_maintenance(conn, persist: bool = True) -> Dict[str, Any]:
    """
    Retrieves telemetry from PostgreSQL JSONB, runs Isolation Forest anomaly
    detection, computes per-charger heuristic failure risk scores, and updates
    CHARGER_TELEMETRY.Is_Anomaly_Flag and CHARGER.Failure_Prob_Score.
    """
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT
                t.Charger_ID,
                t.Recorded_At,
                COALESCE((t.Sensor_Payload_JSONB ->> 'voltage')::NUMERIC, 400.0) AS voltage,
                COALESCE((t.Sensor_Payload_JSONB ->> 'current')::NUMERIC, 0.0) AS current_amp,
                COALESCE((t.Sensor_Payload_JSONB ->> 'temp_c')::NUMERIC, 35.0) AS temp_c,
                CASE
                    WHEN jsonb_typeof(t.Sensor_Payload_JSONB -> 'fault_codes') = 'array'
                    THEN jsonb_array_length(t.Sensor_Payload_JSONB -> 'fault_codes')
                    ELSE 0
                END AS fault_count,
                c.Hardware_Model,
                c.Status,
                s.Station_Name
            FROM CHARGER_TELEMETRY t
            JOIN CHARGER c ON c.Charger_ID = t.Charger_ID
            JOIN STATION s ON s.Station_ID = c.Station_ID
            ORDER BY t.Charger_ID, t.Recorded_At DESC
            """
        )
        rows = cur.fetchall()

    if not rows:
        return {
            "model": "Isolation Forest + Domain Threshold Guard",
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "disclaimer": "Failure_Prob_Score is an uncalibrated academic risk index (0-1), not a certified hardware reliability probability.",
            "chargers": [],
        }

    df = pd.DataFrame(
        rows,
        columns=[
            "charger_id",
            "recorded_at",
            "voltage",
            "current_amp",
            "temp_c",
            "fault_count",
            "hardware_model",
            "status",
            "station_name",
        ],
    )
    for col in ["voltage", "current_amp", "temp_c", "fault_count"]:
        df[col] = df[col].astype(float)

    features = df[["voltage", "current_amp", "temp_c", "fault_count"]].to_numpy()

    if len(df) >= 5:
        iso = IsolationForest(
            n_estimators=100,
            contamination=min(0.3, max(0.05, float((df["fault_count"] > 0).mean()))),
            random_state=42,
        )
        preds = iso.fit_predict(features)
        # decision_function: negative = more anomalous, positive = more normal
        raw_scores = iso.decision_function(features)
        # Map raw_scores to [0, 1] risk index
        norm_risk = np.clip(0.5 - raw_scores * 1.8, 0.02, 0.98)
    else:
        preds = np.ones(len(df))
        norm_risk = np.full(len(df), 0.10)

    # Combine statistical anomaly with explicit physical fault indicators
    rule_anomaly = (
        (df["temp_c"] >= 70.0)
        | (df["voltage"] < 210.0)
        | (df["voltage"] > 460.0)
        | (df["fault_count"] > 0)
    )
    df["is_anomaly"] = (preds == -1) | rule_anomaly
    df["point_risk"] = np.where(
        rule_anomaly,
        np.clip(norm_risk + 0.35 + 0.10 * df["fault_count"], 0.55, 0.99),
        np.clip(norm_risk * 0.45, 0.02, 0.45),
    )

    if persist:
        with conn.cursor() as cur:
            for row in df.itertuples(index=False):
                cur.execute(
                    """
                    UPDATE CHARGER_TELEMETRY
                    SET Is_Anomaly_Flag = %s
                    WHERE Charger_ID = %s AND Recorded_At = %s
                    """,
                    (bool(row.is_anomaly), int(row.charger_id), row.recorded_at),
                )

    charger_summaries: List[Dict[str, Any]] = []
    for charger_id, group in df.groupby("charger_id"):
        risk_score = round(float(group["point_risk"].mean()), 4)
        anomaly_count = int(group["is_anomaly"].sum())
        total_points = int(len(group))
        health_label = (
            "Critical" if risk_score >= 0.65 else "Warning" if risk_score >= 0.35 else "Healthy"
        )

        if persist:
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE CHARGER SET Failure_Prob_Score = %s WHERE Charger_ID = %s",
                    (risk_score, int(charger_id)),
                )

        charger_summaries.append(
            {
                "charger_id": int(charger_id),
                "hardware_model": group["hardware_model"].iloc[0],
                "station_name": group["station_name"].iloc[0],
                "status": group["status"].iloc[0],
                "telemetry_points": total_points,
                "anomalies_detected": anomaly_count,
                "failure_prob_score": risk_score,
                "health_status": health_label,
                "max_temp_c": round(float(group["temp_c"].max()), 1),
                "min_voltage": round(float(group["voltage"].min()), 1),
            }
        )

    if persist:
        conn.commit()

    charger_summaries.sort(key=lambda x: x["failure_prob_score"], reverse=True)

    return {
        "model": "Isolation Forest (n_estimators=100) + Physical Threshold Guard",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "persisted": persist,
        "disclaimer": (
            "Failure_Prob_Score is an uncalibrated heuristic risk index in [0, 1] "
            "combining Isolation Forest anomaly scores and hardware fault indicators; "
            "it is not a scientifically validated survival probability."
        ),
        "chargers": charger_summaries,
    }
