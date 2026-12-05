"""
ChargeSync AI Module C: Intelligent Charging Station Recommendation Engine
Ranks stations using a transparent weighted multi-factor algorithm:
  - Strict Connector Compatibility (hard filter: incompatible chargers excluded)
  - Live Charger Availability (30%)
  - Maximum Compatible Charging Speed kW (20%)
  - Haversine Travel Distance (20%)
  - Tariff Price Competitiveness ₹/kWh (15%)
  - Low Predicted Demand / Congestion (15%)
"""

from __future__ import annotations

import math
from typing import Any, Dict, List, Optional


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return round(2 * r * math.asin(min(1.0, math.sqrt(a))), 2)


def recommend_stations(
    conn,
    connector_type: Optional[str] = None,
    user_lat: float = 12.9352,
    user_lng: float = 77.6245,
    max_price: Optional[float] = None,
    min_power_kw: Optional[float] = None,
) -> Dict[str, Any]:
    """
    Queries live STATION, CHARGER, and upcoming RESERVATION records from PostgreSQL
    and returns strictly compatible stations ranked with transparent scoring explanations.
    """
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT
                s.Station_ID,
                s.Station_Name,
                s.Location,
                COALESCE(s.Latitude, 12.9716)::FLOAT AS latitude,
                COALESCE(s.Longitude, 77.5946)::FLOAT AS longitude,
                COALESCE(s.Price_Per_kWh, 18.0)::FLOAT AS price_per_kwh,
                COALESCE(s.Forecast_Load_kW, 0.0)::FLOAT AS forecast_load_kw
            FROM STATION s
            ORDER BY s.Station_ID
            """
        )
        stations = cur.fetchall()

        cur.execute(
            """
            SELECT
                c.Charger_ID,
                c.Station_ID,
                c.Hardware_Model,
                c.Max_Power_kW::FLOAT AS max_power_kw,
                c.Status,
                COALESCE(c.Connector_Type, 'CCS2') AS connector_type,
                COALESCE(c.Failure_Prob_Score, 0.0)::FLOAT AS failure_prob_score
            FROM CHARGER c
            ORDER BY c.Charger_ID
            """
        )
        chargers = cur.fetchall()

        cur.execute(
            """
            SELECT
                c.Station_ID,
                COUNT(*) AS upcoming_count
            FROM RESERVATION r
            JOIN CHARGER c ON c.Charger_ID = r.Charger_ID
            WHERE r.Status IN ('Pending', 'Confirmed', 'Active')
              AND r.Start_Time <= NOW() + INTERVAL '90 minutes'
              AND r.End_Time >= NOW()
            GROUP BY c.Station_ID
            """
        )
        upcoming_map = {r["station_id"]: int(r["upcoming_count"]) for r in cur.fetchall()}

    by_station: Dict[int, List[Dict[str, Any]]] = {}
    for ch in chargers:
        by_station.setdefault(ch["station_id"], []).append(ch)

    candidates = []
    for st in stations:
        sid = st["station_id"]
        st_chargers = by_station.get(sid, [])
        # Hard compatibility filter
        compatible = [
            c
            for c in st_chargers
            if (not connector_type or c["connector_type"] == connector_type)
            and (min_power_kw is None or c["max_power_kw"] >= min_power_kw)
        ]
        if not compatible:
            continue
        if max_price is not None and st["price_per_kwh"] > max_price:
            continue

        avail_compat = [c for c in compatible if c["status"] == "Available"]
        occupied_compat = [c for c in compatible if c["status"] == "Occupied"]
        healthy_compat = [c for c in compatible if c["status"] not in ("Faulty", "Maintenance")]
        if not healthy_compat:
            continue

        dist_km = _haversine_km(user_lat, user_lng, st["latitude"], st["longitude"])
        max_kw = max(c["max_power_kw"] for c in compatible)
        upcoming = upcoming_map.get(sid, 0)

        # Calculable estimated wait time
        if len(avail_compat) > 0:
            est_wait_min = 0
        elif len(occupied_compat) > 0:
            est_wait_min = 20 + upcoming * 10
        else:
            est_wait_min = 35

        candidates.append(
            {
                "station": st,
                "compatible": compatible,
                "avail_compat": avail_compat,
                "dist_km": dist_km,
                "max_kw": max_kw,
                "est_wait_min": est_wait_min,
                "upcoming": upcoming,
            }
        )

    if not candidates:
        return {
            "algorithm": "Transparent Multi-Factor Weighted Ranking (v2.0)",
            "weights": {
                "availability": 0.30,
                "charging_speed": 0.20,
                "distance": 0.20,
                "price": 0.15,
                "predicted_demand": 0.15,
            },
            "filters": {
                "connector_type": connector_type,
                "user_lat": user_lat,
                "user_lng": user_lng,
                "max_price": max_price,
                "min_power_kw": min_power_kw,
            },
            "recommendations": [],
        }

    max_dist = max(c["dist_km"] for c in candidates) or 1.0
    max_speed = max(c["max_kw"] for c in candidates) or 1.0
    min_p = min(c["station"]["price_per_kwh"] for c in candidates)
    max_p = max(c["station"]["price_per_kwh"] for c in candidates)
    max_load = max(c["station"]["forecast_load_kw"] for c in candidates) or 1.0

    ranked = []
    for c in candidates:
        st = c["station"]
        avail_ratio = len(c["avail_compat"]) / max(1, len(c["compatible"]))
        speed_norm = c["max_kw"] / max_speed
        dist_norm = 1.0 - (c["dist_km"] / (max_dist + 2.0))
        price_norm = 1.0 if max_p == min_p else 1.0 - ((st["price_per_kwh"] - min_p) / (max_p - min_p))
        demand_norm = 1.0 - (st["forecast_load_kw"] / (max_load + 15.0))

        # Penalize high average anomaly risk slightly
        avg_risk = sum(ch["failure_prob_score"] for ch in c["compatible"]) / len(c["compatible"])
        health_bonus = max(0.0, 1.0 - avg_risk * 0.25)

        raw_score = (
            0.30 * avail_ratio
            + 0.20 * speed_norm
            + 0.20 * dist_norm
            + 0.15 * price_norm
            + 0.15 * demand_norm
        ) * 100.0 * health_bonus
        score = round(min(99.0, max(10.0, raw_score)), 1)

        reasons = []
        if len(c["avail_compat"]) > 0:
            reasons.append(f"{len(c['avail_compat'])}/{len(c['compatible'])} compatible charger(s) free now (0 min wait)")
        else:
            reasons.append(f"All compatible chargers busy (~{c['est_wait_min']} min estimated wait)")
        reasons.append(f"{c['dist_km']} km away • up to {c['max_kw']:.0f} kW • ₹{st['price_per_kwh']:.2f}/kWh")
        if st["forecast_load_kw"] > 0:
            congestion = "low" if st["forecast_load_kw"] < 35 else "moderate" if st["forecast_load_kw"] < 55 else "high"
            reasons.append(f"Predicted station load: {st['forecast_load_kw']:.1f} kW ({congestion} demand)")

        ranked.append(
            {
                "station_id": st["station_id"],
                "station_name": st["station_name"],
                "location": st["location"],
                "latitude": st["latitude"],
                "longitude": st["longitude"],
                "score": score,
                "distance_km": c["dist_km"],
                "price_per_kwh": st["price_per_kwh"],
                "max_power_kw": c["max_kw"],
                "forecast_load_kw": st["forecast_load_kw"],
                "estimated_wait_min": c["est_wait_min"],
                "compatible_chargers": len(c["compatible"]),
                "available_compatible_chargers": len(c["avail_compat"]),
                "best_charger_id": (c["avail_compat"][0]["charger_id"] if c["avail_compat"] else c["compatible"][0]["charger_id"]),
                "connector_types": sorted({ch["connector_type"] for ch in c["compatible"]}),
                "reasons": reasons,
                "score_breakdown": {
                    "availability": round(avail_ratio * 30.0, 1),
                    "speed": round(speed_norm * 20.0, 1),
                    "distance": round(dist_norm * 20.0, 1),
                    "price": round(price_norm * 15.0, 1),
                    "low_demand": round(demand_norm * 15.0, 1),
                },
            }
        )

    ranked.sort(key=lambda x: x["score"], reverse=True)
    return {
        "algorithm": "Transparent Multi-Factor Weighted Ranking (v2.0)",
        "weights": {
            "availability": 0.30,
            "charging_speed": 0.20,
            "distance": 0.20,
            "price": 0.15,
            "predicted_demand": 0.15,
        },
        "filters": {
            "connector_type": connector_type,
            "user_lat": user_lat,
            "user_lng": user_lng,
            "max_price": max_price,
            "min_power_kw": min_power_kw,
        },
        "recommendations": ranked,
    }
