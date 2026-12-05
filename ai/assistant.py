"""
ChargeSync AI Module D: Role-Aware Charging Assistant
Answers natural-language queries strictly via controlled, parameterized
PostgreSQL query tools—NEVER executes arbitrary LLM-generated SQL.
Enforces EV_USER vs OPERATOR authorization and clearly distinguishes
Retrieved Facts from Model Predictions.
"""

from __future__ import annotations

from typing import Any, Dict, List


def handle_assistant_query(conn, question: str, current_user: Dict[str, Any]) -> Dict[str, Any]:
    q = (question or "").strip()
    ql = q.lower()
    uid = int(current_user["user_id"])
    is_operator = current_user.get("role") == "OPERATOR"

    if not q:
        return {
            "question": q,
            "intent": "EMPTY",
            "data_type": "FACT",
            "answer": "Ask me about nearby cheap stations, your recent sessions, monthly spending, predicted busy hubs tonight, or charger thermal anomalies.",
            "highlights": [],
            "sources": [],
        }

    with conn.cursor() as cur:
        # 1. Cheapest / affordable station
        if any(w in ql for w in ("cheap", "cheapest", "price", "tariff", "cost per", "lowest rate", "nearby")):
            cur.execute(
                """
                SELECT s.Station_ID, s.Station_Name, s.Location,
                       COALESCE(s.Price_Per_kWh, 18.0)::FLOAT AS price_per_kwh,
                       su.Available_Chargers, su.Total_Chargers
                FROM STATION s
                JOIN station_utilization su ON su.Station_ID = s.Station_ID
                ORDER BY price_per_kwh ASC, su.Available_Chargers DESC
                """
            )
            rows = cur.fetchall()
            if not rows:
                return {
                    "question": q,
                    "intent": "CHEAPEST_STATION",
                    "data_type": "FACT",
                    "answer": "No charging stations are currently registered in the network.",
                    "highlights": [],
                    "sources": ["STATION", "station_utilization"],
                }
            best = rows[0]
            return {
                "question": q,
                "intent": "CHEAPEST_STATION",
                "data_type": "FACT",
                "answer": (
                    f"{best['station_name']} ({best['location']}) currently offers the lowest tariff at "
                    f"₹{best['price_per_kwh']:.2f}/kWh with {best['available_chargers']} of {best['total_chargers']} chargers available."
                ),
                "highlights": [
                    {
                        "label": r["station_name"],
                        "value": f"₹{r['price_per_kwh']:.2f}/kWh",
                        "meta": f"{r['available_chargers']}/{r['total_chargers']} free",
                    }
                    for r in rows
                ],
                "sources": ["STATION (Price_Per_kWh)", "station_utilization"],
            }

        # 2. User's last charging sessions
        if any(w in ql for w in ("last five", "last 5", "recent session", "my session", "charging history", "sessions")):
            if is_operator and "my" not in ql:
                cur.execute(
                    """
                    SELECT cs.Session_ID, cs.Start_Time, cs.Units_Consumed_kWh::FLOAT AS kwh,
                           s.Station_Name, v.License_Plate, COALESCE(p.Amount, 0)::FLOAT AS amount
                    FROM CHARGING_SESSION cs
                    JOIN CHARGER c ON c.Charger_ID = cs.Charger_ID
                    JOIN STATION s ON s.Station_ID = c.Station_ID
                    JOIN VEHICLE v ON v.Vehicle_ID = cs.Vehicle_ID
                    LEFT JOIN PAYMENT p ON p.Session_ID = cs.Session_ID
                    ORDER BY cs.Start_Time DESC
                    LIMIT 5
                    """
                )
                scope_label = "across the network"
            else:
                cur.execute(
                    """
                    SELECT cs.Session_ID, cs.Start_Time, cs.Units_Consumed_kWh::FLOAT AS kwh,
                           s.Station_Name, v.License_Plate, COALESCE(p.Amount, 0)::FLOAT AS amount
                    FROM CHARGING_SESSION cs
                    JOIN CHARGER c ON c.Charger_ID = cs.Charger_ID
                    JOIN STATION s ON s.Station_ID = c.Station_ID
                    JOIN VEHICLE v ON v.Vehicle_ID = cs.Vehicle_ID
                    LEFT JOIN PAYMENT p ON p.Session_ID = cs.Session_ID
                    WHERE v.User_ID = %s
                    ORDER BY cs.Start_Time DESC
                    LIMIT 5
                    """,
                    (uid,),
                )
                scope_label = "for your account"
            rows = cur.fetchall()
            if not rows:
                return {
                    "question": q,
                    "intent": "RECENT_SESSIONS",
                    "data_type": "FACT",
                    "answer": f"No charging sessions were found {scope_label}.",
                    "highlights": [],
                    "sources": ["CHARGING_SESSION", "VEHICLE", "PAYMENT"],
                }
            total_kwh = sum(r["kwh"] for r in rows)
            return {
                "question": q,
                "intent": "RECENT_SESSIONS",
                "data_type": "FACT",
                "answer": (
                    f"Retrieved the {len(rows)} most recent charging sessions {scope_label}, "
                    f"delivering {total_kwh:.1f} kWh in total."
                ),
                "highlights": [
                    {
                        "label": f"#{r['session_id']} · {r['station_name']}",
                        "value": f"{r['kwh']:.1f} kWh · ₹{r['amount']:.2f}",
                        "meta": f"{r['license_plate']} · {r['start_time'].strftime('%d %b %H:%M')}",
                    }
                    for r in rows
                ],
                "sources": ["CHARGING_SESSION", "VEHICLE", "PAYMENT"],
            }

        # 3. Spending / revenue
        if any(w in ql for w in ("spend", "spent", "paid", "bill", "month", "revenue")):
            if "revenue" in ql and not is_operator:
                return {
                    "question": q,
                    "intent": "UNAUTHORIZED_FINANCIAL",
                    "data_type": "FACT",
                    "answer": (
                        "Network-wide revenue analytics require Station Operator privileges. "
                        "I can still summarize your personal charging spend—try asking 'How much did I spend this month?'."
                    ),
                    "highlights": [],
                    "sources": ["RBAC Guard (EV_USER)"],
                }
            if is_operator and "revenue" in ql and "my" not in ql and "i spend" not in ql:
                cur.execute(
                    """
                    SELECT COUNT(*) AS tx_count,
                           COALESCE(SUM(Amount), 0)::FLOAT AS total_rev,
                           COALESCE(AVG(Amount), 0)::FLOAT AS avg_rev
                    FROM PAYMENT
                    WHERE Payment_Status = 'Completed'
                    """
                )
                r = cur.fetchone()
                return {
                    "question": q,
                    "intent": "NETWORK_REVENUE",
                    "data_type": "FACT",
                    "answer": (
                        f"Completed network revenue totals ₹{r['total_rev']:,.2f} across "
                        f"{r['tx_count']} settled sessions (average ₹{r['avg_rev']:.2f}/session)."
                    ),
                    "highlights": [
                        {"label": "Total Revenue", "value": f"₹{r['total_rev']:,.2f}", "meta": "Completed payments"},
                        {"label": "Settled Transactions", "value": str(r["tx_count"]), "meta": "1:1 with sessions"},
                        {"label": "Avg Revenue / Session", "value": f"₹{r['avg_rev']:.2f}", "meta": "Network average"},
                    ],
                    "sources": ["PAYMENT"],
                }

            cur.execute(
                """
                SELECT
                    COUNT(p.Payment_ID) AS tx_count,
                    COALESCE(SUM(p.Amount), 0)::FLOAT AS total_spent,
                    COALESCE(SUM(cs.Units_Consumed_kWh), 0)::FLOAT AS total_kwh,
                    COALESCE(SUM(p.Amount) FILTER (WHERE p.Tx_Timestamp >= date_trunc('month', NOW())), 0)::FLOAT AS month_spent
                FROM PAYMENT p
                JOIN CHARGING_SESSION cs ON cs.Session_ID = p.Session_ID
                JOIN VEHICLE v ON v.Vehicle_ID = cs.Vehicle_ID
                WHERE v.User_ID = %s AND p.Payment_Status = 'Completed'
                """,
                (uid,),
            )
            r = cur.fetchone()
            return {
                "question": q,
                "intent": "USER_SPEND",
                "data_type": "FACT",
                "answer": (
                    f"You have spent ₹{r['month_spent']:,.2f} this month and ₹{r['total_spent']:,.2f} overall "
                    f"across {r['tx_count']} completed sessions ({r['total_kwh']:.1f} kWh total)."
                ),
                "highlights": [
                    {"label": "This Month", "value": f"₹{r['month_spent']:,.2f}", "meta": "Current calendar month"},
                    {"label": "All-Time Spend", "value": f"₹{r['total_spent']:,.2f}", "meta": f"{r['tx_count']} sessions"},
                    {"label": "Total Energy", "value": f"{r['total_kwh']:.1f} kWh", "meta": "Your registered vehicles"},
                ],
                "sources": ["PAYMENT", "CHARGING_SESSION", "VEHICLE (scoped to your User_ID)"],
            }

        # 4. Predicted busy stations / demand forecast
        if any(w in ql for w in ("busy", "forecast", "demand", "tonight", "peak", "load", "predict")):
            cur.execute(
                """
                SELECT s.Station_Name, s.Location,
                       COALESCE(s.Forecast_Load_kW, 0)::FLOAT AS forecast_load_kw,
                       su.Available_Chargers, su.Total_Chargers
                FROM STATION s
                JOIN station_utilization su ON su.Station_ID = s.Station_ID
                ORDER BY forecast_load_kw DESC
                """
            )
            rows = cur.fetchall()
            if not rows:
                return {
                    "question": q,
                    "intent": "DEMAND_FORECAST",
                    "data_type": "PREDICTION",
                    "answer": "No station demand predictions are available yet.",
                    "highlights": [],
                    "sources": ["STATION.Forecast_Load_kW"],
                }
            top = rows[0]
            return {
                "question": q,
                "intent": "DEMAND_FORECAST",
                "data_type": "PREDICTION",
                "answer": (
                    f"Based on the RandomForestRegressor demand forecast, {top['station_name']} is expected "
                    f"to experience the highest load at {top['forecast_load_kw']:.1f} kW. "
                    f"Consider lower-load hubs like {rows[-1]['station_name']} ({rows[-1]['forecast_load_kw']:.1f} kW) to avoid queues."
                ),
                "highlights": [
                    {
                        "label": r["station_name"],
                        "value": f"{r['forecast_load_kw']:.1f} kW predicted",
                        "meta": f"{r['available_chargers']}/{r['total_chargers']} currently free",
                    }
                    for r in rows
                ],
                "sources": ["STATION.Forecast_Load_kW", "AI_DEMAND_PREDICTION (Model Prediction)"],
            }

        # 5. Abnormal temperatures / charger health / faults / anomalies
        if any(w in ql for w in ("temp", "temperature", "abnormal", "anomal", "fault", "health", "risk", "hot", "overheat", "broken")):
            cur.execute(
                """
                SELECT
                    c.Charger_ID,
                    c.Hardware_Model,
                    s.Station_Name,
                    c.Status,
                    c.Failure_Prob_Score::FLOAT AS risk,
                    MAX((t.Sensor_Payload_JSONB ->> 'temp_c')::NUMERIC)::FLOAT AS max_temp_c,
                    COUNT(t.Recorded_At) FILTER (WHERE t.Is_Anomaly_Flag = TRUE) AS anomaly_count
                FROM CHARGER c
                JOIN STATION s ON s.Station_ID = c.Station_ID
                LEFT JOIN CHARGER_TELEMETRY t ON t.Charger_ID = c.Charger_ID
                GROUP BY c.Charger_ID, c.Hardware_Model, s.Station_Name, c.Status, c.Failure_Prob_Score
                HAVING COUNT(t.Recorded_At) FILTER (WHERE t.Is_Anomaly_Flag = TRUE) > 0
                    OR c.Failure_Prob_Score >= 0.5
                    OR c.Status IN ('Faulty', 'Maintenance')
                ORDER BY c.Failure_Prob_Score DESC, max_temp_c DESC NULLS LAST
                """
            )
            rows = cur.fetchall()
            if not rows:
                return {
                    "question": q,
                    "intent": "CHARGER_ANOMALIES",
                    "data_type": "MIXED",
                    "answer": "All chargers are currently operating within normal temperature and telemetry bounds.",
                    "highlights": [],
                    "sources": ["CHARGER_TELEMETRY", "CHARGER"],
                }
            summary_list = ", ".join(
                f"#{r['charger_id']} {r['hardware_model']} ({r['max_temp_c'] or 0:.1f} °C, {int(r['anomaly_count'])} alerts)"
                for r in rows[:3]
            )
            return {
                "question": q,
                "intent": "CHARGER_ANOMALIES",
                "data_type": "MIXED",
                "answer": (
                    f"Detected {len(rows)} charger(s) with abnormal telemetry or elevated anomaly risk: {summary_list}. "
                    f"(Telemetry temperatures are retrieved facts; risk % is an Isolation Forest anomaly index.)"
                ),
                "highlights": [
                    {
                        "label": f"#{r['charger_id']} {r['hardware_model']}",
                        "value": f"Max {r['max_temp_c']:.1f} °C · {int(r['risk']*100)}% risk" if r["max_temp_c"] else f"{int(r['risk']*100)}% risk",
                        "meta": f"{r['station_name']} · {r['status']} · {r['anomaly_count']} flagged",
                    }
                    for r in rows
                ],
                "sources": ["CHARGER_TELEMETRY (Fact)", "CHARGER.Failure_Prob_Score (Anomaly Model)"],
            }

        # 6. Fallback: Live Network Availability Summary
        cur.execute(
            """
            SELECT
                (SELECT COUNT(*) FROM STATION) AS stations,
                (SELECT COUNT(*) FROM CHARGER) AS chargers,
                (SELECT COUNT(*) FROM CHARGER WHERE Status = 'Available') AS free_chargers,
                (SELECT COUNT(*) FROM CHARGING_SESSION WHERE End_Time IS NULL) AS active_sessions
            """
        )
        st = cur.fetchone()
        return {
            "question": q,
            "intent": "NETWORK_OVERVIEW",
            "data_type": "FACT",
            "answer": (
                f"ChargeSync currently operates {st['stations']} Bengaluru hubs with {st['free_chargers']} of "
                f"{st['chargers']} chargers available and {st['active_sessions']} active charging session(s). "
                f"Try asking about the cheapest station, your last 5 sessions, monthly spend, busy stations tonight, or abnormal charger temperatures."
            ),
            "highlights": [
                {"label": "Chargers Available", "value": f"{st['free_chargers']}/{st['chargers']}", "meta": f"Across {st['stations']} hubs"},
                {"label": "Active Sessions", "value": str(st["active_sessions"]), "meta": "Live right now"},
            ],
            "sources": ["STATION", "CHARGER", "CHARGING_SESSION"],
        }
