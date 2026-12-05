"""
ChargeSync AI Module B: Predictive Charger Maintenance & Anomaly Detection (v2.1)
Explicitly separates:
  1. Deterministic Safety Rule Alerts (RULE): temp_c >= 75 °C, voltage < 210 V
     or > 460 V, or non-empty hardware fault_codes.
  2. ML-Detected Statistical Anomalies (ML): Scikit-learn IsolationForest over
     (voltage, current_amp, temp_c, fault_count).
Persists Detection_Source ('NONE' | 'RULE' | 'ML' | 'BOTH') per telemetry row
and Detection_Method + Severity + Explanation + Recommended_Action in
AI_MAINTENANCE_ASSESSMENT.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest

MODEL_VERSION = "v2.1-iforest-rule-split"


def _build_assessment(group: pd.DataFrame, rule_cnt: int, ml_cnt: int, total_points: int) -> tuple[str, str, str, str]:
    reasons: List[str] = []
    max_temp = float(group["temp_c"].max())
    min_volt = float(group["voltage"].min())
    max_volt = float(group["voltage"].max())
    total_faults = int(group["fault_count"].sum())

    if max_temp >= 75.0:
        reasons.append(f"Rule alert: thermal spike ({max_temp:.1f} °C >= 75 °C)")
    elif max_temp >= 70.0:
        reasons.append(f"Elevated temperature ({max_temp:.1f} °C)")
    if min_volt < 210.0:
        reasons.append(f"Rule alert: under-voltage ({min_volt:.1f} V < 210 V)")
    if max_volt > 460.0:
        reasons.append(f"Rule alert: over-voltage ({max_volt:.1f} V > 460 V)")
    if total_faults > 0:
        reasons.append(f"Rule alert: {total_faults} hardware fault code(s)")
    if ml_cnt > 0:
        reasons.append(f"Isolation Forest flagged {ml_cnt}/{total_points} statistical outlier(s)")

    if rule_cnt > 0 and ml_cnt > 0:
        method = "RULE_AND_ML"
    elif rule_cnt > 0:
        method = "RULE_BASED"
    elif ml_cnt > 0:
        method = "ML_ISOLATION_FOREST"
    else:
        method = "NOMINAL"

    if max_temp >= 75.0 or total_faults > 0 or min_volt < 210.0:
        severity = "Critical"
        action = "Schedule immediate physical inspection and thermal/electrical diagnostics before high-load dispatch."
    elif rule_cnt > 0 or ml_cnt >= 2:
        severity = "High"
        action = "Inspect cooling system and connector contacts at next maintenance window."
    elif ml_cnt > 0:
        severity = "Medium"
        action = "Monitor telemetry on next charging session to verify whether statistical outlier recurs."
    else:
        severity = "Low"
        action = "Operating within normal bounds; no maintenance action required."

    explanation = (
        "; ".join(reasons) + "."
        if reasons
        else f"All {total_points} readings within normal voltage ({min_volt:.0f}–{max_volt:.0f} V) and thermal bounds (max {max_temp:.1f} °C)."
    )
    return method, severity, explanation, action


def run_predictive_maintenance(conn, persist: bool = True) -> Dict[str, Any]:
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

    now_utc = datetime.now(timezone.utc)
    disclaimer = (
        "Unsupervised anomaly detection (Isolation Forest) + deterministic safety thresholds "
        "identify abnormal operating signatures—they do not diagnose specific hardware failures with certainty."
    )

    if not rows:
        return {
            "model": "Isolation Forest + Deterministic Safety Rules",
            "model_version": MODEL_VERSION,
            "generated_at": now_utc.isoformat(),
            "persisted": persist,
            "disclaimer": disclaimer,
            "anomaly_rate": 0.0,
            "chargers": [],
        }

    if isinstance(rows[0], dict):
        df = pd.DataFrame(rows)
    else:
        df = pd.DataFrame(
            rows,
            columns=[
                "charger_id", "recorded_at", "voltage", "current_amp",
                "temp_c", "fault_count", "hardware_model", "status", "station_name",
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
        raw_scores = iso.decision_function(features)
        norm_risk = np.clip(0.5 - raw_scores * 1.8, 0.02, 0.98)
    else:
        preds = np.ones(len(df))
        norm_risk = np.full(len(df), 0.10)

    df["rule_alert"] = (
        (df["temp_c"] >= 75.0)
        | (df["voltage"] < 210.0)
        | (df["voltage"] > 460.0)
        | (df["fault_count"] > 0)
    )
    df["ml_anomaly"] = preds == -1
    df["is_anomaly"] = df["rule_alert"] | df["ml_anomaly"]
    df["detection_source"] = np.where(
        df["rule_alert"] & df["ml_anomaly"],
        "BOTH",
        np.where(df["rule_alert"], "RULE", np.where(df["ml_anomaly"], "ML", "NONE")),
    )
    df["point_risk"] = np.where(
        df["rule_alert"],
        np.clip(norm_risk + 0.35 + 0.10 * df["fault_count"], 0.55, 0.99),
        np.where(df["ml_anomaly"], np.clip(norm_risk + 0.15, 0.35, 0.70), np.clip(norm_risk * 0.40, 0.02, 0.35)),
    )

    overall_anomaly_rate = round(float(df["is_anomaly"].mean()), 4)
    run_id = None
    if persist:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO AI_MODEL_RUN (Task_Type, Model_Name, Model_Version, Training_Rows, Anomaly_Rate, Notes)
                VALUES ('PREDICTIVE_MAINTENANCE', %s, %s, %s, %s, %s)
                RETURNING Run_ID
                """,
                (
                    "Isolation Forest + Deterministic Safety Rules",
                    MODEL_VERSION,
                    int(len(df)),
                    overall_anomaly_rate,
                    f"Rule alerts: {int(df['rule_alert'].sum())}, ML anomalies: {int(df['ml_anomaly'].sum())}.",
                ),
            )
            r = cur.fetchone()
            run_id = r["run_id"] if isinstance(r, dict) else r[0]

            for row in df.itertuples(index=False):
                cur.execute(
                    """
                    UPDATE CHARGER_TELEMETRY
                    SET Is_Anomaly_Flag = %s,
                        Detection_Source = %s
                    WHERE Charger_ID = %s AND Recorded_At = %s
                    """,
                    (bool(row.is_anomaly), str(row.detection_source), int(row.charger_id), row.recorded_at),
                )

    charger_summaries: List[Dict[str, Any]] = []
    for charger_id, group in df.groupby("charger_id"):
        risk_score = round(float(group["point_risk"].mean()), 4)
        health_score = round((1.0 - risk_score) * 100.0, 1)
        rule_cnt = int(group["rule_alert"].sum())
        ml_cnt = int(group["ml_anomaly"].sum())
        anomaly_count = int(group["is_anomaly"].sum())
        total_points = int(len(group))
        health_label = "Critical" if risk_score >= 0.65 else "Warning" if risk_score >= 0.35 else "Healthy"
        method, severity, explanation, action = _build_assessment(group, rule_cnt, ml_cnt, total_points)

        if persist:
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE CHARGER SET Failure_Prob_Score = %s WHERE Charger_ID = %s",
                    (risk_score, int(charger_id)),
                )
                if run_id is not None:
                    cur.execute(
                        """
                        INSERT INTO AI_MAINTENANCE_ASSESSMENT
                            (Run_ID, Charger_ID, Health_Score, Anomaly_Risk_Index, Health_Status,
                             Anomalies_Detected, Telemetry_Points, Detection_Method, Severity,
                             Explanation, Recommended_Action)
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                        """,
                        (
                            run_id, int(charger_id), health_score, risk_score, health_label,
                            anomaly_count, total_points, method, severity, explanation, action,
                        ),
                    )

        charger_summaries.append(
            {
                "charger_id": int(charger_id),
                "hardware_model": group["hardware_model"].iloc[0],
                "station_name": group["station_name"].iloc[0],
                "status": group["status"].iloc[0],
                "telemetry_points": total_points,
                "anomalies_detected": anomaly_count,
                "rule_alerts": rule_cnt,
                "ml_anomalies": ml_cnt,
                "detection_method": method,
                "severity": severity,
                "failure_prob_score": risk_score,
                "health_score": health_score,
                "health_status": health_label,
                "max_temp_c": round(float(group["temp_c"].max()), 1),
                "min_voltage": round(float(group["voltage"].min()), 1),
                "explanation": explanation,
                "recommended_action": action,
            }
        )

    if persist:
        conn.commit()

    charger_summaries.sort(key=lambda x: x["failure_prob_score"], reverse=True)
    return {
        "model": "Isolation Forest + Deterministic Safety Rules",
        "model_version": MODEL_VERSION,
        "run_id": run_id,
        "generated_at": now_utc.isoformat(),
        "persisted": persist,
        "anomaly_rate": overall_anomaly_rate,
        "disclaimer": disclaimer,
        "chargers": charger_summaries,
    }
