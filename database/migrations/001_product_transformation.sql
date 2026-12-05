-- =============================================================================
-- ChargeSync Migration 001: Geospatial Metadata, Connector Compatibility,
-- and Persistent AI Prediction & Evaluation Tables
-- Strictly additive & idempotent — preserves all 9 core relations + AUTH_ACCOUNT.
-- =============================================================================

-- 1. Add real Bengaluru geographic coordinates & tariff rate to STATION
ALTER TABLE STATION
    ADD COLUMN IF NOT EXISTS Latitude       NUMERIC(9, 6),
    ADD COLUMN IF NOT EXISTS Longitude      NUMERIC(9, 6),
    ADD COLUMN IF NOT EXISTS Price_Per_kWh  NUMERIC(6, 2) NOT NULL DEFAULT 18.00
        CHECK (Price_Per_kWh > 0 AND Price_Per_kWh <= 200);

-- Backfill real Bengaluru coordinates and realistic per-hub tariffs for seeded stations
UPDATE STATION SET Latitude = 12.923700, Longitude = 77.498700, Price_Per_kWh = 16.50
WHERE Station_Name = 'RVCE Mysore Road Hub' AND Latitude IS NULL;

UPDATE STATION SET Latitude = 12.978400, Longitude = 77.640800, Price_Per_kWh = 21.00
WHERE Station_Name = 'Indiranagar 100ft FastHub' AND Latitude IS NULL;

UPDATE STATION SET Latitude = 12.845600, Longitude = 77.660300, Price_Per_kWh = 18.00
WHERE Station_Name = 'Electronic City Phase 1' AND Latitude IS NULL;

UPDATE STATION SET Latitude = 12.985000, Longitude = 77.736900, Price_Per_kWh = 19.50
WHERE Station_Name = 'Whitefield Tech Park Hub' AND Latitude IS NULL;

-- 2. Add hardware Connector_Type to CHARGER for strict vehicle compatibility
ALTER TABLE CHARGER
    ADD COLUMN IF NOT EXISTS Connector_Type VARCHAR(30) NOT NULL DEFAULT 'CCS2'
        CHECK (Connector_Type IN ('CCS2', 'CHAdeMO', 'Type 2', 'GB/T', 'NACS'));

-- AC chargers (<= 22 kW) use Type 2; DC fast chargers use CCS2
UPDATE CHARGER SET Connector_Type = 'Type 2'
WHERE Max_Power_kW <= 22.00 AND Connector_Type = 'CCS2';

-- 3. AI_MODEL_RUN: Tracks every training/inference run with version & evaluation metrics
CREATE TABLE IF NOT EXISTS AI_MODEL_RUN (
    Run_ID          SERIAL PRIMARY KEY,
    Task_Type       VARCHAR(40)  NOT NULL CHECK (Task_Type IN ('DEMAND_FORECAST', 'PREDICTIVE_MAINTENANCE')),
    Model_Name      VARCHAR(120) NOT NULL,
    Model_Version   VARCHAR(40)  NOT NULL DEFAULT 'v2.0',
    Training_Rows   INTEGER      NOT NULL DEFAULT 0 CHECK (Training_Rows >= 0),
    MAE             NUMERIC(10, 4),
    RMSE            NUMERIC(10, 4),
    R2_Score        NUMERIC(8, 4),
    Anomaly_Rate    NUMERIC(6, 4),
    Notes           TEXT,
    Executed_At     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_model_run_task_time
    ON AI_MODEL_RUN (Task_Type, Executed_At DESC);

-- 4. AI_DEMAND_PREDICTION: Persists hourly station-level demand forecasts
CREATE TABLE IF NOT EXISTS AI_DEMAND_PREDICTION (
    Prediction_ID      SERIAL PRIMARY KEY,
    Run_ID             INTEGER       NOT NULL REFERENCES AI_MODEL_RUN(Run_ID) ON DELETE CASCADE,
    Station_ID         INTEGER       NOT NULL REFERENCES STATION(Station_ID) ON DELETE CASCADE,
    Target_Timestamp   TIMESTAMPTZ   NOT NULL,
    Predicted_Load_kW  NUMERIC(8, 2) NOT NULL CHECK (Predicted_Load_kW >= 0),
    Lower_Bound_kW     NUMERIC(8, 2) CHECK (Lower_Bound_kW IS NULL OR Lower_Bound_kW >= 0),
    Upper_Bound_kW     NUMERIC(8, 2) CHECK (Upper_Bound_kW IS NULL OR Upper_Bound_kW >= 0),
    Created_At         TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_demand_pred_station_time
    ON AI_DEMAND_PREDICTION (Station_ID, Target_Timestamp DESC);

-- 5. AI_MAINTENANCE_ASSESSMENT: Persists charger health scores, anomaly flags & explanations
CREATE TABLE IF NOT EXISTS AI_MAINTENANCE_ASSESSMENT (
    Assessment_ID       SERIAL PRIMARY KEY,
    Run_ID              INTEGER       NOT NULL REFERENCES AI_MODEL_RUN(Run_ID) ON DELETE CASCADE,
    Charger_ID          INTEGER       NOT NULL REFERENCES CHARGER(Charger_ID) ON DELETE CASCADE,
    Health_Score        NUMERIC(5, 2) NOT NULL CHECK (Health_Score >= 0 AND Health_Score <= 100),
    Anomaly_Risk_Index  NUMERIC(5, 4) NOT NULL CHECK (Anomaly_Risk_Index >= 0 AND Anomaly_Risk_Index <= 1),
    Health_Status       VARCHAR(20)   NOT NULL CHECK (Health_Status IN ('Healthy', 'Warning', 'Critical')),
    Anomalies_Detected  INTEGER       NOT NULL DEFAULT 0 CHECK (Anomalies_Detected >= 0),
    Telemetry_Points    INTEGER       NOT NULL DEFAULT 0 CHECK (Telemetry_Points >= 0),
    Explanation         TEXT          NOT NULL,
    Recommended_Action  TEXT          NOT NULL,
    Assessed_At         TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_maint_charger_time
    ON AI_MAINTENANCE_ASSESSMENT (Charger_ID, Assessed_At DESC);
