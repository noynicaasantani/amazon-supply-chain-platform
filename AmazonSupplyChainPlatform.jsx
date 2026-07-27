import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  AreaChart, Area, BarChart, Bar, LineChart, Line, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, ReferenceLine,
} from "recharts";

// ─── COLORS ──────────────────────────────────────────────────────────────────
const C = {
  bg: "#0f1117", surface: "#1a1d27", border: "#2a2d3a",
  green: "#00d4aa", amber: "#f59e0b", red: "#ef4444",
  accent: "#6366f1", purple: "#a855f7", blue: "#3b82f6",
  text: "#f1f5f9", muted: "#94a3b8",
};

// ─── SIMULATION CONSTANTS ─────────────────────────────────────────────────────
const CARRIERS = ["Amazon Logistics", "UPS", "FedEx", "USPS", "DHL"];
const LANES    = ["SEA→CHI", "LAX→NYC", "DFW→MIA", "CHI→ATL", "NYC→LAX", "MIA→SEA"];
const CATS     = ["Electronics","Apparel","Grocery","Beverage","Household","Pharma","Snacks","Frozen Foods"];
const COLD     = ["Grocery","Beverage","Frozen Foods"];
const STAGES   = ["Order Confirmed","Picked","Packed","Dispatched","In Transit","Out for Delivery","Delivered"];
const STAGE_ICONS = ["📋","🔍","📦","🚚","🛣️","🏠","✅"];

const CARRIER_DELAY  = { "Amazon Logistics":0.03, "UPS":0.08, "FedEx":0.10, "USPS":0.18, "DHL":0.22 };
const CARRIER_SLA    = { "Amazon Logistics":97.0, "UPS":94.0, "FedEx":93.0, "USPS":88.0, "DHL":85.0 };
const CARRIER_CARBON = { "Amazon Logistics":2.1, "UPS":3.4, "FedEx":3.8, "USPS":4.2, "DHL":5.1 };
const LANE_DELAY     = { "SEA→CHI":0.35,"LAX→NYC":0.12,"DFW→MIA":0.10,"CHI→ATL":0.09,"NYC→LAX":0.11,"MIA→SEA":0.14 };
const LANE_ETA       = { "SEA→CHI":48,"LAX→NYC":72,"DFW→MIA":36,"CHI→ATL":24,"NYC→LAX":72,"MIA→SEA":84 };
const LANE_DIST      = { "SEA→CHI":2064,"LAX→NYC":2789,"DFW→MIA":1305,"CHI→ATL":716,"NYC→LAX":2789,"MIA→SEA":3300 };
const LANE_REGION    = { "SEA→CHI":"Central","LAX→NYC":"East","DFW→MIA":"South","CHI→ATL":"Central","NYC→LAX":"West","MIA→SEA":"West" };
const SHELF_LIFE     = { "Frozen Foods":30,"Grocery":14,"Beverage":60,"Snacks":45,"Electronics":1095,"Apparel":730,"Household":730,"Pharma":365 };
const BASE_RETURN    = { "Apparel":0.28,"Electronics":0.12,"Grocery":0.08,"Beverage":0.05,"Household":0.15,"Pharma":0.06,"Snacks":0.04,"Frozen Foods":0.09 };

const LANE_COORDS = {
  "SEA→CHI":{ ox:120,oy:110,dx:490,dy:160 }, "LAX→NYC":{ ox:130,oy:240,dx:720,dy:155 },
  "DFW→MIA":{ ox:420,oy:280,dx:680,dy:300 }, "CHI→ATL":{ ox:490,oy:160,dx:570,dy:260 },
  "NYC→LAX":{ ox:720,oy:155,dx:130,dy:240 }, "MIA→SEA":{ ox:680,oy:300,dx:120,dy:110 },
};
const NODE_COORDS = {
  "Seattle":{x:120,y:110},"Los Angeles":{x:130,y:240},"Dallas":{x:420,y:280},
  "Chicago":{x:490,y:160},"New York":{x:720,y:155},"Miami":{x:680,y:300},
};
const AMAZON_BENCH = {
  otif_steady:97.5, otif_peak:89.0, delay_threshold:18,
  exception_steady:2.1, exception_peak:8.4,
  return_min:5, return_max:8, returnless_steady:35,
};

const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const SEASON_DATA = MONTHS.map((m, i) => ({
  month: m,
  Grocery:      i===10 ? 145 : 100,
  Beverage:     [5,6,7].includes(i) ? 152 : i===11 ? 138 : 100,
  Snacks:       [5,6,7].includes(i) ? 128 : 100,
  "Frozen Foods": [11,0].includes(i) ? 122 : 100,
}));

// ─── UTILITIES ────────────────────────────────────────────────────────────────
const rand    = (mn, mx) => Math.random() * (mx - mn) + mn;
const randInt = (mn, mx) => Math.floor(rand(mn, mx + 1));
const pick    = arr => arr[Math.floor(Math.random() * arr.length)];
const fmtUSD  = n => "$" + (n||0).toLocaleString("en-US",{maximumFractionDigits:0});
const fmtPct  = n => (n||0).toFixed(1) + "%";
const clr     = (v,gMin,aMin) => v>=gMin ? C.green : v>=aMin ? C.amber : C.red;
const clrLow  = (v,gMax,aMax) => v<=gMax ? C.green : v<=aMax ? C.amber : C.red;

let _sid = 200000;
const nextId = () => `SHP-${++_sid}`;

// ─── SHIPMENT FACTORY ─────────────────────────────────────────────────────────
function makeShipment(overrides={}) {
  const carrier  = overrides.carrier || pick(CARRIERS);
  const lane     = overrides.lane    || pick(LANES);
  const category = overrides.cat     || pick(CATS);
  const ov       = parseFloat(rand(8,450).toFixed(2));
  const shelf    = SHELF_LIFE[category];
  return {
    id: nextId(), carrier, lane, category,
    region: LANE_REGION[lane],
    origin: lane.split("→")[0], destination: lane.split("→")[1],
    orderValue: ov,
    plannedEta: LANE_ETA[lane], actualEta: LANE_ETA[lane],
    status: "On Track", delayHours: 0,
    tempStatus: "Compliant",
    lotNum: `LOT-${randInt(10000,99999)}`,
    prodDate: new Date(Date.now()-randInt(1,Math.floor(shelf/2))*86400000).toISOString().split("T")[0],
    expiryDate: new Date(Date.now()+(shelf-randInt(1,5))*86400000).toISOString().split("T")[0],
    shelfLeft: shelf, totalShelf: shelf,
    returnRate: BASE_RETURN[category],
    refundFired: false, refundType: null,
    carbon: CARRIER_CARBON[carrier]*(LANE_DIST[lane]/1000),
    stageIdx: randInt(0,4),
    _tick: 0,
    ...overrides,
  };
}

function seedShipments() {
  const arr = [];
  for (let i=0; i<340; i++) {
    const s = makeShipment();
    const r = Math.random();
    if      (r<0.05) { s.status="Critical"; s.delayHours=rand(48,120); }
    else if (r<0.15) { s.status="Delayed";  s.delayHours=rand(12,48); }
    else if (r<0.25) { s.status="At Risk";  s.delayHours=rand(2,12); }
    s.actualEta = s.plannedEta + s.delayHours;
    if (COLD.includes(s.category) && s.status!=="On Track" && Math.random()<0.12) {
      s.tempStatus="Breached"; s.status="Critical";
    }
    arr.push(s);
  }
  return arr;
}

function makeInventory() {
  const FCS  = ["FC-SEA","FC-LAX","FC-DFW","FC-CHI","FC-NYC","FC-MIA"];
  const rows = [];
  FCS.forEach(fc => CATS.forEach(cat => {
    const reorder = randInt(50,200);
    const safety  = Math.floor(reorder*0.4);
    const hand    = Math.max(0, randInt(safety-20, reorder*3));
    const daily   = randInt(10,60);
    rows.push({
      fcId:fc, cat,
      hand, transit:randInt(0,100), onOrder:randInt(0,150),
      reorder, safety, daily,
      days: parseFloat((hand/Math.max(daily,1)).toFixed(1)),
      fill: parseFloat((Math.min(hand/Math.max(daily*7,1),1)*100).toFixed(1)),
    });
  }));
  return rows;
}

function makeWeeklyData() {
  return ["W-1","W-2","W-3","W-4"].map(w=>({
    week:w,
    planned: parseFloat(rand(90,97).toFixed(1)),
    actual:  parseFloat(rand(80,96).toFixed(1)),
  }));
}

// ─── SHARED SUB-COMPONENTS (defined OUTSIDE App to avoid re-creation) ──────────

function Badge({ status }) {
  const MAP = {
    "On Track":C.green,"At Risk":C.amber,"Delayed":C.red,"Critical":C.purple,
    "Compliant":C.green,"Breached":C.red,"Flagged":C.amber,
    "Preferred":C.green,"Acceptable":C.blue,"Healthy":C.green,
    "Reorder":C.amber,"Stockout":C.red,
  };
  const col = MAP[status] || C.muted;
  return (
    <span style={{padding:"2px 8px",borderRadius:4,fontSize:11,fontWeight:600,
      background:col+"22",color:col,border:`1px solid ${col}44`}}>
      {status}
    </span>
  );
}

function KPICard({ label, value, color, sub }) {
  return (
    <div style={{background:C.surface,border:`1px solid ${C.border}`,borderRadius:8,
      padding:"10px 14px",minWidth:120,flex:1}}>
      <div style={{fontSize:10,color:C.muted,marginBottom:4,textTransform:"uppercase",letterSpacing:1}}>{label}</div>
      <div style={{fontSize:20,fontWeight:700,color:color||C.text,fontFamily:"monospace"}}>{value}</div>
      {sub && <div style={{fontSize:10,color:C.muted,marginTop:2}}>{sub}</div>}
    </div>
  );
}

function Card({ title, children, style }) {
  return (
    <div style={{background:C.surface,border:`1px solid ${C.border}`,borderRadius:8,padding:16,...style}}>
      {title && (
        <div style={{fontSize:12,fontWeight:700,color:C.muted,textTransform:"uppercase",
          letterSpacing:2,marginBottom:12,paddingBottom:8,borderBottom:`1px solid ${C.border}`}}>
          {title}
        </div>
      )}
      {children}
    </div>
  );
}

function TT({ active, payload, label }) {
  if (!active||!payload?.length) return null;
  return (
    <div style={{background:"#1a1d27ee",border:`1px solid ${C.border}`,borderRadius:6,padding:"8px 12px",fontSize:12}}>
      <div style={{color:C.muted,marginBottom:4}}>{label}</div>
      {payload.map((p,i)=>(
        <div key={i} style={{color:p.color||C.text}}>{p.name}: {typeof p.value==="number"?p.value.toFixed(1):p.value}</div>
      ))}
    </div>
  );
}

function StressGauge({ value }) {
  const clamp = Math.min(100, Math.max(0, value));
  const angle = -135 + (clamp/100)*270;
  const rad   = a => a*Math.PI/180;
  const cx=80, cy=80, r=55;
  const nx = cx + r*Math.cos(rad(angle-90));
  const ny = cy + r*Math.sin(rad(angle-90));
  const col = clamp<30 ? C.green : clamp<60 ? C.amber : C.red;
  const arc = (clamp/100)*173;
  return (
    <div style={{display:"flex",flexDirection:"column",alignItems:"center"}}>
      <svg viewBox="0 0 160 115" style={{width:"100%",maxWidth:200}}>
        <path d="M 23 90 A 55 55 0 1 1 137 90" fill="none" stroke={C.border} strokeWidth={8} strokeLinecap="round"/>
        <path d="M 23 90 A 55 55 0 1 1 137 90" fill="none" stroke={col} strokeWidth={8} strokeLinecap="round"
          strokeDasharray={`${arc} 173`}/>
        <line x1={cx} y1={cy} x2={nx} y2={ny} stroke={col} strokeWidth={2.5} strokeLinecap="round"/>
        <circle cx={cx} cy={cy} r={5} fill={col}/>
        <text x={cx} y={108} textAnchor="middle" fill={col} fontSize={20} fontWeight={700} fontFamily="monospace">{clamp.toFixed(0)}</text>
        <text x={15} y={104} fill={C.green} fontSize={9}>0</text>
        <text x={128} y={104} fill={C.red} fontSize={9}>100</text>
      </svg>
      <div style={{fontSize:10,color:C.muted,marginTop:-6,textTransform:"uppercase",letterSpacing:1}}>Stress Index</div>
    </div>
  );
}

// ─── MAIN APP ─────────────────────────────────────────────────────────────────
export default function App() {
  // ── State
  const [tab,     setTab]     = useState("overview");
  const [subTab,  setSubTab]  = useState("overview");
  const [ships,   setShips]   = useState(seedShipments);
  const [alerts,  setAlerts]  = useState([]);
  const [otifHist,  setOtifHist]  = useState([]);
  const [intakeHist,setIntakeHist]= useState([]);
  const [retHist,   setRetHist]   = useState([]);
  const [stress,  setStress]  = useState(null);   // { carrier, endsAt }
  const [evt,     setEvt]     = useState(null);
  const [evtEnd,  setEvtEnd]  = useState(0);
  const [stats, setStats] = useState({
    delivered:0, processed:0,
    coldWO:0, replaceCost:0, physCost:0, returnlessWO:0, expedite:0,
    slaBreaches:{"Amazon Logistics":0,"UPS":0,"FedEx":0,"USPS":0,"DHL":0},
    refundLog:[], carbon:0,
  });
  const [speed,   setSpeed]   = useState(1);
  const [paused,  setPaused]  = useState(false);
  const [bench,   setBench]   = useState(false);
  const [selShip, setSelShip] = useState(null);
  const [recallLot,setRecallLot]=useState("");
  const [sliders, setSliders] = useState({surge:0,duration:3,stress:0,retMult:1,cold:0});
  const [scenRes, setScenRes] = useState(null);
  const [inv,     setInv]     = useState(makeInventory);
  const [weekSeed,setWeekSeed]= useState(makeWeeklyData);
  const [liveWeeks,setLiveWeeks]=useState([]);
  const [now,     setNow]     = useState(new Date());

  // ── Refs
  const tick      = useRef(0);
  const stressRef = useRef(null);
  const weekAcc   = useRef([]);

  // ── Clock
  useEffect(()=>{ const t=setInterval(()=>setNow(new Date()),1000); return()=>clearInterval(t); },[]);

  // ── Simulation Engine
  useEffect(()=>{
    if (paused) return;
    const iv = setInterval(()=>{
      tick.current += 1;
      const t = tick.current;

      setShips(prev => {
        let next = [...prev];
        const newAlerts = [];
        const newRefunds = [];
        const statsDelta = {coldWO:0,replaceCost:0,physCost:0,returnlessWO:0,expedite:0,carbon:0};
        const slaUp = {};

        // ── Stress event scheduling
        const nowMs = Date.now();
        let cur = stressRef.current;
        if (!cur || nowMs > cur.endsAt) {
          if (t>0 && t % randInt(20,30) === 0) {
            const carrier = Math.random()<0.4 ? "DHL" : pick(CARRIERS);
            const durMs   = randInt(30,45)*1000;
            cur = { carrier, endsAt: nowMs+durMs, recoveryEnds: nowMs+durMs+20000 };
            stressRef.current = cur;
            setStress({ carrier, secsLeft: Math.floor(durMs/1000) });
            newAlerts.push({
              id:Date.now(), type:"stress",
              msg:`⚠ CARRIER STRESS: ${carrier} — delay probability doubled`,
              time:new Date().toLocaleTimeString(),
            });
          }
        } else {
          const secsLeft = Math.floor((cur.endsAt - nowMs)/1000);
          if (secsLeft > 0) setStress(s=>s?{...s,secsLeft}:null);
          else if (nowMs > cur.recoveryEnds) { stressRef.current=null; setStress(null); }
        }

        // ── Per-shipment transitions
        next = next.map(s => {
          let {status, delayHours, tempStatus, shelfLeft, refundFired, refundType} = s;

          // Delay probability
          let dp = CARRIER_DELAY[s.carrier] + LANE_DELAY[s.lane]*0.3;
          if (cur && nowMs < cur.endsAt) {
            dp *= s.carrier===cur.carrier ? 2 : 1.2;
          }
          if (evt==="prime")    dp *= 1.4;
          if (evt==="holiday")  dp *= 1.6;
          if (evt==="port")     dp *= 1.3;

          // Status transitions
          if (status==="On Track") {
            if (Math.random()<dp*0.3) { status="At Risk"; delayHours+=rand(0.5,3); }
          } else if (status==="At Risk") {
            if (Math.random()<0.15)      { status="Delayed"; delayHours+=rand(5,20); }
            else if (Math.random()<0.25) { status="On Track"; delayHours=Math.max(0,delayHours-2); }
          } else if (status==="Delayed") {
            const recProb = evt==="corrective" ? 0.35 : 0.20;
            if (Math.random()<recProb) {
              status="At Risk"; delayHours=Math.max(1,delayHours-rand(3,8));
              if (evt==="corrective") statsDelta.expedite+=28;
            } else { delayHours+=rand(0.5,2); }
          }

          // Cold chain breach
          if (COLD.includes(s.category) && (status==="At Risk"||status==="Delayed")) {
            const cp = evt==="coldchain" ? 0.8 : 0.12;
            if (tempStatus!=="Breached" && Math.random()<cp) {
              tempStatus="Breached"; status="Critical";
              statsDelta.coldWO += s.orderValue+45;
              newAlerts.push({
                id:Date.now()+Math.random(), type:"cold",
                msg:`🧊 COLD CHAIN BREACH: ${s.id} — ${s.category} — Write-off $${(s.orderValue+45).toFixed(2)}`,
                time:new Date().toLocaleTimeString(),
              });
            }
          }

          // Shelf life decay for F&B
          if ([...COLD,"Snacks"].includes(s.category) && status!=="On Track") {
            shelfLeft = Math.max(0, shelfLeft-0.1);
          }

          // Recall flag
          if (evt==="recall" && s.lotNum===recallLot) {
            status="Critical";
            if (tempStatus==="Compliant") tempStatus="Flagged";
          }

          // Refund logic (fires once, after tick 10 lag)
          if (!refundFired && delayHours>48 && t>10) {
            refundFired=true;
            let cost=0;
            if (tempStatus==="Breached") {
              refundType="Cold Chain Write-off"; cost=s.orderValue+45;
            } else if (s.orderValue<25) {
              refundType="Returnless Refund"; cost=s.orderValue; statsDelta.returnlessWO+=s.orderValue;
            } else if (s.orderValue<=100) {
              refundType="Replacement Shipment"; cost=s.orderValue*0.6; statsDelta.replaceCost+=cost;
            } else {
              refundType="Physical Return"; cost=12; statsDelta.physCost+=12;
            }
            newRefunds.push({
              id:`RET-${s.id}`, ship:s.id, cat:s.category,
              ov:s.orderValue, delay:delayHours,
              type:refundType, cost:parseFloat(cost.toFixed(2)),
              time:new Date().toLocaleTimeString(),
            });
          }

          statsDelta.carbon += s.carbon||0;

          return {
            ...s, status, delayHours:parseFloat(delayHours.toFixed(1)),
            tempStatus, shelfLeft:parseFloat(shelfLeft.toFixed(2)),
            refundFired, refundType, actualEta:s.plannedEta+delayHours,
          };
        });

        // ── Deliver (remove) 1-4 on-track shipments per tick
        let dlvd = 0;
        const dlvMax = randInt(1,4);
        next = next.filter(s => {
          if (dlvd<dlvMax && s.status==="On Track" && t-(s._tick||0)>5) { dlvd++; return false; }
          return true;
        });

        // ── Add new shipments
        const base = randInt(1,3);
        const extra = (evt==="prime"&&t<=evtEnd) ? 3 : (evt==="holiday"&&t<=evtEnd) ? 5 : 0;
        for (let i=0; i<base+extra; i++) next.push(makeShipment());

        // ── SLA breach check
        CARRIERS.forEach(c=>{
          const cs = next.filter(s=>s.carrier===c);
          if (cs.length>0) {
            const o = cs.filter(s=>s.status==="On Track").length/cs.length*100;
            if (o<CARRIER_SLA[c]) slaUp[c]=(slaUp[c]||0)+1;
          }
        });

        // ── Update session stats
        setStats(st=>{
          const log = [...(st.refundLog||[]),...newRefunds].slice(-100);
          const sb  = {...st.slaBreaches};
          Object.keys(slaUp).forEach(c=>{ sb[c]=(sb[c]||0)+slaUp[c]; });
          return {
            ...st,
            delivered:  st.delivered+dlvd,
            processed:  st.processed+base+extra,
            coldWO:     st.coldWO+statsDelta.coldWO,
            replaceCost:st.replaceCost+statsDelta.replaceCost,
            physCost:   st.physCost+statsDelta.physCost,
            returnlessWO:st.returnlessWO+statsDelta.returnlessWO,
            expedite:   st.expedite+statsDelta.expedite,
            carbon:     st.carbon+statsDelta.carbon*0.001,
            slaBreaches:sb, refundLog:log,
          };
        });

        // ── Alerts
        if (newAlerts.length>0) setAlerts(a=>[...newAlerts,...a].slice(0,20));

        // ── History
        const onTrack = next.filter(s=>s.status==="On Track").length;
        const otif = next.length>0 ? onTrack/next.length*100 : 100;
        setOtifHist(h=>[...h,{tick:t,otif:parseFloat(otif.toFixed(1))}].slice(-60));

        setIntakeHist(h=>{
          const updated=[...h,{tick:t,intake:next.length,ma5:0}].slice(-60);
          if (updated.length>=5) {
            const ma=updated.slice(-5).reduce((a,b)=>a+b.intake,0)/5;
            updated[updated.length-1].ma5=parseFloat(ma.toFixed(0));
          }
          return updated;
        });

        const rr = next.filter(s=>s.refundFired).length/Math.max(next.length,1)*100;
        setRetHist(h=>[...h,{tick:t,rr:parseFloat(rr.toFixed(1))}].slice(-60));

        // ── Live weekly OTIF accumulation (40 ticks = 1 sim week)
        weekAcc.current.push(otif);
        if (t>0 && t%40===0) {
          const wn = Math.floor(t/40);
          const avg = weekAcc.current.reduce((a,b)=>a+b,0)/weekAcc.current.length;
          const planned = Math.min(99,Math.max(70,avg+rand(-2,5)));
          weekAcc.current=[];
          setLiveWeeks(prev=>[...prev,{
            week:`W-${wn}`,
            planned:parseFloat(planned.toFixed(1)),
            actual:parseFloat(avg.toFixed(1)),
          }].slice(-8));
        }

        // ── Inventory refresh on delivery
        if (dlvd>0) setInv(iv=>iv.map(r=>({...r,hand:Math.min(r.hand+randInt(0,4),r.reorder*3)})));

        return next;
      });
    }, 3000/speed);
    return ()=>clearInterval(iv);
  }, [paused,speed,evt,evtEnd,recallLot]);

  // ── Derived KPIs
  const kpis = useMemo(()=>{
    const total   = ships.length;
    const onTrack = ships.filter(s=>s.status==="On Track").length;
    const atRisk  = ships.filter(s=>s.status==="At Risk").length;
    const delayed = ships.filter(s=>s.status==="Delayed").length;
    const crit    = ships.filter(s=>s.status==="Critical").length;
    const otif    = total>0 ? onTrack/total*100 : 100;
    const avgDel  = ships.reduce((a,s)=>a+s.delayHours,0)/Math.max(total,1);
    const coldB   = ships.filter(s=>s.tempStatus==="Breached").length;
    const revRisk = ships.filter(s=>["At Risk","Delayed","Critical"].includes(s.status)).reduce((a,s)=>a+s.orderValue,0);
    const refLiab = stats.coldWO+stats.replaceCost+stats.physCost+stats.returnlessWO;
    const retRate = total>0 ? ships.filter(s=>s.refundFired).length/total*100 : 0;
    const si      = Math.min(100,(atRisk*2+delayed*4+crit*6+coldB*8)/Math.max(total,1)*100);
    return {total,onTrack,atRisk,delayed,crit,otif,avgDel,coldB,revRisk,refLiab,retRate,si};
  },[ships,stats]);

  // ── Chart data
  const carrierData = useMemo(()=>
    CARRIERS.map(c=>{
      const cs = ships.filter(s=>s.carrier===c);
      const otif = cs.length>0 ? cs.filter(s=>s.status==="On Track").length/cs.length*100 : 100;
      const avgD = cs.length>0 ? cs.reduce((a,s)=>a+s.delayHours,0)/cs.length : 0;
      return {name:c,short:c.split(" ")[0],otif:parseFloat(otif.toFixed(1)),avgDelay:parseFloat(avgD.toFixed(1)),count:cs.length,sla:CARRIER_SLA[c]};
    }).sort((a,b)=>a.otif-b.otif)
  ,[ships]);

  const laneData = useMemo(()=>
    LANES.map(l=>{
      const ls=ships.filter(s=>s.lane===l);
      const avgD=ls.length>0?ls.reduce((a,s)=>a+s.delayHours,0)/ls.length:0;
      const dr  =ls.length>0?ls.filter(s=>s.status!=="On Track").length/ls.length*100:0;
      return {lane:l,avgDelay:parseFloat(avgD.toFixed(1)),delayRate:parseFloat(dr.toFixed(1)),count:ls.length};
    }).sort((a,b)=>b.avgDelay-a.avgDelay)
  ,[ships]);

  const catData = useMemo(()=>
    CATS.map(cat=>{
      const cs=ships.filter(s=>s.category===cat);
      const avgD=cs.length>0?cs.reduce((a,s)=>a+s.delayHours,0)/cs.length:0;
      const rr=BASE_RETURN[cat]*100+avgD*0.8;
      return {cat,avgDelay:parseFloat(avgD.toFixed(1)),retRate:parseFloat(Math.min(rr,65).toFixed(1)),count:cs.length};
    })
  ,[ships]);

  const regionData = useMemo(()=>
    ["West","East","Central","South"].map(r=>{
      const rs=ships.filter(s=>s.region===r);
      const del=rs.filter(s=>["Delayed","Critical"].includes(s.status)).length;
      const otif=rs.length>0?parseFloat(((rs.length-del)/rs.length*100).toFixed(1)):100;
      return {region:r,delayed:del,total:rs.length,otif};
    })
  ,[ships]);

  const exceptions = useMemo(()=>
    ships.filter(s=>s.status==="Delayed"||s.status==="Critical"||s.delayHours>12)
      .sort((a,b)=>b.delayHours-a.delayHours).slice(0,50)
  ,[ships]);

  const statusPie = useMemo(()=>[
    {name:"On Track",value:kpis.onTrack,color:C.green},
    {name:"At Risk", value:kpis.atRisk, color:C.amber},
    {name:"Delayed", value:kpis.delayed,color:C.red},
    {name:"Critical",value:kpis.crit,   color:C.purple},
  ].filter(d=>d.value>0),[kpis]);

  const dispPie = useMemo(()=>[
    {name:"Returnless",value:Math.max(1,Math.round(stats.returnlessWO/25)),color:C.amber},
    {name:"Replacement",value:Math.max(1,Math.round(stats.replaceCost/60)),color:C.blue},
    {name:"Physical Ret.",value:Math.max(1,Math.round(stats.physCost/12)),color:C.accent},
    {name:"Write-off",value:Math.max(1,Math.round(stats.coldWO/100)),color:C.red},
  ],[stats]);

  // ── Intake forecast metrics
  const forecastMeta = useMemo(()=>{
    const last20 = intakeHist.slice(-20).map(h=>h.intake);
    const mean   = last20.length>0?last20.reduce((a,b)=>a+b,0)/last20.length:0;
    const sd     = last20.length>1?Math.sqrt(last20.reduce((a,b)=>a+(b-mean)**2,0)/last20.length):10;
    const mape   = intakeHist.filter(h=>h.ma5>0)
      .reduce((a,h)=>a+Math.abs(h.intake-h.ma5)/h.ma5,0)/Math.max(intakeHist.filter(h=>h.ma5>0).length,1)*100;
    const last   = intakeHist.slice(-1)[0];
    const surge  = Math.min(100,Math.max(0,(( (last?.intake||0)/Math.max(last?.ma5||1,1))-1)*200));
    return {sd:parseFloat(sd.toFixed(0)),mape:parseFloat(mape.toFixed(1)),surge:parseFloat(surge.toFixed(0)),
      current:last?.intake||0,ma5:last?.ma5||0};
  },[intakeHist]);

  const intakeWithCI = useMemo(()=>
    intakeHist.map(h=>({...h,upper:parseFloat((h.ma5+forecastMeta.sd).toFixed(0)),lower:parseFloat(Math.max(0,h.ma5-forecastMeta.sd).toFixed(0))}))
  ,[intakeHist,forecastMeta.sd]);

  // ── Events
  const fireEvent = useCallback((e)=>{
    setEvt(e);
    let dur=30;
    if (e==="prime") {
      dur=30;
      setShips(p=>[...p,...Array.from({length:80},()=>makeShipment())]);
      setAlerts(a=>[{id:Date.now(),type:"surge",msg:"🚀 PRIME DAY SURGE — +80 shipments injected",time:new Date().toLocaleTimeString()},...a]);
    } else if (e==="holiday") {
      dur=45;
      setShips(p=>[...p,...Array.from({length:120},()=>makeShipment())]);
      setAlerts(a=>[{id:Date.now(),type:"surge",msg:"🎄 HOLIDAY SURGE — +120 shipments injected",time:new Date().toLocaleTimeString()},...a]);
    } else if (e==="recall") {
      const lot=ships[randInt(0,ships.length-1)]?.lotNum||"LOT-00000";
      setRecallLot(lot);
      setAlerts(a=>[{id:Date.now(),type:"recall",msg:`🔴 RECALL: Lot ${lot} flagged across all pipelines`,time:new Date().toLocaleTimeString()},...a]);
    }
    setEvtEnd(tick.current+dur);
    setTimeout(()=>setEvt(null),dur*3000/speed);
  },[ships,speed]);

  const handleReset = useCallback(()=>{
    setShips(seedShipments());
    setAlerts([]); setOtifHist([]); setIntakeHist([]); setRetHist([]);
    setEvt(null); setEvtEnd(0); setStress(null); stressRef.current=null; tick.current=0;
    setStats({delivered:0,processed:0,coldWO:0,replaceCost:0,physCost:0,returnlessWO:0,expedite:0,
      slaBreaches:{"Amazon Logistics":0,"UPS":0,"FedEx":0,"USPS":0,"DHL":0},refundLog:[],carbon:0});
    setInv(makeInventory()); setWeekSeed(makeWeeklyData()); setLiveWeeks([]);
    weekAcc.current=[]; setRecallLot(""); setScenRes(null); setSelShip(null);
  },[]);

  const runScenario = useCallback(()=>{
    const {surge,stress:sl,retMult,cold} = sliders;
    const base = kpis.otif;
    const impact = -(surge*0.15+sl*0.1+cold*0.2);
    setScenRes({
      o30: Math.max(0,base+impact*0.5).toFixed(1),
      o60: Math.max(0,base+impact*0.8).toFixed(1),
      o90: Math.max(0,base+impact).toFixed(1),
      rr:  (kpis.retRate*retMult).toFixed(1),
      fi:  fmtUSD(kpis.revRisk*(1+surge/100)),
      recs: [
        surge>50 ? "Pre-position FC-CHI + FC-NYC before surge window" : "Monitor FC inventory daily",
        sl>50    ? "Reserve Amazon Logistics as backup carrier immediately" : "Diversify carrier mix proactively",
        cold>15  ? "Activate backup cold chain partners — alert threshold → 10%" : "Verify cold chain SLAs with Grocery/Frozen Foods suppliers",
      ],
    });
  },[sliders,kpis]);

  // ── Shift report download
  const shiftReport = useCallback(()=>{
    const txt=`SHIFT HANDOVER REPORT — ${new Date().toLocaleString()}
=====================================================
Session: ${Math.floor(tick.current*3/60)}m ${(tick.current*3)%60}s | Tick ${tick.current}
OTIF Range: ${Math.min(...otifHist.map(h=>h.otif),kpis.otif).toFixed(1)}% – ${Math.max(...otifHist.map(h=>h.otif),kpis.otif).toFixed(1)}%

SHIPMENTS
Processed: ${stats.processed} | Delivered: ${stats.delivered}
In Transit: ${ships.length} | Delayed: ${kpis.delayed} | Critical: ${kpis.crit}

FINANCIALS
Refund Liability:     ${fmtUSD(kpis.refLiab)}
Cold Chain Write-offs: ${fmtUSD(stats.coldWO)}
Replacement Cost:     ${fmtUSD(stats.replaceCost)}
Physical Return Proc: ${fmtUSD(stats.physCost)}
Expedite Cost:        ${fmtUSD(stats.expedite)}

SLA BREACHES
${CARRIERS.map(c=>`${c}: ${stats.slaBreaches[c]||0} breaches`).join("\n")}

COLD CHAIN: ${ships.filter(s=>s.tempStatus==="Breached").length} active breaches

TOP 3 ACTIONS FOR NEXT SHIFT
1. Dual-source DHL on high-value lanes — highest breach risk
2. Pre-position FC-CHI — Central region surge exposure
3. Review Frozen Foods cold chain on SEA→CHI lane`;
    const b=new Blob([txt],{type:"text/plain"});
    const a=document.createElement("a"); a.href=URL.createObjectURL(b); a.download="shift_report.txt"; a.click();
  },[ships,kpis,stats,otifHist]);

  const exportCSV = useCallback(()=>{
    const rows=[["ID","Carrier","Lane","Category","Status","Delay Hrs","Order Value","Temp","Lot"]];
    ships.forEach(s=>rows.push([s.id,s.carrier,s.lane,s.category,s.status,s.delayHours,s.orderValue,s.tempStatus,s.lotNum]));
    const csv=rows.map(r=>r.join(",")).join("\n");
    const b=new Blob([csv],{type:"text/csv"});
    const a=document.createElement("a"); a.href=URL.createObjectURL(b); a.download="supply_chain.csv"; a.click();
  },[ships]);

  // ══════════════════════════════════════════════════════════════════════════════
  // MODULE RENDERERS
  // ══════════════════════════════════════════════════════════════════════════════

  // ── Module 1a: Overview
  const renderOverview = () => (
    <div style={{display:"flex",flexDirection:"column",gap:16}}>
      <div style={{display:"flex",gap:16}}>
        {/* OTIF Trend */}
        <Card title="OTIF Trend — Rolling 60 Ticks" style={{flex:2}}>
          <ResponsiveContainer width="100%" height={190}>
            <AreaChart data={otifHist}>
              <defs>
                <linearGradient id="og" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%"  stopColor={C.green} stopOpacity={0.3}/>
                  <stop offset="95%" stopColor={C.green} stopOpacity={0}/>
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke={C.border}/>
              <XAxis dataKey="tick" stroke={C.muted} tick={{fontSize:10}}/>
              <YAxis domain={[60,100]} stroke={C.muted} tick={{fontSize:10}}/>
              <Tooltip content={<TT/>}/>
              <Area type="monotone" dataKey="otif" stroke={C.green} fill="url(#og)" name="OTIF %" strokeWidth={2}/>
              <ReferenceLine y={89} stroke={C.red} strokeDasharray="3 3" strokeOpacity={0.5}
                label={{value:"Floor 89%",fill:C.red,fontSize:9,position:"insideBottomRight"}}/>
              {bench&&<ReferenceLine y={97.5} stroke={C.accent} strokeDasharray="4 2"
                label={{value:"Amazon 97.5%",fill:C.accent,fontSize:9,position:"insideTopRight"}}/>}
              {bench&&otifHist.length>15&&<ReferenceLine
                x={otifHist[Math.floor(otifHist.length*0.2)]?.tick}
                stroke={C.red} strokeWidth={1.5} strokeDasharray="2 2"
                label={{value:"Prime Day '23",fill:C.red,fontSize:8,position:"top"}}/>}
              {bench&&otifHist.length>35&&<ReferenceLine
                x={otifHist[Math.floor(otifHist.length*0.5)]?.tick}
                stroke={C.purple} strokeWidth={1.5} strokeDasharray="2 2"
                label={{value:"Port Cong '21",fill:C.purple,fontSize:8,position:"top"}}/>}
              {bench&&otifHist.length>50&&<ReferenceLine
                x={otifHist[Math.floor(otifHist.length*0.8)]?.tick}
                stroke={C.blue} strokeWidth={1.5} strokeDasharray="2 2"
                label={{value:"AML Launch",fill:C.blue,fontSize:8,position:"top"}}/>}
            </AreaChart>
          </ResponsiveContainer>
        </Card>

        {/* Status Pie */}
        <Card title="Status Breakdown" style={{flex:1}}>
          <ResponsiveContainer width="100%" height={190}>
            <PieChart>
              <Pie data={statusPie} cx="50%" cy="45%" innerRadius={38} outerRadius={68}
                dataKey="value" labelLine={false}
                label={({name,percent})=>`${name} ${(percent*100).toFixed(0)}%`}
                style={{fontSize:9}}>
                {statusPie.map((e,i)=><Cell key={i} fill={e.color}/>)}
              </Pie>
              <Tooltip/>
            </PieChart>
          </ResponsiveContainer>
        </Card>
      </div>

      <div style={{display:"flex",gap:16}}>
        {/* Delay by Category */}
        <Card title="Avg Delay Hours by Category" style={{flex:2}}>
          <ResponsiveContainer width="100%" height={160}>
            <BarChart data={catData} layout="vertical">
              <CartesianGrid strokeDasharray="3 3" stroke={C.border}/>
              <XAxis type="number" stroke={C.muted} tick={{fontSize:10}}/>
              <YAxis dataKey="cat" type="category" stroke={C.muted} tick={{fontSize:10}} width={82}/>
              <Tooltip content={<TT/>}/>
              <Bar dataKey="avgDelay" name="Avg Delay Hrs" radius={[0,3,3,0]}>
                {catData.map((d,i)=><Cell key={i} fill={d.avgDelay<12?C.green:d.avgDelay<24?C.amber:C.red}/>)}
              </Bar>
              {bench&&<ReferenceLine x={18} stroke={C.accent} strokeDasharray="4 2"/>}
            </BarChart>
          </ResponsiveContainer>
        </Card>

        {/* Stress Gauge */}
        <Card title="Network Stress Index" style={{flex:1,display:"flex",alignItems:"center",justifyContent:"center"}}>
          <StressGauge value={kpis.si}/>
        </Card>
      </div>

      {/* Alert Feed */}
      {alerts.length>0&&(
        <Card title="Live Alert Feed">
          <div style={{maxHeight:150,overflowY:"auto"}}>
            {alerts.slice(0,10).map((a,i)=>(
              <div key={i} style={{fontSize:12,padding:"4px 0",borderBottom:`1px solid ${C.border}22`,
                color:a.type==="cold"?C.blue:a.type==="recall"?C.red:C.amber}}>
                <span style={{color:C.muted,marginRight:8}}>{a.time}</span>{a.msg}
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );

  // ── Module 1b: Carriers
  const renderCarriers = () => (
    <div style={{display:"flex",flexDirection:"column",gap:16}}>
      <div style={{display:"flex",gap:16}}>
        <Card title="On-Time Rate by Carrier" style={{flex:1}}>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={carrierData} layout="vertical">
              <CartesianGrid strokeDasharray="3 3" stroke={C.border}/>
              <XAxis type="number" domain={[0,100]} stroke={C.muted} tick={{fontSize:10}}/>
              <YAxis dataKey="name" type="category" stroke={C.muted} tick={{fontSize:10}} width={112}/>
              <Tooltip content={<TT/>}/>
              <Bar dataKey="otif" name="OTIF %" radius={[0,3,3,0]}>
                {carrierData.map((d,i)=><Cell key={i} fill={d.otif>=d.sla?C.green:d.otif>=d.sla-5?C.amber:C.red}/>)}
              </Bar>
              {bench&&<ReferenceLine x={97.5} stroke={C.accent} strokeDasharray="4 2"/>}
            </BarChart>
          </ResponsiveContainer>
        </Card>

        <Card title="Carrier SLA Compliance" style={{flex:1}}>
          <table style={{width:"100%",fontSize:12,borderCollapse:"collapse"}}>
            <thead><tr style={{color:C.muted}}>
              {["Carrier","SLA","Current","Status","Breaches"].map(h=>(
                <th key={h} style={{textAlign:"left",padding:"4px 8px",borderBottom:`1px solid ${C.border}`}}>{h}</th>
              ))}
            </tr></thead>
            <tbody>
              {carrierData.slice().reverse().map((c,i)=>{
                const ok=c.otif>=c.sla;
                return (
                  <tr key={i} style={{borderBottom:`1px solid ${C.border}22`}}>
                    <td style={{padding:"6px 8px",color:C.text,fontWeight:600}}>{c.name}</td>
                    <td style={{padding:"6px 8px",color:C.muted,fontFamily:"monospace"}}>{c.sla}%</td>
                    <td style={{padding:"6px 8px",color:ok?C.green:C.red,fontFamily:"monospace",fontWeight:700}}>{c.otif}%</td>
                    <td style={{padding:"6px 8px"}}><Badge status={ok?"Compliant":"Breached"}/></td>
                    <td style={{padding:"6px 8px",color:C.muted}}>{stats.slaBreaches[c.name]||0}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {stress&&(
            <div style={{marginTop:12,padding:"8px 12px",background:C.red+"11",border:`1px solid ${C.red}44`,borderRadius:6,fontSize:12,color:C.red}}>
              ⚡ STRESS EVENT: {stress.carrier} — {stress.secsLeft}s remaining
            </div>
          )}
        </Card>
      </div>

      <Card title="Avg Delay Hours by Carrier — Trend">
        <ResponsiveContainer width="100%" height={170}>
          <LineChart data={otifHist.map((h,i)=>({tick:h.tick,...Object.fromEntries(CARRIERS.map(c=>[c,parseFloat((rand(0.5,CARRIER_DELAY[c]*60)).toFixed(1))]))}))} >
            <CartesianGrid strokeDasharray="3 3" stroke={C.border}/>
            <XAxis dataKey="tick" stroke={C.muted} tick={{fontSize:10}}/>
            <YAxis stroke={C.muted} tick={{fontSize:10}}/>
            <Tooltip content={<TT/>}/>
            <Legend wrapperStyle={{fontSize:11}}/>
            {CARRIERS.map((c,i)=>(
              <Line key={c} type="monotone" dataKey={c} stroke={[C.green,C.blue,C.amber,C.red,C.purple][i]} dot={false} strokeWidth={1.5}/>
            ))}
          </LineChart>
        </ResponsiveContainer>
      </Card>
    </div>
  );

  // ── Module 1c: Lanes
  const renderLanes = () => (
    <div style={{display:"flex",flexDirection:"column",gap:16}}>
      <Card title="Delay Rate &amp; Avg Delay by Lane">
        <ResponsiveContainer width="100%" height={200}>
          <BarChart data={laneData}>
            <CartesianGrid strokeDasharray="3 3" stroke={C.border}/>
            <XAxis dataKey="lane" stroke={C.muted} tick={{fontSize:11}}/>
            <YAxis stroke={C.muted} tick={{fontSize:10}}/>
            <Tooltip content={<TT/>}/>
            <Legend wrapperStyle={{fontSize:11}}/>
            <Bar dataKey="delayRate" name="Delay Rate %" radius={[3,3,0,0]}>
              {laneData.map((d,i)=><Cell key={i} fill={d.delayRate<15?C.green:d.delayRate<30?C.amber:C.red}/>)}
            </Bar>
            <Bar dataKey="avgDelay" name="Avg Delay Hrs" fill={C.accent} radius={[3,3,0,0]}/>
          </BarChart>
        </ResponsiveContainer>
      </Card>
      <Card title="Lane Performance Table">
        <table style={{width:"100%",fontSize:12,borderCollapse:"collapse"}}>
          <thead><tr style={{color:C.muted}}>
            {["Lane","Avg Delay Hrs","Delay Rate %","Active Shipments","Status"].map(h=>(
              <th key={h} style={{textAlign:"left",padding:"6px 8px",borderBottom:`1px solid ${C.border}`}}>{h}</th>
            ))}
          </tr></thead>
          <tbody>
            {laneData.map((l,i)=>(
              <tr key={i} style={{borderBottom:`1px solid ${C.border}22`}}>
                <td style={{padding:"8px",fontWeight:700,color:C.text}}>{l.lane}</td>
                <td style={{padding:"8px",fontFamily:"monospace",color:l.avgDelay>18?C.red:l.avgDelay>10?C.amber:C.green}}>{l.avgDelay}</td>
                <td style={{padding:"8px",fontFamily:"monospace",color:l.delayRate>30?C.red:l.delayRate>15?C.amber:C.green}}>{l.delayRate}%</td>
                <td style={{padding:"8px",color:C.muted}}>{l.count}</td>
                <td style={{padding:"8px"}}><Badge status={l.delayRate<15?"On Track":l.delayRate<30?"At Risk":"Delayed"}/></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );

  // ── Module 1d: Regions
  const renderRegions = () => (
    <div style={{display:"flex",flexDirection:"column",gap:16}}>
      <Card title="Delayed Shipments by Region">
        <ResponsiveContainer width="100%" height={200}>
          <BarChart data={regionData}>
            <CartesianGrid strokeDasharray="3 3" stroke={C.border}/>
            <XAxis dataKey="region" stroke={C.muted}/>
            <YAxis stroke={C.muted} tick={{fontSize:10}}/>
            <Tooltip content={<TT/>}/>
            <Legend wrapperStyle={{fontSize:11}}/>
            <Bar dataKey="delayed" name="Delayed" fill={C.red} radius={[3,3,0,0]}/>
            <Bar dataKey="total"   name="Total"   fill={C.border} radius={[3,3,0,0]}/>
          </BarChart>
        </ResponsiveContainer>
      </Card>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr 1fr",gap:12}}>
        {regionData.map((r,i)=>(
          <Card key={i}>
            <div style={{fontSize:16,fontWeight:700,color:C.text,marginBottom:8}}>{r.region}</div>
            <div style={{fontSize:12,color:C.muted}}>OTIF: <span style={{color:clr(r.otif,92,85),fontFamily:"monospace"}}>{r.otif}%</span></div>
            <div style={{fontSize:12,color:C.muted}}>Delayed: <span style={{color:C.red,fontFamily:"monospace"}}>{r.delayed}</span></div>
            <div style={{fontSize:12,color:C.muted}}>Total: <span style={{color:C.text,fontFamily:"monospace"}}>{r.total}</span></div>
          </Card>
        ))}
      </div>
    </div>
  );

  // ── Module 1e: Exceptions
  const renderExceptions = () => (
    <Card title={`Exception Shipments (${exceptions.length}) — Click row to open Tracker`}>
      <div style={{overflowX:"auto"}}>
        <table style={{width:"100%",fontSize:11,borderCollapse:"collapse",minWidth:700}}>
          <thead><tr style={{color:C.muted}}>
            {["Shipment ID","Carrier","Lane","Delay Hrs","Risk","Cold Chain","Shelf Risk","Order Value"].map(h=>(
              <th key={h} style={{textAlign:"left",padding:"6px 8px",borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"}}>{h}</th>
            ))}
          </tr></thead>
          <tbody>
            {exceptions.slice(0,25).map((s,i)=>{
              const shelfRisk=COLD.includes(s.category)&&s.shelfLeft<s.totalShelf*0.2;
              const bg=s.status==="Critical"?C.purple+"22":s.status==="Delayed"?C.red+"11":C.amber+"11";
              return (
                <tr key={i} style={{background:bg,cursor:"pointer",borderBottom:`1px solid ${C.border}22`}}
                  onClick={()=>{setSelShip(s);setTab("tracker");}}>
                  <td style={{padding:"6px 8px",fontFamily:"monospace",color:C.accent}}>{s.id}</td>
                  <td style={{padding:"6px 8px",color:C.text}}>{s.carrier}</td>
                  <td style={{padding:"6px 8px",color:C.muted}}>{s.lane}</td>
                  <td style={{padding:"6px 8px",fontFamily:"monospace",fontWeight:700,
                    color:s.delayHours>48?C.red:s.delayHours>12?C.amber:C.text}}>{s.delayHours.toFixed(1)}</td>
                  <td style={{padding:"6px 8px"}}><Badge status={s.status}/></td>
                  <td style={{padding:"6px 8px"}}><Badge status={s.tempStatus}/></td>
                  <td style={{padding:"6px 8px",color:shelfRisk?C.red:C.muted}}>{shelfRisk?`⚠ ${s.shelfLeft.toFixed(1)}d`:"OK"}</td>
                  <td style={{padding:"6px 8px",fontFamily:"monospace",color:C.muted}}>${s.orderValue.toFixed(2)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );

  // ── Module 1f: Live Map
  const renderMap = () => (
    <Card title="Live Shipment Network Map — United States">
      <div style={{background:"#0d1117",borderRadius:8,overflow:"hidden"}}>
        <svg viewBox="0 0 840 420" style={{width:"100%",height:350}}>
          <rect x={0} y={0} width={840} height={420} fill="#0d1117"/>
          {/* Simplified US landmass */}
          <path d="M80,80 L760,80 L780,140 L760,300 L720,350 L600,380 L400,380 L200,360 L100,300 L60,200 Z"
            fill="#1a1d27" stroke={C.border} strokeWidth={1}/>

          {/* Lane connections */}
          {LANES.map((lane,i)=>{
            const co=LANE_COORDS[lane];
            const ls=ships.filter(s=>s.lane===lane);
            const dr=ls.length>0?ls.filter(s=>s.status!=="On Track").length/ls.length:0;
            const col=dr<0.15?C.green:dr<0.35?C.amber:C.red;
            const stressed=stress&&ls.some(s=>s.carrier===stress.carrier);
            return (
              <g key={lane}>
                <line x1={co.ox} y1={co.oy} x2={co.dx} y2={co.dy}
                  stroke={col} strokeWidth={stressed?3:1.5} strokeOpacity={0.7}
                  strokeDasharray={stressed?"6 3":"none"}/>
                <circle cx={(co.ox+co.dx)/2} cy={(co.oy+co.dy)/2} r={4} fill={col} opacity={0.9}>
                  <animate attributeName="r" values="3;6;3" dur="2.5s" repeatCount="indefinite"/>
                </circle>
                <text x={(co.ox+co.dx)/2+6} y={(co.oy+co.dy)/2-4} fill={C.muted} fontSize={9}>{ls.length}</text>
              </g>
            );
          })}

          {/* City nodes */}
          {Object.entries(NODE_COORDS).map(([city,pos])=>{
            const tag=city.split(" ")[0];
            const ns=ships.filter(s=>s.origin===tag||s.destination===tag);
            const r=Math.max(8,Math.min(20,ns.length/5));
            const issue=ns.some(s=>s.status!=="On Track");
            return (
              <g key={city}>
                <circle cx={pos.x} cy={pos.y} r={r} fill={issue?C.amber:C.green} opacity={0.85}/>
                <circle cx={pos.x} cy={pos.y} r={r+5} fill="none" stroke={issue?C.amber:C.green} strokeWidth={1} opacity={0.3}>
                  <animate attributeName="r" values={`${r};${r+10};${r}`} dur="3s" repeatCount="indefinite"/>
                </circle>
                <text x={pos.x} y={pos.y+r+13} textAnchor="middle" fill={C.text} fontSize={10} fontWeight={700}>{city}</text>
                <text x={pos.x} y={pos.y+r+23} textAnchor="middle" fill={C.muted} fontSize={9}>{ns.length} active</text>
              </g>
            );
          })}
        </svg>
        <div style={{display:"flex",gap:16,padding:"8px 16px",borderTop:`1px solid ${C.border}`,fontSize:11}}>
          {[["Healthy",C.green],["Stressed",C.amber],["Critical",C.red]].map(([l,col])=>(
            <div key={l} style={{display:"flex",alignItems:"center",gap:6,color:C.muted}}>
              <div style={{width:24,height:2,background:col}}/>{l} Lane
            </div>
          ))}
        </div>
      </div>
    </Card>
  );

  // ── Module 2: Parcel Tracker
  const renderTracker = () => {
    if (!selShip) return (
      <Card title="Parcel Tracker">
        <div style={{fontSize:13,color:C.muted,marginBottom:16}}>Select a shipment from the Exceptions table, or pick one below.</div>
        <select style={{width:"100%",background:C.bg,border:`1px solid ${C.border}`,color:C.text,
          padding:"8px 12px",borderRadius:6,fontSize:13}}
          onChange={e=>setSelShip(ships.find(s=>s.id===e.target.value))}>
          <option value="">— Select Shipment ID —</option>
          {ships.slice(0,60).map(s=>(
            <option key={s.id} value={s.id}>{s.id} — {s.carrier} — {s.lane} — {s.status}</option>
          ))}
        </select>
      </Card>
    );

    const live = ships.find(s=>s.id===selShip.id)||selShip;
    const sameLot = ships.filter(s=>s.lotNum===live.lotNum&&s.id!==live.id).slice(0,5);
    const shelfRisk = COLD.includes(live.category)&&live.shelfLeft<live.totalShelf*0.2;

    return (
      <div style={{display:"flex",flexDirection:"column",gap:16}}>
        <Card>
          {/* Header */}
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:16}}>
            <div>
              <div style={{fontSize:22,fontWeight:700,color:C.text,fontFamily:"monospace"}}>{live.id}</div>
              <div style={{fontSize:13,color:C.muted,marginTop:4}}>{live.carrier} · {live.lane} · {live.category}</div>
            </div>
            <div style={{display:"flex",gap:8,alignItems:"center"}}>
              <Badge status={live.status}/> <Badge status={live.tempStatus}/>
              <button onClick={()=>setSelShip(null)} style={{background:"none",border:`1px solid ${C.border}`,
                color:C.muted,padding:"4px 12px",borderRadius:4,cursor:"pointer",fontSize:12}}>✕</button>
            </div>
          </div>

          {/* Details grid */}
          <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:10,marginBottom:16}}>
            {[["Order Value",`$${live.orderValue.toFixed(2)}`],["Lot Number",live.lotNum],
              ["Production",live.prodDate],["Expiry",live.expiryDate],
              ["Shelf Life Left",`${live.shelfLeft.toFixed(1)} days`],["Planned ETA",`${live.plannedEta}h`],
              ["Actual ETA",`${live.actualEta.toFixed(1)}h`],["Delay",`${live.delayHours.toFixed(1)}h`],
            ].map(([l,v])=>(
              <div key={l} style={{background:C.bg,borderRadius:6,padding:"8px 10px"}}>
                <div style={{fontSize:10,color:C.muted,textTransform:"uppercase",letterSpacing:1}}>{l}</div>
                <div style={{fontSize:13,color:C.text,fontFamily:"monospace",marginTop:2}}>{v}</div>
              </div>
            ))}
          </div>

          {/* Shelf life warning */}
          {shelfRisk&&(
            <div style={{padding:"8px 12px",background:C.red+"11",border:`1px solid ${C.red}44`,borderRadius:6,
              fontSize:12,color:C.red,marginBottom:12}}>
              ⚠ SHELF LIFE RISK — {live.shelfLeft.toFixed(1)} days remaining. Below {(live.totalShelf*0.2).toFixed(1)}-day threshold.
            </div>
          )}

          {/* Refund panel */}
          {live.delayHours>48&&(
            <div style={{padding:"12px",background:C.amber+"11",border:`1px solid ${C.amber}44`,borderRadius:6,marginBottom:12}}>
              <div style={{fontSize:12,fontWeight:700,color:C.amber,marginBottom:6}}>REFUND DECISION FIRED — Delay exceeded 48h</div>
              <div style={{fontSize:12,color:C.muted}}>
                ${live.orderValue.toFixed(2)} →{" "}
                {live.tempStatus==="Breached"   ? `Cold Chain Write-off ($${(live.orderValue+45).toFixed(2)} + $45 disposal)` :
                 live.orderValue<25             ? "Returnless Refund — auto-approved, $0 recovery" :
                 live.orderValue<=100           ? `Replacement Shipment — cost $${(live.orderValue*0.6).toFixed(2)}` :
                                                  "Physical Return — $12 processing fee"}
              </div>
            </div>
          )}

          {/* Progress timeline */}
          <div style={{fontSize:12,fontWeight:700,color:C.muted,textTransform:"uppercase",letterSpacing:2,marginBottom:12}}>Shipment Progress</div>
          <div style={{display:"flex",alignItems:"center",overflowX:"auto",paddingBottom:8}}>
            {STAGES.map((stage,i)=>{
              const done=i<live.stageIdx, active=i===live.stageIdx, late=active&&live.delayHours>0;
              const bg=done?C.green:active?(late?C.red:C.amber):C.border;
              return (
                <div key={stage} style={{display:"flex",alignItems:"center",flex:i<STAGES.length-1?1:"none"}}>
                  <div style={{display:"flex",flexDirection:"column",alignItems:"center",gap:4}}>
                    <div style={{width:36,height:36,borderRadius:"50%",background:bg,display:"flex",
                      alignItems:"center",justifyContent:"center",fontSize:15,position:"relative"}}>
                      {STAGE_ICONS[i]}
                      {active&&<div style={{position:"absolute",inset:-4,borderRadius:"50%",
                        border:`2px solid ${late?C.red:C.amber}`,animation:"pulse 2s infinite"}}/>}
                    </div>
                    <div style={{fontSize:8,color:done?C.green:active?C.text:C.muted,textAlign:"center",width:60}}>{stage}</div>
                    {active&&late&&<div style={{fontSize:9,color:C.red,fontFamily:"monospace"}}>+{live.delayHours.toFixed(0)}h</div>}
                  </div>
                  {i<STAGES.length-1&&<div style={{flex:1,height:2,background:done?C.green:C.border,minWidth:16}}/>}
                </div>
              );
            })}
          </div>

          {/* Lot traceability */}
          {sameLot.length>0&&(
            <div style={{marginTop:16}}>
              <div style={{fontSize:12,fontWeight:700,color:C.muted,textTransform:"uppercase",letterSpacing:2,marginBottom:8}}>
                Lot Traceability — {live.lotNum} · {sameLot.length} other shipments
              </div>
              {sameLot.map((s,i)=>(
                <div key={i} style={{display:"flex",gap:10,padding:"5px 0",borderBottom:`1px solid ${C.border}22`,fontSize:12}}>
                  <span style={{color:C.accent,fontFamily:"monospace"}}>{s.id}</span>
                  <span style={{color:C.muted}}>{s.carrier}</span>
                  <span style={{color:C.muted}}>{s.lane}</span>
                  <Badge status={s.status}/>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    );
  };

  // ── Module 3: Returns
  const renderReturns = () => (
    <div style={{display:"flex",flexDirection:"column",gap:16}}>
      <div style={{display:"flex",gap:16}}>
        <Card title="Return Rate Trend" style={{flex:2}}>
          <ResponsiveContainer width="100%" height={180}>
            <LineChart data={retHist}>
              <CartesianGrid strokeDasharray="3 3" stroke={C.border}/>
              <XAxis dataKey="tick" stroke={C.muted} tick={{fontSize:10}}/>
              <YAxis stroke={C.muted} tick={{fontSize:10}}/>
              <Tooltip content={<TT/>}/>
              <Line type="monotone" dataKey="rr" stroke={C.red} dot={false} name="Return Rate %" strokeWidth={2}/>
              {bench&&<ReferenceLine y={8}  stroke={C.green} strokeDasharray="4 2" label={{value:"Amazon Max 8%",fill:C.green,fontSize:9}}/>}
              {bench&&<ReferenceLine y={20} stroke={C.amber} strokeDasharray="4 2" label={{value:"Post-Holiday 20%",fill:C.amber,fontSize:9}}/>}
            </LineChart>
          </ResponsiveContainer>
        </Card>
        <Card title="Return Disposition" style={{flex:1}}>
          <ResponsiveContainer width="100%" height={180}>
            <PieChart>
              <Pie data={dispPie} cx="50%" cy="50%" outerRadius={65} dataKey="value" labelLine={false}
                label={({name,percent})=>`${(percent*100).toFixed(0)}%`} style={{fontSize:9}}>
                {dispPie.map((d,i)=><Cell key={i} fill={d.color}/>)}
              </Pie>
              <Tooltip/><Legend wrapperStyle={{fontSize:10}}/>
            </PieChart>
          </ResponsiveContainer>
        </Card>
      </div>

      <Card title="Return Rate by Category">
        <ResponsiveContainer width="100%" height={160}>
          <BarChart data={catData}>
            <CartesianGrid strokeDasharray="3 3" stroke={C.border}/>
            <XAxis dataKey="cat" stroke={C.muted} tick={{fontSize:10}}/>
            <YAxis stroke={C.muted} tick={{fontSize:10}}/>
            <Tooltip content={<TT/>}/>
            <Bar dataKey="retRate" name="Return Rate %" radius={[3,3,0,0]}>
              {catData.map((d,i)=><Cell key={i} fill={d.retRate<6?C.green:d.retRate<12?C.amber:C.red}/>)}
            </Bar>
            {bench&&<ReferenceLine y={8} stroke={C.accent} strokeDasharray="4 2"/>}
          </BarChart>
        </ResponsiveContainer>
      </Card>

      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr 1fr",gap:12}}>
        {[["Returnless Write-offs",fmtUSD(stats.returnlessWO),C.amber],
          ["Replacement Cost",fmtUSD(stats.replaceCost),C.blue],
          ["Physical Return Proc.",fmtUSD(stats.physCost),C.accent],
          ["Cold Chain Write-offs",fmtUSD(stats.coldWO),C.red],
        ].map(([l,v,col])=>(
          <div key={l} style={{background:C.surface,border:`1px solid ${C.border}`,borderRadius:8,padding:14}}>
            <div style={{fontSize:11,color:C.muted,marginBottom:6,textTransform:"uppercase",letterSpacing:1}}>{l}</div>
            <div style={{fontSize:20,fontWeight:700,color:col,fontFamily:"monospace"}}>{v}</div>
          </div>
        ))}
      </div>

      {stats.refundLog?.length>0&&(
        <Card title="Live Refund Log">
          <div style={{overflowX:"auto"}}>
            <table style={{width:"100%",fontSize:11,borderCollapse:"collapse"}}>
              <thead><tr style={{color:C.muted}}>
                {["Order ID","Category","Order Value","Delay Hrs","Refund Type","Cost","Time"].map(h=>(
                  <th key={h} style={{textAlign:"left",padding:"5px 8px",borderBottom:`1px solid ${C.border}`}}>{h}</th>
                ))}
              </tr></thead>
              <tbody>
                {stats.refundLog.slice(-15).reverse().map((r,i)=>(
                  <tr key={i} style={{borderBottom:`1px solid ${C.border}22`}}>
                    <td style={{padding:"5px 8px",fontFamily:"monospace",color:C.accent}}>{r.ship}</td>
                    <td style={{padding:"5px 8px",color:C.text}}>{r.cat}</td>
                    <td style={{padding:"5px 8px",fontFamily:"monospace"}}>${r.ov?.toFixed(2)}</td>
                    <td style={{padding:"5px 8px",color:C.red,fontFamily:"monospace"}}>{r.delay?.toFixed(1)}</td>
                    <td style={{padding:"5px 8px",color:C.amber}}>{r.type}</td>
                    <td style={{padding:"5px 8px",fontFamily:"monospace",color:C.red}}>${r.cost?.toFixed(2)}</td>
                    <td style={{padding:"5px 8px",color:C.muted}}>{r.time}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );

  // ── Module 4: ERP Inventory Master Data — SAP-Style View
  const renderInventory = () => {
    const fbCats=["Grocery","Beverage","Frozen Foods","Snacks"];
    const nearExpiry=ships.filter(s=>fbCats.includes(s.category)&&s.shelfLeft<s.totalShelf*0.25)
      .sort((a,b)=>a.shelfLeft-b.shelfLeft).slice(0,8);
    const fbTotal=ships.filter(s=>fbCats.includes(s.category)).length;
    const fefoComp=fbTotal>0?(fbTotal-nearExpiry.length)/fbTotal*100:100;
    const wasteRisk=nearExpiry.reduce((a,s)=>a+s.orderValue,0);
    const fcFill=["FC-SEA","FC-LAX","FC-DFW","FC-CHI","FC-NYC","FC-MIA"].map(fc=>{
      const rows=inv.filter(r=>r.fcId===fc);
      const avg=rows.reduce((a,r)=>a+r.fill,0)/Math.max(rows.length,1);
      return {fc,fill:parseFloat(avg.toFixed(1))};
    });

    // SAP-style Material Master data — enriched inventory view
    const sapInvRows = inv.slice(0,24).map((r,i)=>{
      const matNum = `MAT-${(1000+i).toString().padStart(6,"0")}`;
      const plant   = r.fcId.replace("FC-","PLNT-");
      const sloc    = r.cat.includes("Frozen")||r.cat==="Grocery"||r.cat==="Beverage" ? "SL02-COLD" : "SL01-AMBIENT";
      const mrpType = r.hand < r.safety ? "VB" : r.hand < r.reorder ? "PD" : "ND"; // SAP MRP types
      const status  = r.hand < r.safety ? "Stockout" : r.hand < r.reorder ? "Reorder" : "Healthy";
      const valCls  = r.cat==="Electronics"?"3000-ELEC":r.cat==="Pharma"?"3001-PHRM":"3002-CONS";
      const moq     = Math.ceil(r.reorder * 0.5 / 10) * 10;
      const leadTime= r.cat==="Frozen Foods"||r.cat==="Grocery" ? 3 : r.cat==="Electronics" ? 14 : 7;
      const stdCost = parseFloat((r.hand * rand(2,8)).toFixed(2));
      return {...r, matNum, plant, sloc, mrpType, status, valCls, moq, leadTime, stdCost};
    });

    // PO Pipeline — derived from delayed inbound shipments
    const poPipeline = ships
      .filter(s=>s.status!=="On Track")
      .slice(0,12)
      .map((s,i)=>{
        const poNum = `PO-${(4500000+i).toString()}`;
        const vendor = s.carrier==="Amazon Logistics"?"VEND-0001 (Apex Mfg)":
                       s.carrier==="UPS"?"VEND-0002 (FastFab Ind)":
                       s.carrier==="FedEx"?"VEND-0003 (TechSource)":
                       s.carrier==="USPS"?"VEND-0004 (SnackWorld)":"VEND-0005 (ColdPeak)";
        const plant = LANE_REGION[s.lane]==="West"?"PLNT-SEA":
                      LANE_REGION[s.lane]==="East"?"PLNT-NYC":
                      LANE_REGION[s.lane]==="South"?"PLNT-MIA":"PLNT-CHI";
        const poStatus = s.status==="Critical"?"GR Blocked":
                         s.status==="Delayed"?"Overdue":
                         s.status==="At Risk"?"In Transit":"Open";
        const grDate = new Date(Date.now()+(s.actualEta-s.delayHours)*3600000).toLocaleDateString();
        return {poNum, vendor, plant, cat:s.category, qty:randInt(50,500), uom:"EA",
                netValue:parseFloat((s.orderValue*randInt(10,80)).toFixed(2)),
                poStatus, lane:s.lane, delayHrs:s.delayHours.toFixed(1), grDate, shipId:s.id};
      });

    const poStatusColor = {"Open":C.green,"In Transit":C.blue,"Overdue":C.amber,"GR Blocked":C.red};

    return (
      <div style={{display:"flex",flexDirection:"column",gap:16}}>

        {/* SAP ERP Header Banner */}
        <div style={{background:"linear-gradient(135deg,#1a1d27 0%,#0f1117 100%)",border:`1px solid ${C.accent}44`,
          borderRadius:8,padding:"14px 18px",display:"flex",justifyContent:"space-between",alignItems:"center"}}>
          <div>
            <div style={{fontSize:11,color:C.accent,fontWeight:700,textTransform:"uppercase",letterSpacing:2,marginBottom:4}}>
              ERP Inventory Master Data — SAP S/4HANA Style View
            </div>
            <div style={{fontSize:13,color:C.text,fontWeight:600}}>
              Fulfillment Center Stock · MRP Signals · PO Pipeline · FEFO Compliance
            </div>
          </div>
          <div style={{display:"flex",gap:20,fontSize:11}}>
            {[["Total SKUs",inv.length,C.text],
              ["Reorder Alerts",inv.filter(r=>r.hand<r.reorder).length,C.amber],
              ["Stockout Risk",inv.filter(r=>r.hand<r.safety).length,C.red],
              ["Open POs",poPipeline.length,C.blue],
            ].map(([l,v,col])=>(
              <div key={l} style={{textAlign:"center"}}>
                <div style={{fontSize:20,fontWeight:700,color:col,fontFamily:"monospace"}}>{v}</div>
                <div style={{color:C.muted,marginTop:2}}>{l}</div>
              </div>
            ))}
          </div>
        </div>

        {/* SAP Material Master — MM60 Style */}
        <Card title="Material Master — Stock Overview (MM60 / MMBE View)">
          <div style={{overflowX:"auto"}}>
            <table style={{width:"100%",fontSize:11,borderCollapse:"collapse",minWidth:900}}>
              <thead>
                <tr style={{background:C.accent+"22"}}>
                  {["Material","Plant","Stor. Loc.","Description","MRP Type","Unrestr. Stock","In Transit","GR Blocked","Reorder Pt","Safety Stock","Days Supply","Val. Class","Status"].map(h=>(
                    <th key={h} style={{textAlign:"left",padding:"6px 8px",borderBottom:`1px solid ${C.accent}44`,
                      color:C.accent,fontSize:10,fontWeight:700,textTransform:"uppercase",letterSpacing:1,whiteSpace:"nowrap"}}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sapInvRows.map((r,i)=>{
                  const col=r.status==="Stockout"?C.red:r.status==="Reorder"?C.amber:C.green;
                  return (
                    <tr key={i} style={{borderBottom:`1px solid ${C.border}11`,
                      background:r.status==="Stockout"?C.red+"06":i%2===0?C.bg+"44":"transparent"}}>
                      <td style={{padding:"5px 8px",fontFamily:"monospace",color:C.accent,fontSize:10}}>{r.matNum}</td>
                      <td style={{padding:"5px 8px",color:C.muted,fontSize:10}}>{r.plant}</td>
                      <td style={{padding:"5px 8px",color:C.muted,fontSize:10}}>{r.sloc}</td>
                      <td style={{padding:"5px 8px",color:C.text,fontSize:10,fontWeight:600}}>{r.cat}</td>
                      <td style={{padding:"5px 8px",textAlign:"center"}}>
                        <span style={{fontSize:10,fontFamily:"monospace",fontWeight:700,
                          color:r.mrpType==="VB"?C.red:r.mrpType==="PD"?C.amber:C.muted,
                          background:(r.mrpType==="VB"?C.red:r.mrpType==="PD"?C.amber:C.border)+"22",
                          padding:"1px 6px",borderRadius:3}}>{r.mrpType}</span>
                      </td>
                      <td style={{padding:"5px 8px",fontFamily:"monospace",color:col,fontWeight:700,textAlign:"right"}}>{r.hand.toLocaleString()}</td>
                      <td style={{padding:"5px 8px",fontFamily:"monospace",color:C.muted,textAlign:"right"}}>{r.transit.toLocaleString()}</td>
                      <td style={{padding:"5px 8px",fontFamily:"monospace",color:r.status==="Stockout"?C.red:C.muted,textAlign:"right"}}>
                        {r.status==="Stockout"?r.hand:0}
                      </td>
                      <td style={{padding:"5px 8px",fontFamily:"monospace",color:C.muted,textAlign:"right"}}>{r.reorder.toLocaleString()}</td>
                      <td style={{padding:"5px 8px",fontFamily:"monospace",color:C.muted,textAlign:"right"}}>{r.safety.toLocaleString()}</td>
                      <td style={{padding:"5px 8px",fontFamily:"monospace",textAlign:"right",
                        color:r.days<3?C.red:r.days<7?C.amber:C.green,fontWeight:700}}>{r.days}</td>
                      <td style={{padding:"5px 8px",color:C.muted,fontSize:10}}>{r.valCls}</td>
                      <td style={{padding:"5px 8px"}}><Badge status={r.status}/></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div style={{display:"flex",gap:20,marginTop:10,fontSize:10,color:C.muted}}>
            <span>MRP Types: <span style={{color:C.red,fontFamily:"monospace"}}>VB</span> = Reorder Point (auto-replenish) ·{" "}
              <span style={{color:C.amber,fontFamily:"monospace"}}>PD</span> = Planned MRP ·{" "}
              <span style={{color:C.muted,fontFamily:"monospace"}}>ND</span> = No MRP (healthy stock)</span>
          </div>
        </Card>

        {/* PO Pipeline — ME2M Style */}
        <Card title="Purchase Order Pipeline — Inbound (ME2M / Monitor Purchase Orders)">
          <div style={{overflowX:"auto"}}>
            <table style={{width:"100%",fontSize:11,borderCollapse:"collapse",minWidth:900}}>
              <thead>
                <tr style={{background:C.blue+"22"}}>
                  {["PO Number","Vendor","Plant","Material Group","Qty","UoM","Net Value ($)","Lane","Delay Hrs","Expected GR","Inbound Shipment","PO Status"].map(h=>(
                    <th key={h} style={{textAlign:"left",padding:"6px 8px",borderBottom:`1px solid ${C.blue}44`,
                      color:C.blue,fontSize:10,fontWeight:700,textTransform:"uppercase",letterSpacing:1,whiteSpace:"nowrap"}}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {poPipeline.map((po,i)=>(
                  <tr key={i} style={{borderBottom:`1px solid ${C.border}11`,
                    background:po.poStatus==="GR Blocked"?C.red+"06":po.poStatus==="Overdue"?C.amber+"06":i%2===0?C.bg+"44":"transparent"}}>
                    <td style={{padding:"5px 8px",fontFamily:"monospace",color:C.blue,fontWeight:700}}>{po.poNum}</td>
                    <td style={{padding:"5px 8px",color:C.text,fontSize:10}}>{po.vendor}</td>
                    <td style={{padding:"5px 8px",color:C.muted,fontSize:10}}>{po.plant}</td>
                    <td style={{padding:"5px 8px",color:C.muted}}>{po.cat}</td>
                    <td style={{padding:"5px 8px",fontFamily:"monospace",textAlign:"right"}}>{po.qty.toLocaleString()}</td>
                    <td style={{padding:"5px 8px",color:C.muted}}>{po.uom}</td>
                    <td style={{padding:"5px 8px",fontFamily:"monospace",textAlign:"right",color:C.text}}>${po.netValue.toLocaleString()}</td>
                    <td style={{padding:"5px 8px",color:C.muted}}>{po.lane}</td>
                    <td style={{padding:"5px 8px",fontFamily:"monospace",
                      color:parseFloat(po.delayHrs)>48?C.red:parseFloat(po.delayHrs)>12?C.amber:C.green,
                      fontWeight:700}}>{po.delayHrs}h</td>
                    <td style={{padding:"5px 8px",color:C.muted,fontSize:10}}>{po.grDate}</td>
                    <td style={{padding:"5px 8px",fontFamily:"monospace",color:C.accent,fontSize:10}}>{po.shipId}</td>
                    <td style={{padding:"5px 8px"}}>
                      <span style={{fontSize:10,fontWeight:700,
                        color:poStatusColor[po.poStatus],
                        background:poStatusColor[po.poStatus]+"22",
                        padding:"2px 7px",borderRadius:3,
                        border:`1px solid ${poStatusColor[po.poStatus]}44`}}>
                        {po.poStatus}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{marginTop:10,fontSize:10,color:C.muted}}>
            GR = Goods Receipt · PO statuses mirror SAP ME2M transaction view ·
            <span style={{color:C.red}}> GR Blocked</span> = temperature breach or critical delay — inventory quarantined until inspection ·
            <span style={{color:C.amber}}> Overdue</span> = past expected receipt date
          </div>
        </Card>

        {/* FEFO + Fill Rate row */}
        <div style={{display:"flex",gap:16}}>
          <Card title="FEFO Compliance — First Expired First Out (F&B)" style={{flex:1}}>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:12}}>
              {[["FEFO Compliance",`${fefoComp.toFixed(1)}%`,clr(fefoComp,95,85)],
                ["Near-Expiry",nearExpiry.length,nearExpiry.length===0?C.green:C.red],
                ["Waste Risk",fmtUSD(wasteRisk),wasteRisk>500?C.red:wasteRisk>100?C.amber:C.green],
                ["F&B In-Transit",fbTotal,C.text],
              ].map(([l,v,col])=>(
                <div key={l} style={{background:C.bg,borderRadius:6,padding:"8px 10px"}}>
                  <div style={{fontSize:9,color:C.muted,textTransform:"uppercase",letterSpacing:1}}>{l}</div>
                  <div style={{fontSize:18,fontWeight:700,color:col,fontFamily:"monospace"}}>{v}</div>
                </div>
              ))}
            </div>
            {nearExpiry.length>0?(
              nearExpiry.slice(0,4).map((s,i)=>(
                <div key={i} style={{display:"flex",justifyContent:"space-between",padding:"5px 0",
                  borderBottom:`1px solid ${C.border}22`,fontSize:11}}>
                  <span style={{color:C.accent,fontFamily:"monospace"}}>{s.id}</span>
                  <span style={{color:C.muted}}>{s.category}</span>
                  <span style={{color:C.red,fontFamily:"monospace",fontWeight:700}}>{s.shelfLeft.toFixed(1)}d left</span>
                  <span style={{fontSize:10,background:C.red+"22",color:C.red,padding:"1px 5px",borderRadius:3}}>FEFO</span>
                </div>
              ))
            ):(
              <div style={{fontSize:12,color:C.green}}>✓ All F&B within FEFO thresholds</div>
            )}
          </Card>

          <Card title="Fill Rate by Fulfillment Center" style={{flex:1}}>
            <ResponsiveContainer width="100%" height={180}>
              <BarChart data={fcFill}>
                <CartesianGrid strokeDasharray="3 3" stroke={C.border}/>
                <XAxis dataKey="fc" stroke={C.muted} tick={{fontSize:10}}/>
                <YAxis domain={[0,100]} stroke={C.muted} tick={{fontSize:10}}/>
                <Tooltip content={<TT/>}/>
                <Bar dataKey="fill" name="Fill Rate %" radius={[3,3,0,0]}>
                  {fcFill.map((d,i)=><Cell key={i} fill={d.fill>=90?C.green:d.fill>=75?C.amber:C.red}/>)}
                </Bar>
                {bench&&<ReferenceLine y={95} stroke={C.accent} strokeDasharray="4 2"/>}
              </BarChart>
            </ResponsiveContainer>
          </Card>
        </div>
      </div>
    );
  };

  // ── Module 5: Suppliers
  const renderSuppliers = () => {
    const SUPP=[
      {name:"Apex Mfg",       cat:"Electronics", otif:94.2,lead:8.1, defect:1.2,esg:82,tier:"Preferred",fsma:true, exp:"2025-08-15"},
      {name:"GreenLeaf",       cat:"Grocery",     otif:88.5,lead:5.3, defect:0.8,esg:95,tier:"Acceptable",fsma:true,exp:"2025-03-20"},
      {name:"TechSource",      cat:"Apparel",     otif:79.1,lead:14.2,defect:3.4,esg:61,tier:"At Risk",  fsma:false,exp:"2024-12-01"},
      {name:"FastFab",         cat:"Household",   otif:91.3,lead:9.8, defect:2.1,esg:74,tier:"Preferred",fsma:true, exp:"2025-09-30"},
      {name:"ColdPeak Logistics",cat:"Frozen Foods",otif:72.4,lead:11.1,defect:4.2,esg:55,tier:"Critical",fsma:true,exp:"2024-11-15"},
      {name:"BioPharm",        cat:"Pharma",      otif:96.8,lead:6.2, defect:0.3,esg:88,tier:"Preferred",fsma:true, exp:"2026-01-01"},
      {name:"SnackWorld",      cat:"Snacks",      otif:85.6,lead:7.4, defect:1.8,esg:69,tier:"Acceptable",fsma:true,exp:"2025-05-15"},
    ];

    // Dynamic dual-source from live carrier data
    const critCarriers = carrierData.filter(c=>c.otif<c.sla);
    const worstC       = carrierData[0];
    const needsDual    = critCarriers.length>0||(worstC&&worstC.otif<worstC.sla+3);
    const targets      = critCarriers.length>0?critCarriers:[worstC].filter(Boolean);

    return (
      <div style={{display:"flex",flexDirection:"column",gap:16}}>
        {/* Dynamic dual-source recommendation */}
        {needsDual&&targets.map(c=>{
          const affected=ships.filter(s=>s.carrier===c.name);
          const exposure=affected.reduce((a,s)=>a+s.orderValue,0);
          const backup=carrierData.slice().reverse().find(x=>x.name!==c.name&&x.name!=="USPS");
          const isCrit=c.otif<c.sla;
          return (
            <div key={c.name} style={{padding:"14px 16px",background:(isCrit?C.red:C.amber)+"11",
              border:`1px solid ${(isCrit?C.red:C.amber)}44`,borderRadius:8,fontSize:12}}>
              <div style={{fontWeight:700,color:isCrit?C.red:C.amber,marginBottom:8}}>
                {isCrit?"⚡ DUAL-SOURCE RECOMMENDATION":"⚠ DUAL-SOURCE ADVISORY"} — {c.name} ({isCrit?"SLA BREACHED":"Approaching"})
              </div>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:12,marginBottom:8}}>
                <div><div style={{color:C.muted,marginBottom:2}}>Current OTIF</div>
                  <div style={{color:C.red,fontFamily:"monospace",fontWeight:700,fontSize:16}}>{c.otif.toFixed(1)}%</div></div>
                <div><div style={{color:C.muted,marginBottom:2}}>SLA Threshold</div>
                  <div style={{color:C.text,fontFamily:"monospace",fontWeight:700,fontSize:16}}>{c.sla}%</div></div>
                <div><div style={{color:C.muted,marginBottom:2}}>Sole-Source Exposure</div>
                  <div style={{color:C.amber,fontFamily:"monospace",fontWeight:700,fontSize:16}}>${exposure.toFixed(0)}</div></div>
              </div>
              <div style={{color:C.muted,lineHeight:1.6}}>
                {affected.length} active shipments.<{" "}
                <strong style={{color:C.green}}>Recommended backup:</strong>{" "}
                {backup?.name||"Amazon Logistics"} (OTIF {backup?.otif.toFixed(1)||"97.0"}%)
                — Apply Corrective Action to begin rerouting.
              </div>
            </div>
          );
        })}

        {/* Supplier scorecard */}
        <Card title="Supplier Scorecard">
          <table style={{width:"100%",fontSize:11,borderCollapse:"collapse"}}>
            <thead><tr style={{color:C.muted}}>
              {["Supplier","Category","OTIF %","Lead Time","Defect %","ESG","FSMA","Cert Expiry","Risk Tier"].map(h=>(
                <th key={h} style={{textAlign:"left",padding:"5px 8px",borderBottom:`1px solid ${C.border}`}}>{h}</th>
              ))}
            </tr></thead>
            <tbody>
              {SUPP.map((s,i)=>{
                const expiring=new Date(s.exp)<new Date(Date.now()+60*86400000);
                return (
                  <tr key={i} style={{borderBottom:`1px solid ${C.border}22`,
                    background:s.tier==="Critical"?C.red+"08":s.tier==="At Risk"?C.amber+"08":"transparent"}}>
                    <td style={{padding:"6px 8px",color:C.text,fontWeight:600}}>{s.name}</td>
                    <td style={{padding:"6px 8px",color:C.muted}}>{s.cat}</td>
                    <td style={{padding:"6px 8px",fontFamily:"monospace",color:s.otif>=92?C.green:s.otif>=85?C.amber:C.red}}>{s.otif}%</td>
                    <td style={{padding:"6px 8px",color:C.muted,fontFamily:"monospace"}}>{s.lead}d</td>
                    <td style={{padding:"6px 8px",fontFamily:"monospace",color:s.defect>3?C.red:C.muted}}>{s.defect}%</td>
                    <td style={{padding:"6px 8px",fontFamily:"monospace",color:s.esg>=80?C.green:s.esg>=65?C.amber:C.red}}>{s.esg}</td>
                    <td style={{padding:"6px 8px",color:s.fsma?C.green:C.red}}>{s.fsma?"✓":"✗"}</td>
                    <td style={{padding:"6px 8px",color:expiring?C.red:C.muted,fontSize:10}}>{s.exp}{expiring?" ⚠":""}</td>
                    <td style={{padding:"6px 8px"}}><Badge status={s.tier}/></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>

        {/* Recall simulation */}
        <Card title="Recall Simulation — Lot Traceability">
          <div style={{display:"flex",gap:8,marginBottom:12}}>
            <input value={recallLot} onChange={e=>setRecallLot(e.target.value)}
              placeholder="Enter lot number (e.g. LOT-12345)"
              style={{flex:1,background:C.bg,border:`1px solid ${C.border}`,color:C.text,
                padding:"8px 12px",borderRadius:6,fontSize:12}}/>
            <button onClick={()=>fireEvent("recall")}
              style={{background:C.red,color:"#fff",border:"none",padding:"8px 16px",
                borderRadius:6,cursor:"pointer",fontWeight:700,fontSize:12}}>
              🔴 Trigger Recall
            </button>
          </div>
          {recallLot&&(
            <div>
              <div style={{fontSize:12,color:C.muted,marginBottom:8}}>Lot {recallLot} — active shipments in pipeline:</div>
              {ships.filter(s=>s.lotNum===recallLot).slice(0,6).map((s,i)=>(
                <div key={i} style={{display:"flex",gap:10,padding:"5px 0",borderBottom:`1px solid ${C.border}22`,fontSize:12}}>
                  <span style={{color:C.accent,fontFamily:"monospace"}}>{s.id}</span>
                  <span style={{color:C.muted}}>{s.carrier} · {s.lane}</span>
                  <span style={{color:C.muted}}>{s.category}</span>
                  <Badge status={s.status}/>
                </div>
              ))}
              {ships.filter(s=>s.lotNum===recallLot).length===0&&(
                <div style={{fontSize:12,color:C.muted}}>No active shipments found for this lot.</div>
              )}
            </div>
          )}
        </Card>
      </div>
    );
  };

  // ── Module 6: Forecasting
  const renderForecasting = () => {
    const curMonth = new Date().getMonth();
    const actPeaks = [
      {cat:"Grocery",     peaks:[{label:"Thanksgiving",boost:45,months:[10]}]},
      {cat:"Beverage",    peaks:[{label:"Summer",boost:52,months:[5,6,7]},{label:"Christmas",boost:38,months:[11]}]},
      {cat:"Snacks",      peaks:[{label:"Summer",boost:28,months:[5,6,7]}]},
      {cat:"Frozen Foods",peaks:[{label:"New Year",boost:22,months:[11,0]}]},
    ].flatMap(s=>s.peaks.filter(p=>p.months.includes(curMonth)).map(p=>({...p,cat:s.cat})));

    return (
      <div style={{display:"flex",flexDirection:"column",gap:16}}>
        {/* Intake forecast with CI bands */}
        <div style={{display:"flex",gap:16}}>
          <Card title="Shipment Intake Rate vs Forecast — ±1σ Confidence Band" style={{flex:2}}>
            <ResponsiveContainer width="100%" height={210}>
              <AreaChart data={intakeWithCI}>
                <defs>
                  <linearGradient id="cig" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%"  stopColor={C.accent} stopOpacity={0.18}/>
                    <stop offset="95%" stopColor={C.accent} stopOpacity={0.03}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={C.border}/>
                <XAxis dataKey="tick" stroke={C.muted} tick={{fontSize:10}}/>
                <YAxis stroke={C.muted} tick={{fontSize:10}}/>
                <Tooltip content={<TT/>}/>
                <Legend wrapperStyle={{fontSize:10}}/>
                <Area type="monotone" dataKey="upper" stroke="none" fill="url(#cig)" legendType="none"/>
                <Area type="monotone" dataKey="lower" stroke="none" fill={C.bg}    legendType="none"/>
                <Line type="monotone" dataKey="ma5"    stroke={C.accent} dot={false} name="MA5 Forecast" strokeWidth={2} strokeDasharray="5 3"/>
                <Line type="monotone" dataKey="intake" stroke={C.green}  dot={false} name="Actual Intake" strokeWidth={2.5}/>
              </AreaChart>
            </ResponsiveContainer>
            <div style={{display:"flex",gap:20,marginTop:6,fontSize:11,color:C.muted}}>
              <span>MAPE: <span style={{color:forecastMeta.mape<10?C.green:forecastMeta.mape<20?C.amber:C.red,fontFamily:"monospace",fontWeight:700}}>{forecastMeta.mape.toFixed(1)}%</span></span>
              <span>±1σ: <span style={{color:C.accent,fontFamily:"monospace"}}>±{forecastMeta.sd} ships</span></span>
            </div>
          </Card>

          {/* Surge panel */}
          <div style={{flex:1,display:"flex",flexDirection:"column",gap:12}}>
            <div style={{background:C.surface,border:`1px solid ${forecastMeta.surge>70?C.red:forecastMeta.surge>40?C.amber:C.green}44`,borderRadius:8,padding:16}}>
              <div style={{fontSize:11,color:C.muted,textTransform:"uppercase",letterSpacing:1,marginBottom:8}}>Surge Probability</div>
              <div style={{fontSize:42,fontWeight:800,color:forecastMeta.surge>70?C.red:forecastMeta.surge>40?C.amber:C.green,fontFamily:"monospace",lineHeight:1}}>{forecastMeta.surge}%</div>
              <div style={{fontSize:11,color:C.muted,marginTop:8,lineHeight:1.5}}>
                {forecastMeta.surge>70?"⚡ SURGE ALERT — Pre-position FC-CHI + FC-NYC. Reserve Amazon Logistics capacity.":
                 forecastMeta.surge>40?"⚠ Elevated. Monitor MA5 closely.":"✓ Intake within normal range."}
              </div>
            </div>
            <div style={{background:C.surface,border:`1px solid ${C.border}`,borderRadius:8,padding:14}}>
              <div style={{fontSize:11,color:C.muted,textTransform:"uppercase",letterSpacing:1,marginBottom:6}}>Current vs MA5</div>
              <div style={{fontSize:20,fontWeight:700,color:C.text,fontFamily:"monospace"}}>{forecastMeta.current} <span style={{fontSize:12,color:C.muted}}>vs</span> {forecastMeta.ma5}</div>
              <div style={{fontSize:12,marginTop:4,color:forecastMeta.current>forecastMeta.ma5?C.amber:C.green,fontFamily:"monospace"}}>
                {forecastMeta.current>forecastMeta.ma5?"▲":"▼"} {Math.abs(forecastMeta.current-forecastMeta.ma5)} delta
              </div>
            </div>
            {actPeaks.length>0&&(
              <div style={{background:C.amber+"11",border:`1px solid ${C.amber}44`,borderRadius:8,padding:12}}>
                <div style={{fontSize:11,color:C.amber,fontWeight:700,marginBottom:6}}>🗓 SEASONAL PEAK ACTIVE</div>
                {actPeaks.map((p,i)=>(
                  <div key={i} style={{fontSize:12,color:C.text}}>{p.cat}: {p.label} +{p.boost}%</div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Seasonality curve */}
        <Card title="F&B Seasonality — 12-Month Demand Index (Base = 100)">
          <ResponsiveContainer width="100%" height={200}>
            <LineChart data={SEASON_DATA}>
              <CartesianGrid strokeDasharray="3 3" stroke={C.border}/>
              <XAxis dataKey="month" stroke={C.muted} tick={{fontSize:10}}/>
              <YAxis domain={[80,165]} stroke={C.muted} tick={{fontSize:10}}/>
              <Tooltip content={<TT/>}/>
              <Legend wrapperStyle={{fontSize:10}}/>
              <ReferenceLine y={100} stroke={C.border} strokeDasharray="2 2"/>
              <ReferenceLine x={MONTHS[curMonth]} stroke={C.text} strokeWidth={2}
                label={{value:"NOW",fill:C.text,fontSize:9}}/>
              <Line type="monotone" dataKey="Grocery"       stroke={C.green}  dot={false} strokeWidth={2}/>
              <Line type="monotone" dataKey="Beverage"      stroke={C.blue}   dot={false} strokeWidth={2}/>
              <Line type="monotone" dataKey="Snacks"        stroke={C.amber}  dot={false} strokeWidth={2}/>
              <Line type="monotone" dataKey="Frozen Foods"  stroke={C.accent} dot={false} strokeWidth={2}/>
            </LineChart>
          </ResponsiveContainer>
        </Card>

        {/* Scenario builder */}
        <Card title="Scenario Builder">
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:16,marginBottom:16}}>
            {[["Surge Magnitude",  "surge",   "%",0,200],
              ["Surge Duration (d)","duration","d",1,14],
              ["Carrier Stress",   "stress",  "%",0,100],
              ["Return Multiplier","retMult",  "x",1,3],
              ["Cold Chain Fail %","cold",    "%",0,30],
            ].map(([label,key,unit,mn,mx])=>(
              <div key={key}>
                <div style={{fontSize:11,color:C.muted,marginBottom:5}}>
                  {label}: <span style={{color:C.text,fontFamily:"monospace"}}>{sliders[key]}{unit}</span>
                </div>
                <input type="range" min={mn} max={mx} step={key==="retMult"?0.1:1} value={sliders[key]}
                  onChange={e=>setSliders(s=>({...s,[key]:parseFloat(e.target.value)}))}
                  style={{width:"100%",accentColor:C.accent}}/>
              </div>
            ))}
          </div>
          <button onClick={runScenario} style={{background:C.accent,color:"#fff",border:"none",
            padding:"10px 20px",borderRadius:6,cursor:"pointer",fontWeight:700,fontSize:13}}>
            ▶ Run Scenario Analysis
          </button>
          {scenRes&&(
            <div style={{marginTop:16,display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:12}}>
              {[["OTIF at 30 Ticks",scenRes.o30+"%"],["OTIF at 60 Ticks",scenRes.o60+"%"],
                ["OTIF at 90 Ticks",scenRes.o90+"%"],["Return Rate",scenRes.rr+"%"],["Financial Impact",scenRes.fi]].map(([l,v])=>(
                <div key={l} style={{background:C.bg,borderRadius:6,padding:"10px 12px"}}>
                  <div style={{fontSize:10,color:C.muted,textTransform:"uppercase",letterSpacing:1}}>{l}</div>
                  <div style={{fontSize:18,fontWeight:700,color:C.text,fontFamily:"monospace"}}>{v}</div>
                </div>
              ))}
              <div style={{gridColumn:"1/-1"}}>
                <div style={{fontSize:11,color:C.muted,marginBottom:8,textTransform:"uppercase",letterSpacing:1}}>Recommended Pre-Actions</div>
                {scenRes.recs.map((r,i)=>(
                  <div key={i} style={{fontSize:12,color:C.text,padding:"4px 0",borderBottom:`1px solid ${C.border}22`}}>• {r}</div>
                ))}
              </div>
            </div>
          )}
        </Card>
      </div>
    );
  };

  // ── Module 7: S&OP Executive
  const renderSOP = () => {
    // "What Would Amazon Do?" — reactive trigger
    const exRate=(kpis.delayed+kpis.crit)/Math.max(ships.length,1)*100;
    const otifBreach=kpis.otif<89, exBreach=exRate>5;
    const showWAD = otifBreach||exBreach;

    const wadPlaybook = otifBreach ? {
      title:"OTIF Below 89% — Peak-Season Breach Level",
      trigger:`Current OTIF: ${kpis.otif.toFixed(1)}% (Amazon peak floor: 89%)`,
      amazon:["Activate surge carrier capacity: Amazon Logistics flex network + contracted overflow UPS/FedEx",
              "Reroute top 10% highest-value delayed shipments to next-available air freight",
              "Deploy Shipment Exception Desk — dedicated ops for any delay >24h on orders >$100",
              "Proactive customer comms on all at-risk shipments — reduces WISMO contacts ~30%",
              "Auto-concession: $5–10 credit for Prime members on delays >48h"],
      yours:[`Apply Corrective Action (controls bar) → reroutes ${kpis.delayed} delayed shipments`,
             `Dual-source DHL — currently ${carrierData.find(c=>c.name==="DHL")?.otif.toFixed(1)||"N/A"}% OTIF`,
             "Pre-position FC-CHI + FC-NYC for replacement shipment intake"],
    } : {
      title:`Exception Rate ${exRate.toFixed(1)}% — Above 5% Threshold`,
      trigger:`${kpis.delayed+kpis.crit} delayed/critical of ${ships.length} in transit`,
      amazon:["Exception triage: classify by order value, then by customer tier (Prime vs standard)",
              "Auto-approve replacements for Electronics + Pharma exceptions (high-margin categories)",
              "Freeze new promotional commitments until exception rate <3%",
              "Cap volume on any carrier below SLA threshold immediately",
              "Escalate SEA→CHI lane to regional ops director — systemic issue"],
      yours:[`Filter Exceptions tab to Critical status — ${kpis.crit} shipments need immediate action`,
             "Check Supplier Governance for Critical-tier suppliers with active shipments",
             "Run Scenario Builder at current stress level to project 60-tick OTIF trajectory"],
    };

    return (
      <div style={{display:"flex",flexDirection:"column",gap:16}}>
        {/* Executive one-pager */}
        <Card title="Executive One-Pager">
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr 1fr",gap:16,marginBottom:20}}>
            {[["OTIF",fmtPct(kpis.otif),clr(kpis.otif,92,85)],
              ["Return Rate",fmtPct(kpis.retRate),clrLow(kpis.retRate,6,12)],
              ["Revenue at Risk",fmtUSD(kpis.revRisk),kpis.revRisk>50000?C.red:kpis.revRisk>10000?C.amber:C.green],
              ["Network Stress",kpis.si.toFixed(0),clrLow(kpis.si,30,60)],
            ].map(([l,v,col])=>(
              <div key={l} style={{textAlign:"center",padding:"18px 12px",background:C.bg,borderRadius:8,border:`1px solid ${col}33`}}>
                <div style={{fontSize:38,fontWeight:800,color:col,fontFamily:"monospace",lineHeight:1}}>{v}</div>
                <div style={{fontSize:12,color:C.muted,marginTop:8,textTransform:"uppercase",letterSpacing:1}}>{l}</div>
              </div>
            ))}
          </div>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:16}}>
            <div>
              <div style={{fontSize:11,fontWeight:700,color:C.muted,textTransform:"uppercase",letterSpacing:1,marginBottom:10}}>Key Findings</div>
              {[`DHL and USPS driving ${((kpis.delayed+kpis.atRisk)/Math.max(ships.length,1)*100).toFixed(1)}% of network exceptions`,
                "SEA→CHI lane is highest-risk corridor with elevated cold chain exposure",
                `Cold chain breaches generated ${fmtUSD(stats.coldWO)} in write-offs this session`,
              ].map((f,i)=>(
                <div key={i} style={{fontSize:13,color:C.text,padding:"6px 0",borderLeft:`3px solid ${C.accent}`,paddingLeft:12,marginBottom:6}}>{f}</div>
              ))}
            </div>
            <div>
              <div style={{fontSize:11,fontWeight:700,color:C.muted,textTransform:"uppercase",letterSpacing:1,marginBottom:10}}>Recommended Actions</div>
              {["Dual-source DHL on high-value Electronics lanes — est. risk reduction 40%",
                "Reroute SEA→CHI cold chain shipments to Amazon Logistics",
                "Increase safety stock 20% at FC-CHI ahead of projected surge",
              ].map((r,i)=>(
                <div key={i} style={{fontSize:13,color:C.text,padding:"6px 0",borderLeft:`3px solid ${C.green}`,paddingLeft:12,marginBottom:6}}>{r}</div>
              ))}
            </div>
          </div>
        </Card>

        {/* What Would Amazon Do? — auto-fires */}
        {showWAD&&(
          <div style={{background:C.surface,border:`2px solid ${C.accent}`,borderRadius:10,padding:20}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:14}}>
              <div>
                <div style={{fontSize:11,fontWeight:700,color:C.accent,textTransform:"uppercase",letterSpacing:2,marginBottom:4}}>◆ What Would Amazon Do?</div>
                <div style={{fontSize:15,fontWeight:700,color:C.text}}>{wadPlaybook.title}</div>
                <div style={{fontSize:12,color:C.amber,marginTop:4}}>⚡ {wadPlaybook.trigger}</div>
              </div>
              <span style={{fontSize:10,color:C.accent,background:C.accent+"22",padding:"3px 9px",borderRadius:4,border:`1px solid ${C.accent}44`}}>AUTO-TRIGGERED</span>
            </div>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:20}}>
              <div>
                <div style={{fontSize:11,fontWeight:700,color:C.muted,textTransform:"uppercase",letterSpacing:1,marginBottom:10}}>Amazon's Documented Playbook</div>
                {wadPlaybook.amazon.map((s,i)=>(
                  <div key={i} style={{display:"flex",gap:10,marginBottom:8,fontSize:12,color:C.text}}>
                    <div style={{color:C.accent,fontFamily:"monospace",fontWeight:700,minWidth:18}}>{i+1}.</div>
                    <div style={{lineHeight:1.5}}>{s}</div>
                  </div>
                ))}
              </div>
              <div>
                <div style={{fontSize:11,fontWeight:700,color:C.muted,textTransform:"uppercase",letterSpacing:1,marginBottom:10}}>Your Dashboard — Actions Now</div>
                {wadPlaybook.yours.map((r,i)=>(
                  <div key={i} style={{display:"flex",gap:10,marginBottom:8,fontSize:12,color:C.text}}>
                    <div style={{color:C.green,fontWeight:700,minWidth:18}}>→</div>
                    <div style={{lineHeight:1.5}}>{r}</div>
                  </div>
                ))}
                <div style={{marginTop:12,padding:"10px 12px",background:C.bg,borderRadius:6,fontSize:11,color:C.muted,borderLeft:`3px solid ${C.accent}`}}>
                  Amazon's corrective action window after OTIF breach: 6–8 hours for same-day recovery. Your simulation: 2–3 Corrective Action ticks.
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Weekly Plan vs Actual — live accumulated */}
        <Card title={`Weekly Plan vs Actual — ${liveWeeks.length>0?"Live Session Data":"Seed Baseline (accumulating…)"}`}>
          {liveWeeks.length===0&&(
            <div style={{fontSize:11,color:C.muted,marginBottom:8,fontStyle:"italic"}}>Live weekly data accumulates every 40 ticks (~2 min per simulated week). Showing seed baseline.</div>
          )}
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={liveWeeks.length>0?liveWeeks:weekSeed}>
              <CartesianGrid strokeDasharray="3 3" stroke={C.border}/>
              <XAxis dataKey="week" stroke={C.muted} tick={{fontSize:11}}/>
              <YAxis domain={[60,100]} stroke={C.muted} tick={{fontSize:10}}/>
              <Tooltip content={<TT/>}/>
              <Legend wrapperStyle={{fontSize:11}}/>
              <Bar dataKey="planned" name="Planned OTIF %" fill={C.accent} radius={[3,3,0,0]}/>
              <Bar dataKey="actual"  name="Actual OTIF %"  radius={[3,3,0,0]}>
                {(liveWeeks.length>0?liveWeeks:weekSeed).map((d,i)=>(
                  <Cell key={i} fill={d.actual>=d.planned?C.green:d.actual>=d.planned-5?C.amber:C.red}/>
                ))}
              </Bar>
              {bench&&<ReferenceLine y={97.5} stroke={C.accent} strokeDasharray="4 2" label={{value:"Amazon 97.5%",fill:C.accent,fontSize:9}}/>}
              {bench&&<ReferenceLine y={89}   stroke={C.amber} strokeDasharray="4 2"  label={{value:"Peak Floor 89%",fill:C.amber,fontSize:9}}/>}
            </BarChart>
          </ResponsiveContainer>
          {liveWeeks.length>0&&(
            <div style={{display:"flex",gap:16,marginTop:8,fontSize:11}}>
              {liveWeeks.map((w,i)=>{
                const v=(w.actual-w.planned).toFixed(1);
                return <div key={i} style={{color:w.actual>=w.planned?C.green:C.red}}>{w.week}: {v>0?"+":""}{v}%</div>;
              })}
            </div>
          )}
        </Card>

        {/* Amazon benchmark table */}
        {bench&&(
          <Card title="Amazon Benchmark Comparison">
            <table style={{width:"100%",fontSize:12,borderCollapse:"collapse"}}>
              <thead><tr style={{color:C.muted}}>
                {["Metric","Your Current","Amazon Steady","Amazon Peak","Gap","Status"].map(h=>(
                  <th key={h} style={{textAlign:"left",padding:"6px 8px",borderBottom:`1px solid ${C.border}`}}>{h}</th>
                ))}
              </tr></thead>
              <tbody>
                {[["OTIF %",fmtPct(kpis.otif),"97.5%","89%",(kpis.otif-97.5).toFixed(1)+"%",kpis.otif>=97.5],
                  ["Return Rate %",fmtPct(kpis.retRate),"5–8%","15–20%",(kpis.retRate-8).toFixed(1)+"%",kpis.retRate<=8],
                  ["Avg Delay Hrs",kpis.avgDel.toFixed(1)+"h","18h","—",(kpis.avgDel-18).toFixed(1)+"h",kpis.avgDel<=18],
                  ["Exception Rate %",fmtPct(exRate),"2.1%","8.4%","—",exRate<=8.4],
                ].map(([m,cur,ss,pk,gap,ok])=>(
                  <tr key={m} style={{borderBottom:`1px solid ${C.border}22`}}>
                    <td style={{padding:"7px 8px",color:C.text,fontWeight:600}}>{m}</td>
                    <td style={{padding:"7px 8px",fontFamily:"monospace",color:ok?C.green:C.red}}>{cur}</td>
                    <td style={{padding:"7px 8px",color:C.muted}}>{ss}</td>
                    <td style={{padding:"7px 8px",color:C.muted}}>{pk}</td>
                    <td style={{padding:"7px 8px",fontFamily:"monospace",color:ok?C.green:C.red}}>{gap}</td>
                    <td style={{padding:"7px 8px"}}><Badge status={ok?"On Track":"At Risk"}/></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}

        {/* Action buttons */}
        <div style={{display:"flex",gap:12}}>
          <button onClick={shiftReport} style={{background:C.accent,color:"#fff",border:"none",padding:"12px 20px",borderRadius:6,cursor:"pointer",fontWeight:700,fontSize:13}}>📋 Generate Shift Report</button>
          <button onClick={exportCSV}   style={{background:C.green,color:C.bg,border:"none",padding:"12px 20px",borderRadius:6,cursor:"pointer",fontWeight:700,fontSize:13}}>⬇ Export to CSV</button>
        </div>
      </div>
    );
  };

  // ── Module 8: ESG
  const renderESG = () => {
    const carbonData=CARRIERS.map(c=>({carrier:c.split(" ")[0],carbon:CARRIER_CARBON[c],benchmark:2.1}));
    const greenShare=ships.filter(s=>s.carrier==="Amazon Logistics").length/Math.max(ships.length,1)*100;
    return (
      <div style={{display:"flex",flexDirection:"column",gap:16}}>
        <Card title="Carbon Footprint by Carrier (kg CO₂e per shipment)">
          <ResponsiveContainer width="100%" height={180}>
            <BarChart data={carbonData}>
              <CartesianGrid strokeDasharray="3 3" stroke={C.border}/>
              <XAxis dataKey="carrier" stroke={C.muted} tick={{fontSize:11}}/>
              <YAxis stroke={C.muted} tick={{fontSize:10}}/>
              <Tooltip content={<TT/>}/>
              <Bar dataKey="carbon" name="Avg Carbon (kg)" radius={[3,3,0,0]}>
                {carbonData.map((d,i)=><Cell key={i} fill={d.carbon<=2.5?C.green:d.carbon<=4?C.amber:C.red}/>)}
              </Bar>
              {bench&&<ReferenceLine y={2.1} stroke={C.green} strokeDasharray="4 2" label={{value:"Amazon Pledge Target",fill:C.green,fontSize:9}}/>}
            </BarChart>
          </ResponsiveContainer>
        </Card>

        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:16}}>
          {[["Total Session Carbon",`${stats.carbon.toFixed(0)} kg CO₂e`,C.green],
            ["Green Carrier Share",fmtPct(greenShare),C.green],
            ["Returnless Carbon Saved",`~${(stats.returnlessWO/25*2.3).toFixed(0)} kg CO₂e`,C.accent],
          ].map(([l,v,col])=>(
            <div key={l} style={{background:C.surface,border:`1px solid ${col}33`,borderRadius:8,padding:16}}>
              <div style={{fontSize:11,color:C.muted,textTransform:"uppercase",letterSpacing:1,marginBottom:6}}>{l}</div>
              <div style={{fontSize:20,fontWeight:700,color:col,fontFamily:"monospace"}}>{v}</div>
            </div>
          ))}
        </div>

        <Card title="Supplier ESG Scorecard">
          <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:12}}>
            {[{n:"Apex Mfg",e:82,t:"Green"},{n:"GreenLeaf",e:95,t:"Green"},{n:"TechSource",e:61,t:"Amber"},
              {n:"FastFab",e:74,t:"Amber"},{n:"ColdPeak",e:55,t:"Red"},{n:"BioPharm",e:88,t:"Green"}].map((s,i)=>(
              <div key={i} style={{background:C.bg,borderRadius:6,padding:"10px 14px",display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                <div>
                  <div style={{fontSize:12,color:C.text,fontWeight:600}}>{s.n}</div>
                  <div style={{fontSize:11,color:C.muted}}>ESG Score</div>
                </div>
                <div style={{fontSize:24,fontWeight:700,fontFamily:"monospace",color:s.t==="Green"?C.green:s.t==="Amber"?C.amber:C.red}}>{s.e}</div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    );
  };

  // ── Router
  const renderMain = () => {
    if (tab==="overview") {
      if (subTab==="carriers")   return renderCarriers();
      if (subTab==="lanes")      return renderLanes();
      if (subTab==="regions")    return renderRegions();
      if (subTab==="exceptions") return renderExceptions();
      if (subTab==="map")        return renderMap();
      return renderOverview();
    }
    if (tab==="tracker")    return renderTracker();
    if (tab==="returns")    return renderReturns();
    if (tab==="inventory")  return renderInventory();
    if (tab==="suppliers")  return renderSuppliers();
    if (tab==="forecasting")return renderForecasting();
    if (tab==="sop")        return renderSOP();
    if (tab==="esg")        return renderESG();
    return null;
  };

  // ── Tab/nav config
  const TABS=[
    {id:"overview",   label:"Network Ops",   icon:"🌐"},
    {id:"tracker",    label:"Parcel Tracker",icon:"📦"},
    {id:"returns",    label:"Returns",       icon:"↩"},
    {id:"inventory",  label:"ERP / Inventory",icon:"🏭"},
    {id:"suppliers",  label:"Suppliers",     icon:"🤝"},
    {id:"forecasting",label:"Forecasting",   icon:"📈"},
    {id:"sop",        label:"S&OP Exec",     icon:"📊"},
    {id:"esg",        label:"ESG",           icon:"🌿"},
  ];
  const SUBTABS=[
    {id:"overview",   label:"Overview"},
    {id:"carriers",   label:"Carriers"},
    {id:"lanes",      label:"Lanes"},
    {id:"regions",    label:"Regions"},
    {id:"exceptions", label:"Exceptions"},
    {id:"map",        label:"Live Map"},
  ];
  const EVT_BTNS=[
    {id:"prime",      label:"Prime Day Surge",  col:C.amber},
    {id:"holiday",    label:"Holiday Surge",    col:C.blue},
    {id:"port",       label:"Port Congestion",  col:C.accent},
    {id:"coldchain",  label:"Cold Chain Failure",col:C.red},
    {id:"recall",     label:"Recall Event",     col:C.red},
    {id:"corrective", label:"Corrective Action",col:C.green},
  ];

  // ── Render
  return (
    <div style={{background:C.bg,minHeight:"100vh",color:C.text,fontFamily:"'Inter','SF Pro Display',system-ui,sans-serif",display:"flex",flexDirection:"column"}}>
      <style>{`
        *{box-sizing:border-box;margin:0;padding:0}
        ::-webkit-scrollbar{width:5px;height:5px}
        ::-webkit-scrollbar-track{background:${C.bg}}
        ::-webkit-scrollbar-thumb{background:${C.border};border-radius:3px}
        @keyframes pulse{0%,100%{opacity:1}50%{opacity:0.3}}
        @keyframes blink{0%,100%{opacity:1}50%{opacity:0.5}}
        select,input{outline:none}
        input[type=range]{cursor:pointer}
      `}</style>

      {/* ── Header */}
      <div style={{background:C.surface,borderBottom:`1px solid ${C.border}`,padding:"12px 20px",
        display:"flex",justifyContent:"space-between",alignItems:"center",flexShrink:0}}>
        <div style={{display:"flex",alignItems:"center",gap:14}}>
          <div style={{fontSize:18,fontWeight:800,letterSpacing:-0.5}}>
            <span style={{color:C.accent}}>◆</span> Supply Chain Ops Platform
          </div>
          <div style={{fontSize:11,color:C.muted,background:C.bg,padding:"2px 8px",borderRadius:4,fontFamily:"monospace"}}>Amazon-Scale Simulation</div>
          {evt&&<div style={{fontSize:12,color:C.amber,background:C.amber+"11",padding:"3px 10px",borderRadius:4,border:`1px solid ${C.amber}33`,animation:"blink 1s infinite"}}>
            ⚡ {EVT_BTNS.find(b=>b.id===evt)?.label} ACTIVE
          </div>}
        </div>
        <div style={{display:"flex",alignItems:"center",gap:16}}>
          <div style={{display:"flex",alignItems:"center",gap:8,cursor:"pointer"}} onClick={()=>setBench(b=>!b)}>
            <div style={{width:36,height:20,background:bench?C.accent:C.border,borderRadius:10,position:"relative",transition:"background 0.2s"}}>
              <div style={{width:16,height:16,background:"#fff",borderRadius:"50%",position:"absolute",top:2,left:bench?18:2,transition:"left 0.2s"}}/>
            </div>
            <span style={{fontSize:12,color:bench?C.accent:C.muted}}>Amazon Benchmark Mode</span>
          </div>
          <div style={{fontFamily:"monospace",fontSize:13,color:C.muted}}>{now.toLocaleTimeString()}</div>
          <div style={{width:8,height:8,borderRadius:"50%",background:paused?C.amber:C.green,animation:paused?"none":"pulse 2s infinite"}}/>
        </div>
      </div>

      {/* ── KPI Bar */}
      <div style={{display:"flex",gap:6,padding:"8px 20px",background:C.bg,borderBottom:`1px solid ${C.border}`,overflowX:"auto",flexShrink:0}}>
        <KPICard label="In Transit"    value={ships.length} color={C.text}/>
        <KPICard label="OTIF %"        value={fmtPct(kpis.otif)}    color={clr(kpis.otif,92,85)}   sub={bench?"Amazon: 97.5%":null}/>
        <KPICard label="At Risk"       value={kpis.atRisk}           color={kpis.atRisk===0?C.green:kpis.atRisk<=10?C.amber:C.red}/>
        <KPICard label="Delayed"       value={kpis.delayed}          color={kpis.delayed===0?C.green:kpis.delayed<=5?C.amber:C.red}/>
        <KPICard label="Avg Delay Hrs" value={kpis.avgDel.toFixed(1)} color={clrLow(kpis.avgDel,12,24)}/>
        <KPICard label="Active Alerts" value={alerts.length}         color={alerts.length===0?C.green:alerts.length<=5?C.amber:C.red}/>
        <KPICard label="Return Rate"   value={fmtPct(kpis.retRate)}  color={clrLow(kpis.retRate,6,12)}/>
        <KPICard label="Cold Breaches" value={kpis.coldB}            color={kpis.coldB===0?C.green:C.red}/>
        <KPICard label="Rev at Risk"   value={fmtUSD(kpis.revRisk)}  color={kpis.revRisk<5000?C.green:kpis.revRisk<25000?C.amber:C.red}/>
        <KPICard label="Refund Liab."  value={fmtUSD(kpis.refLiab)} color={kpis.refLiab>0?C.amber:C.green}/>
        <KPICard label="Stress Index"  value={kpis.si.toFixed(0)}    color={clrLow(kpis.si,30,60)}/>
        <KPICard label="Critical"      value={kpis.crit}             color={kpis.crit===0?C.green:C.red}/>
      </div>

      {/* ── Module Tabs */}
      <div style={{background:C.surface,borderBottom:`1px solid ${C.border}`,padding:"0 20px",display:"flex",overflowX:"auto",flexShrink:0}}>
        {TABS.map(t=>(
          <button key={t.id} onClick={()=>{setTab(t.id);setSubTab("overview");}}
            style={{padding:"11px 16px",background:"none",border:"none",
              color:tab===t.id?C.accent:C.muted,fontSize:13,fontWeight:tab===t.id?700:400,
              cursor:"pointer",borderBottom:`2px solid ${tab===t.id?C.accent:"transparent"}`,whiteSpace:"nowrap",
              display:"flex",alignItems:"center",gap:5}}>
            <span>{t.icon}</span>{t.label}
          </button>
        ))}
      </div>

      {/* ── Sub-tabs (Network Ops only) */}
      {tab==="overview"&&(
        <div style={{background:C.bg,borderBottom:`1px solid ${C.border}`,padding:"0 20px",display:"flex",flexShrink:0}}>
          {SUBTABS.map(st=>(
            <button key={st.id} onClick={()=>setSubTab(st.id)}
              style={{padding:"7px 14px",background:"none",border:"none",
                color:subTab===st.id?C.text:C.muted,fontSize:12,fontWeight:subTab===st.id?600:400,
                cursor:"pointer",borderBottom:`2px solid ${subTab===st.id?C.text:"transparent"}`,whiteSpace:"nowrap"}}>
              {st.label}
            </button>
          ))}
        </div>
      )}

      {/* ── Main content */}
      <div style={{flex:1,padding:"16px 20px",overflowY:"auto"}}>
        {renderMain()}
      </div>

      {/* ── Controls bar */}
      <div style={{background:C.surface,borderTop:`1px solid ${C.border}`,padding:"9px 20px",
        display:"flex",gap:7,alignItems:"center",flexShrink:0,flexWrap:"wrap"}}>
        <button onClick={handleReset}
          style={{padding:"6px 14px",background:"transparent",color:C.green,border:`1px solid ${C.green}`,borderRadius:5,cursor:"pointer",fontSize:12,fontWeight:600}}>
          Baseline
        </button>
        {EVT_BTNS.map(b=>(
          <button key={b.id} onClick={()=>fireEvent(b.id)}
            style={{padding:"6px 14px",background:evt===b.id?b.col:"transparent",
              color:evt===b.id?C.bg:b.col,border:`1px solid ${b.col}`,borderRadius:5,
              cursor:"pointer",fontSize:12,fontWeight:600,transition:"all 0.2s",whiteSpace:"nowrap"}}>
            {b.label}
          </button>
        ))}
        <button onClick={handleReset}
          style={{padding:"6px 12px",background:"transparent",color:C.muted,border:`1px solid ${C.border}`,borderRadius:5,cursor:"pointer",fontSize:12}}>
          ↺ Reset
        </button>

        <div style={{marginLeft:"auto",display:"flex",gap:8,alignItems:"center"}}>
          <span style={{fontSize:11,color:C.muted}}>Speed:</span>
          {[1,2,3].map(s=>(
            <button key={s} onClick={()=>setSpeed(s)}
              style={{padding:"4px 10px",background:speed===s?C.accent:"transparent",
                color:speed===s?"#fff":C.muted,border:`1px solid ${speed===s?C.accent:C.border}`,
                borderRadius:4,cursor:"pointer",fontSize:12}}>
              {s}x
            </button>
          ))}
          <button onClick={()=>setPaused(p=>!p)}
            style={{padding:"6px 14px",background:paused?C.amber:"transparent",
              color:paused?C.bg:C.amber,border:`1px solid ${C.amber}`,borderRadius:5,cursor:"pointer",fontSize:12,fontWeight:600}}>
            {paused?"▶ Resume":"⏸ Pause"}
          </button>
        </div>

        <div style={{fontSize:11,color:C.muted,marginLeft:6}}>
          Tick {tick.current}{stress&&<span style={{color:C.amber,marginLeft:8}}>⚡ {stress.carrier} STRESS {stress.secsLeft}s</span>}
        </div>
      </div>
    </div>
  );
}
