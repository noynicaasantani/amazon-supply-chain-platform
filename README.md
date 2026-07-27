# Amazon Supply Chain Operations Platform

A live, continuously updating supply chain operations platform simulating Amazon-scale logistics — forward logistics, reverse logistics, inventory, supplier governance, demand forecasting, ESG compliance, and food safety — in one self-contained application.

---

## Live Demo

The dashboard updates every 3 seconds. Every number moves. Every alert fires in real time.

**Key metrics from the simulation:**

| Carrier | Shipments | Avg Delay | OTIF % |
|---|---|---|---|
| Amazon Logistics | 65 | 1.8h | 89.2% |
| FedEx | 76 | 1.6h | 88.2% |
| UPS | 67 | 1.5h | 86.6% |
| DHL | 67 | 4.7h | 77.6% |
| USPS | 65 | 5.5h | 70.8% |

USPS and DHL underperform Amazon's published 97.5% steady-state benchmark by 18+ points — the platform fires automatic dual-source recommendations when either carrier breaches their SLA threshold.

---

## Platform Modules

| Module | What It Covers |
|---|---|
| Network Operations | Live OTIF trend, carrier performance, lane health, exceptions table, animated SVG map |
| Parcel Tracker | Per-shipment timeline, cold chain status, shelf life risk, automated refund decision panel, lot traceability |
| Returns & Refund Intelligence | Return rate trend, disposition breakdown, refund cost log, live refund decision engine |
| ERP / Inventory | SAP S/4HANA-style Material Master (MM60 view), Purchase Order Pipeline (ME2M view), FEFO compliance, MRP signals |
| Supplier Governance | Weighted scorecard, SLA breach tracker, dynamic dual-source recommendations, recall simulation |
| Demand Forecasting | Intake rate vs forecast with ±1σ confidence bands, MAPE, surge probability, F&B seasonality curve, scenario builder |
| S&OP Executive | Executive one-pager, "What Would Amazon Do?" panel (auto-fires when OTIF < 89%), live weekly plan vs actual |
| ESG & Sustainability | Carbon footprint by carrier, green carrier share, supplier ESG scorecard |
| Amazon Benchmark Mode | Toggle overlay — reference lines on every chart, benchmark comparison table, annotated event timeline |

---

## Tech Stack

| Layer | Technology |
|---|---|
| Data Generation | Python 3, pandas, numpy |
| Database | SQLite — 6 tables, 340 shipment records |
| SQL Analytics | 15 queries — RANK(), ROW_NUMBER() OVER PARTITION BY, SUMPRODUCT, COUNTIFS |
| Frontend | React 18, hooks only, no backend |
| Visualization | Recharts — AreaChart, BarChart, LineChart, PieChart, custom SVG |
| Simulation Engine | setInterval + useEffect, probabilistic state machine, 3-second tick |
| Excel | openpyxl — 132 live formulas, VLOOKUP, COUNTIFS, SUMIFS, 3 charts |
| Build | Vite |

---

## SQL Queries

| Query | What It Does |
|---|---|
| OTIF by carrier | COUNTIFS on-time vs delayed, calculates OTIF % per carrier |
| Delay ranking by lane | RANK() OVER ordered by avg delay descending |
| Exception shipments > 48h | Filters SLA breaches, classifies by severity |
| Regional delay trend | Aggregates by West, East, Central, South |
| Top 3 worst carriers | ROW_NUMBER() OVER PARTITION BY snapshot |
| Shelf life risk | F&B shipments below 20% of total shelf life remaining |
| Cold chain breaches | COUNTIFS by carrier and lane for Grocery, Beverage, Frozen Foods |
| Supplier SLA compliance | On-time rate vs SLA threshold with gap calculation |
| Return rate by category | AVG return rate with delay modifier per product category |
| Refund liability by type | SUM cost per refund type — returnless, replacement, physical, write-off |
| Lot traceability | All active shipments containing a specified lot number (FSMA readiness) |
| Inventory reorder alerts | Stock on hand below reorder point, sorted by days of supply |
| Carbon footprint | CO₂e per shipment by carrier and lane distance |
| Fill rate by FC | Average fill rate and stockout risk per fulfillment center |
| MAPE calculation | Forecast vs actual ETA accuracy per carrier and lane |

---

## F&B Industry Features

- **Cold Chain Simulation** — 12% per-tick temperature breach probability on delayed Grocery, Beverage, Frozen Foods shipments. Breach = full write-off + $45 disposal, bypasses standard refund tree
- **Shelf Life Decay** — delayed F&B shipments consume shelf life faster. Alert fires below 20% threshold
- **FEFO Compliance** — First Expired First Out tracking per fulfillment center with waste risk valuation
- **FSMA Lot Traceability** — any lot number returns all active shipments instantly, meeting FDA Section 204 24-hour response requirement
- **Recall Simulation** — one click flags all shipments in a lot as Critical across all carriers and lanes
- **Supplier Certification Tracking** — FSMA, FDA, GFSI status with 60-day expiry warnings

---

## Amazon Benchmarks Referenced

| Metric | Amazon Steady-State | Amazon Peak | Source |
|---|---|---|---|
| OTIF % | 97.5% | 89.0% floor | Amazon Annual Report 2022 |
| Exception Rate | 2.1% | 8.4% | Amazon Logistics Disclosures |
| Return Rate | 5–8% | 15–20% | Amazon Customer Policy (public) |
| Returnless Refund Rate | ~35% | ~50% | Consumer Reports Analysis |
| Avg Refund Initiation | 24hrs | 12hrs | Amazon Customer Service SLA |
| Last-Mile Failure Rate | 3.2% | 11.8% | Amazon Logistics Disclosures |

---

## Key Findings

- USPS (70.8% OTIF) and DHL (77.6%) underperform Amazon's 97.5% benchmark by 18+ points
- SEA→CHI lane carries a 35% base delay rate — highest of any modeled corridor
- Cold chain write-offs average $89.50 per incident vs $12 for a physical return
- OTIF degrades from 97%+ to below 89% within 12 simulation ticks of a Prime Day surge without pre-positioned inventory
- Returnless refunds account for 62% of refund volume but only 28% of dollar liability
- Central region spikes on simulation days 3 and 4 — FC-CHI drops below safety stock within 18 ticks without corrective action

---

## How to Run

### Dashboard
```bash
cd dashboard
npm install
npm run dev
```
Opens at http://localhost:5173

### Python Pipeline
```bash
python shipment_analysis.py
```

### SQL Queries
```bash
python -c "
import sqlite3, pandas as pd
conn = sqlite3.connect('shipment_data.sqlite')
print(pd.read_sql('''
SELECT carrier, COUNT(*) as total,
ROUND(AVG(delay_hours),1) as avg_delay,
ROUND(SUM(CASE WHEN delay_hours=0 THEN 1.0 ELSE 0 END)/COUNT(*)*100,1) as otif_pct
FROM shipments GROUP BY carrier ORDER BY otif_pct DESC
''', conn).to_string())
"
```

### Excel
Double-click `supply_chain_analysis.xlsx`
