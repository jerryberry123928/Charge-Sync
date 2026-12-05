"""
ChargeSync Energy Metering, Idempotent Telemetry Ingestion & Clearly Labelled
Simulated Telemetry Generator.

Energy Integration Method:
  Trapezoidal numerical integration over consecutive timestamps:
      delta_kWh = ((P_prev + P_curr) / 2.0) * (delta_seconds / 3600.0)
  Idempotency:
  - Readings with Recorded_At <= Last_Metered_At do not inflate energy.
  - Composite PK (Charger_ID, Recorded_At) with ON CONFLICT DO NOTHING prevents
    duplicate telemetry insertion.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import json
import math
from typing import Any, Dict, Optional

from app.db import get_conn
from app.ws import hub


def compute_power_kw(payload: Dict[str, Any], max_power_kw: float) -> float:
    """
    Computes instantaneous power in kW from explicit power_kw or simplified
    electrical model (V * I / 1000), clamped to [0, max_power_kw].
    Note: Simplified DC/unity-power-factor model; does not model reactive power.
    """
    if payload.get("power_kw") is not None:
        raw = float(payload["power_kw"])
    else:
        v = float(payload.get("voltage") or 0.0)
        i = float(payload.get("current") or 0.0)
        raw = (v * i) / 1000.0
    return round(max(0.0, min(float(max_power_kw), raw)), 3)


def ingest_telemetry_reading(
    conn,
    *,
    charger_id: int,
    sensor_payload_jsonb: Dict[str, Any],
    session_id: Optional[int] = None,
    recorded_at: Optional[datetime] = None,
    is_anomaly_flag: bool = False,
    is_simulated: bool = False,
) -> Dict[str, Any]:
    """
    Persists a telemetry reading into CHARGER_TELEMETRY and, if associated with
    an active CHARGING_SESSION, performs idempotent trapezoidal integration to
    update CHARGING_SESSION.Units_Consumed_kWh.
    """
    rec_at = recorded_at or datetime.now(timezone.utc)
    if rec_at.tzinfo is None:
        rec_at = rec_at.replace(tzinfo=timezone.utc)

    with conn.cursor() as cur:
        cur.execute(
            "SELECT Max_Power_kW::FLOAT AS max_power_kw, Station_ID FROM CHARGER WHERE Charger_ID = %s",
            (charger_id,),
        )
        ch = cur.fetchone()
        if not ch:
            raise ValueError(f"Charger {charger_id} not found.")
        max_kw = float(ch["max_power_kw"])

        # Auto-link active session on this charger if session_id wasn't explicitly passed
        active_session = None
        if session_id is not None:
            cur.execute(
                """
                SELECT cs.Session_ID, cs.Start_Time, cs.End_Time, cs.Units_Consumed_kWh::FLOAT AS units_kwh,
                       cs.Last_Metered_At, cs.Last_Power_kW::FLOAT AS last_power_kw,
                       cs.Applied_Tariff_INR::FLOAT AS tariff,
                       v.Battery_Cap_kWh::FLOAT AS battery_cap_kwh, v.User_ID AS owner_id
                FROM CHARGING_SESSION cs
                JOIN VEHICLE v ON v.Vehicle_ID = cs.Vehicle_ID
                WHERE cs.Session_ID = %s
                FOR UPDATE OF cs
                """,
                (session_id,),
            )
            active_session = cur.fetchone()
        else:
            cur.execute(
                """
                SELECT cs.Session_ID, cs.Start_Time, cs.End_Time, cs.Units_Consumed_kWh::FLOAT AS units_kwh,
                       cs.Last_Metered_At, cs.Last_Power_kW::FLOAT AS last_power_kw,
                       cs.Applied_Tariff_INR::FLOAT AS tariff,
                       v.Battery_Cap_kWh::FLOAT AS battery_cap_kwh, v.User_ID AS owner_id
                FROM CHARGING_SESSION cs
                JOIN VEHICLE v ON v.Vehicle_ID = cs.Vehicle_ID
                WHERE cs.Charger_ID = %s AND cs.End_Time IS NULL
                FOR UPDATE OF cs
                """,
                (charger_id,),
            )
            active_session = cur.fetchone()
            if active_session:
                session_id = active_session["session_id"]

        power_kw = compute_power_kw(sensor_payload_jsonb, max_kw)
        cumulative_kwh = None
        owner_id = None

        if active_session and active_session["end_time"] is None:
            owner_id = int(active_session["owner_id"])
            prev_ts = active_session["last_metered_at"] or active_session["start_time"]
            prev_power = float(active_session["last_power_kw"] or 0.0)
            prev_kwh = float(active_session["units_kwh"] or 0.0)
            cap_kwh = float(active_session["battery_cap_kwh"] or 100.0)

            # Idempotent integration: strictly advance only when timestamp moves forward
            if rec_at > prev_ts:
                dt_hours = (rec_at - prev_ts).total_seconds() / 3600.0
                # Trapezoidal integration; for first sample after start (prev_power==0), use current power
                avg_power = power_kw if prev_power <= 0.0 else (prev_power + power_kw) / 2.0
                delta_kwh = avg_power * dt_hours
                cumulative_kwh = round(min(cap_kwh, prev_kwh + delta_kwh), 4)
                cur.execute(
                    """
                    UPDATE CHARGING_SESSION
                    SET Units_Consumed_kWh = %s,
                        Last_Metered_At = %s,
                        Last_Power_kW = %s
                    WHERE Session_ID = %s
                    """,
                    (round(cumulative_kwh, 3), rec_at, power_kw, active_session["session_id"]),
                )
            else:
                cumulative_kwh = round(prev_kwh, 4)

        payload_enriched = dict(sensor_payload_jsonb)
        payload_enriched.setdefault("power_kw", power_kw)
        if is_simulated:
            payload_enriched["source"] = "simulated_meter"

        cur.execute(
            """
            INSERT INTO CHARGER_TELEMETRY
                (Charger_ID, Recorded_At, Session_ID, Sensor_Payload_JSONB,
                 Is_Anomaly_Flag, Power_kW, Cumulative_kWh, Is_Simulated)
            VALUES (%s, %s, %s, %s::jsonb, %s, %s, %s, %s)
            ON CONFLICT (Charger_ID, Recorded_At) DO NOTHING
            RETURNING *
            """,
            (
                charger_id,
                rec_at,
                session_id,
                json.dumps(payload_enriched),
                is_anomaly_flag,
                power_kw,
                cumulative_kwh,
                is_simulated,
            ),
        )
        row = cur.fetchone()
        if row is None:
            # Idempotent duplicate timestamp: fetch existing row without modifying energy
            cur.execute(
                "SELECT * FROM CHARGER_TELEMETRY WHERE Charger_ID = %s AND Recorded_At = %s",
                (charger_id, rec_at),
            )
            row = cur.fetchone()

    return {
        "telemetry": row,
        "power_kw": power_kw,
        "cumulative_kwh": cumulative_kwh,
        "owner_id": owner_id,
        "session_id": session_id,
        "tariff": float(active_session["tariff"]) if active_session else None,
    }


async def simulated_telemetry_worker(stop_event: asyncio.Event, interval_seconds: float = 5.0) -> None:
    """
    Clearly labelled background simulator: generates plausible telemetry ONLY
    for active sessions flagged Is_Simulated = TRUE and stops automatically
    when sessions end.
    """
    while not stop_event.is_set():
        try:
            with get_conn() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT
                            cs.Session_ID,
                            cs.Charger_ID,
                            cs.Start_Time,
                            cs.Units_Consumed_kWh::FLOAT AS units_kwh,
                            c.Max_Power_kW::FLOAT AS max_power_kw,
                            v.Battery_Cap_kWh::FLOAT AS battery_cap_kwh,
                            v.User_ID AS owner_id
                        FROM CHARGING_SESSION cs
                        JOIN CHARGER c ON c.Charger_ID = cs.Charger_ID
                        JOIN VEHICLE v ON v.Vehicle_ID = cs.Vehicle_ID
                        WHERE cs.End_Time IS NULL AND cs.Is_Simulated = TRUE
                        """
                    )
                    active_sim = cur.fetchall()

                for s in active_sim:
                    soc = min(0.99, float(s["units_kwh"]) / max(1.0, float(s["battery_cap_kwh"])))
                    max_kw = float(s["max_power_kw"])
                    # Realistic EV DC/AC charging curve: tapers smoothly above 80% SoC
                    taper = 1.0 if soc < 0.80 else max(0.25, 1.0 - (soc - 0.80) * 3.5)
                    wave = 1.0 + 0.02 * math.sin(datetime.now(timezone.utc).timestamp() / 15.0)
                    power_kw = round(max_kw * 0.85 * taper * wave, 2)
                    voltage = 400.0 if max_kw > 22.0 else 230.0
                    current_amp = round((power_kw * 1000.0) / voltage, 1)
                    temp_c = round(35.0 + min(18.0, (power_kw / max(1.0, max_kw)) * 15.0), 1)

                    res = ingest_telemetry_reading(
                        conn,
                        charger_id=int(s["charger_id"]),
                        session_id=int(s["session_id"]),
                        sensor_payload_jsonb={
                            "voltage": voltage,
                            "current": current_amp,
                            "power_kw": power_kw,
                            "temp_c": temp_c,
                            "fault_codes": [],
                            "source": "simulated_meter",
                        },
                        is_simulated=True,
                    )
                    conn.commit()
                    await hub.broadcast(
                        "telemetry_tick",
                        {
                            "session_id": int(s["session_id"]),
                            "charger_id": int(s["charger_id"]),
                            "power_kw": res["power_kw"],
                            "cumulative_kwh": res["cumulative_kwh"],
                            "voltage": voltage,
                            "current": current_amp,
                            "temp_c": temp_c,
                            "is_simulated": True,
                        },
                        target_user_id=int(s["owner_id"]),
                    )
        except Exception:
            # Never crash the background task; log/continue on next tick
            pass

        try:
            await asyncio.wait_for(stop_event.wait(), timeout=interval_seconds)
        except asyncio.TimeoutError:
            continue
