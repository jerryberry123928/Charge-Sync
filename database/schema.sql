-- =============================================================================
-- ChargeSync: Hybrid Database System for EV Charging Networks
-- Core Relational + JSONB Schema (PostgreSQL 16+)
-- Preserves the exact 9-table relational schema from ER_SCHEMA.pdf
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- -----------------------------------------------------------------------------
-- 1. USER (quoted because USER is a PostgreSQL reserved keyword)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "USER" (
    User_ID     SERIAL PRIMARY KEY,
    Fname       VARCHAR(60)  NOT NULL CHECK (LENGTH(TRIM(Fname)) > 0),
    Lname       VARCHAR(60)  NOT NULL CHECK (LENGTH(TRIM(Lname)) > 0),
    Email       VARCHAR(150) NOT NULL UNIQUE
                CHECK (Email ~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$')
);

-- -----------------------------------------------------------------------------
-- 2. USER_PHONE (1NF decomposition of multivalued Phone_No attribute)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS USER_PHONE (
    User_ID     INTEGER     NOT NULL REFERENCES "USER"(User_ID) ON DELETE CASCADE,
    Phone_No    VARCHAR(20) NOT NULL CHECK (Phone_No ~ '^\+?[0-9\-\s]{7,20}$'),
    PRIMARY KEY (User_ID, Phone_No)
);

-- -----------------------------------------------------------------------------
-- 3. VEHICLE
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS VEHICLE (
    Vehicle_ID       SERIAL PRIMARY KEY,
    License_Plate    VARCHAR(25)   NOT NULL UNIQUE CHECK (LENGTH(TRIM(License_Plate)) >= 4),
    Make_Model       VARCHAR(100)  NOT NULL CHECK (LENGTH(TRIM(Make_Model)) > 0),
    Battery_Cap_kWh  NUMERIC(6, 2) NOT NULL CHECK (Battery_Cap_kWh > 0 AND Battery_Cap_kWh <= 500),
    Connector_Type   VARCHAR(30)   NOT NULL CHECK (
                         Connector_Type IN ('CCS2', 'CHAdeMO', 'Type 2', 'GB/T', 'NACS')
                     ),
    User_ID          INTEGER       NOT NULL REFERENCES "USER"(User_ID) ON DELETE CASCADE
);

-- -----------------------------------------------------------------------------
-- 4. STATION
-- Note: Total_Chargers from ER.pdf is a derived attribute computed dynamically
--       in the station_utilization view rather than stored redundantly.
--       Forecast_Load_kW is materialized by the AI demand forecasting module.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS STATION (
    Station_ID        SERIAL PRIMARY KEY,
    Station_Name      VARCHAR(120)  NOT NULL UNIQUE CHECK (LENGTH(TRIM(Station_Name)) > 0),
    Location          VARCHAR(200)  NOT NULL CHECK (LENGTH(TRIM(Location)) > 0),
    Forecast_Load_kW  NUMERIC(8, 2) NOT NULL DEFAULT 0.00 CHECK (Forecast_Load_kW >= 0)
);

-- -----------------------------------------------------------------------------
-- 5. CHARGER
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS CHARGER (
    Charger_ID          SERIAL PRIMARY KEY,
    Hardware_Model      VARCHAR(100)  NOT NULL CHECK (LENGTH(TRIM(Hardware_Model)) > 0),
    Max_Power_kW        NUMERIC(6, 2) NOT NULL CHECK (Max_Power_kW > 0 AND Max_Power_kW <= 1000),
    Status              VARCHAR(20)   NOT NULL DEFAULT 'Available' CHECK (
                            Status IN ('Available', 'Occupied', 'Reserved', 'Faulty', 'Maintenance')
                        ),
    Failure_Prob_Score  NUMERIC(5, 4) NOT NULL DEFAULT 0.0000 CHECK (
                            Failure_Prob_Score >= 0.0 AND Failure_Prob_Score <= 1.0
                        ),
    Station_ID          INTEGER       NOT NULL REFERENCES STATION(Station_ID) ON DELETE CASCADE
);

-- -----------------------------------------------------------------------------
-- 6. RESERVATION (Associative entity resolving User M:N Charger)
--    Includes PostgreSQL GiST exclusion constraint to prevent concurrent
--    overlapping active reservations on the same charger at the DB level.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS RESERVATION (
    Reservation_ID  SERIAL PRIMARY KEY,
    User_ID         INTEGER     NOT NULL REFERENCES "USER"(User_ID) ON DELETE CASCADE,
    Charger_ID      INTEGER     NOT NULL REFERENCES CHARGER(Charger_ID) ON DELETE CASCADE,
    Start_Time      TIMESTAMPTZ NOT NULL,
    End_Time        TIMESTAMPTZ NOT NULL,
    Status          VARCHAR(20) NOT NULL DEFAULT 'Confirmed' CHECK (
                        Status IN ('Pending', 'Confirmed', 'Active', 'Completed', 'Cancelled')
                    ),
    CONSTRAINT chk_reservation_time CHECK (End_Time > Start_Time),
    CONSTRAINT no_overlapping_active_reservations
        EXCLUDE USING gist (
            Charger_ID WITH =,
            tstzrange(Start_Time, End_Time, '[)') WITH &&
        )
        WHERE (Status IN ('Pending', 'Confirmed', 'Active'))
);

-- -----------------------------------------------------------------------------
-- 7. CHARGING_SESSION
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS CHARGING_SESSION (
    Session_ID          SERIAL PRIMARY KEY,
    Start_Time          TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    End_Time            TIMESTAMPTZ,
    Units_Consumed_kWh  NUMERIC(8, 3) NOT NULL DEFAULT 0.000 CHECK (Units_Consumed_kWh >= 0),
    Vehicle_ID          INTEGER       NOT NULL REFERENCES VEHICLE(Vehicle_ID) ON DELETE RESTRICT,
    Charger_ID          INTEGER       NOT NULL REFERENCES CHARGER(Charger_ID) ON DELETE RESTRICT,
    CONSTRAINT chk_session_time CHECK (End_Time IS NULL OR End_Time > Start_Time)
);

-- -----------------------------------------------------------------------------
-- 8. PAYMENT
--    UNIQUE(Session_ID) enforces the 1:1 BILLED_VIA relationship from ER.pdf.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS PAYMENT (
    Payment_ID      SERIAL PRIMARY KEY,
    Amount          NUMERIC(10, 2) NOT NULL CHECK (Amount >= 0),
    Payment_Method  VARCHAR(30)    NOT NULL CHECK (
                        Payment_Method IN ('UPI', 'Credit Card', 'Debit Card', 'Wallet', 'RFID')
                    ),
    Payment_Status  VARCHAR(20)    NOT NULL DEFAULT 'Completed' CHECK (
                        Payment_Status IN ('Pending', 'Completed', 'Failed', 'Refunded')
                    ),
    Tx_Timestamp    TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
    Session_ID      INTEGER        NOT NULL UNIQUE REFERENCES CHARGING_SESSION(Session_ID) ON DELETE RESTRICT
);

-- -----------------------------------------------------------------------------
-- 9. CHARGER_TELEMETRY (Hybrid Relational + NoSQL JSONB Table)
--    Composite PK (Charger_ID, Recorded_At) matches ER_SCHEMA.pdf.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS CHARGER_TELEMETRY (
    Charger_ID            INTEGER     NOT NULL REFERENCES CHARGER(Charger_ID) ON DELETE CASCADE,
    Recorded_At           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    Session_ID            INTEGER     REFERENCES CHARGING_SESSION(Session_ID) ON DELETE SET NULL,
    Sensor_Payload_JSONB  JSONB       NOT NULL,
    Is_Anomaly_Flag       BOOLEAN     NOT NULL DEFAULT FALSE,
    PRIMARY KEY (Charger_ID, Recorded_At),
    CONSTRAINT chk_telemetry_payload_object CHECK (jsonb_typeof(Sensor_Payload_JSONB) = 'object')
);

-- =============================================================================
-- SUPPORTING SECURITY TABLE (Outside the 9 Core Academic Domain Relations)
-- Added strictly to support JWT authentication & Role-Based Access Control
-- without altering the 9 submitted tables in ER_SCHEMA.pdf.
-- =============================================================================
CREATE TABLE IF NOT EXISTS AUTH_ACCOUNT (
    Account_ID     SERIAL PRIMARY KEY,
    User_ID        INTEGER      NOT NULL UNIQUE REFERENCES "USER"(User_ID) ON DELETE CASCADE,
    Password_Hash  VARCHAR(255) NOT NULL,
    Role           VARCHAR(20)  NOT NULL DEFAULT 'EV_USER' CHECK (Role IN ('EV_USER', 'OPERATOR')),
    Created_At     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
