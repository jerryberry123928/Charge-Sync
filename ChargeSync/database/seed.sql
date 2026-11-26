-- =============================================================================
-- ChargeSync: Seed Data (Bengaluru EV Charging Network)
-- Provides realistic users, vehicles, stations, chargers, reservations,
-- historical charging sessions (for AI demand forecasting), payments, and
-- JSONB telemetry (for AI predictive maintenance).
-- =============================================================================

-- Clean existing data for idempotent re-seeding
TRUNCATE TABLE
    CHARGER_TELEMETRY,
    PAYMENT,
    CHARGING_SESSION,
    RESERVATION,
    CHARGER,
    STATION,
    VEHICLE,
    USER_PHONE,
    AUTH_ACCOUNT,
    "USER"
RESTART IDENTITY CASCADE;

-- 1. USERS
INSERT INTO "USER" (Fname, Lname, Email) VALUES
('Jerome',   'Antony',    'jerome.antony@chargesync.in'),
('Jai',      'Vishal',    'jai.vishal@chargesync.in'),
('Bhavanish','Reddy',     'bhavanish.reddy@chargesync.in'),
('Ananya',   'Rao',       'ananya.rao@evdriver.in'),
('Rohan',    'Kulkarni',  'rohan.kulkarni@evdriver.in'),
('Meera',    'Nair',      'meera.nair@evdriver.in');

-- Supporting AUTH_ACCOUNT rows (passwords hashed with bcrypt in seed script / app;
-- default demo credentials:
--   Operator: jerome.antony@chargesync.in / Admin@123
--   EV User:  ananya.rao@evdriver.in      / User@123
-- Note: Backend startup also ensures valid bcrypt hashes for demo accounts.)

-- 2. USER_PHONE (Demonstrates 1NF multivalued phone decomposition)
INSERT INTO USER_PHONE (User_ID, Phone_No) VALUES
(1, '+91-9845011223'),
(1, '+91-8026781234'),
(2, '+91-9845022334'),
(3, '+91-9845033445'),
(4, '+91-9900144556'),
(4, '+91-9900144557'),
(5, '+91-9740155667'),
(6, '+91-9611166778');

-- 3. VEHICLES
INSERT INTO VEHICLE (License_Plate, Make_Model, Battery_Cap_kWh, Connector_Type, User_ID) VALUES
('KA-01-EV-1043', 'Tata Nexon EV Max',       40.50, 'CCS2',   1),
('KA-03-EV-2045', 'MG ZS EV',                50.30, 'CCS2',   2),
('KA-05-EV-3050', 'Hyundai Ioniq 5',         72.60, 'CCS2',   3),
('KA-51-EV-4102', 'BYD Atto 3',              60.48, 'CCS2',   4),
('KA-02-EV-5218', 'Mahindra XUV400',         39.40, 'CCS2',   5),
('KA-04-EV-6309', 'Ather 450X / Type-2 AC',  18.50, 'Type 2', 6);

-- 4. STATIONS
INSERT INTO STATION (Station_Name, Location, Forecast_Load_kW) VALUES
('RVCE Mysore Road Hub',      'Mysore Road, Bengaluru - 560059',     42.50),
('Indiranagar 100ft FastHub', '100 Feet Road, Indiranagar, Bengaluru', 68.20),
('Electronic City Phase 1',   'Hosur Road, Electronic City, Bengaluru', 55.80),
('Whitefield Tech Park Hub',  'ITPL Main Road, Whitefield, Bengaluru',  49.10);

-- 5. CHARGERS
INSERT INTO CHARGER (Hardware_Model, Max_Power_kW, Status, Failure_Prob_Score, Station_ID) VALUES
('ABB Terra 124 DC',      120.00, 'Available',   0.0820, 1),
('Delta DC City 50kW',     50.00, 'Available',   0.1450, 1),
('Exicom Spin Air AC',     22.00, 'Available',   0.0410, 1),
('ABB Terra 184 DC',      180.00, 'Available',   0.7850, 2),
('Tritium RTM75 DC',       75.00, 'Available',   0.1120, 2),
('Siemens VersiCharge',    22.00, 'Maintenance', 0.6200, 2),
('Delta UltraFast 150kW', 150.00, 'Available',   0.0950, 3),
('Exicom Harmony 60kW',    60.00, 'Available',   0.2300, 3),
('ABB Terra 124 DC',      120.00, 'Available',   0.1600, 4),
('Tata Power EZ 30kW',     30.00, 'Available',   0.0550, 4);

-- 6. RESERVATIONS (Future & recent bookings)
INSERT INTO RESERVATION (User_ID, Charger_ID, Start_Time, End_Time, Status) VALUES
(4, 1, NOW() + INTERVAL '2 hours',  NOW() + INTERVAL '3 hours',  'Confirmed'),
(5, 2, NOW() + INTERVAL '4 hours',  NOW() + INTERVAL '5 hours',  'Confirmed'),
(6, 5, NOW() + INTERVAL '1 day',    NOW() + INTERVAL '1 day 2 hours', 'Confirmed'),
(4, 7, NOW() - INTERVAL '1 day',    NOW() - INTERVAL '23 hours', 'Completed'),
(5, 9, NOW() - INTERVAL '2 days',   NOW() - INTERVAL '46 hours', 'Completed');

-- 7. HISTORICAL CHARGING SESSIONS (14 days of realistic sessions for AI Demand Forecasting)
INSERT INTO CHARGING_SESSION (Start_Time, End_Time, Units_Consumed_kWh, Vehicle_ID, Charger_ID) VALUES
-- Station 1 (Chargers 1, 2, 3)
(NOW() - INTERVAL '14 days 5 hours', NOW() - INTERVAL '14 days 4 hours', 32.400, 1, 1),
(NOW() - INTERVAL '13 days 3 hours', NOW() - INTERVAL '13 days 2 hours', 28.100, 4, 2),
(NOW() - INTERVAL '12 days 6 hours', NOW() - INTERVAL '12 days 5 hours', 35.800, 3, 1),
(NOW() - INTERVAL '10 days 4 hours', NOW() - INTERVAL '10 days 3 hours', 22.500, 5, 2),
(NOW() - INTERVAL '8 days 2 hours',  NOW() - INTERVAL '8 days 1 hour',   38.200, 1, 1),
(NOW() - INTERVAL '6 days 5 hours',  NOW() - INTERVAL '6 days 4 hours',  30.600, 4, 1),
(NOW() - INTERVAL '4 days 3 hours',  NOW() - INTERVAL '4 days 2 hours',  27.900, 2, 2),
(NOW() - INTERVAL '2 days 4 hours',  NOW() - INTERVAL '2 days 3 hours',  41.000, 3, 1),
(NOW() - INTERVAL '1 day 3 hours',   NOW() - INTERVAL '1 day 2 hours',   36.500, 4, 1),
-- Station 2 (Chargers 4, 5)
(NOW() - INTERVAL '14 days 2 hours', NOW() - INTERVAL '14 days 1 hour',  54.000, 3, 4),
(NOW() - INTERVAL '11 days 5 hours', NOW() - INTERVAL '11 days 4 hours', 48.200, 2, 4),
(NOW() - INTERVAL '9 days 3 hours',  NOW() - INTERVAL '9 days 2 hours',  42.700, 4, 5),
(NOW() - INTERVAL '7 days 6 hours',  NOW() - INTERVAL '7 days 5 hours',  58.900, 3, 4),
(NOW() - INTERVAL '5 days 4 hours',  NOW() - INTERVAL '5 days 3 hours',  51.300, 1, 4),
(NOW() - INTERVAL '3 days 2 hours',  NOW() - INTERVAL '3 days 1 hour',   46.800, 5, 5),
(NOW() - INTERVAL '1 day 5 hours',   NOW() - INTERVAL '1 day 4 hours',   61.200, 3, 4),
-- Station 3 (Chargers 7, 8)
(NOW() - INTERVAL '12 days 3 hours', NOW() - INTERVAL '12 days 2 hours', 44.100, 4, 7),
(NOW() - INTERVAL '9 days 5 hours',  NOW() - INTERVAL '9 days 4 hours',  39.600, 5, 8),
(NOW() - INTERVAL '6 days 2 hours',  NOW() - INTERVAL '6 days 1 hour',   49.500, 2, 7),
(NOW() - INTERVAL '3 days 5 hours',  NOW() - INTERVAL '3 days 4 hours',  52.300, 3, 7),
(NOW() - INTERVAL '1 day 2 hours',   NOW() - INTERVAL '1 day 1 hour',    47.000, 4, 8),
-- Station 4 (Chargers 9, 10)
(NOW() - INTERVAL '11 days 2 hours', NOW() - INTERVAL '11 days 1 hour',  31.200, 5, 9),
(NOW() - INTERVAL '7 days 3 hours',  NOW() - INTERVAL '7 days 2 hours',  29.800, 6, 10),
(NOW() - INTERVAL '4 days 5 hours',  NOW() - INTERVAL '4 days 4 hours',  37.400, 1, 9),
(NOW() - INTERVAL '2 days 2 hours',  NOW() - INTERVAL '2 days 1 hour',   40.100, 2, 9);

-- 8. PAYMENTS (1:1 with completed charging sessions, ₹18/kWh)
INSERT INTO PAYMENT (Amount, Payment_Method, Payment_Status, Tx_Timestamp, Session_ID)
SELECT
    ROUND(Units_Consumed_kWh * 18.00, 2),
    CASE (Session_ID % 4)
        WHEN 0 THEN 'UPI'
        WHEN 1 THEN 'Credit Card'
        WHEN 2 THEN 'Wallet'
        ELSE 'RFID'
    END,
    'Completed',
    End_Time,
    Session_ID
FROM CHARGING_SESSION
WHERE End_Time IS NOT NULL;

-- 9. CHARGER_TELEMETRY (Semi-structured JSONB with normal & anomalous readings)
INSERT INTO CHARGER_TELEMETRY (Charger_ID, Recorded_At, Session_ID, Sensor_Payload_JSONB, Is_Anomaly_Flag) VALUES
-- Healthy telemetry for Charger 1
(1, NOW() - INTERVAL '5 hours', 9,  '{"voltage": 402.1, "current": 82.4, "temp_c": 38.5, "fault_codes": [], "firmware": "v4.2.1", "cooling_fan_rpm": 1420}'::jsonb, FALSE),
(1, NOW() - INTERVAL '4 hours', 9,  '{"voltage": 401.8, "current": 81.9, "temp_c": 39.1, "fault_codes": [], "firmware": "v4.2.1", "cooling_fan_rpm": 1450}'::jsonb, FALSE),
(1, NOW() - INTERVAL '3 hours', NULL, '{"voltage": 400.2, "current": 0.4,  "temp_c": 31.2, "fault_codes": [], "firmware": "v4.2.1", "standby_mode": true}'::jsonb, FALSE),
-- Healthy telemetry for Charger 2
(2, NOW() - INTERVAL '4 hours', 7,  '{"voltage": 398.5, "current": 64.0, "temp_c": 41.0, "fault_codes": [], "connector_lock": "engaged"}'::jsonb, FALSE),
(2, NOW() - INTERVAL '2 hours', NULL, '{"voltage": 399.1, "current": 0.2,  "temp_c": 33.4, "fault_codes": [], "connector_lock": "released"}'::jsonb, FALSE),
-- Anomalous / degrading telemetry for Charger 4 (high temp, voltage sag, fault codes)
(4, NOW() - INTERVAL '6 hours', 16, '{"voltage": 352.4, "current": 148.5, "temp_c": 78.9, "fault_codes": ["ERR_OVERHEAT", "VOLT_SAG"], "igbt_temp_c": 84.2}'::jsonb, TRUE),
(4, NOW() - INTERVAL '5 hours', 16, '{"voltage": 348.0, "current": 152.1, "temp_c": 82.3, "fault_codes": ["ERR_OVERHEAT", "COOLING_FAIL"], "igbt_temp_c": 89.5}'::jsonb, TRUE),
(4, NOW() - INTERVAL '3 hours', NULL, '{"voltage": 360.2, "current": 5.4,   "temp_c": 69.8, "fault_codes": ["WARN_THERMAL"], "igbt_temp_c": 73.1}'::jsonb, TRUE),
-- Healthy telemetry for Charger 5
(5, NOW() - INTERVAL '4 hours', 15, '{"voltage": 405.0, "current": 74.2, "temp_c": 42.1, "fault_codes": [], "grid_freq_hz": 50.01}'::jsonb, FALSE),
(5, NOW() - INTERVAL '1 hour',  NULL, '{"voltage": 404.3, "current": 0.3,  "temp_c": 34.0, "fault_codes": [], "grid_freq_hz": 50.00}'::jsonb, FALSE),
-- Anomalous telemetry for Charger 6 (Maintenance)
(6, NOW() - INTERVAL '8 hours', NULL, '{"voltage": 195.0, "current": 0.0,  "temp_c": 64.5, "fault_codes": ["GROUND_FAULT"], "relay_cycles": 14820}'::jsonb, TRUE),
-- Healthy telemetry for Charger 7, 8, 9, 10
(7, NOW() - INTERVAL '3 hours', 20, '{"voltage": 408.2, "current": 112.0, "temp_c": 44.3, "fault_codes": [], "liquid_coolant_bar": 1.8}'::jsonb, FALSE),
(8, NOW() - INTERVAL '2 hours', 21, '{"voltage": 395.6, "current": 68.5,  "temp_c": 47.8, "fault_codes": [], "humidity_pct": 58}'::jsonb, FALSE),
(9, NOW() - INTERVAL '2 hours', 25, '{"voltage": 403.0, "current": 90.2,  "temp_c": 40.5, "fault_codes": [], "firmware": "v4.2.1"}'::jsonb, FALSE),
(10, NOW() - INTERVAL '1 hour', 23, '{"voltage": 231.4, "current": 28.0,  "temp_c": 35.2, "fault_codes": [], "phase": "3-phase"}'::jsonb, FALSE);
