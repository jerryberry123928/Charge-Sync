import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, timezone
import json
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

import psycopg
from fastapi import Depends, FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect, status
from fastapi.middleware.cors import CORSMiddleware

# Add ChargeSync root so we can import ai.* modules
ROOT_DIR = Path(__file__).resolve().parents[2]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from ai.demand_forecasting.forecaster import run_demand_forecast
from ai.llm_assistant import LLMUnavailableError, get_llm_status, query_llm_assistant
from ai.predictive_maintenance.anomaly_detector import run_predictive_maintenance
from ai.recommendations import recommend_stations
from app.config import CORS_ORIGINS
from app.db import get_conn
from app.metering import ingest_telemetry_reading, simulated_telemetry_worker
from app.ws import hub
from app.schemas import (
    AssistantQueryRequest,
    ChargerCreate,
    ChargerStatusUpdate,
    LoginRequest,
    PaymentCreate,
    PhoneCreate,
    RegisterRequest,
    ReservationCreate,
    SessionClose,
    SessionStart,
    StationCreate,
    TelemetryCreate,
    UserCreate,
    UserUpdate,
    VehicleCreate,
)
from app.security import (
    create_access_token,
    get_current_user,
    hash_password,
    require_operator,
    verify_password,
)


def _handle_pg_error(exc: psycopg.Error) -> None:
    code = getattr(exc, "sqlstate", None)
    msg = str(exc).split("\n")[0]
    if code == "23P01" or "Double-booking conflict" in msg:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=msg,
        )
    if code == "23505":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Duplicate record violates unique constraint: {msg}",
        )
    if code == "23503":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid foreign key reference: {msg}",
        )
    if code in ("23514", "P0001", "22P02"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=msg,
        )
    raise HTTPException(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        detail=f"Database error: {msg}",
    )


def _ensure_demo_auth_accounts() -> None:
    """Seeds bcrypt-hashed demo accounts into AUTH_ACCOUNT if not already present."""
    demo_accounts = [
        ("jerome.antony@chargesync.in", "Admin@123", "OPERATOR"),
        ("jai.vishal@chargesync.in", "Admin@123", "OPERATOR"),
        ("bhavanish.reddy@chargesync.in", "Admin@123", "OPERATOR"),
        ("ananya.rao@evdriver.in", "User@123", "EV_USER"),
        ("rohan.kulkarni@evdriver.in", "User@123", "EV_USER"),
        ("meera.nair@evdriver.in", "User@123", "EV_USER"),
    ]
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                for email, pwd, role in demo_accounts:
                    cur.execute(
                        'SELECT User_ID FROM "USER" WHERE LOWER(Email) = LOWER(%s)',
                        (email,),
                    )
                    row = cur.fetchone()
                    if not row:
                        continue
                    uid = row["user_id"]
                    cur.execute(
                        "SELECT Account_ID FROM AUTH_ACCOUNT WHERE User_ID = %s",
                        (uid,),
                    )
                    if not cur.fetchone():
                        cur.execute(
                            """
                            INSERT INTO AUTH_ACCOUNT (User_ID, Password_Hash, Role)
                            VALUES (%s, %s, %s)
                            """,
                            (uid, hash_password(pwd), role),
                        )
            conn.commit()
    except Exception:
        # Allow startup even if DB is still initializing during tests
        pass


@asynccontextmanager
async def lifespan(app: FastAPI):
    _ensure_demo_auth_accounts()
    stop_event = asyncio.Event()
    worker_task = asyncio.create_task(simulated_telemetry_worker(stop_event, interval_seconds=5.0))
    try:
        yield
    finally:
        stop_event.set()
        worker_task.cancel()
        try:
            await worker_task
        except asyncio.CancelledError:
            pass


app = FastAPI(
    title="ChargeSync API",
    description="Hybrid PostgreSQL (Relational + JSONB) EV Charging Network & AI Predictive Maintenance API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS + ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health_check():
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT 1 AS ok")
            cur.fetchone()
    return {"status": "ok", "service": "ChargeSync API", "database": "PostgreSQL"}


# =============================================================================
# PUBLIC NETWORK OVERVIEW (read-only, aggregate data only — no personal data)
# Powers the public landing page and station finder before sign-in.
# =============================================================================
@app.get("/api/public/overview")
def public_overview():
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    (SELECT COUNT(*) FROM STATION) AS total_stations,
                    (SELECT COUNT(*) FROM CHARGER) AS total_chargers,
                    (SELECT COUNT(*) FROM CHARGER WHERE Status = 'Available') AS available_chargers,
                    (SELECT COALESCE(MAX(Max_Power_kW), 0)::FLOAT FROM CHARGER) AS max_power_kw,
                    (SELECT COUNT(*) FROM CHARGING_SESSION WHERE End_Time IS NOT NULL) AS completed_sessions,
                    (SELECT COALESCE(SUM(Units_Consumed_kWh), 0)::FLOAT FROM CHARGING_SESSION) AS total_energy_kwh
                """
            )
            stats = cur.fetchone()
            cur.execute(
                """
                SELECT Station_ID, Station_Name, Location, Total_Chargers,
                       Available_Chargers, Occupied_Chargers, Unavailable_Chargers
                FROM station_utilization
                """
            )
            stations = cur.fetchall()
            cur.execute(
                """
                SELECT Station_ID, MAX(Max_Power_kW)::FLOAT AS max_power_kw
                FROM CHARGER GROUP BY Station_ID
                """
            )
            power = {r["station_id"]: r["max_power_kw"] for r in cur.fetchall()}
    for s in stations:
        s["max_power_kw"] = power.get(s["station_id"], 0.0)
    return {"stats": stats, "stations": stations}


# =============================================================================
# AUTHENTICATION & RBAC
# =============================================================================
@app.post("/api/auth/login")
def login(payload: LoginRequest):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT u.User_ID, u.Fname, u.Lname, u.Email, a.Password_Hash, a.Role
                FROM "USER" u
                JOIN AUTH_ACCOUNT a ON a.User_ID = u.User_ID
                WHERE LOWER(u.Email) = LOWER(%s)
                """,
                (payload.email,),
            )
            user = cur.fetchone()
    if not user or not verify_password(payload.password, user["password_hash"]):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    token = create_access_token(
        {
            "sub": str(user["user_id"]),
            "user_id": user["user_id"],
            "email": user["email"],
            "name": f"{user['fname']} {user['lname']}",
            "role": user["role"],
        }
    )
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "user_id": user["user_id"],
            "fname": user["fname"],
            "lname": user["lname"],
            "email": user["email"],
            "role": user["role"],
        },
    }


@app.post("/api/auth/register", status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest):
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO "USER" (Fname, Lname, Email)
                    VALUES (%s, %s, %s)
                    RETURNING User_ID, Fname, Lname, Email
                    """,
                    (payload.fname.strip(), payload.lname.strip(), payload.email.lower()),
                )
                user = cur.fetchone()
                cur.execute(
                    "INSERT INTO USER_PHONE (User_ID, Phone_No) VALUES (%s, %s)",
                    (user["user_id"], payload.phone_no),
                )
                cur.execute(
                    """
                    INSERT INTO AUTH_ACCOUNT (User_ID, Password_Hash, Role)
                    VALUES (%s, %s, %s)
                    """,
                    (user["user_id"], hash_password(payload.password), payload.role),
                )
            conn.commit()
    except psycopg.Error as exc:
        _handle_pg_error(exc)

    token = create_access_token(
        {
            "sub": str(user["user_id"]),
            "user_id": user["user_id"],
            "email": user["email"],
            "name": f"{user['fname']} {user['lname']}",
            "role": payload.role,
        }
    )
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {**user, "role": payload.role},
    }


@app.get("/api/auth/me")
def get_me(current_user: Dict[str, Any] = Depends(get_current_user)):
    return current_user


# =============================================================================
# DASHBOARD
# =============================================================================
@app.get("/api/dashboard/summary")
def dashboard_summary(current_user: Dict[str, Any] = Depends(get_current_user)):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute('SELECT COUNT(*) AS cnt FROM "USER"')
            total_users = cur.fetchone()["cnt"]
            cur.execute("SELECT COUNT(*) AS cnt FROM VEHICLE")
            total_vehicles = cur.fetchone()["cnt"]
            cur.execute("SELECT COUNT(*) AS cnt FROM STATION")
            total_stations = cur.fetchone()["cnt"]
            cur.execute("SELECT COUNT(*) AS cnt FROM CHARGER")
            total_chargers = cur.fetchone()["cnt"]
            cur.execute(
                "SELECT COUNT(*) AS cnt FROM CHARGING_SESSION WHERE End_Time IS NULL"
            )
            active_sessions = cur.fetchone()["cnt"]
            cur.execute(
                "SELECT COUNT(*) AS cnt FROM CHARGING_SESSION WHERE End_Time IS NOT NULL"
            )
            completed_sessions = cur.fetchone()["cnt"]
            cur.execute(
                """
                SELECT COALESCE(SUM(Amount), 0)::FLOAT AS rev
                FROM PAYMENT WHERE Payment_Status = 'Completed'
                """
            )
            total_revenue = cur.fetchone()["rev"]
            cur.execute(
                """
                SELECT Status, COUNT(*) AS count
                FROM CHARGER GROUP BY Status ORDER BY Status
                """
            )
            charger_availability = cur.fetchall()
            cur.execute("SELECT * FROM station_utilization")
            station_utilization = cur.fetchall()
            cur.execute("SELECT * FROM daily_revenue LIMIT 14")
            daily_revenue = cur.fetchall()
            cur.execute("SELECT * FROM charger_health_summary")
            charger_health = cur.fetchall()

    return {
        "kpis": {
            "total_users": total_users,
            "total_vehicles": total_vehicles,
            "total_stations": total_stations,
            "total_chargers": total_chargers,
            "active_sessions": active_sessions,
            "completed_sessions": completed_sessions,
            "total_revenue": round(total_revenue, 2),
        },
        "charger_availability": charger_availability,
        "station_utilization": station_utilization,
        "daily_revenue": daily_revenue,
        "charger_health": charger_health,
    }


# =============================================================================
# USERS & USER_PHONE
# =============================================================================
@app.get("/api/users")
def list_users(current_user: Dict[str, Any] = Depends(get_current_user)):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    u.User_ID, u.Fname, u.Lname, u.Email,
                    COALESCE(a.Role, 'EV_USER') AS Role,
                    COALESCE(
                        (SELECT array_agg(p.Phone_No ORDER BY p.Phone_No)
                         FROM USER_PHONE p WHERE p.User_ID = u.User_ID),
                        ARRAY[]::VARCHAR[]
                    ) AS phones,
                    (SELECT COUNT(*) FROM VEHICLE v WHERE v.User_ID = u.User_ID) AS vehicle_count
                FROM "USER" u
                LEFT JOIN AUTH_ACCOUNT a ON a.User_ID = u.User_ID
                ORDER BY u.User_ID
                """
            )
            return cur.fetchall()


@app.post("/api/users", status_code=status.HTTP_201_CREATED)
def create_user(
    payload: UserCreate,
    current_user: Dict[str, Any] = Depends(require_operator),
):
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO "USER" (Fname, Lname, Email)
                    VALUES (%s, %s, %s)
                    RETURNING User_ID, Fname, Lname, Email
                    """,
                    (payload.fname.strip(), payload.lname.strip(), payload.email.lower()),
                )
                user = cur.fetchone()
                for phone in payload.phone_numbers:
                    cur.execute(
                        "INSERT INTO USER_PHONE (User_ID, Phone_No) VALUES (%s, %s) ON CONFLICT DO NOTHING",
                        (user["user_id"], phone),
                    )
            conn.commit()
            return {**user, "phones": payload.phone_numbers}
    except psycopg.Error as exc:
        _handle_pg_error(exc)


@app.put("/api/users/{user_id}")
def update_user(
    user_id: int,
    payload: UserUpdate,
    current_user: Dict[str, Any] = Depends(require_operator),
):
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE "USER"
                    SET Fname = %s, Lname = %s, Email = %s
                    WHERE User_ID = %s
                    RETURNING User_ID, Fname, Lname, Email
                    """,
                    (payload.fname.strip(), payload.lname.strip(), payload.email.lower(), user_id),
                )
                row = cur.fetchone()
                if not row:
                    raise HTTPException(status_code=404, detail="User not found.")
            conn.commit()
            return row
    except psycopg.Error as exc:
        _handle_pg_error(exc)


@app.delete("/api/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_user(
    user_id: int,
    current_user: Dict[str, Any] = Depends(require_operator),
):
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute('DELETE FROM "USER" WHERE User_ID = %s RETURNING User_ID', (user_id,))
                if not cur.fetchone():
                    raise HTTPException(status_code=404, detail="User not found.")
            conn.commit()
    except psycopg.Error as exc:
        _handle_pg_error(exc)


@app.post("/api/users/{user_id}/phones", status_code=status.HTTP_201_CREATED)
def add_user_phone(
    user_id: int,
    payload: PhoneCreate,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    if current_user["role"] != "OPERATOR" and current_user["user_id"] != user_id:
        raise HTTPException(status_code=403, detail="Cannot modify another user's phone numbers.")
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "INSERT INTO USER_PHONE (User_ID, Phone_No) VALUES (%s, %s) RETURNING User_ID, Phone_No",
                    (user_id, payload.phone_no),
                )
                row = cur.fetchone()
            conn.commit()
            return row
    except psycopg.Error as exc:
        _handle_pg_error(exc)


@app.delete("/api/users/{user_id}/phones/{phone_no}", status_code=status.HTTP_204_NO_CONTENT)
def delete_user_phone(
    user_id: int,
    phone_no: str,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    if current_user["role"] != "OPERATOR" and current_user["user_id"] != user_id:
        raise HTTPException(status_code=403, detail="Cannot modify another user's phone numbers.")
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "DELETE FROM USER_PHONE WHERE User_ID = %s AND Phone_No = %s",
                (user_id, phone_no),
            )
        conn.commit()


# =============================================================================
# VEHICLES
# =============================================================================
@app.get("/api/vehicles")
def list_vehicles(current_user: Dict[str, Any] = Depends(get_current_user)):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT v.*, u.Fname || ' ' || u.Lname AS owner_name, u.Email AS owner_email
                FROM VEHICLE v
                JOIN "USER" u ON u.User_ID = v.User_ID
                ORDER BY v.Vehicle_ID
                """
            )
            return cur.fetchall()


@app.post("/api/vehicles", status_code=status.HTTP_201_CREATED)
def create_vehicle(
    payload: VehicleCreate,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO VEHICLE (License_Plate, Make_Model, Battery_Cap_kWh, Connector_Type, User_ID)
                    VALUES (%s, %s, %s, %s, %s)
                    RETURNING *
                    """,
                    (
                        payload.license_plate.strip().upper(),
                        payload.make_model.strip(),
                        payload.battery_cap_kwh,
                        payload.connector_type,
                        payload.user_id,
                    ),
                )
                row = cur.fetchone()
            conn.commit()
            return row
    except psycopg.Error as exc:
        _handle_pg_error(exc)


@app.delete("/api/vehicles/{vehicle_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_vehicle(
    vehicle_id: int,
    current_user: Dict[str, Any] = Depends(require_operator),
):
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute("DELETE FROM VEHICLE WHERE Vehicle_ID = %s RETURNING Vehicle_ID", (vehicle_id,))
                if not cur.fetchone():
                    raise HTTPException(status_code=404, detail="Vehicle not found.")
            conn.commit()
    except psycopg.Error as exc:
        _handle_pg_error(exc)


# =============================================================================
# STATIONS & CHARGERS
# =============================================================================
@app.get("/api/stations")
def list_stations(current_user: Dict[str, Any] = Depends(get_current_user)):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM station_utilization")
            return cur.fetchall()


@app.post("/api/stations", status_code=status.HTTP_201_CREATED)
def create_station(
    payload: StationCreate,
    current_user: Dict[str, Any] = Depends(require_operator),
):
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO STATION (Station_Name, Location, Forecast_Load_kW)
                    VALUES (%s, %s, %s)
                    RETURNING *
                    """,
                    (payload.station_name.strip(), payload.location.strip(), payload.forecast_load_kw),
                )
                row = cur.fetchone()
            conn.commit()
            return row
    except psycopg.Error as exc:
        _handle_pg_error(exc)


@app.get("/api/chargers")
def list_chargers(current_user: Dict[str, Any] = Depends(get_current_user)):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM charger_health_summary ORDER BY Charger_ID")
            return cur.fetchall()


@app.post("/api/chargers", status_code=status.HTTP_201_CREATED)
def create_charger(
    payload: ChargerCreate,
    current_user: Dict[str, Any] = Depends(require_operator),
):
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO CHARGER (Hardware_Model, Max_Power_kW, Status, Failure_Prob_Score, Station_ID)
                    VALUES (%s, %s, %s, %s, %s)
                    RETURNING *
                    """,
                    (
                        payload.hardware_model.strip(),
                        payload.max_power_kw,
                        payload.status,
                        payload.failure_prob_score,
                        payload.station_id,
                    ),
                )
                row = cur.fetchone()
            conn.commit()
            return row
    except psycopg.Error as exc:
        _handle_pg_error(exc)


@app.patch("/api/chargers/{charger_id}/status")
def update_charger_status(
    charger_id: int,
    payload: ChargerStatusUpdate,
    current_user: Dict[str, Any] = Depends(require_operator),
):
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                if payload.failure_prob_score is not None:
                    cur.execute(
                        """
                        UPDATE CHARGER
                        SET Status = %s, Failure_Prob_Score = %s
                        WHERE Charger_ID = %s RETURNING *
                        """,
                        (payload.status, payload.failure_prob_score, charger_id),
                    )
                else:
                    cur.execute(
                        "UPDATE CHARGER SET Status = %s WHERE Charger_ID = %s RETURNING *",
                        (payload.status, charger_id),
                    )
                row = cur.fetchone()
                if not row:
                    raise HTTPException(status_code=404, detail="Charger not found.")
            conn.commit()
            hub.broadcast_sync("charger_status_changed", {"charger_id": charger_id, "status": payload.status})
            return row
    except psycopg.Error as exc:
        _handle_pg_error(exc)


# =============================================================================
# RESERVATIONS (With DB-level GiST Exclusion + Trigger Protection + RBAC)
# =============================================================================
@app.get("/api/reservations")
def list_reservations(current_user: Dict[str, Any] = Depends(get_current_user)):
    is_op = current_user.get("role") == "OPERATOR"
    uid = int(current_user["user_id"])
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    r.*,
                    u.Fname || ' ' || u.Lname AS user_name,
                    c.Hardware_Model,
                    s.Station_Name
                FROM RESERVATION r
                JOIN "USER" u ON u.User_ID = r.User_ID
                JOIN CHARGER c ON c.Charger_ID = r.Charger_ID
                JOIN STATION s ON s.Station_ID = c.Station_ID
                WHERE (%s = TRUE OR r.User_ID = %s)
                ORDER BY r.Start_Time DESC
                """,
                (is_op, uid),
            )
            return cur.fetchall()


@app.get("/api/reservations/check")
def check_reservation_availability(
    charger_id: int = Query(..., gt=0),
    start_time: datetime = Query(...),
    end_time: datetime = Query(...),
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    if end_time <= start_time:
        raise HTTPException(
            status_code=400, detail="End Time must be strictly later than Start Time."
        )
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT Status FROM CHARGER WHERE Charger_ID = %s", (charger_id,))
            charger = cur.fetchone()
            if not charger:
                raise HTTPException(status_code=404, detail="Charger not found.")
            if charger["status"] in ("Faulty", "Maintenance"):
                return {
                    "available": False,
                    "reason": f"Charger is currently {charger['status']}.",
                }
            cur.execute(
                """
                SELECT Reservation_ID, Start_Time, End_Time
                FROM RESERVATION
                WHERE Charger_ID = %s
                  AND Status IN ('Pending', 'Confirmed', 'Active')
                  AND tstzrange(Start_Time, End_Time, '[)') && tstzrange(%s, %s, '[)')
                """,
                (charger_id, start_time, end_time),
            )
            conflicts = cur.fetchall()
            if conflicts:
                return {
                    "available": False,
                    "reason": "Selected time slot overlaps with an existing reservation.",
                    "conflicts": conflicts,
                }
            return {"available": True, "reason": "Charger is available for the requested slot."}


@app.post("/api/reservations", status_code=status.HTTP_201_CREATED)
def create_reservation(
    payload: ReservationCreate,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO RESERVATION (User_ID, Charger_ID, Start_Time, End_Time, Status)
                    VALUES (%s, %s, %s, %s, 'Confirmed')
                    RETURNING *
                    """,
                    (payload.user_id, payload.charger_id, payload.start_time, payload.end_time),
                )
                row = cur.fetchone()
            conn.commit()
            return row
    except psycopg.Error as exc:
        _handle_pg_error(exc)


@app.patch("/api/reservations/{reservation_id}/cancel")
def cancel_reservation(
    reservation_id: int,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    is_op = current_user.get("role") == "OPERATOR"
    uid = int(current_user["user_id"])
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT User_ID, Status FROM RESERVATION WHERE Reservation_ID = %s", (reservation_id,))
            existing = cur.fetchone()
            if not existing:
                raise HTTPException(status_code=404, detail="Reservation not found.")
            if not is_op and int(existing["user_id"]) != uid:
                raise HTTPException(status_code=403, detail="You can only cancel your own reservations.")
            cur.execute(
                """
                UPDATE RESERVATION SET Status = 'Cancelled'
                WHERE Reservation_ID = %s RETURNING *
                """,
                (reservation_id,),
            )
            row = cur.fetchone()
        conn.commit()
        hub.broadcast_sync("reservation_cancelled", {"reservation_id": reservation_id}, target_user_id=int(existing["user_id"]))
        return row


# =============================================================================
# CHARGING SESSIONS (Atomic Stored Procedures + Server-Side RBAC & Metering)
# =============================================================================
@app.get("/api/sessions")
def list_sessions(current_user: Dict[str, Any] = Depends(get_current_user)):
    is_op = current_user.get("role") == "OPERATOR"
    uid = int(current_user["user_id"])
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    cs.*,
                    v.License_Plate,
                    v.Make_Model,
                    v.User_ID AS owner_id,
                    c.Hardware_Model,
                    c.Max_Power_kW::FLOAT AS max_power_kw,
                    s.Station_Name,
                    COALESCE(s.Price_Per_kWh, cs.Applied_Tariff_INR, 18.0)::FLOAT AS price_per_kwh,
                    p.Payment_ID,
                    p.Amount AS paid_amount,
                    p.Payment_Status,
                    CASE
                        WHEN cs.End_Time IS NOT NULL
                        THEN ROUND(EXTRACT(EPOCH FROM (cs.End_Time - cs.Start_Time)) / 60.0, 1)
                        ELSE ROUND(EXTRACT(EPOCH FROM (NOW() - cs.Start_Time)) / 60.0, 1)
                    END AS duration_minutes
                FROM CHARGING_SESSION cs
                JOIN VEHICLE v ON v.Vehicle_ID = cs.Vehicle_ID
                JOIN CHARGER c ON c.Charger_ID = cs.Charger_ID
                JOIN STATION s ON s.Station_ID = c.Station_ID
                LEFT JOIN PAYMENT p ON p.Session_ID = cs.Session_ID
                WHERE (%s = TRUE OR v.User_ID = %s)
                ORDER BY cs.Start_Time DESC
                """,
                (is_op, uid),
            )
            return cur.fetchall()


@app.post("/api/sessions/start", status_code=status.HTTP_201_CREATED)
def start_session(
    payload: SessionStart,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    start_ts = payload.start_time or datetime.now(timezone.utc)
    is_op = current_user.get("role") == "OPERATOR"
    uid = int(current_user["user_id"])
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT User_ID FROM VEHICLE WHERE Vehicle_ID = %s", (payload.vehicle_id,))
                veh = cur.fetchone()
                if not veh:
                    raise HTTPException(status_code=404, detail="Vehicle not found.")
                if not is_op and int(veh["user_id"]) != uid:
                    raise HTTPException(status_code=403, detail="You can only start charging for your own vehicle.")

                cur.execute(
                    "SELECT sp_start_charging_session(%s, %s, %s, %s, %s) AS session_id",
                    (
                        payload.vehicle_id,
                        payload.charger_id,
                        start_ts,
                        payload.is_simulated,
                        payload.reservation_id,
                    ),
                )
                session_id = cur.fetchone()["session_id"]
                cur.execute("SELECT * FROM CHARGING_SESSION WHERE Session_ID = %s", (session_id,))
                row = cur.fetchone()
            conn.commit()
            hub.broadcast_sync(
                "session_started",
                {"session_id": session_id, "charger_id": payload.charger_id, "is_simulated": payload.is_simulated},
                target_user_id=int(veh["user_id"]),
            )
            hub.broadcast_sync("charger_status_changed", {"charger_id": payload.charger_id, "status": "Occupied"})
            return row
    except psycopg.Error as exc:
        _handle_pg_error(exc)


@app.post("/api/sessions/{session_id}/close")
def close_session(
    session_id: int,
    payload: SessionClose,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    is_op = current_user.get("role") == "OPERATOR"
    uid = int(current_user["user_id"])
    end_ts = payload.end_time or datetime.now(timezone.utc)
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT cs.Charger_ID, cs.Units_Consumed_kWh::FLOAT AS metered_kwh,
                           cs.Applied_Tariff_INR::FLOAT AS tariff, v.User_ID AS owner_id
                    FROM CHARGING_SESSION cs
                    JOIN VEHICLE v ON v.Vehicle_ID = cs.Vehicle_ID
                    WHERE cs.Session_ID = %s
                    """,
                    (session_id,),
                )
                sess = cur.fetchone()
                if not sess:
                    raise HTTPException(status_code=404, detail="Charging session not found.")
                if not is_op and int(sess["owner_id"]) != uid:
                    raise HTTPException(status_code=403, detail="You can only stop your own charging session.")

                # Drivers NEVER override the authoritative station tariff rate
                effective_rate = payload.rate_per_kwh if (is_op and payload.rate_per_kwh is not None) else sess["tariff"]
                # Server-metered energy is authoritative unless explicitly supplied (backward compat for tests/operators)
                effective_kwh = payload.units_consumed_kwh if payload.units_consumed_kwh is not None else sess["metered_kwh"]

                cur.execute(
                    "SELECT * FROM sp_close_session_and_bill(%s::INTEGER, %s::TIMESTAMPTZ, %s::NUMERIC, %s::NUMERIC, %s::VARCHAR, %s::VARCHAR)",
                    (
                        session_id,
                        end_ts,
                        effective_kwh,
                        effective_rate,
                        payload.payment_method,
                        payload.payment_status,
                    ),
                )
                result = cur.fetchone()
            conn.commit()
            hub.broadcast_sync(
                "session_closed",
                {
                    "session_id": session_id,
                    "charger_id": sess["charger_id"],
                    "billed_amount": float(result["billed_amount"]),
                    "units_kwh": float(result["units_kwh"]),
                },
                target_user_id=int(sess["owner_id"]),
            )
            hub.broadcast_sync("charger_status_changed", {"charger_id": sess["charger_id"], "status": "Available"})
            return result
    except psycopg.Error as exc:
        _handle_pg_error(exc)


# =============================================================================
# PAYMENTS (Server-Side RBAC Scoped)
# =============================================================================
@app.get("/api/payments")
def list_payments(current_user: Dict[str, Any] = Depends(get_current_user)):
    is_op = current_user.get("role") == "OPERATOR"
    uid = int(current_user["user_id"])
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    p.*,
                    cs.Units_Consumed_kWh,
                    v.License_Plate,
                    s.Station_Name
                FROM PAYMENT p
                JOIN CHARGING_SESSION cs ON cs.Session_ID = p.Session_ID
                JOIN VEHICLE v ON v.Vehicle_ID = cs.Vehicle_ID
                JOIN CHARGER c ON c.Charger_ID = cs.Charger_ID
                JOIN STATION s ON s.Station_ID = c.Station_ID
                WHERE (%s = TRUE OR v.User_ID = %s)
                ORDER BY p.Tx_Timestamp DESC
                """,
                (is_op, uid),
            )
            return cur.fetchall()


@app.post("/api/payments", status_code=status.HTTP_201_CREATED)
def create_payment(
    payload: PaymentCreate,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO PAYMENT (Amount, Payment_Method, Payment_Status, Session_ID)
                    VALUES (%s, %s, %s, %s)
                    RETURNING *
                    """,
                    (payload.amount, payload.payment_method, payload.payment_status, payload.session_id),
                )
                row = cur.fetchone()
            conn.commit()
            return row
    except psycopg.Error as exc:
        _handle_pg_error(exc)


# =============================================================================
# HYBRID JSONB TELEMETRY (Demonstrating ->, ->>, @>, GIN index & Relational Join)
# =============================================================================
@app.get("/api/telemetry")
def list_telemetry(
    charger_id: Optional[int] = Query(default=None),
    fault_code: Optional[str] = Query(default=None),
    min_temp: Optional[float] = Query(default=None),
    anomalies_only: bool = Query(default=False),
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    conditions = ["1=1"]
    params: List[Any] = []
    if charger_id is not None:
        conditions.append("t.Charger_ID = %s")
        params.append(charger_id)
    if anomalies_only:
        conditions.append("t.Is_Anomaly_Flag = TRUE")
    if min_temp is not None:
        conditions.append("(t.Sensor_Payload_JSONB ->> 'temp_c')::NUMERIC >= %s")
        params.append(min_temp)
    if fault_code:
        # Uses GIN-indexed JSONB containment operator @>
        conditions.append("t.Sensor_Payload_JSONB @> %s::jsonb")
        params.append(json.dumps({"fault_codes": [fault_code]}))

    where_sql = " AND ".join(conditions)
    query = f"""
        SELECT
            t.Charger_ID,
            t.Recorded_At,
            t.Session_ID,
            t.Sensor_Payload_JSONB,
            t.Is_Anomaly_Flag,
            (t.Sensor_Payload_JSONB ->> 'voltage')::NUMERIC AS voltage,
            (t.Sensor_Payload_JSONB ->> 'current')::NUMERIC AS current_amp,
            (t.Sensor_Payload_JSONB ->> 'temp_c')::NUMERIC AS temp_c,
            t.Sensor_Payload_JSONB -> 'fault_codes' AS fault_codes,
            c.Hardware_Model,
            s.Station_Name,
            cs.Units_Consumed_kWh AS session_units_kwh
        FROM CHARGER_TELEMETRY t
        JOIN CHARGER c ON c.Charger_ID = t.Charger_ID
        JOIN STATION s ON s.Station_ID = c.Station_ID
        LEFT JOIN CHARGING_SESSION cs ON cs.Session_ID = t.Session_ID
        WHERE {where_sql}
        ORDER BY t.Recorded_At DESC
        LIMIT 100
    """
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(query, params)
            return cur.fetchall()


@app.post("/api/telemetry", status_code=status.HTTP_201_CREATED)
def ingest_telemetry(
    payload: TelemetryCreate,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    try:
        with get_conn() as conn:
            res = ingest_telemetry_reading(
                conn,
                charger_id=payload.charger_id,
                session_id=payload.session_id,
                recorded_at=payload.recorded_at,
                sensor_payload_jsonb=payload.sensor_payload_jsonb,
                is_anomaly_flag=payload.is_anomaly_flag,
                is_simulated=bool(payload.sensor_payload_jsonb.get("source") == "simulated_meter"),
            )
            conn.commit()
            row = res["telemetry"]
            hub.broadcast_sync(
                "telemetry_tick",
                {
                    "charger_id": payload.charger_id,
                    "session_id": res["session_id"],
                    "power_kw": res["power_kw"],
                    "cumulative_kwh": res["cumulative_kwh"],
                    "is_anomaly_flag": row["is_anomaly_flag"],
                },
                target_user_id=res["owner_id"],
            )
            if row["is_anomaly_flag"]:
                hub.broadcast_sync(
                    "telemetry_alert",
                    {"charger_id": payload.charger_id, "recorded_at": str(row["recorded_at"])},
                    operator_only=True,
                )
            return row
    except ValueError as ve:
        raise HTTPException(status_code=404, detail=str(ve))
    except psycopg.Error as exc:
        _handle_pg_error(exc)


# =============================================================================
# AI MODULES (Demand Forecasting & Predictive Maintenance)
# =============================================================================
@app.post("/api/ai/forecast")
def trigger_demand_forecast(
    persist: bool = Query(default=True),
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    with get_conn(dict_cursor=False) as conn:
        return run_demand_forecast(conn, persist=persist)


@app.post("/api/ai/predictive-maintenance")
def trigger_predictive_maintenance(
    persist: bool = Query(default=True),
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    with get_conn(dict_cursor=False) as conn:
        return run_predictive_maintenance(conn, persist=persist)


# =============================================================================
# REPORTS (SQL Views)
# =============================================================================
@app.get("/api/reports/views")
def get_report_views(current_user: Dict[str, Any] = Depends(get_current_user)):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM station_utilization")
            station_util = cur.fetchall()
            cur.execute("SELECT * FROM daily_revenue")
            daily_rev = cur.fetchall()
            cur.execute("SELECT * FROM charger_health_summary")
            charger_health = cur.fetchall()
    return {
        "station_utilization": station_util,
        "daily_revenue": daily_rev,
        "charger_health_summary": charger_health,
    }


# =============================================================================
# PHASE 2–4: NETWORK MAP, LIVE ENERGY FLOW, RECOMMENDATIONS, ASSISTANT & ADMIN
# =============================================================================
@app.get("/api/stations/map")
def get_stations_map(current_user: Dict[str, Any] = Depends(get_current_user)):
    """Returns geographic station nodes with live chargers, connectors, tariffs, and predicted demand."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    su.*,
                    COALESCE(s.Latitude, 12.9716)::FLOAT AS latitude,
                    COALESCE(s.Longitude, 77.5946)::FLOAT AS longitude,
                    COALESCE(s.Price_Per_kWh, 18.0)::FLOAT AS price_per_kwh
                FROM station_utilization su
                JOIN STATION s ON s.Station_ID = su.Station_ID
                ORDER BY su.Station_ID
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
                    c.Failure_Prob_Score::FLOAT AS failure_prob_score
                FROM CHARGER c
                ORDER BY c.Charger_ID
                """
            )
            chargers = cur.fetchall()

    by_station: Dict[int, List[Dict[str, Any]]] = {}
    for ch in chargers:
        by_station.setdefault(ch["station_id"], []).append(ch)

    for st in stations:
        st_chs = by_station.get(st["station_id"], [])
        st["chargers"] = st_chs
        st["connector_types"] = sorted({c["connector_type"] for c in st_chs})
        st["max_power_kw"] = max((c["max_power_kw"] for c in st_chs), default=0.0)
        total = max(1, int(st["total_chargers"] or 0))
        st["utilization_pct"] = round(((total - int(st["available_chargers"] or 0)) / total) * 100.0, 1)
    return stations


@app.get("/api/sessions/live-flow")
def get_live_energy_flow(current_user: Dict[str, Any] = Depends(get_current_user)):
    """Returns active charging sessions enriched with latest real JSONB telemetry for Station -> Charger -> Vehicle flow."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    cs.Session_ID,
                    cs.Start_Time,
                    cs.Units_Consumed_kWh::FLOAT AS units_consumed_kwh,
                    cs.Last_Power_kW::FLOAT AS last_power_kw,
                    cs.Is_Simulated AS is_simulated,
                    cs.Applied_Tariff_INR::FLOAT AS applied_tariff_inr,
                    cs.Vehicle_ID,
                    cs.Charger_ID,
                    v.License_Plate,
                    v.Make_Model,
                    v.Battery_Cap_kWh::FLOAT AS battery_cap_kwh,
                    v.Connector_Type,
                    v.User_ID AS owner_id,
                    c.Hardware_Model,
                    c.Max_Power_kW::FLOAT AS max_power_kw,
                    c.Status AS charger_status,
                    c.Failure_Prob_Score::FLOAT AS failure_prob_score,
                    s.Station_ID,
                    s.Station_Name,
                    COALESCE(cs.Applied_Tariff_INR, s.Price_Per_kWh, 18.0)::FLOAT AS price_per_kwh,
                    t.Recorded_At AS last_telemetry_at,
                    t.Power_kW::FLOAT AS telemetry_power_kw,
                    (t.Sensor_Payload_JSONB ->> 'voltage')::FLOAT AS voltage,
                    (t.Sensor_Payload_JSONB ->> 'current')::FLOAT AS current_amp,
                    (t.Sensor_Payload_JSONB ->> 'temp_c')::FLOAT AS temp_c,
                    t.Is_Anomaly_Flag AS telemetry_anomaly,
                    t.Is_Simulated AS telemetry_simulated,
                    t.Sensor_Payload_JSONB -> 'fault_codes' AS fault_codes
                FROM CHARGING_SESSION cs
                JOIN VEHICLE v ON v.Vehicle_ID = cs.Vehicle_ID
                JOIN CHARGER c ON c.Charger_ID = cs.Charger_ID
                JOIN STATION s ON s.Station_ID = c.Station_ID
                LEFT JOIN LATERAL (
                    SELECT Recorded_At, Power_kW, Sensor_Payload_JSONB, Is_Anomaly_Flag, Is_Simulated
                    FROM CHARGER_TELEMETRY ct
                    WHERE ct.Session_ID = cs.Session_ID
                    ORDER BY ct.Recorded_At DESC
                    LIMIT 1
                ) t ON TRUE
                WHERE cs.End_Time IS NULL
                ORDER BY cs.Start_Time DESC
                """
            )
            rows = cur.fetchall()

    is_op = current_user.get("role") == "OPERATOR"
    uid = int(current_user["user_id"])
    if not is_op:
        rows = [r for r in rows if int(r["owner_id"]) == uid]

    now = datetime.now(timezone.utc)
    for r in rows:
        elapsed_min = max(0.1, (now - r["start_time"]).total_seconds() / 60.0)
        metered_kwh = round(float(r["units_consumed_kwh"] or 0.0), 3)
        live_kw = round(float(r["telemetry_power_kw"] or r["last_power_kw"] or 0.0), 2)
        r["elapsed_minutes"] = round(elapsed_min, 1)
        r["live_power_kw"] = live_kw
        r["power_source"] = "simulated_meter" if r["is_simulated"] else ("hardware_telemetry" if r["last_telemetry_at"] else "awaiting_telemetry")
        r["estimated_energy_kwh"] = metered_kwh
        r["estimated_cost_inr"] = round(metered_kwh * float(r["price_per_kwh"]), 2)
        r["progress_pct"] = round(min(100.0, (metered_kwh / max(1.0, float(r["battery_cap_kwh"]))) * 100.0), 1)
    return {"active_count": len(rows), "sessions": rows}


@app.get("/api/recommendations")
def get_station_recommendations(
    connector_type: Optional[str] = Query(default=None),
    user_lat: float = Query(default=12.9352),
    user_lng: float = Query(default=77.6245),
    max_price: Optional[float] = Query(default=None, gt=0),
    min_power_kw: Optional[float] = Query(default=None, gt=0),
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    with get_conn() as conn:
        return recommend_stations(
            conn,
            connector_type=connector_type,
            user_lat=user_lat,
            user_lng=user_lng,
            max_price=max_price,
            min_power_kw=min_power_kw,
        )


@app.get("/api/assistant/status")
def assistant_status(current_user: Dict[str, Any] = Depends(get_current_user)):
    return get_llm_status()


@app.post("/api/assistant/query")
def query_charging_assistant(
    payload: AssistantQueryRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    try:
        with get_conn() as conn:
            return query_llm_assistant(conn, payload.question, current_user, history=payload.history)
    except LLMUnavailableError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"LLM provider error: {exc}")


@app.get("/api/analytics/extended")
def get_extended_analytics(
    station_id: Optional[int] = Query(default=None, gt=0),
    current_user: Dict[str, Any] = Depends(require_operator),
):
    """Returns extended PostgreSQL reporting views: energy_by_user, reservation_statistics, telemetry_anomaly_summary."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM energy_by_user")
            energy_users = cur.fetchall()
            cur.execute(
                "SELECT * FROM reservation_statistics WHERE (%s::INTEGER IS NULL OR Station_ID = %s::INTEGER)",
                (station_id, station_id),
            )
            res_stats = cur.fetchall()
            cur.execute("SELECT * FROM telemetry_anomaly_summary")
            anom_summary = cur.fetchall()
    return {
        "energy_by_user": energy_users,
        "reservation_statistics": res_stats,
        "telemetry_anomaly_summary": anom_summary,
    }


@app.get("/api/ai/history")
def get_ai_history(current_user: Dict[str, Any] = Depends(require_operator)):
    """Returns persisted AI model runs (with MAE/RMSE), recent demand predictions, and maintenance assessments."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT Run_ID, Task_Type, Model_Name, Model_Version, Training_Rows,
                       MAE::FLOAT AS mae, RMSE::FLOAT AS rmse, R2_Score::FLOAT AS r2_score,
                       Anomaly_Rate::FLOAT AS anomaly_rate, Notes, Executed_At
                FROM AI_MODEL_RUN
                ORDER BY Executed_At DESC
                LIMIT 20
                """
            )
            runs = cur.fetchall()

            cur.execute(
                """
                SELECT a.Assessment_ID, a.Run_ID, a.Charger_ID, c.Hardware_Model, s.Station_Name,
                       a.Health_Score::FLOAT AS health_score,
                       a.Anomaly_Risk_Index::FLOAT AS anomaly_risk_index,
                       a.Health_Status, a.Anomalies_Detected, a.Telemetry_Points,
                       a.Explanation, a.Recommended_Action, a.Assessed_At
                FROM AI_MAINTENANCE_ASSESSMENT a
                JOIN CHARGER c ON c.Charger_ID = a.Charger_ID
                JOIN STATION s ON s.Station_ID = c.Station_ID
                WHERE a.Run_ID = (
                    SELECT Run_ID FROM AI_MODEL_RUN
                    WHERE Task_Type = 'PREDICTIVE_MAINTENANCE'
                    ORDER BY Executed_At DESC LIMIT 1
                )
                ORDER BY a.Anomaly_Risk_Index DESC
                """
            )
            latest_assessments = cur.fetchall()

    return {"runs": runs, "latest_assessments": latest_assessments}


@app.get("/api/admin/analytics")
def get_admin_analytics(current_user: Dict[str, Any] = Depends(require_operator)):
    """Comprehensive Operator/Admin Command Center analytics derived directly from PostgreSQL."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    (SELECT COUNT(*) FROM STATION) AS total_stations,
                    (SELECT COUNT(*) FROM CHARGER) AS total_chargers,
                    (SELECT COUNT(*) FROM CHARGER WHERE Status = 'Available') AS available_chargers,
                    (SELECT COUNT(*) FROM CHARGING_SESSION WHERE End_Time IS NULL) AS active_sessions,
                    (SELECT COUNT(*) FROM CHARGING_SESSION WHERE End_Time IS NOT NULL) AS completed_sessions,
                    (SELECT COALESCE(SUM(Units_Consumed_kWh), 0)::FLOAT FROM CHARGING_SESSION) AS total_energy_kwh,
                    (SELECT COALESCE(SUM(Amount), 0)::FLOAT FROM PAYMENT WHERE Payment_Status = 'Completed') AS total_revenue,
                    (SELECT COALESCE(AVG(Amount), 0)::FLOAT FROM PAYMENT WHERE Payment_Status = 'Completed') AS avg_revenue_per_session,
                    (SELECT COUNT(*) FROM CHARGER_TELEMETRY WHERE Is_Anomaly_Flag = TRUE) AS total_anomalies
                """
            )
            overview = cur.fetchone()
            tot_ch = max(1, int(overview["total_chargers"] or 0))
            overview["network_utilization_pct"] = round(
                ((tot_ch - int(overview["available_chargers"] or 0)) / tot_ch) * 100.0, 1
            )

            cur.execute(
                """
                SELECT
                    TO_CHAR(DATE_TRUNC('month', Tx_Timestamp), 'YYYY-MM') AS month_label,
                    COUNT(*) AS transaction_count,
                    COALESCE(SUM(Amount), 0)::FLOAT AS total_revenue
                FROM PAYMENT
                WHERE Payment_Status = 'Completed'
                GROUP BY DATE_TRUNC('month', Tx_Timestamp)
                ORDER BY DATE_TRUNC('month', Tx_Timestamp) ASC
                """
            )
            monthly_revenue = cur.fetchall()

            cur.execute(
                """
                SELECT
                    s.Station_ID,
                    s.Station_Name,
                    COUNT(p.Payment_ID) AS session_count,
                    COALESCE(SUM(p.Amount), 0)::FLOAT AS total_revenue,
                    COALESCE(SUM(cs.Units_Consumed_kWh), 0)::FLOAT AS total_energy_kwh
                FROM STATION s
                LEFT JOIN CHARGER c ON c.Station_ID = s.Station_ID
                LEFT JOIN CHARGING_SESSION cs ON cs.Charger_ID = c.Charger_ID
                LEFT JOIN PAYMENT p ON p.Session_ID = cs.Session_ID AND p.Payment_Status = 'Completed'
                GROUP BY s.Station_ID, s.Station_Name
                ORDER BY total_revenue DESC
                """
            )
            revenue_by_station = cur.fetchall()

            cur.execute(
                """
                SELECT
                    DATE(Start_Time) AS day,
                    COUNT(*) AS session_count,
                    COALESCE(SUM(Units_Consumed_kWh), 0)::FLOAT AS energy_kwh
                FROM CHARGING_SESSION
                GROUP BY DATE(Start_Time)
                ORDER BY day ASC
                """
            )
            session_trends = cur.fetchall()

            cur.execute(
                """
                SELECT Status, COUNT(*) AS count
                FROM RESERVATION
                GROUP BY Status
                ORDER BY count DESC
                """
            )
            reservation_breakdown = cur.fetchall()

            cur.execute(
                """
                SELECT
                    CASE
                        WHEN Failure_Prob_Score >= 0.65 THEN 'Critical'
                        WHEN Failure_Prob_Score >= 0.35 THEN 'Warning'
                        ELSE 'Healthy'
                    END AS band,
                    COUNT(*) AS count
                FROM CHARGER
                GROUP BY band
                """
            )
            health_distribution = cur.fetchall()

    return {
        "overview": overview,
        "monthly_revenue": monthly_revenue,
        "revenue_by_station": revenue_by_station,
        "session_trends": session_trends,
        "reservation_breakdown": reservation_breakdown,
        "health_distribution": health_distribution,
    }


@app.websocket("/ws/live")
async def websocket_live_updates(ws: WebSocket, token: Optional[str] = Query(default=None)):
    client = await hub.authenticate_and_connect(ws, token)
    if client is None:
        return
    try:
        await ws.send_json(
            {
                "event": "connected",
                "timestamp": datetime.now(timezone.utc).isoformat(),
                "payload": {"role": client.role},
            }
        )
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        hub.disconnect(client)
    except Exception:
        hub.disconnect(client)
