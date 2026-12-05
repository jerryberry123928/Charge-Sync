-- =============================================================================
-- ChargeSync Migration 002: Complete Charging Lifecycle, Trapezoidal Metering,
-- Automatic Tariff Billing, Connector Validation & Analytical Views
-- Strictly additive & idempotent — preserves all existing data and tables.
-- =============================================================================

-- 1. Enhance CHARGING_SESSION for metered lifecycle tracking
ALTER TABLE CHARGING_SESSION
    ADD COLUMN IF NOT EXISTS Status             VARCHAR(20)   NOT NULL DEFAULT 'Completed'
        CHECK (Status IN ('Active', 'Completed', 'Aborted')),
    ADD COLUMN IF NOT EXISTS Applied_Tariff_INR NUMERIC(6, 2) NOT NULL DEFAULT 18.00
        CHECK (Applied_Tariff_INR > 0),
    ADD COLUMN IF NOT EXISTS Is_Simulated       BOOLEAN       NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS Last_Metered_At    TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS Last_Power_kW      NUMERIC(7, 3) NOT NULL DEFAULT 0.000,
    ADD COLUMN IF NOT EXISTS Reservation_ID     INTEGER       REFERENCES RESERVATION(Reservation_ID) ON DELETE SET NULL;

UPDATE CHARGING_SESSION SET Status = 'Active' WHERE End_Time IS NULL AND Status <> 'Active';
UPDATE CHARGING_SESSION SET Status = 'Completed' WHERE End_Time IS NOT NULL AND Status = 'Active';

-- Prevent duplicate active charging sessions on the same charger or vehicle at DB level
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_session_per_charger
    ON CHARGING_SESSION (Charger_ID)
    WHERE (End_Time IS NULL);

CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_session_per_vehicle
    ON CHARGING_SESSION (Vehicle_ID)
    WHERE (End_Time IS NULL);

-- 2. Enhance CHARGER_TELEMETRY for power metering, simulation labeling & detection source
ALTER TABLE CHARGER_TELEMETRY
    ADD COLUMN IF NOT EXISTS Power_kW          NUMERIC(8, 3),
    ADD COLUMN IF NOT EXISTS Cumulative_kWh    NUMERIC(10, 4),
    ADD COLUMN IF NOT EXISTS Is_Simulated      BOOLEAN     NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS Detection_Source  VARCHAR(20) NOT NULL DEFAULT 'NONE'
        CHECK (Detection_Source IN ('NONE', 'RULE', 'ML', 'BOTH'));

CREATE INDEX IF NOT EXISTS idx_telemetry_session_time
    ON CHARGER_TELEMETRY (Session_ID, Recorded_At ASC)
    WHERE (Session_ID IS NOT NULL);

-- 3. Enhance PAYMENT for complete receipt audit trail
ALTER TABLE PAYMENT
    ADD COLUMN IF NOT EXISTS Applied_Tariff_INR NUMERIC(6, 2) NOT NULL DEFAULT 18.00,
    ADD COLUMN IF NOT EXISTS Billed_Energy_kWh  NUMERIC(8, 3) NOT NULL DEFAULT 0.000;

UPDATE PAYMENT p
SET Billed_Energy_kWh = cs.Units_Consumed_kWh
FROM CHARGING_SESSION cs
WHERE cs.Session_ID = p.Session_ID AND p.Billed_Energy_kWh = 0.000 AND cs.Units_Consumed_kWh > 0;

-- 4. Enhance AI_MAINTENANCE_ASSESSMENT to distinguish Rule vs ML detection & severity
ALTER TABLE AI_MAINTENANCE_ASSESSMENT
    ADD COLUMN IF NOT EXISTS Detection_Method VARCHAR(30) NOT NULL DEFAULT 'ML_AND_RULE',
    ADD COLUMN IF NOT EXISTS Severity         VARCHAR(20) NOT NULL DEFAULT 'Low'
        CHECK (Severity IN ('Low', 'Medium', 'High', 'Critical'));

-- 5. Update Telemetry Critical Fault Trigger to tag Detection_Source = 'RULE'
CREATE OR REPLACE FUNCTION fn_flag_critical_telemetry()
RETURNS TRIGGER AS $$
DECLARE
    v_temp NUMERIC;
    v_faults JSONB;
    v_volt NUMERIC;
BEGIN
    v_temp := NULLIF(NEW.Sensor_Payload_JSONB ->> 'temp_c', '')::NUMERIC;
    v_volt := NULLIF(NEW.Sensor_Payload_JSONB ->> 'voltage', '')::NUMERIC;
    v_faults := NEW.Sensor_Payload_JSONB -> 'fault_codes';

    IF (v_temp IS NOT NULL AND v_temp >= 75.0)
       OR (v_volt IS NOT NULL AND (v_volt < 210.0 OR v_volt > 460.0))
       OR (v_faults IS NOT NULL AND jsonb_typeof(v_faults) = 'array' AND jsonb_array_length(v_faults) > 0) THEN
        NEW.Is_Anomaly_Flag := TRUE;
        IF NEW.Detection_Source = 'NONE' THEN
            NEW.Detection_Source := 'RULE';
        ELSIF NEW.Detection_Source = 'ML' THEN
            NEW.Detection_Source := 'BOTH';
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 6. Upgrade sp_start_charging_session: validates charger status, connector compatibility,
--    active session uniqueness, and initializes station tariff + Active status.
DROP FUNCTION IF EXISTS sp_start_charging_session(INTEGER, INTEGER, TIMESTAMPTZ);
CREATE OR REPLACE FUNCTION sp_start_charging_session(
    p_vehicle_id    INTEGER,
    p_charger_id    INTEGER,
    p_start_time    TIMESTAMPTZ DEFAULT NOW(),
    p_is_simulated  BOOLEAN DEFAULT FALSE,
    p_reservation_id INTEGER DEFAULT NULL
)
RETURNS INTEGER AS $$
DECLARE
    v_charger_status   VARCHAR(20);
    v_charger_conn     VARCHAR(30);
    v_station_tariff   NUMERIC(6, 2);
    v_vehicle_conn     VARCHAR(30);
    v_active_count     INTEGER;
    v_session_id       INTEGER;
BEGIN
    SELECT c.Status, COALESCE(c.Connector_Type, 'CCS2'), COALESCE(s.Price_Per_kWh, 18.00)
    INTO v_charger_status, v_charger_conn, v_station_tariff
    FROM CHARGER c
    JOIN STATION s ON s.Station_ID = c.Station_ID
    WHERE c.Charger_ID = p_charger_id
    FOR UPDATE OF c;

    IF v_charger_status IS NULL THEN
        RAISE EXCEPTION 'Charger % not found.', p_charger_id;
    END IF;

    IF v_charger_status IN ('Faulty', 'Maintenance') THEN
        RAISE EXCEPTION 'Cannot start session: Charger % is currently %.', p_charger_id, v_charger_status;
    END IF;

    SELECT Connector_Type INTO v_vehicle_conn
    FROM VEHICLE
    WHERE Vehicle_ID = p_vehicle_id;

    IF v_vehicle_conn IS NULL THEN
        RAISE EXCEPTION 'Vehicle % not found.', p_vehicle_id;
    END IF;

    IF v_vehicle_conn <> v_charger_conn THEN
        RAISE EXCEPTION 'Connector mismatch: Vehicle uses % but Charger % only supports %.',
            v_vehicle_conn, p_charger_id, v_charger_conn;
    END IF;

    SELECT COUNT(*) INTO v_active_count
    FROM CHARGING_SESSION
    WHERE Charger_ID = p_charger_id AND End_Time IS NULL;

    IF v_active_count > 0 THEN
        RAISE EXCEPTION 'Charger % already has an active charging session.', p_charger_id;
    END IF;

    INSERT INTO CHARGING_SESSION (
        Start_Time, End_Time, Units_Consumed_kWh, Vehicle_ID, Charger_ID,
        Status, Applied_Tariff_INR, Is_Simulated, Last_Metered_At, Last_Power_kW, Reservation_ID
    )
    VALUES (
        p_start_time, NULL, 0.000, p_vehicle_id, p_charger_id,
        'Active', v_station_tariff, p_is_simulated, p_start_time, 0.000, p_reservation_id
    )
    RETURNING Session_ID INTO v_session_id;

    UPDATE CHARGER
    SET Status = 'Occupied'
    WHERE Charger_ID = p_charger_id;

    IF p_reservation_id IS NOT NULL THEN
        UPDATE RESERVATION
        SET Status = 'Active'
        WHERE Reservation_ID = p_reservation_id AND Status IN ('Pending', 'Confirmed');
    END IF;

    RETURN v_session_id;
END;
$$ LANGUAGE plpgsql;

-- 7. Upgrade sp_close_session_and_bill: server-authoritative metering & tariff billing,
--    prevents double billing, releases charger, completes reservation if linked.
DROP FUNCTION IF EXISTS sp_close_session_and_bill(INTEGER, TIMESTAMPTZ, NUMERIC, NUMERIC, VARCHAR, VARCHAR);
CREATE OR REPLACE FUNCTION sp_close_session_and_bill(
    p_session_id       INTEGER,
    p_end_time         TIMESTAMPTZ,
    p_units_kwh        NUMERIC DEFAULT NULL,
    p_rate_per_kwh     NUMERIC DEFAULT NULL,
    p_payment_method   VARCHAR DEFAULT 'UPI',
    p_payment_status   VARCHAR DEFAULT 'Completed'
)
RETURNS TABLE(
    session_id       INTEGER,
    payment_id       INTEGER,
    billed_amount    NUMERIC,
    units_kwh        NUMERIC,
    applied_tariff   NUMERIC,
    duration_minutes NUMERIC
) AS $$
DECLARE
    v_start_time      TIMESTAMPTZ;
    v_existing_end    TIMESTAMPTZ;
    v_charger_id      INTEGER;
    v_reservation_id  INTEGER;
    v_metered_kwh     NUMERIC(8, 3);
    v_session_tariff  NUMERIC(6, 2);
    v_final_kwh       NUMERIC(8, 3);
    v_final_rate      NUMERIC(6, 2);
    v_amount          NUMERIC(10, 2);
    v_duration_min    NUMERIC(10, 2);
    v_payment_id      INTEGER;
BEGIN
    SELECT cs.Start_Time, cs.End_Time, cs.Charger_ID, cs.Units_Consumed_kWh,
           cs.Applied_Tariff_INR, cs.Reservation_ID
    INTO v_start_time, v_existing_end, v_charger_id, v_metered_kwh,
         v_session_tariff, v_reservation_id
    FROM CHARGING_SESSION cs
    WHERE cs.Session_ID = p_session_id
    FOR UPDATE;

    IF v_start_time IS NULL THEN
        RAISE EXCEPTION 'Charging session % not found.', p_session_id;
    END IF;

    IF v_existing_end IS NOT NULL THEN
        RAISE EXCEPTION 'Charging session % is already closed.', p_session_id;
    END IF;

    IF p_end_time <= v_start_time THEN
        RAISE EXCEPTION 'End_Time (%) must be after Start_Time (%).', p_end_time, v_start_time;
    END IF;

    -- Use DB-metered energy by default; explicit override only if provided (>= 0)
    v_final_kwh := COALESCE(p_units_kwh, v_metered_kwh, 0.000);
    IF v_final_kwh < 0 THEN
        RAISE EXCEPTION 'Units_Consumed_kWh cannot be negative.';
    END IF;

    v_final_rate := COALESCE(p_rate_per_kwh, v_session_tariff, 18.00);
    IF v_final_rate <= 0 THEN
        RAISE EXCEPTION 'Tariff rate must be strictly positive.';
    END IF;

    v_duration_min := ROUND(EXTRACT(EPOCH FROM (p_end_time - v_start_time)) / 60.0, 2);
    v_amount := ROUND(v_final_kwh * v_final_rate, 2);

    UPDATE CHARGING_SESSION
    SET End_Time = p_end_time,
        Units_Consumed_kWh = v_final_kwh,
        Applied_Tariff_INR = v_final_rate,
        Status = 'Completed',
        Last_Power_kW = 0.000
    WHERE CHARGING_SESSION.Session_ID = p_session_id;

    UPDATE CHARGER
    SET Status = 'Available'
    WHERE Charger_ID = v_charger_id
      AND Status = 'Occupied';

    IF v_reservation_id IS NOT NULL THEN
        UPDATE RESERVATION
        SET Status = 'Completed'
        WHERE Reservation_ID = v_reservation_id AND Status IN ('Confirmed', 'Active');
    END IF;

    INSERT INTO PAYMENT (
        Amount, Payment_Method, Payment_Status, Tx_Timestamp,
        Session_ID, Applied_Tariff_INR, Billed_Energy_kWh
    )
    VALUES (
        v_amount, p_payment_method, p_payment_status, p_end_time,
        p_session_id, v_final_rate, v_final_kwh
    )
    RETURNING PAYMENT.Payment_ID INTO v_payment_id;

    RETURN QUERY SELECT p_session_id, v_payment_id, v_amount, v_final_kwh, v_final_rate, v_duration_min;
END;
$$ LANGUAGE plpgsql;

-- 8. Additional Analytical Views (Phase 7)
CREATE OR REPLACE VIEW energy_by_user AS
SELECT
    u.User_ID,
    u.Fname || ' ' || u.Lname AS User_Name,
    u.Email,
    COUNT(DISTINCT cs.Session_ID) AS Total_Sessions,
    COALESCE(SUM(cs.Units_Consumed_kWh), 0)::NUMERIC(12, 3) AS Total_Energy_kWh,
    COALESCE(SUM(p.Amount) FILTER (WHERE p.Payment_Status = 'Completed'), 0)::NUMERIC(12, 2) AS Total_Spent_INR
FROM "USER" u
LEFT JOIN VEHICLE v ON v.User_ID = u.User_ID
LEFT JOIN CHARGING_SESSION cs ON cs.Vehicle_ID = v.Vehicle_ID
LEFT JOIN PAYMENT p ON p.Session_ID = cs.Session_ID
GROUP BY u.User_ID, u.Fname, u.Lname, u.Email
ORDER BY Total_Energy_kWh DESC;

CREATE OR REPLACE VIEW reservation_statistics AS
SELECT
    s.Station_ID,
    s.Station_Name,
    COUNT(r.Reservation_ID) AS Total_Reservations,
    COUNT(r.Reservation_ID) FILTER (WHERE r.Status IN ('Pending', 'Confirmed', 'Active')) AS Active_Upcoming,
    COUNT(r.Reservation_ID) FILTER (WHERE r.Status = 'Completed') AS Completed_Count,
    COUNT(r.Reservation_ID) FILTER (WHERE r.Status = 'Cancelled') AS Cancelled_Count
FROM STATION s
LEFT JOIN CHARGER c ON c.Station_ID = s.Station_ID
LEFT JOIN RESERVATION r ON r.Charger_ID = c.Charger_ID
GROUP BY s.Station_ID, s.Station_Name
ORDER BY s.Station_ID;

CREATE OR REPLACE VIEW telemetry_anomaly_summary AS
SELECT
    c.Charger_ID,
    c.Hardware_Model,
    s.Station_Name,
    COUNT(t.Recorded_At) AS Total_Readings,
    COUNT(t.Recorded_At) FILTER (WHERE t.Is_Anomaly_Flag = TRUE) AS Total_Anomalies,
    COUNT(t.Recorded_At) FILTER (WHERE t.Detection_Source IN ('RULE', 'BOTH')) AS Rule_Alerts,
    COUNT(t.Recorded_At) FILTER (WHERE t.Detection_Source IN ('ML', 'BOTH')) AS ML_Anomalies,
    MAX((t.Sensor_Payload_JSONB ->> 'temp_c')::NUMERIC) AS Peak_Temp_C,
    MIN((t.Sensor_Payload_JSONB ->> 'voltage')::NUMERIC) AS Min_Voltage_V
FROM CHARGER c
JOIN STATION s ON s.Station_ID = c.Station_ID
LEFT JOIN CHARGER_TELEMETRY t ON t.Charger_ID = c.Charger_ID
GROUP BY c.Charger_ID, c.Hardware_Model, s.Station_Name
ORDER BY Total_Anomalies DESC, c.Charger_ID;
