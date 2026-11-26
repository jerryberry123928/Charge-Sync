-- =============================================================================
-- ChargeSync: Analytical Views
-- =============================================================================

-- -----------------------------------------------------------------------------
-- View 1: station_utilization
-- Dynamically computes Total_Chargers (the derived attribute from ER.pdf),
-- available/occupied/faulty counts, total sessions, energy delivered, and
-- AI-forecasted station load.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW station_utilization AS
SELECT
    s.Station_ID,
    s.Station_Name,
    s.Location,
    s.Forecast_Load_kW,
    COUNT(DISTINCT c.Charger_ID) AS Total_Chargers,
    COUNT(DISTINCT c.Charger_ID) FILTER (WHERE c.Status = 'Available') AS Available_Chargers,
    COUNT(DISTINCT c.Charger_ID) FILTER (WHERE c.Status = 'Occupied') AS Occupied_Chargers,
    COUNT(DISTINCT c.Charger_ID) FILTER (WHERE c.Status IN ('Faulty', 'Maintenance')) AS Unavailable_Chargers,
    COUNT(DISTINCT cs.Session_ID) AS Total_Sessions,
    COALESCE(SUM(cs.Units_Consumed_kWh), 0)::NUMERIC(12, 3) AS Total_Energy_kWh,
    COALESCE(AVG(c.Failure_Prob_Score), 0)::NUMERIC(5, 4) AS Avg_Failure_Risk
FROM STATION s
LEFT JOIN CHARGER c ON c.Station_ID = s.Station_ID
LEFT JOIN CHARGING_SESSION cs ON cs.Charger_ID = c.Charger_ID
GROUP BY s.Station_ID, s.Station_Name, s.Location, s.Forecast_Load_kW
ORDER BY s.Station_ID;

-- -----------------------------------------------------------------------------
-- View 2: daily_revenue
-- Aggregates daily completed payments, transaction count, and energy billed.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW daily_revenue AS
SELECT
    DATE(p.Tx_Timestamp) AS Revenue_Date,
    COUNT(p.Payment_ID) AS Transaction_Count,
    COALESCE(SUM(p.Amount), 0)::NUMERIC(12, 2) AS Total_Revenue,
    COALESCE(SUM(cs.Units_Consumed_kWh), 0)::NUMERIC(12, 3) AS Total_Units_kWh
FROM PAYMENT p
JOIN CHARGING_SESSION cs ON cs.Session_ID = p.Session_ID
WHERE p.Payment_Status = 'Completed'
GROUP BY DATE(p.Tx_Timestamp)
ORDER BY Revenue_Date DESC;

-- -----------------------------------------------------------------------------
-- View 3: charger_health_summary
-- Combines relational charger metadata with JSONB telemetry anomaly counts.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW charger_health_summary AS
SELECT
    c.Charger_ID,
    c.Hardware_Model,
    c.Max_Power_kW,
    c.Status,
    c.Failure_Prob_Score,
    s.Station_ID,
    s.Station_Name,
    COUNT(t.Recorded_At) AS Telemetry_Points,
    COUNT(t.Recorded_At) FILTER (WHERE t.Is_Anomaly_Flag = TRUE) AS Anomaly_Count,
    MAX(t.Recorded_At) AS Last_Telemetry_At
FROM CHARGER c
JOIN STATION s ON s.Station_ID = c.Station_ID
LEFT JOIN CHARGER_TELEMETRY t ON t.Charger_ID = c.Charger_ID
GROUP BY c.Charger_ID, c.Hardware_Model, c.Max_Power_kW, c.Status,
         c.Failure_Prob_Score, s.Station_ID, s.Station_Name
ORDER BY c.Failure_Prob_Score DESC, c.Charger_ID;
