-- =============================================================================
-- ChargeSync: Stored Procedures & Atomic Transactional Operations
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Procedure 1: sp_start_charging_session
-- Atomically verifies charger availability, prevents duplicate active sessions
-- on the same charger, inserts a new CHARGING_SESSION, and marks the charger
-- as 'Occupied'.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION sp_start_charging_session(
    p_vehicle_id INTEGER,
    p_charger_id INTEGER,
    p_start_time TIMESTAMPTZ DEFAULT NOW()
)
RETURNS INTEGER AS $$
DECLARE
    v_charger_status VARCHAR(20);
    v_active_count   INTEGER;
    v_session_id     INTEGER;
BEGIN
    SELECT Status INTO v_charger_status
    FROM CHARGER
    WHERE Charger_ID = p_charger_id
    FOR UPDATE;

    IF v_charger_status IS NULL THEN
        RAISE EXCEPTION 'Charger % not found.', p_charger_id;
    END IF;

    IF v_charger_status IN ('Faulty', 'Maintenance') THEN
        RAISE EXCEPTION 'Cannot start session: Charger % is currently %.', p_charger_id, v_charger_status;
    END IF;

    SELECT COUNT(*) INTO v_active_count
    FROM CHARGING_SESSION
    WHERE Charger_ID = p_charger_id AND End_Time IS NULL;

    IF v_active_count > 0 THEN
        RAISE EXCEPTION 'Charger % already has an active charging session.', p_charger_id;
    END IF;

    INSERT INTO CHARGING_SESSION (Start_Time, End_Time, Units_Consumed_kWh, Vehicle_ID, Charger_ID)
    VALUES (p_start_time, NULL, 0.000, p_vehicle_id, p_charger_id)
    RETURNING Session_ID INTO v_session_id;

    UPDATE CHARGER
    SET Status = 'Occupied'
    WHERE Charger_ID = p_charger_id;

    RETURN v_session_id;
END;
$$ LANGUAGE plpgsql;

-- -----------------------------------------------------------------------------
-- Procedure 2: sp_close_session_and_bill
-- Atomically closes an active charging session, records energy consumed,
-- releases the charger back to 'Available', and generates the 1:1 PAYMENT row.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION sp_close_session_and_bill(
    p_session_id       INTEGER,
    p_end_time         TIMESTAMPTZ,
    p_units_kwh        NUMERIC,
    p_rate_per_kwh     NUMERIC DEFAULT 18.00,
    p_payment_method   VARCHAR DEFAULT 'UPI',
    p_payment_status   VARCHAR DEFAULT 'Completed'
)
RETURNS TABLE(session_id INTEGER, payment_id INTEGER, billed_amount NUMERIC) AS $$
DECLARE
    v_start_time TIMESTAMPTZ;
    v_charger_id INTEGER;
    v_amount     NUMERIC(10, 2);
    v_payment_id INTEGER;
BEGIN
    IF p_units_kwh < 0 THEN
        RAISE EXCEPTION 'Units_Consumed_kWh cannot be negative.';
    END IF;

    SELECT cs.Start_Time, cs.Charger_ID
    INTO v_start_time, v_charger_id
    FROM CHARGING_SESSION cs
    WHERE cs.Session_ID = p_session_id
    FOR UPDATE;

    IF v_start_time IS NULL THEN
        RAISE EXCEPTION 'Charging session % not found.', p_session_id;
    END IF;

    IF p_end_time <= v_start_time THEN
        RAISE EXCEPTION 'End_Time (%) must be after Start_Time (%).', p_end_time, v_start_time;
    END IF;

    UPDATE CHARGING_SESSION
    SET End_Time = p_end_time,
        Units_Consumed_kWh = p_units_kwh
    WHERE CHARGING_SESSION.Session_ID = p_session_id;

    UPDATE CHARGER
    SET Status = 'Available'
    WHERE Charger_ID = v_charger_id
      AND Status = 'Occupied';

    v_amount := ROUND(p_units_kwh * p_rate_per_kwh, 2);

    INSERT INTO PAYMENT (Amount, Payment_Method, Payment_Status, Tx_Timestamp, Session_ID)
    VALUES (v_amount, p_payment_method, p_payment_status, p_end_time, p_session_id)
    RETURNING PAYMENT.Payment_ID INTO v_payment_id;

    RETURN QUERY SELECT p_session_id, v_payment_id, v_amount;
END;
$$ LANGUAGE plpgsql;
