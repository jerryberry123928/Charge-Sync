-- =============================================================================
-- ChargeSync: Database Triggers
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Trigger 1: Prevent Overlapping Reservations & Faulty Charger Bookings
-- Works alongside the GiST exclusion constraint to provide clear domain errors
-- and also blocks booking chargers that are currently Faulty or in Maintenance.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_prevent_conflicting_reservation()
RETURNS TRIGGER AS $$
DECLARE
    v_charger_status VARCHAR(20);
    v_conflict_count INTEGER;
BEGIN
    IF NEW.End_Time <= NEW.Start_Time THEN
        RAISE EXCEPTION 'Reservation End_Time (%) must be strictly later than Start_Time (%).',
            NEW.End_Time, NEW.Start_Time;
    END IF;

    -- Skip conflict check if reservation is being cancelled or completed
    IF NEW.Status IN ('Cancelled', 'Completed') THEN
        RETURN NEW;
    END IF;

    -- Lock the charger row to serialize concurrent reservation attempts
    SELECT Status INTO v_charger_status
    FROM CHARGER
    WHERE Charger_ID = NEW.Charger_ID
    FOR UPDATE;

    IF v_charger_status IS NULL THEN
        RAISE EXCEPTION 'Charger_ID % does not exist.', NEW.Charger_ID;
    END IF;

    IF v_charger_status IN ('Faulty', 'Maintenance') THEN
        RAISE EXCEPTION 'Charger % is currently % and cannot be reserved.',
            NEW.Charger_ID, v_charger_status;
    END IF;

    SELECT COUNT(*) INTO v_conflict_count
    FROM RESERVATION
    WHERE Charger_ID = NEW.Charger_ID
      AND Status IN ('Pending', 'Confirmed', 'Active')
      AND (TG_OP = 'INSERT' OR Reservation_ID <> NEW.Reservation_ID)
      AND tstzrange(Start_Time, End_Time, '[)') && tstzrange(NEW.Start_Time, NEW.End_Time, '[)');

    IF v_conflict_count > 0 THEN
        RAISE EXCEPTION 'Double-booking conflict: Charger % already has an overlapping reservation between % and %.',
            NEW.Charger_ID, NEW.Start_Time, NEW.End_Time
            USING ERRCODE = '23P01';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_conflicting_reservation ON RESERVATION;
CREATE TRIGGER trg_prevent_conflicting_reservation
    BEFORE INSERT OR UPDATE ON RESERVATION
    FOR EACH ROW
    EXECUTE FUNCTION fn_prevent_conflicting_reservation();

-- -----------------------------------------------------------------------------
-- Trigger 2: Automatic Charger Status Synchronization on Charging Session
-- Sets charger to 'Occupied' when a session starts (End_Time IS NULL) and
-- returns it to 'Available' when the session is closed (End_Time IS NOT NULL).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_sync_charger_status_on_session()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'INSERT' AND NEW.End_Time IS NULL THEN
        UPDATE CHARGER
        SET Status = 'Occupied'
        WHERE Charger_ID = NEW.Charger_ID
          AND Status NOT IN ('Faulty', 'Maintenance');
    ELSIF TG_OP = 'UPDATE' AND OLD.End_Time IS NULL AND NEW.End_Time IS NOT NULL THEN
        UPDATE CHARGER
        SET Status = 'Available'
        WHERE Charger_ID = NEW.Charger_ID
          AND Status = 'Occupied';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sync_charger_status_on_session ON CHARGING_SESSION;
CREATE TRIGGER trg_sync_charger_status_on_session
    AFTER INSERT OR UPDATE ON CHARGING_SESSION
    FOR EACH ROW
    EXECUTE FUNCTION fn_sync_charger_status_on_session();

-- -----------------------------------------------------------------------------
-- Trigger 3: Telemetry Critical Fault Auto-Flagging
-- Flags obvious hardware fault codes or extreme temperatures on ingestion.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_flag_critical_telemetry()
RETURNS TRIGGER AS $$
DECLARE
    v_temp NUMERIC;
    v_faults JSONB;
BEGIN
    v_temp := NULLIF(NEW.Sensor_Payload_JSONB ->> 'temp_c', '')::NUMERIC;
    v_faults := NEW.Sensor_Payload_JSONB -> 'fault_codes';

    IF (v_temp IS NOT NULL AND v_temp >= 75.0)
       OR (v_faults IS NOT NULL AND jsonb_typeof(v_faults) = 'array' AND jsonb_array_length(v_faults) > 0) THEN
        NEW.Is_Anomaly_Flag := TRUE;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_flag_critical_telemetry ON CHARGER_TELEMETRY;
CREATE TRIGGER trg_flag_critical_telemetry
    BEFORE INSERT ON CHARGER_TELEMETRY
    FOR EACH ROW
    EXECUTE FUNCTION fn_flag_critical_telemetry();
