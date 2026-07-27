"""
Amazon Supply Chain Operations Platform
Synthetic Data Generation & SQL Pipeline
"""

import pandas as pd
import numpy as np
import sqlite3
import json
import os
from datetime import datetime, timedelta
import random

random.seed(42)
np.random.seed(42)

# ─── Constants ───────────────────────────────────────────────────────────────

CARRIERS = ["Amazon Logistics", "UPS", "FedEx", "USPS", "DHL"]
LANES = ["SEA→CHI", "LAX→NYC", "DFW→MIA", "CHI→ATL", "NYC→LAX", "MIA→SEA"]
REGIONS = ["West", "East", "Central", "South"]
PRODUCT_CATEGORIES = [
    "Electronics", "Apparel", "Grocery", "Beverage",
    "Household", "Pharma", "Snacks", "Frozen Foods"
]

LANE_REGION_MAP = {
    "SEA→CHI": "Central",
    "LAX→NYC": "East",
    "DFW→MIA": "South",
    "CHI→ATL": "Central",
    "NYC→LAX": "West",
    "MIA→SEA": "West",
}

LANE_ORIGIN_DEST = {
    "SEA→CHI": ("Seattle, WA", "Chicago, IL"),
    "LAX→NYC": ("Los Angeles, CA", "New York, NY"),
    "DFW→MIA": ("Dallas, TX", "Miami, FL"),
    "CHI→ATL": ("Chicago, IL", "Atlanta, GA"),
    "NYC→LAX": ("New York, NY", "Los Angeles, CA"),
    "MIA→SEA": ("Miami, FL", "Seattle, WA"),
}

# Carrier base delay rates
CARRIER_DELAY_RATES = {
    "Amazon Logistics": 0.03,
    "UPS": 0.08,
    "FedEx": 0.10,
    "USPS": 0.18,
    "DHL": 0.22,
}

# Carrier carbon per shipment (kg CO2e)
CARRIER_CARBON = {
    "Amazon Logistics": 2.1,
    "UPS": 3.4,
    "FedEx": 3.8,
    "USPS": 4.2,
    "DHL": 5.1,
}

# Lane delay modifiers
LANE_DELAY_MODIFIER = {
    "SEA→CHI": 0.35,
    "LAX→NYC": 0.12,
    "DFW→MIA": 0.10,
    "CHI→ATL": 0.09,
    "NYC→LAX": 0.11,
    "MIA→SEA": 0.14,
}

# Lane distance (miles) for carbon calc
LANE_DISTANCE = {
    "SEA→CHI": 2064,
    "LAX→NYC": 2789,
    "DFW→MIA": 1305,
    "CHI→ATL": 716,
    "NYC→LAX": 2789,
    "MIA→SEA": 3300,
}

# Cold chain categories
COLD_CHAIN_CATEGORIES = ["Grocery", "Beverage", "Frozen Foods"]

# Shelf life thresholds (days)
SHELF_LIFE = {
    "Frozen Foods": 30,
    "Grocery": 14,
    "Beverage": 60,
    "Snacks": 45,
    "Electronics": 365 * 3,
    "Apparel": 365 * 2,
    "Household": 365 * 2,
    "Pharma": 365,
}

# Base return rates by category
BASE_RETURN_RATES = {
    "Apparel": 0.28,
    "Electronics": 0.12,
    "Grocery": 0.08,
    "Beverage": 0.05,
    "Household": 0.15,
    "Pharma": 0.06,
    "Snacks": 0.04,
    "Frozen Foods": 0.09,
}

# Planned ETA by lane (hours)
LANE_ETA = {
    "SEA→CHI": 48,
    "LAX→NYC": 72,
    "DFW→MIA": 36,
    "CHI→ATL": 24,
    "NYC→LAX": 72,
    "MIA→SEA": 84,
}

# SLA thresholds per carrier (OTIF %)
CARRIER_SLA = {
    "Amazon Logistics": 97.0,
    "UPS": 94.0,
    "FedEx": 93.0,
    "USPS": 88.0,
    "DHL": 85.0,
}

# ─── Shipment Generation ──────────────────────────────────────────────────────

def generate_lot_number():
    return f"LOT-{random.randint(10000, 99999)}"

def generate_batch(category):
    return f"BATCH-{category[:3].upper()}-{random.randint(1000, 9999)}"

def generate_shipments(n=340):
    records = []
    base_date = datetime(2024, 1, 1)

    for i in range(n):
        carrier = random.choice(CARRIERS)
        lane = random.choice(LANES)
        region = LANE_REGION_MAP[lane]
        origin, destination = LANE_ORIGIN_DEST[lane]
        category = random.choice(PRODUCT_CATEGORIES)

        planned_eta = LANE_ETA[lane]
        order_value = round(random.uniform(8, 450), 2)

        # Delay calculation
        base_delay_prob = CARRIER_DELAY_RATES[carrier]
        lane_delay_prob = LANE_DELAY_MODIFIER[lane]
        combined_prob = min(base_delay_prob + lane_delay_prob * 0.5, 0.65)

        is_delayed = random.random() < combined_prob
        delay_hours = 0
        if is_delayed:
            delay_hours = round(np.random.exponential(scale=18), 1)
            delay_hours = min(delay_hours, 120)

        actual_eta = planned_eta + delay_hours

        # Status
        if delay_hours == 0:
            status = "On Track"
        elif delay_hours < 12:
            status = "At Risk"
        elif delay_hours < 48:
            status = "Delayed"
        else:
            status = "Critical"

        # Temperature status
        temp_breached = False
        if category in COLD_CHAIN_CATEGORIES and is_delayed:
            temp_breached = random.random() < 0.12
        temperature_status = "Breached" if temp_breached else "Compliant"

        if temp_breached:
            status = "Critical"

        # Shelf life
        total_shelf = SHELF_LIFE[category]
        shelf_remaining = total_shelf - (delay_hours / 24) * (1.5 if is_delayed else 1.0)
        shelf_remaining = max(0, round(shelf_remaining, 1))

        production_date = base_date - timedelta(days=random.randint(1, total_shelf // 2))
        expiry_date = production_date + timedelta(days=total_shelf)

        # Return rate
        base_rr = BASE_RETURN_RATES[category]
        computed_rr = min(base_rr + (delay_hours * 0.008), 0.65)

        # Refund type
        if temp_breached:
            refund_type = "Cold Chain Write-off"
        elif order_value < 25:
            refund_type = "Returnless Refund"
        elif order_value <= 100 and delay_hours > 48:
            refund_type = "Replacement Shipment"
        elif order_value > 100 and delay_hours > 48:
            refund_type = "Physical Return"
        else:
            refund_type = None

        created_at = base_date + timedelta(
            hours=random.randint(0, 24 * 60)
        )

        # Carbon footprint
        carbon = CARRIER_CARBON[carrier] * (LANE_DISTANCE[lane] / 1000) * (1 + delay_hours * 0.01)

        records.append({
            "shipment_id": f"SHP-{100000 + i}",
            "carrier": carrier,
            "lane": lane,
            "origin": origin,
            "destination": destination,
            "region": region,
            "product_category": category,
            "order_value": order_value,
            "planned_eta_hours": planned_eta,
            "actual_eta_hours": round(actual_eta, 1),
            "status": status,
            "delay_hours": round(delay_hours, 1),
            "temperature_status": temperature_status,
            "batch_lot_number": generate_lot_number(),
            "batch_id": generate_batch(category),
            "production_date": production_date.strftime("%Y-%m-%d"),
            "expiry_date": expiry_date.strftime("%Y-%m-%d"),
            "shelf_life_remaining_days": shelf_remaining,
            "return_rate": round(computed_rr, 4),
            "refund_type": refund_type,
            "carbon_kg": round(carbon, 2),
            "created_at": created_at.strftime("%Y-%m-%d %H:%M:%S"),
        })

    return pd.DataFrame(records)


# ─── Carrier Master ───────────────────────────────────────────────────────────

def generate_carriers():
    records = []
    for carrier in CARRIERS:
        delay_rate = CARRIER_DELAY_RATES[carrier]
        otif = round((1 - delay_rate) * 100, 1)
        records.append({
            "carrier_id": f"CAR-{CARRIERS.index(carrier)+1:03d}",
            "carrier_name": carrier,
            "sla_threshold": CARRIER_SLA[carrier],
            "base_delay_rate": delay_rate,
            "current_otif": otif,
            "carbon_per_shipment_kg": CARRIER_CARBON[carrier],
            "breach_count": 0,
            "stress_level": 0,
        })
    return pd.DataFrame(records)


# ─── Inventory ────────────────────────────────────────────────────────────────

def generate_inventory():
    centers = ["FC-SEA", "FC-LAX", "FC-DFW", "FC-CHI", "FC-NYC", "FC-MIA"]
    records = []
    for fc in centers:
        for cat in PRODUCT_CATEGORIES:
            reorder_pt = random.randint(50, 200)
            safety_stock = int(reorder_pt * 0.4)
            stock_on_hand = random.randint(safety_stock - 20, reorder_pt * 3)
            stock_in_transit = random.randint(0, 100)
            stock_on_order = random.randint(0, 150)
            daily_demand = random.randint(10, 60)
            days_of_supply = round(stock_on_hand / max(daily_demand, 1), 1)
            records.append({
                "fc_id": fc,
                "sku_category": cat,
                "stock_on_hand": max(0, stock_on_hand),
                "stock_in_transit": stock_in_transit,
                "stock_on_order": stock_on_order,
                "reorder_point": reorder_pt,
                "safety_stock": safety_stock,
                "daily_demand": daily_demand,
                "days_of_supply": days_of_supply,
                "fill_rate": round(min(stock_on_hand / max(daily_demand * 7, 1), 1.0) * 100, 1),
            })
    return pd.DataFrame(records)


# ─── Suppliers ────────────────────────────────────────────────────────────────

def generate_suppliers():
    supplier_names = [
        "Apex Manufacturing", "GreenLeaf Organics", "TechSource Co",
        "FastFab Industries", "ColdPeak Logistics", "BioPharm Ltd",
        "SnackWorld Inc", "HouseCraft Supply", "FreshFarm Co",
        "PolarChain Cold Storage", "ElectroHub Global", "StyleCraft Apparel"
    ]
    records = []
    for i, name in enumerate(supplier_names):
        category = PRODUCT_CATEGORIES[i % len(PRODUCT_CATEGORIES)]
        on_time_rate = round(random.uniform(78, 99), 1)
        lead_time_avg = round(random.uniform(3, 21), 1)
        lead_time_var = round(random.uniform(0.5, 5), 1)
        defect_rate = round(random.uniform(0.5, 8), 2)
        esg_score = round(random.uniform(45, 98), 1)
        fsma = random.choice([True, True, True, False])
        fda = random.choice([True, True, False])
        gfsi = random.choice([True, False])
        organic = category in ["Grocery", "Snacks"] and random.choice([True, False])
        cert_expiry = (datetime.now() + timedelta(days=random.randint(-30, 365))).strftime("%Y-%m-%d")
        recall_risk = round(random.uniform(1, 25), 1)

        otif_score = on_time_rate * 0.35
        lead_score = max(0, (21 - lead_time_avg) / 21 * 100) * 0.30
        cost_score = random.uniform(60, 95) * 0.20
        comp_score = (100 if fsma and fda else 60) * 0.15
        total_score = otif_score + lead_score + cost_score + comp_score

        if total_score >= 85:
            risk_tier = "Preferred"
        elif total_score >= 70:
            risk_tier = "Acceptable"
        elif total_score >= 55:
            risk_tier = "At Risk"
        else:
            risk_tier = "Critical"

        records.append({
            "supplier_id": f"SUP-{i+1:03d}",
            "supplier_name": name,
            "category": category,
            "on_time_rate": on_time_rate,
            "lead_time_avg": lead_time_avg,
            "lead_time_variability": lead_time_var,
            "defect_rate": defect_rate,
            "sla_threshold": 92.0,
            "compliance_status": "Compliant" if on_time_rate >= 92 else "Non-Compliant",
            "risk_tier": risk_tier,
            "esg_score": esg_score,
            "fsma_compliant": fsma,
            "fda_registered": fda,
            "gfsi_certified": gfsi,
            "organic_certified": organic,
            "cert_expiry_date": cert_expiry,
            "recall_risk_score": recall_risk,
            "total_scorecard": round(total_score, 1),
        })
    return pd.DataFrame(records)


# ─── Returns ──────────────────────────────────────────────────────────────────

def generate_returns(shipments_df):
    delay_df = shipments_df[shipments_df["delay_hours"] > 48].copy()
    records = []
    for _, row in delay_df.iterrows():
        if row["refund_type"] is None:
            continue
        cost = 0
        if row["refund_type"] == "Cold Chain Write-off":
            cost = row["order_value"] + 45
        elif row["refund_type"] == "Returnless Refund":
            cost = row["order_value"]
        elif row["refund_type"] == "Replacement Shipment":
            cost = row["order_value"] * 0.6
        elif row["refund_type"] == "Physical Return":
            cost = 12
        records.append({
            "return_id": f"RET-{row['shipment_id']}",
            "shipment_id": row["shipment_id"],
            "order_value": row["order_value"],
            "category": row["product_category"],
            "delay_hours": row["delay_hours"],
            "refund_type": row["refund_type"],
            "status": "Processed" if random.random() > 0.3 else "Pending",
            "cost": round(cost, 2),
            "processing_days": random.randint(1, 5),
        })
    return pd.DataFrame(records)


# ─── Lots ────────────────────────────────────────────────────────────────────

def generate_lots(shipments_df):
    records = []
    for _, row in shipments_df.iterrows():
        records.append({
            "lot_id": row["batch_lot_number"],
            "batch_id": row["batch_id"],
            "shipment_id": row["shipment_id"],
            "category": row["product_category"],
            "production_date": row["production_date"],
            "expiry_date": row["expiry_date"],
            "status": row["status"],
            "temperature_status": row["temperature_status"],
        })
    return pd.DataFrame(records)


# ─── SQLite ───────────────────────────────────────────────────────────────────

def build_database(shipments, carriers, inventory, suppliers, returns, lots):
    db_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "shipment_data.sqlite")
    if os.path.exists(db_path):
        os.remove(db_path)
    conn = sqlite3.connect(db_path)
    shipments.to_sql("shipments", conn, index=False)
    carriers.to_sql("carriers", conn, index=False)
    inventory.to_sql("inventory", conn, index=False)
    suppliers.to_sql("suppliers", conn, index=False)
    returns.to_sql("returns", conn, index=False)
    lots.to_sql("lots", conn, index=False)
    conn.commit()
    return conn


# ─── JSON Constants Export ────────────────────────────────────────────────────

def export_dashboard_json(conn, shipments, carriers, inventory, suppliers, returns):
    def q(sql):
        return pd.read_sql_query(sql, conn).to_dict(orient="records")

    # OTIF by carrier
    otif_by_carrier = q("""
        SELECT carrier,
               COUNT(*) as total,
               SUM(CASE WHEN delay_hours = 0 THEN 1 ELSE 0 END) as on_time,
               ROUND(SUM(CASE WHEN delay_hours = 0 THEN 1.0 ELSE 0 END) / COUNT(*) * 100, 1) as otif_pct,
               ROUND(AVG(delay_hours), 1) as avg_delay_hours
        FROM shipments GROUP BY carrier ORDER BY otif_pct DESC
    """)

    # Delay by lane
    delay_by_lane = q("""
        SELECT lane,
               COUNT(*) as total,
               ROUND(AVG(delay_hours), 1) as avg_delay_hours,
               ROUND(SUM(CASE WHEN delay_hours > 0 THEN 1.0 ELSE 0 END) / COUNT(*) * 100, 1) as delay_rate_pct
        FROM shipments GROUP BY lane ORDER BY avg_delay_hours DESC
    """)

    # Return rate by category
    return_rate_by_cat = q("""
        SELECT product_category,
               ROUND(AVG(return_rate) * 100, 1) as avg_return_rate_pct,
               COUNT(*) as shipment_count
        FROM shipments GROUP BY product_category ORDER BY avg_return_rate_pct DESC
    """)

    # Cold chain by carrier
    cold_chain = q("""
        SELECT carrier, lane,
               SUM(CASE WHEN temperature_status = 'Breached' THEN 1 ELSE 0 END) as breach_count,
               COUNT(*) as total
        FROM shipments WHERE product_category IN ('Grocery','Beverage','Frozen Foods')
        GROUP BY carrier, lane ORDER BY breach_count DESC
    """)

    # Exceptions > 48hr
    exceptions = q("""
        SELECT shipment_id, carrier, lane, product_category, order_value,
               planned_eta_hours, actual_eta_hours, delay_hours, status,
               temperature_status, shelf_life_remaining_days
        FROM shipments WHERE delay_hours > 48 ORDER BY delay_hours DESC LIMIT 50
    """)

    # Region delay
    region_delay = q("""
        SELECT region,
               COUNT(*) as total_shipments,
               ROUND(AVG(delay_hours), 1) as avg_delay,
               SUM(CASE WHEN status IN ('Delayed','Critical') THEN 1 ELSE 0 END) as delayed_count
        FROM shipments GROUP BY region
    """)

    # Inventory reorder alerts
    reorder_alerts = q("""
        SELECT fc_id, sku_category, stock_on_hand, reorder_point, safety_stock, days_of_supply,
               CASE WHEN stock_on_hand < safety_stock THEN 'Critical'
                    WHEN stock_on_hand < reorder_point THEN 'Reorder'
                    ELSE 'Healthy' END as status
        FROM inventory WHERE stock_on_hand < reorder_point ORDER BY days_of_supply ASC
    """)

    # Refund summary
    refund_summary = q("""
        SELECT refund_type,
               COUNT(*) as count,
               ROUND(SUM(cost), 2) as total_cost,
               ROUND(AVG(cost), 2) as avg_cost
        FROM returns GROUP BY refund_type
    """)

    # Carbon by carrier
    carbon = q("""
        SELECT carrier,
               ROUND(AVG(carbon_kg), 2) as avg_carbon_kg,
               ROUND(SUM(carbon_kg), 2) as total_carbon_kg
        FROM shipments GROUP BY carrier ORDER BY avg_carbon_kg ASC
    """)

    # Supplier scorecard
    supplier_scores = q("""
        SELECT supplier_name, category, on_time_rate, lead_time_avg,
               defect_rate, risk_tier, esg_score, compliance_status, total_scorecard
        FROM suppliers ORDER BY total_scorecard DESC
    """)

    # Fill rate by FC
    fill_rate = q("""
        SELECT fc_id, ROUND(AVG(fill_rate), 1) as avg_fill_rate,
               SUM(CASE WHEN stock_on_hand < safety_stock THEN 1 ELSE 0 END) as critical_skus
        FROM inventory GROUP BY fc_id ORDER BY avg_fill_rate DESC
    """)

    # Compute overall KPIs
    total = len(shipments)
    on_track = len(shipments[shipments["status"] == "On Track"])
    at_risk = len(shipments[shipments["status"] == "At Risk"])
    delayed = len(shipments[shipments["status"] == "Delayed"])
    critical = len(shipments[shipments["status"] == "Critical"])
    otif = round(on_track / total * 100, 1)
    avg_delay = round(shipments["delay_hours"].mean(), 1)
    cold_breaches = len(shipments[shipments["temperature_status"] == "Breached"])
    rev_at_risk = round(shipments[shipments["status"].isin(["At Risk", "Delayed", "Critical"])]["order_value"].sum(), 2)
    refund_liability = round(returns["cost"].sum(), 2)
    avg_return_rate = round(shipments["return_rate"].mean() * 100, 1)

    dashboard_data = {
        "generated_at": datetime.now().isoformat(),
        "simulation_parameters": {
            "carrier_delay_rates": CARRIER_DELAY_RATES,
            "carrier_sla_thresholds": CARRIER_SLA,
            "carrier_carbon_kg": CARRIER_CARBON,
            "lane_delay_modifiers": LANE_DELAY_MODIFIER,
            "lane_eta_hours": LANE_ETA,
            "lane_distances_miles": LANE_DISTANCE,
            "shelf_life_days": SHELF_LIFE,
            "base_return_rates": BASE_RETURN_RATES,
            "cold_chain_categories": COLD_CHAIN_CATEGORIES,
            "cold_chain_breach_prob": 0.12,
            "at_risk_to_delayed_prob": 0.15,
            "delayed_recovery_prob": 0.20,
            "refund_thresholds": {
                "returnless_max": 25,
                "replacement_max": 100,
                "replacement_delay_trigger_hours": 48,
                "physical_return_delay_trigger_hours": 48,
            },
            "financial_constants": {
                "physical_return_processing_cost": 12,
                "cold_chain_disposal_cost": 45,
                "expedite_reroute_cost": 28,
            },
        },
        "amazon_benchmarks": {
            "steady_state_otif": 97.5,
            "peak_season_otif_floor": 89.0,
            "avg_delay_hours_threshold": 18,
            "exception_rate_steady": 2.1,
            "exception_rate_peak": 8.4,
            "last_mile_failure_steady": 3.2,
            "last_mile_failure_peak": 11.8,
            "return_rate_steady_min": 5,
            "return_rate_steady_max": 8,
            "return_rate_post_holiday_min": 15,
            "return_rate_post_holiday_max": 20,
            "returnless_refund_rate_steady": 35,
            "returnless_refund_rate_peak": 50,
            "avg_refund_initiation_steady_hrs": 24,
            "avg_refund_initiation_peak_hrs": 12,
            "annotated_events": [
                {"label": "Prime Day 2023", "otif_impact": -34, "description": "Last-mile spike 34%"},
                {"label": "2021 Port Congestion", "otif_impact": -18, "description": "8-week lead time extension"},
                {"label": "Amazon Logistics Launch", "otif_impact": 8, "description": "Carrier dependency reduced"},
                {"label": "2022 Peak Season", "otif_impact": -12, "description": "Exception rate 8.4%"},
            ]
        },
        "seasonality": {
            "Grocery": {"Thanksgiving": 0.45},
            "Beverage": {"Christmas": 0.38, "Summer": 0.52},
            "Snacks": {"Summer": 0.28},
            "Frozen Foods": {"New Year": 0.22},
        },
        "initial_kpis": {
            "total_shipments": total,
            "on_track": on_track,
            "at_risk": at_risk,
            "delayed": delayed,
            "critical": critical,
            "otif_pct": otif,
            "avg_delay_hours": avg_delay,
            "cold_chain_breaches": cold_breaches,
            "revenue_at_risk": rev_at_risk,
            "refund_liability": refund_liability,
            "avg_return_rate_pct": avg_return_rate,
        },
        "otif_by_carrier": otif_by_carrier,
        "delay_by_lane": delay_by_lane,
        "return_rate_by_category": return_rate_by_cat,
        "cold_chain_breaches": cold_chain,
        "top_exceptions": exceptions,
        "region_delay": region_delay,
        "reorder_alerts": reorder_alerts,
        "refund_summary": refund_summary,
        "carbon_by_carrier": carbon,
        "supplier_scorecard": supplier_scores,
        "fill_rate_by_fc": fill_rate,
    }

    json_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "dashboard_data.json")
    with open(json_path, "w") as f:
        json.dump(dashboard_data, f, indent=2, default=str)

    print("✓ dashboard_data.json written")


# ─── Main ─────────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    print("Generating shipments...")
    shipments = generate_shipments(340)
    print(f"  {len(shipments)} shipment records")

    print("Generating carriers...")
    carriers = generate_carriers()

    print("Generating inventory...")
    inventory = generate_inventory()

    print("Generating suppliers...")
    suppliers = generate_suppliers()

    print("Generating returns...")
    returns = generate_returns(shipments)
    print(f"  {len(returns)} return records")

    print("Generating lots...")
    lots = generate_lots(shipments)

    print("Building SQLite database...")
    conn = build_database(shipments, carriers, inventory, suppliers, returns, lots)
    print("  ✓ shipment_data.sqlite created")

    print("Exporting dashboard JSON...")
    export_dashboard_json(conn, shipments, carriers, inventory, suppliers, returns)

    conn.close()
    print("\n✓ All files generated successfully")
    print(f"  Shipments: {len(shipments)}")
    print(f"  Returns: {len(returns)}")
    print(f"  Inventory SKUs: {len(inventory)}")
    print(f"  Suppliers: {len(suppliers)}")

    # Quick stats
    print("\nKey Stats:")
    on_track = len(shipments[shipments["status"] == "On Track"])
    delayed = len(shipments[shipments["status"].isin(["Delayed", "Critical"])])
    otif = round(on_track / len(shipments) * 100, 1)
    print(f"  OTIF: {otif}%")
    print(f"  Delayed/Critical: {delayed}")
    breaches = len(shipments[shipments["temperature_status"] == "Breached"])
    print(f"  Cold Chain Breaches: {breaches}")
