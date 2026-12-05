"""
ChargeSync Real LLM-Powered Charging Assistant (Tool-Calling Architecture)
Supports Google Gemini, OpenAI-compatible APIs, and local Ollama via httpx.
Uses strictly controlled, read-only, parameterized PostgreSQL tools with
server-side RBAC enforcement. Never executes arbitrary LLM-generated SQL.
Never silently fakes an LLM with keyword matching when unconfigured.
"""

from __future__ import annotations

import json
import os
from typing import Any, Dict, List, Optional

import httpx


class LLMUnavailableError(RuntimeError):
    """Raised when no LLM provider credentials or local model endpoint are configured."""


# =============================================================================
# CONTROLLED READ-ONLY DATABASE TOOLS (Parameterized SQL + RBAC Enforced)
# =============================================================================
TOOL_SCHEMAS: List[Dict[str, Any]] = [
    {
        "name": "search_stations",
        "description": "Search EV charging stations by name/area, connector type, minimum power (kW), or availability.",
        "parameters": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Optional hub name or area substring, e.g. 'Electronic City'"},
                "connector_type": {"type": "string", "description": "Optional connector: CCS2, Type 2, CHAdeMO, GB/T, NACS"},
                "min_power_kw": {"type": "number", "description": "Optional minimum charger power in kW"},
                "available_only": {"type": "boolean", "description": "If true, only include stations with free chargers"},
            },
        },
    },
    {
        "name": "get_lowest_tariff_stations",
        "description": "List charging stations ordered from lowest to highest tariff (₹/kWh) with live availability.",
        "parameters": {"type": "object", "properties": {}},
    },
    {
        "name": "get_user_sessions",
        "description": "Retrieve recent charging sessions for the authenticated user (or network-wide if operator requests all).",
        "parameters": {
            "type": "object",
            "properties": {
                "limit": {"type": "integer", "description": "Maximum number of sessions to return (1-20, default 5)"},
            },
        },
    },
    {
        "name": "get_user_payments",
        "description": "Retrieve payment totals and recent billing records for the authenticated user (monthly & all-time).",
        "parameters": {
            "type": "object",
            "properties": {
                "days": {"type": "integer", "description": "Lookback window in days (default 30)"},
            },
        },
    },
    {
        "name": "get_charger_health_and_anomalies",
        "description": "Inspect charger telemetry anomalies, overheating temperatures, fault codes, and health assessments.",
        "parameters": {
            "type": "object",
            "properties": {
                "charger_id": {"type": "integer", "description": "Optional specific Charger_ID to explain"},
            },
        },
    },
    {
        "name": "get_demand_forecasts",
        "description": "Retrieve latest ML demand forecasts (predicted kW load) per station from PostgreSQL.",
        "parameters": {"type": "object", "properties": {}},
    },
    {
        "name": "get_network_analytics",
        "description": "Operator-only tool: retrieve network-wide revenue, utilization, and energy KPIs.",
        "parameters": {"type": "object", "properties": {}},
    },
]


def execute_tool(conn, name: str, args: Dict[str, Any], current_user: Dict[str, Any]) -> Dict[str, Any]:
    uid = int(current_user["user_id"])
    is_op = current_user.get("role") == "OPERATOR"

    with conn.cursor() as cur:
        if name == "search_stations":
            q = (args.get("query") or "").strip()
            conn_type = (args.get("connector_type") or "").strip()
            min_kw = args.get("min_power_kw")
            avail_only = bool(args.get("available_only", False))
            cur.execute(
                """
                SELECT
                    s.Station_ID, s.Station_Name, s.Location,
                    COALESCE(s.Price_Per_kWh, 18.0)::FLOAT AS price_per_kwh,
                    COALESCE(s.Forecast_Load_kW, 0.0)::FLOAT AS forecast_load_kw,
                    c.Charger_ID, c.Hardware_Model, c.Max_Power_kW::FLOAT AS max_power_kw,
                    c.Status, COALESCE(c.Connector_Type, 'CCS2') AS connector_type
                FROM STATION s
                JOIN CHARGER c ON c.Station_ID = s.Station_ID
                WHERE (%s = '' OR LOWER(s.Station_Name) LIKE LOWER(%s) OR LOWER(s.Location) LIKE LOWER(%s))
                  AND (%s = '' OR c.Connector_Type = %s)
                  AND (%s::NUMERIC IS NULL OR c.Max_Power_kW >= %s::NUMERIC)
                  AND (%s = FALSE OR c.Status = 'Available')
                ORDER BY c.Max_Power_kW DESC, s.Price_Per_kWh ASC
                LIMIT 25
                """,
                (q, f"%{q}%", f"%{q}%", conn_type, conn_type, min_kw, min_kw, avail_only),
            )
            return {"data_type": "FACT", "matches": cur.fetchall()}

        if name == "get_lowest_tariff_stations":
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
            return {"data_type": "FACT", "stations": cur.fetchall()}

        if name == "get_user_sessions":
            limit = max(1, min(20, int(args.get("limit") or 5)))
            cur.execute(
                """
                SELECT cs.Session_ID, cs.Start_Time::TEXT, cs.End_Time::TEXT,
                       cs.Units_Consumed_kWh::FLOAT AS units_kwh,
                       cs.Status, s.Station_Name, c.Hardware_Model,
                       v.License_Plate, COALESCE(p.Amount, 0)::FLOAT AS amount_inr
                FROM CHARGING_SESSION cs
                JOIN VEHICLE v ON v.Vehicle_ID = cs.Vehicle_ID
                JOIN CHARGER c ON c.Charger_ID = cs.Charger_ID
                JOIN STATION s ON s.Station_ID = c.Station_ID
                LEFT JOIN PAYMENT p ON p.Session_ID = cs.Session_ID
                WHERE v.User_ID = %s
                ORDER BY cs.Start_Time DESC
                LIMIT %s
                """,
                (uid, limit),
            )
            return {"data_type": "FACT", "scoped_to_user_id": uid, "sessions": cur.fetchall()}

        if name == "get_user_payments":
            days = max(1, min(365, int(args.get("days") or 30)))
            cur.execute(
                """
                SELECT
                    COUNT(p.Payment_ID) AS payment_count,
                    COALESCE(SUM(p.Amount), 0)::FLOAT AS total_spent_inr,
                    COALESCE(SUM(p.Amount) FILTER (WHERE p.Tx_Timestamp >= NOW() - (%s || ' days')::INTERVAL), 0)::FLOAT AS period_spent_inr,
                    COALESCE(SUM(p.Amount) FILTER (WHERE p.Tx_Timestamp >= date_trunc('month', NOW())), 0)::FLOAT AS month_spent_inr,
                    COALESCE(SUM(cs.Units_Consumed_kWh), 0)::FLOAT AS total_kwh
                FROM PAYMENT p
                JOIN CHARGING_SESSION cs ON cs.Session_ID = p.Session_ID
                JOIN VEHICLE v ON v.Vehicle_ID = cs.Vehicle_ID
                WHERE v.User_ID = %s AND p.Payment_Status = 'Completed'
                """,
                (days, uid),
            )
            return {"data_type": "FACT", "scoped_to_user_id": uid, "summary": cur.fetchone()}

        if name == "get_charger_health_and_anomalies":
            cid = args.get("charger_id")
            cur.execute(
                """
                SELECT
                    t.Charger_ID, t.Hardware_Model, t.Station_Name,
                    c.Status, c.Failure_Prob_Score::FLOAT AS anomaly_risk_index,
                    t.Total_Readings, t.Total_Anomalies, t.Rule_Alerts, t.ML_Anomalies,
                    t.Peak_Temp_C::FLOAT AS peak_temp_c, t.Min_Voltage_V::FLOAT AS min_voltage_v
                FROM telemetry_anomaly_summary t
                JOIN CHARGER c ON c.Charger_ID = t.Charger_ID
                WHERE (%s::INTEGER IS NULL OR t.Charger_ID = %s::INTEGER)
                ORDER BY t.Total_Anomalies DESC, c.Failure_Prob_Score DESC
                """,
                (cid, cid),
            )
            chargers = cur.fetchall()
            cur.execute(
                """
                SELECT Charger_ID, Health_Score::FLOAT AS health_score, Health_Status,
                       Detection_Method, Severity, Explanation, Recommended_Action
                FROM AI_MAINTENANCE_ASSESSMENT
                WHERE Run_ID = (
                    SELECT Run_ID FROM AI_MODEL_RUN
                    WHERE Task_Type = 'PREDICTIVE_MAINTENANCE'
                    ORDER BY Executed_At DESC LIMIT 1
                )
                  AND (%s::INTEGER IS NULL OR Charger_ID = %s::INTEGER)
                """,
                (cid, cid),
            )
            assessments = cur.fetchall()
            return {"data_type": "MIXED", "chargers": chargers, "latest_assessments": assessments}

        if name == "get_demand_forecasts":
            cur.execute(
                """
                SELECT s.Station_ID, s.Station_Name, s.Location,
                       s.Forecast_Load_kW::FLOAT AS forecast_load_kw,
                       su.Available_Chargers, su.Total_Chargers
                FROM STATION s
                JOIN station_utilization su ON su.Station_ID = s.Station_ID
                ORDER BY s.Forecast_Load_kW DESC
                """
            )
            return {"data_type": "PREDICTION", "forecasts": cur.fetchall()}

        if name == "get_network_analytics":
            if not is_op:
                return {
                    "error": "ACCESS_DENIED",
                    "message": "Network-wide financial analytics require OPERATOR role. EV_USER can only view personal spend.",
                }
            cur.execute(
                """
                SELECT
                    (SELECT COUNT(*) FROM STATION) AS total_stations,
                    (SELECT COUNT(*) FROM CHARGER) AS total_chargers,
                    (SELECT COUNT(*) FROM CHARGER WHERE Status = 'Available') AS available_chargers,
                    (SELECT COALESCE(SUM(Amount), 0)::FLOAT FROM PAYMENT WHERE Payment_Status = 'Completed') AS total_revenue_inr,
                    (SELECT COUNT(*) FROM CHARGING_SESSION WHERE End_Time IS NOT NULL) AS completed_sessions
                """
            )
            return {"data_type": "FACT", "network_kpis": cur.fetchone()}

    return {"error": f"Unknown tool: {name}"}


def get_llm_status() -> Dict[str, Any]:
    provider = (os.getenv("LLM_PROVIDER") or "").strip().lower()
    gemini_key = (os.getenv("GEMINI_API_KEY") or "").strip()
    openai_key = (os.getenv("OPENAI_API_KEY") or "").strip()
    ollama_url = (os.getenv("OLLAMA_BASE_URL") or "").strip()

    if not provider:
        if gemini_key:
            provider = "gemini"
        elif openai_key:
            provider = "openai"
        elif ollama_url:
            provider = "ollama"

    configured = bool(
        (provider == "gemini" and gemini_key)
        or (provider == "openai" and openai_key)
        or (provider == "ollama" and ollama_url)
    )
    default_models = {"gemini": "gemini-flash-latest", "openai": "gpt-4o-mini", "ollama": "llama3.2"}
    model = os.getenv("LLM_MODEL") or default_models.get(provider, "")
    return {
        "configured": configured,
        "provider": provider or None,
        "model": model or None,
    }


def _run_openai_compatible(
    conn,
    question: str,
    history: List[Dict[str, str]],
    current_user: Dict[str, Any],
    base_url: str,
    api_key: str,
    model: str,
    client: Optional[httpx.Client] = None,
) -> Dict[str, Any]:
    system_prompt = (
        "You are ChargeSync AI, an EV charging network operations assistant. "
        "Always use the provided database tools to retrieve live facts and model predictions. "
        "Never invent numbers, availability, or prices. Clearly distinguish retrieved facts from ML predictions. "
        f"Current user role: {current_user.get('role')}."
    )
    messages: List[Dict[str, Any]] = [{"role": "system", "content": system_prompt}]
    for h in history[-6:]:
        if h.get("role") in ("user", "assistant") and h.get("content"):
            messages.append({"role": h["role"], "content": h["content"]})
    messages.append({"role": "user", "content": question})

    tools = [{"type": "function", "function": s} for s in TOOL_SCHEMAS]
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    own_client = client is None
    http_client = client or httpx.Client(timeout=30.0)
    tools_used: List[str] = []
    data_types: set[str] = set()

    try:
        for _ in range(4):
            resp = http_client.post(
                f"{base_url.rstrip('/')}/chat/completions",
                headers=headers,
                json={"model": model, "messages": messages, "tools": tools, "tool_choice": "auto"},
            )
            resp.raise_for_status()
            data = resp.json()
            msg = data["choices"][0]["message"]
            tool_calls = msg.get("tool_calls") or []
            if not tool_calls:
                dtype = (
                    "MIXED"
                    if len(data_types) > 1 or "MIXED" in data_types
                    else next(iter(data_types), "FACT")
                )
                return {
                    "question": question,
                    "provider": "openai",
                    "model": model,
                    "data_type": dtype,
                    "answer": msg.get("content") or "No response generated.",
                    "tools_used": tools_used,
                    "sources": tools_used,
                    "highlights": [],
                }

            messages.append(msg)
            for tc in tool_calls:
                fn_name = tc["function"]["name"]
                raw_args = tc["function"].get("arguments") or "{}"
                args = json.loads(raw_args) if isinstance(raw_args, str) else raw_args
                result = execute_tool(conn, fn_name, args, current_user)
                tools_used.append(fn_name)
                if result.get("data_type"):
                    data_types.add(result["data_type"])
                messages.append(
                    {
                        "role": "tool",
                        "tool_call_id": tc["id"],
                        "content": json.dumps(result, default=str),
                    }
                )
    finally:
        if own_client:
            http_client.close()

    return {
        "question": question,
        "provider": "openai",
        "model": model,
        "data_type": "FACT",
        "answer": "Tool-calling limit reached before final synthesis.",
        "tools_used": tools_used,
        "sources": tools_used,
        "highlights": [],
    }


def _run_gemini(
    conn,
    question: str,
    history: List[Dict[str, str]],
    current_user: Dict[str, Any],
    api_key: str,
    model: str,
    client: Optional[httpx.Client] = None,
) -> Dict[str, Any]:
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    contents: List[Dict[str, Any]] = []
    for h in history[-6:]:
        role = "model" if h.get("role") == "assistant" else "user"
        if h.get("content"):
            contents.append({"role": role, "parts": [{"text": h["content"]}]})
    contents.append({"role": "user", "parts": [{"text": question}]})

    body_base = {
        "systemInstruction": {
            "parts": [
                {
                    "text": (
                        "You are ChargeSync AI, an EV charging network assistant. Always use the provided tools "
                        "to fetch real database facts and ML predictions. Clearly distinguish retrieved facts from "
                        f"predictions. Current user role: {current_user.get('role')}."
                    )
                }
            ]
        },
        "tools": [{"functionDeclarations": TOOL_SCHEMAS}],
    }

    own_client = client is None
    http_client = client or httpx.Client(timeout=30.0)
    tools_used: List[str] = []
    data_types: set[str] = set()

    try:
        for _ in range(4):
            resp = http_client.post(url, json={**body_base, "contents": contents})
            if resp.is_error:
                raise RuntimeError(f"Gemini API HTTP {resp.status_code}: {resp.text[:300]}")
            data = resp.json()
            parts = data["candidates"][0]["content"]["parts"]
            fn_calls = [p["functionCall"] for p in parts if "functionCall" in p]
            if not fn_calls:
                text = "\n".join(p.get("text", "") for p in parts if "text" in p).strip()
                dtype = (
                    "MIXED"
                    if len(data_types) > 1 or "MIXED" in data_types
                    else next(iter(data_types), "FACT")
                )
                return {
                    "question": question,
                    "provider": "gemini",
                    "model": model,
                    "data_type": dtype,
                    "answer": text or "No response generated.",
                    "tools_used": tools_used,
                    "sources": tools_used,
                    "highlights": [],
                }

            contents.append({"role": "model", "parts": parts})
            response_parts = []
            for fc in fn_calls:
                fn_name = fc["name"]
                args = fc.get("args") or {}
                result = execute_tool(conn, fn_name, args, current_user)
                tools_used.append(fn_name)
                if result.get("data_type"):
                    data_types.add(result["data_type"])
                response_parts.append(
                    {"functionResponse": {"name": fn_name, "response": {"result": result}}}
                )
            contents.append({"role": "user", "parts": response_parts})
    finally:
        if own_client:
            http_client.close()

    return {
        "question": question,
        "provider": "gemini",
        "model": model,
        "data_type": "FACT",
        "answer": "Tool-calling limit reached before final synthesis.",
        "tools_used": tools_used,
        "sources": tools_used,
        "highlights": [],
    }


def query_llm_assistant(
    conn,
    question: str,
    current_user: Dict[str, Any],
    history: Optional[List[Dict[str, str]]] = None,
    client: Optional[httpx.Client] = None,
) -> Dict[str, Any]:
    """
    Executes a genuine LLM tool-calling query. Raises LLMUnavailableError if no
    LLM provider credentials or local Ollama endpoint are configured.
    """
    st = get_llm_status()
    if not st["configured"]:
        raise LLMUnavailableError(
            "LLM Assistant is not configured. Set GEMINI_API_KEY (with LLM_PROVIDER=gemini), "
            "OPENAI_API_KEY (with LLM_PROVIDER=openai), or OLLAMA_BASE_URL=http://127.0.0.1:11434 "
            "(with LLM_PROVIDER=ollama and a running Ollama server) in your backend .env file. "
            "ChargeSync does not fall back to fake keyword matching."
        )

    provider = st["provider"]
    model = st["model"]
    hist = history or []

    if provider == "gemini":
        key = os.getenv("GEMINI_API_KEY", "")
        candidates = [model] + [m for m in ("gemini-flash-lite-latest", "gemini-2.5-flash-lite") if m != model]
        last_err: Optional[Exception] = None
        for m in candidates:
            try:
                return _run_gemini(conn, question, hist, current_user, key, m, client=client)
            except Exception as exc:
                last_err = exc
                err_s = str(exc)
                if "503" in err_s or "429" in err_s or "timed out" in err_s.lower():
                    continue
                raise
        raise last_err if last_err else RuntimeError("Gemini request failed.")
    if provider == "openai":
        base_url = os.getenv("OPENAI_BASE_URL") or "https://api.openai.com/v1"
        return _run_openai_compatible(
            conn, question, hist, current_user, base_url, os.getenv("OPENAI_API_KEY", ""), model, client=client
        )
    if provider == "ollama":
        base_url = (os.getenv("OLLAMA_BASE_URL") or "http://127.0.0.1:11434").rstrip("/") + "/v1"
        return _run_openai_compatible(
            conn, question, hist, current_user, base_url, "ollama", model, client=client
        )

    raise LLMUnavailableError(f"Unsupported LLM_PROVIDER: {provider}")
