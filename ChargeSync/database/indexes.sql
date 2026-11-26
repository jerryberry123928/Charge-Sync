-- =============================================================================
-- ChargeSync: Indexes for Relational & JSONB Query Optimization
-- =============================================================================

-- 1. Speed up station-level charger lookups and station_utilization joins
CREATE INDEX IF NOT EXISTS idx_charger_station_id
    ON CHARGER (Station_ID);

-- 2. Speed up vehicle lookups by owner
CREATE INDEX IF NOT EXISTS idx_vehicle_user_id
    ON VEHICLE (User_ID);

-- 3. Speed up reservation availability checks and user booking history
CREATE INDEX IF NOT EXISTS idx_reservation_charger_start
    ON RESERVATION (Charger_ID, Start_Time);

CREATE INDEX IF NOT EXISTS idx_reservation_user_id
    ON RESERVATION (User_ID);

-- 4. Speed up historical charging session analytics and demand forecasting
CREATE INDEX IF NOT EXISTS idx_session_charger_start
    ON CHARGING_SESSION (Charger_ID, Start_Time);

CREATE INDEX IF NOT EXISTS idx_session_vehicle_id
    ON CHARGING_SESSION (Vehicle_ID);

-- 5. Speed up daily_revenue reporting
CREATE INDEX IF NOT EXISTS idx_payment_tx_timestamp
    ON PAYMENT (Tx_Timestamp DESC);

-- 6. Speed up telemetry joins with CHARGING_SESSION and time-series scans
CREATE INDEX IF NOT EXISTS idx_telemetry_session_id
    ON CHARGER_TELEMETRY (Session_ID);

CREATE INDEX IF NOT EXISTS idx_telemetry_recorded_at
    ON CHARGER_TELEMETRY (Recorded_At DESC);

-- 7. GIN index on JSONB telemetry payload for fast @>, ?, and key/value containment queries
CREATE INDEX IF NOT EXISTS idx_telemetry_sensor_payload_gin
    ON CHARGER_TELEMETRY USING GIN (Sensor_Payload_JSONB);
