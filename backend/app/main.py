from contextlib import asynccontextmanager
from datetime import datetime, timezone
import json
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

import psycopg
from fastapi import Depends, FastAPI, HTTPException, Query, status
from fastapi.middleware.cors import CORSMiddleware

# Add ChargeSync root so we can import ai.demand_forecasting and ai.predictive_maintenance
ROOT_DIR = Path(__file__).resolve().parents[2]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from ai.demand_forecasting.forecaster import run_demand_forecast
from ai.predictive_maintenance.anomaly_detector import run_predictive_maintenance
from app.config import CORS_ORIGINS
from app.db import get_conn
from app.schemas import (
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
    yield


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
            return row
    except psycopg.Error as exc:
        _handle_pg_error(exc)


# =============================================================================
# RESERVATIONS (With DB-level GiST Exclusion + Trigger Protection)
# =============================================================================
@app.get("/api/reservations")
def list_reservations(current_user: Dict[str, Any] = Depends(get_current_user)):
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
                ORDER BY r.Start_Time DESC
                """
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
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE RESERVATION SET Status = 'Cancelled'
                WHERE Reservation_ID = %s RETURNING *
                """,
                (reservation_id,),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Reservation not found.")
        conn.commit()
        return row


# =============================================================================
# CHARGING SESSIONS (Atomic Stored Procedures)
# =============================================================================
@app.get("/api/sessions")
def list_sessions(current_user: Dict[str, Any] = Depends(get_current_user)):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    cs.*,
                    v.License_Plate,
                    v.Make_Model,
                    c.Hardware_Model,
                    s.Station_Name,
                    p.Payment_ID,
                    p.Amount AS paid_amount,
                    p.Payment_Status,
                    CASE
                        WHEN cs.End_Time IS NOT NULL
                        THEN ROUND(EXTRACT(EPOCH FROM (cs.End_Time - cs.Start_Time)) / 60.0, 1)
                        ELSE NULL
                    END AS duration_minutes
                FROM CHARGING_SESSION cs
                JOIN VEHICLE v ON v.Vehicle_ID = cs.Vehicle_ID
                JOIN CHARGER c ON c.Charger_ID = cs.Charger_ID
                JOIN STATION s ON s.Station_ID = c.Station_ID
                LEFT JOIN PAYMENT p ON p.Session_ID = cs.Session_ID
                ORDER BY cs.Start_Time DESC
                """
            )
            return cur.fetchall()


@app.post("/api/sessions/start", status_code=status.HTTP_201_CREATED)
def start_session(
    payload: SessionStart,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    start_ts = payload.start_time or datetime.now(timezone.utc)
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT sp_start_charging_session(%s, %s, %s) AS session_id",
                    (payload.vehicle_id, payload.charger_id, start_ts),
                )
                session_id = cur.fetchone()["session_id"]
                cur.execute(
                    "SELECT * FROM CHARGING_SESSION WHERE Session_ID = %s",
                    (session_id,),
                )
                row = cur.fetchone()
            conn.commit()
            return row
    except psycopg.Error as exc:
        _handle_pg_error(exc)


@app.post("/api/sessions/{session_id}/close")
def close_session(
    session_id: int,
    payload: SessionClose,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT * FROM sp_close_session_and_bill(%s::INTEGER, %s::TIMESTAMPTZ, %s::NUMERIC, %s::NUMERIC, %s::VARCHAR, %s::VARCHAR)",
                    (
                        session_id,
                        payload.end_time,
                        payload.units_consumed_kwh,
                        payload.rate_per_kwh,
                        payload.payment_method,
                        payload.payment_status,
                    ),
                )
                result = cur.fetchone()
            conn.commit()
            return result
    except psycopg.Error as exc:
        _handle_pg_error(exc)


# =============================================================================
# PAYMENTS
# =============================================================================
@app.get("/api/payments")
def list_payments(current_user: Dict[str, Any] = Depends(get_current_user)):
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
                ORDER BY p.Tx_Timestamp DESC
                """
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
    rec_at = payload.recorded_at or datetime.now(timezone.utc)
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO CHARGER_TELEMETRY
                        (Charger_ID, Recorded_At, Session_ID, Sensor_Payload_JSONB, Is_Anomaly_Flag)
                    VALUES (%s, %s, %s, %s::jsonb, %s)
                    RETURNING *
                    """,
                    (
                        payload.charger_id,
                        rec_at,
                        payload.session_id,
                        json.dumps(payload.sensor_payload_jsonb),
                        payload.is_anomaly_flag,
                    ),
                )
                row = cur.fetchone()
            conn.commit()
            return row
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
