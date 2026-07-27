-- ============================================================
-- Amazon Supply Chain Operations Platform
-- SQL Query Library
-- ============================================================

-- 1. OTIF Rate by Carrier
-- On-Time In-Full performance using GROUP BY + CASE WHEN
SELECT
    carrier,
    COUNT(*) AS total_shipments,
    SUM(CASE WHEN delay_hours = 0 THEN 1 ELSE 0 END) AS on_time_count,
    SUM(CASE WHEN delay_hours > 0 THEN 1 ELSE 0 END) AS delayed_count,
    ROUND(
        SUM(CASE WHEN delay_hours = 0 THEN 1.0 ELSE 0 END) / COUNT(*) * 100, 2
    ) AS otif_pct,
    ROUND(AVG(delay_hours), 2) AS avg_delay_hours
FROM shipments
GROUP BY carrier
ORDER BY otif_pct DESC;

-- ============================================================

-- 2. Delay Ranking by Lane
-- Window function: RANK() OVER ordered by avg delay descending
SELECT
    lane,
    ROUND(AVG(delay_hours), 2) AS avg_delay_hours,
    COUNT(*) AS total_shipments,
    SUM(CASE WHEN delay_hours > 0 THEN 1 ELSE 0 END) AS delayed_count,
    ROUND(
        SUM(CASE WHEN delay_hours > 0 THEN 1.0 ELSE 0 END) / COUNT(*) * 100, 1
    ) AS delay_rate_pct,
    RANK() OVER (ORDER BY AVG(delay_hours) DESC) AS delay_rank
FROM shipments
GROUP BY lane
ORDER BY delay_rank;

-- ============================================================

-- 3. Exception Shipments Crossing 48-Hour Threshold
-- Shipments in breach of standard SLA window
SELECT
    shipment_id,
    carrier,
    lane,
    product_category,
    order_value,
    planned_eta_hours,
    actual_eta_hours,
    delay_hours,
    status,
    temperature_status,
    shelf_life_remaining_days,
    CASE
        WHEN temperature_status = 'Breached' THEN 'Cold Chain Critical'
        WHEN delay_hours > 96               THEN 'Severe Delay'
        WHEN delay_hours > 48               THEN 'SLA Breach'
        ELSE 'Approaching'
    END AS exception_type
FROM shipments
WHERE delay_hours > 48
ORDER BY delay_hours DESC;

-- ============================================================

-- 4. Regional Delay Trend
-- Aggregate delay metrics by region
SELECT
    region,
    COUNT(*) AS total_shipments,
    ROUND(AVG(delay_hours), 2) AS avg_delay_hours,
    SUM(CASE WHEN status IN ('Delayed','Critical') THEN 1 ELSE 0 END) AS delayed_shipments,
    ROUND(
        SUM(CASE WHEN status IN ('Delayed','Critical') THEN 1.0 ELSE 0 END) / COUNT(*) * 100, 1
    ) AS delay_rate_pct,
    SUM(CASE WHEN temperature_status = 'Breached' THEN 1 ELSE 0 END) AS cold_chain_breaches
FROM shipments
GROUP BY region
ORDER BY avg_delay_hours DESC;

-- ============================================================

-- 5. Top 3 Worst-Performing Carriers (per snapshot)
-- Window function: ROW_NUMBER() OVER (PARTITION BY snapshot)
WITH carrier_stats AS (
    SELECT
        carrier,
        ROUND(
            SUM(CASE WHEN delay_hours > 0 THEN 1.0 ELSE 0 END) / COUNT(*) * 100, 2
        ) AS delay_rate,
        COUNT(*) AS total,
        'current' AS snapshot
    FROM shipments
    GROUP BY carrier
),
ranked AS (
    SELECT *,
        ROW_NUMBER() OVER (PARTITION BY snapshot ORDER BY delay_rate DESC) AS rn
    FROM carrier_stats
)
SELECT carrier, delay_rate, total, rn AS rank_worst
FROM ranked
WHERE rn <= 3;

-- ============================================================

-- 6. Shelf Life Risk Shipments
-- Delayed F&B shipments below safe shelf-life threshold
SELECT
    s.shipment_id,
    s.carrier,
    s.lane,
    s.product_category,
    s.delay_hours,
    s.shelf_life_remaining_days,
    s.expiry_date,
    s.temperature_status,
    CASE
        WHEN s.product_category = 'Frozen Foods' AND s.shelf_life_remaining_days < 6  THEN 'Critical'
        WHEN s.product_category = 'Grocery'      AND s.shelf_life_remaining_days < 2.8 THEN 'Critical'
        WHEN s.product_category = 'Beverage'     AND s.shelf_life_remaining_days < 12  THEN 'Critical'
        WHEN s.product_category = 'Snacks'       AND s.shelf_life_remaining_days < 9   THEN 'Critical'
        ELSE 'Warning'
    END AS shelf_risk_level
FROM shipments s
WHERE
    s.product_category IN ('Frozen Foods','Grocery','Beverage','Snacks')
    AND s.delay_hours > 0
    AND (
        (s.product_category = 'Frozen Foods' AND s.shelf_life_remaining_days < 6)
        OR (s.product_category = 'Grocery'   AND s.shelf_life_remaining_days < 2.8)
        OR (s.product_category = 'Beverage'  AND s.shelf_life_remaining_days < 12)
        OR (s.product_category = 'Snacks'    AND s.shelf_life_remaining_days < 9)
    )
ORDER BY shelf_life_remaining_days ASC;

-- ============================================================

-- 7. Cold Chain Breach Count by Carrier and Lane
SELECT
    carrier,
    lane,
    COUNT(*) AS cold_chain_shipments,
    SUM(CASE WHEN temperature_status = 'Breached' THEN 1 ELSE 0 END) AS breach_count,
    ROUND(
        SUM(CASE WHEN temperature_status = 'Breached' THEN 1.0 ELSE 0 END) / COUNT(*) * 100, 1
    ) AS breach_rate_pct
FROM shipments
WHERE product_category IN ('Grocery','Beverage','Frozen Foods')
GROUP BY carrier, lane
HAVING COUNT(*) > 0
ORDER BY breach_count DESC, breach_rate_pct DESC;

-- ============================================================

-- 8. Supplier SLA Compliance Rate
SELECT
    sup.supplier_name,
    sup.category,
    sup.on_time_rate,
    sup.sla_threshold,
    sup.risk_tier,
    CASE
        WHEN sup.on_time_rate >= sup.sla_threshold THEN 'Compliant'
        ELSE 'Non-Compliant'
    END AS sla_status,
    ROUND(sup.on_time_rate - sup.sla_threshold, 2) AS gap_pct
FROM suppliers sup
ORDER BY sla_status ASC, gap_pct ASC;

-- ============================================================

-- 9. Return Rate by Product Category
SELECT
    product_category,
    COUNT(*) AS shipment_count,
    ROUND(AVG(return_rate) * 100, 2) AS avg_return_rate_pct,
    ROUND(MAX(return_rate) * 100, 2) AS max_return_rate_pct,
    SUM(CASE WHEN return_rate > 0.20 THEN 1 ELSE 0 END) AS high_risk_shipments
FROM shipments
GROUP BY product_category
ORDER BY avg_return_rate_pct DESC;

-- ============================================================

-- 10. Refund Liability Total by Refund Type
SELECT
    refund_type,
    COUNT(*) AS refund_count,
    ROUND(SUM(cost), 2) AS total_cost,
    ROUND(AVG(cost), 2) AS avg_cost_per_refund,
    ROUND(SUM(cost) / (SELECT SUM(cost) FROM returns) * 100, 1) AS pct_of_total_liability
FROM returns
GROUP BY refund_type
ORDER BY total_cost DESC;

-- ============================================================

-- 11. Lot Traceability Query
-- Given a lot number, return all active shipments containing that lot
-- Replace :lot_number with the target LOT ID at runtime
SELECT
    l.lot_id,
    l.batch_id,
    s.shipment_id,
    s.carrier,
    s.lane,
    s.origin,
    s.destination,
    s.product_category,
    s.status,
    s.temperature_status,
    s.shelf_life_remaining_days,
    s.expiry_date,
    s.delay_hours,
    s.actual_eta_hours
FROM lots l
JOIN shipments s ON l.shipment_id = s.shipment_id
WHERE l.lot_id = 'LOT-12345'  -- parameterized at runtime
  AND s.status NOT IN ('Delivered')
ORDER BY s.delay_hours DESC;

-- ============================================================

-- 12. Inventory Reorder Alerts
-- SKUs where stock on hand is below reorder point
SELECT
    fc_id,
    sku_category,
    stock_on_hand,
    stock_in_transit,
    stock_on_order,
    reorder_point,
    safety_stock,
    days_of_supply,
    fill_rate,
    CASE
        WHEN stock_on_hand < safety_stock   THEN 'Critical — Below Safety Stock'
        WHEN stock_on_hand < reorder_point  THEN 'Reorder Now'
        ELSE 'Approaching Reorder'
    END AS alert_level
FROM inventory
WHERE stock_on_hand < reorder_point
ORDER BY days_of_supply ASC, stock_on_hand ASC;

-- ============================================================

-- 13. Carbon Footprint per Shipment by Carrier and Lane
SELECT
    carrier,
    lane,
    COUNT(*) AS shipments,
    ROUND(AVG(carbon_kg), 2) AS avg_carbon_kg,
    ROUND(SUM(carbon_kg), 2) AS total_carbon_kg,
    ROUND(AVG(carbon_kg) * (
        SELECT AVG(carbon_kg) FROM shipments s2
        WHERE s2.carrier = 'Amazon Logistics'
    ), 2) AS indexed_to_amazon_logistics
FROM shipments
GROUP BY carrier, lane
ORDER BY avg_carbon_kg ASC;

-- ============================================================

-- 14. Fill Rate by Fulfillment Center
SELECT
    fc_id,
    COUNT(*) AS sku_count,
    ROUND(AVG(fill_rate), 1) AS avg_fill_rate_pct,
    SUM(CASE WHEN stock_on_hand < safety_stock  THEN 1 ELSE 0 END) AS stockout_risk_skus,
    SUM(CASE WHEN stock_on_hand < reorder_point THEN 1 ELSE 0 END) AS reorder_needed_skus,
    ROUND(SUM(daily_demand * 7), 0) AS weekly_demand_units,
    ROUND(SUM(stock_on_hand), 0) AS total_stock_on_hand
FROM inventory
GROUP BY fc_id
ORDER BY avg_fill_rate_pct DESC;

-- ============================================================

-- 15. MAPE Calculation: Forecast vs Actual Intake Rate
-- Simulated using planned vs actual ETA as proxy for forecast accuracy
WITH forecast_actual AS (
    SELECT
        carrier,
        lane,
        planned_eta_hours AS forecast_value,
        actual_eta_hours AS actual_value,
        ABS(actual_eta_hours - planned_eta_hours) AS abs_error,
        CASE
            WHEN planned_eta_hours > 0
            THEN ABS(actual_eta_hours - planned_eta_hours) / planned_eta_hours
            ELSE 0
        END AS abs_pct_error
    FROM shipments
)
SELECT
    carrier,
    lane,
    COUNT(*) AS sample_size,
    ROUND(AVG(abs_pct_error) * 100, 2) AS mape_pct,
    ROUND(AVG(abs_error), 2) AS mae_hours,
    ROUND(SQRT(AVG(abs_error * abs_error)), 2) AS rmse_hours
FROM forecast_actual
GROUP BY carrier, lane
ORDER BY mape_pct DESC;
