
const {useState, useMemo, useEffect, useRef} = React;

/* ============================================================
   ตั้งค่าทั้งหมดอยู่ตรงนี้ที่เดียว
   ============================================================ */
const WORKER      = "https://gw-report.chaninf88.workers.dev";
const CLIENT_ID   = "wanthara";
const CLIENT_NAME = "Wanthara Spa";
const AOV         = 1500;   // ยอดขายเฉลี่ย/ลูกค้า 1 ราย — ใช้ประมาณการยอดขายเท่านั้น
const REFRESH_MIN = 15;

const C = {bg:"#081A14",bg2:"#0B241A",panel:"#0F2E22",panelHi:"#143A2B",line:"#1E4736",
  brand:"#22A06B",brandDim:"#17835A",gold:"#D8B45A",text:"#EAF3EE",dim:"#93AEA1",
  faint:"#5E7A6C",pos:"#3FCF8E",neg:"#E8776B",warn:"#E0A64B"};

const fmtN=n=>isFinite(n)?Math.round(n).toLocaleString("en-US"):"–";
const fmtB=n=>isFinite(n)?"฿"+Math.round(n).toLocaleString("en-US"):"–";
const fmtB2=n=>isFinite(n)?"฿"+n.toFixed(2):"–";
const fmtK=n=>!isFinite(n)?"–":n>=1e6?(n/1e6).toFixed(1)+"M":n>=1e3?(n/1e3).toFixed(1)+"K":fmtN(n);
const sd=(a,b)=>b?a/b:0;

function toDays(rows){
  return (rows||[]).map(d=>{const date=new Date(d.date+"T00:00:00");return{...d,date,label:`${date.getDate()}/${date.getMonth()+1}`};})
    .sort((a,b)=>a.date-b.date);
}

/** postId "<pageId>_<postId>" → ลิงก์โพสต์จริง */
function fbPostUrl(postId){
  if(!postId||typeof postId!=="string")return null;
  const p=postId.split("_");
  if(p.length!==2)return null;
  return `https://www.facebook.com/${p[0]}/posts/${p[1]}`;
}

const NAV=[{id:"overview",label:"ภาพรวม",sub:"สรุปข้อมูลทั้งหมด"},{id:"funnel",label:"เส้นทางลูกค้า",sub:"จากคนเห็นถึงคนซื้อ"},
  {id:"ads",label:"การยิงแอด",sub:"ผลการยิงแอดรายชิ้นงาน"},{id:"content",label:"คอนเทนต์",sub:"ผลงานครีเอทีฟโฆษณา"}];

/* ============================================================
   ช่วงวันที่ + คำนวณช่วงเทียบ
   ============================================================ */
function ymd(d){
  const y=d.getFullYear(),m=String(d.getMonth()+1).padStart(2,"0"),day=String(d.getDate()).padStart(2,"0");
  return `${y}-${m}-${day}`;
}
function addDays(d,n){const r=new Date(d);r.setDate(r.getDate()+n);return r;}
function fmtRangeShort(since,until){
  const f=d=>`${d.getDate()}/${d.getMonth()+1}`;
  return since.getTime()===until.getTime() ? f(since) : `${f(since)} – ${f(until)}`;
}
function startOfMonth(d){return new Date(d.getFullYear(),d.getMonth(),1);}
function todayLocal(){const d=new Date();d.setHours(0,0,0,0);return d;}

const PRESETS=[
  {id:"yesterday",label:"เมื่อวาน"},
  {id:"last7",label:"7 วันล่าสุด"},
  {id:"last14",label:"14 วันล่าสุด"},
  {id:"thisMonth",label:"เดือนนี้"},
  {id:"lastMonth",label:"เดือนที่แล้ว"},
];
const COMPARE_LABEL={
  yesterday:"เทียบกับวันก่อนหน้า",
  last7:"เทียบกับ 7 วันก่อนหน้า", last14:"เทียบกับ 14 วันก่อนหน้า",
  thisMonth:"เทียบกับเดือนก่อน", lastMonth:"เทียบกับเดือนก่อนหน้านั้น",
  custom:"เทียบกับช่วงก่อนหน้า",
};

/** คำนวณ since/until ของช่วงที่เลือก + ช่วงก่อนหน้าไว้เทียบ */
function getPeriod(preset,customSince,customUntil){
  const today=todayLocal();
  const yesterday=addDays(today,-1);
  if(preset==="yesterday"){
    return{since:yesterday,until:yesterday,prevSince:addDays(yesterday,-1),prevUntil:addDays(yesterday,-1),label:"เมื่อวาน"};
  }
  if(preset==="last7"){
    const until=yesterday, since=addDays(yesterday,-6);
    const prevUntil=addDays(since,-1), prevSince=addDays(prevUntil,-6);
    return{since,until,prevSince,prevUntil,label:"7 วันล่าสุด"};
  }
  if(preset==="last14"){
    const until=yesterday, since=addDays(yesterday,-13);
    const prevUntil=addDays(since,-1), prevSince=addDays(prevUntil,-13);
    return{since,until,prevSince,prevUntil,label:"14 วันล่าสุด"};
  }
  if(preset==="lastMonth"){
    const lastEnd=addDays(startOfMonth(today),-1);
    const since=startOfMonth(lastEnd), until=lastEnd;
    const prevEnd=addDays(since,-1);
    return{since,until,prevSince:startOfMonth(prevEnd),prevUntil:prevEnd,label:"เดือนที่แล้ว"};
  }
  if(preset==="custom"&&customSince&&customUntil){
    const since=customSince, until=customUntil;
    const len=Math.round((until-since)/86400000)+1;
    const prevUntil=addDays(since,-1), prevSince=addDays(prevUntil,-(len-1));
    return{since,until,prevSince,prevUntil,label:`${ymd(since)} → ${ymd(until)}`};
  }
  // thisMonth (ค่าเริ่มต้น) — ไม่รวมวันนี้
  const since=startOfMonth(today);
  const until=yesterday<since?since:yesterday;
  const prevEnd=addDays(since,-1);
  return{since,until,prevSince:startOfMonth(prevEnd),prevUntil:prevEnd,label:"เดือนนี้"};
}

/* ================= ไอคอน (SVG line-style) ================= */
function Icon({name,size=16,style,className}){
  const p={width:size,height:size,viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:2,
    strokeLinecap:"round",strokeLinejoin:"round",style,className};
  switch(name){
    case "wallet": return <svg {...p}><path d="M21 12V7H5a2 2 0 0 1 0-4h14v4"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"/><path d="M18 12a2 2 0 0 0 0 4h4v-4Z"/></svg>;
    case "users": return <svg {...p}><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>;
    case "message": return <svg {...p}><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>;
    case "target": return <svg {...p}><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>;
    case "click": return <svg {...p}><path d="M9 3v2"/><path d="m5.6 5.6 1.4 1.4"/><path d="M3 12h2"/><path d="M13.4 13.4 20 20"/><path d="M9 9l6.5 2.2L13.2 14z"/></svg>;
    case "card": return <svg {...p}><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/></svg>;
    case "trending": return <svg {...p}><polyline points="3 17 9 11 13 15 21 7"/><polyline points="14 7 21 7 21 14"/></svg>;
    case "eye": return <svg {...p}><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>;
    case "cart": return <svg {...p}><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/></svg>;
    case "comment": return <svg {...p}><circle cx="12" cy="12" r="10"/><path d="M8 12h.01M12 12h.01M16 12h.01"/></svg>;
    case "share": return <svg {...p}><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.59 13.51 15.42 17.49"/><path d="M15.41 6.51 8.59 10.49"/></svg>;
    case "bookmark": return <svg {...p}><path d="M19 21 12 16l-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>;
    case "user": return <svg {...p}><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>;
    case "thumbsUp": return <svg {...p}><path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2h0a3.13 3.13 0 0 1 3 3.88Z"/></svg>;
    case "userPlus": return <svg {...p}><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><path d="M20 8v6"/><path d="M23 11h-6"/></svg>;
    case "heart": return <svg {...p}><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.29 1.51 4.04 3 5.5l7 7Z"/></svg>;
    case "alert": return <svg {...p}><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>;
    case "trophy": return <svg {...p}><path d="M8 21h8"/><path d="M12 17v4"/><path d="M7 4h10v5a5 5 0 0 1-10 0Z"/><path d="M17 4h3a3 3 0 0 1-3 5"/><path d="M7 4H4a3 3 0 0 0 3 5"/></svg>;
    case "flame": return <svg {...p}><path d="M8.5 14.5A2.5 2.5 0 0 0 11 17a2.5 2.5 0 0 0 2.5-2.5c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3 1.06-1.34 2.5-2 2.5-2Z"/></svg>;
    case "video": return <svg {...p}><path d="m22 8-6 4 6 4V8Z"/><rect x="2" y="6" width="14" height="12" rx="2"/></svg>;
    case "image": return <svg {...p}><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/></svg>;
    case "external": return <svg {...p}><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>;
    case "expand": return <svg {...p}><path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="m21 3-7 7"/><path d="m3 21 7-7"/></svg>;
    case "refresh": return <svg {...p}><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M3 21v-5h5"/></svg>;
    case "calendar": return <svg {...p}><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/></svg>;
    case "chevronDown": return <svg {...p}><path d="m6 9 6 6 6-6"/></svg>;
    case "check": return <svg {...p}><path d="M20 6 9 17l-5-5"/></svg>;
    case "arrowUp": return <svg {...p}><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>;
    case "arrowDown": return <svg {...p}><path d="M12 5v14"/><path d="m19 12-7 7-7-7"/></svg>;
    default: return null;
  }
}

/* ================= กราฟ SVG ================= */
function TrendChart({data,leftKey="messages",rightKey="spend",leftLabel="คนทัก (แกนซ้าย)",rightLabel="งบยิงแอด (แกนขวา)"}){
  const W=760,H=280,pl=44,pr=52,pt=12,pb=30;
  const n=data.length;
  if(!n) return <div style={{color:C.faint,fontSize:13,padding:20}}>ไม่มีข้อมูลในช่วงนี้</div>;
  const gradId="gM-"+leftKey;
  const maxM=Math.max(1,...data.map(d=>d[leftKey]||0));
  const maxS=Math.max(1,...data.map(d=>d[rightKey]||0));
  const iw=W-pl-pr, ih=H-pt-pb;
  const x=i=>n===1?pl+iw/2:pl+(i*iw)/(n-1);
  const yM=v=>pt+ih-(v/maxM)*ih;
  const yS=v=>pt+ih-(v/maxS)*ih;
  const pts=data.map((d,i)=>`${x(i).toFixed(1)},${yM(d[leftKey]||0).toFixed(1)}`).join(" ");
  const areaPath=`M ${x(0)},${pt+ih} L ${pts.split(" ").join(" L ")} L ${x(n-1)},${pt+ih} Z`;
  const linePath="M "+data.map((d,i)=>`${x(i).toFixed(1)},${yS(d[rightKey]||0).toFixed(1)}`).join(" L ");
  const step=Math.max(1,Math.ceil(n/8));
  return <div>
    <svg viewBox={`0 0 ${W} ${H}`} style={{width:"100%",height:280}} preserveAspectRatio="xMidYMid meet">
      <defs><linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor={C.brand} stopOpacity="0.5"/><stop offset="100%" stopColor={C.brand} stopOpacity="0"/>
      </linearGradient></defs>
      {[0,.25,.5,.75,1].map((g,i)=>{const yy=pt+ih*g;return <g key={i}>
        <line x1={pl} y1={yy} x2={W-pr} y2={yy} stroke={C.line} strokeDasharray="3 3"/>
        <text x={pl-8} y={yy+4} fill={C.faint} fontSize="11" textAnchor="end" className="num">{fmtK(maxM*(1-g))}</text>
        <text x={W-pr+8} y={yy+4} fill={C.faint} fontSize="11" className="num">{fmtK(maxS*(1-g))}</text>
      </g>;})}
      <path d={areaPath} fill={`url(#${gradId})`}/>
      <polyline points={pts} fill="none" stroke={C.brand} strokeWidth="2"/>
      {n<=14&&data.map((d,i)=><circle key={i} cx={x(i)} cy={yM(d[leftKey]||0)} r="3" fill={C.brand}/>)}
      <path d={linePath} fill="none" stroke={C.gold} strokeWidth="2" strokeDasharray="4 3"/>
      {data.map((d,i)=>i%step===0?<text key={i} x={x(i)} y={H-8} fill={C.faint} fontSize="11" textAnchor="middle" className="num">{d.label}</text>:null)}
    </svg>
    <div className="flex g4" style={{fontSize:12,color:C.dim,justifyContent:"center",marginTop:4}}>
      <span className="flex ac g2"><span style={{width:10,height:10,borderRadius:2,background:C.brand}}/>{leftLabel}</span>
      <span className="flex ac g2"><span style={{width:10,height:2,background:C.gold}}/>{rightLabel}</span>
    </div>
  </div>;
}

function App(){
  const [tab,setTab]=useState("overview");
  const [preset,setPreset]=useState("thisMonth");
  const [customSince,setCustomSince]=useState(null);
  const [customUntil,setCustomUntil]=useState(null);
  const [all,setAll]=useState(null);
  const [ads,setAds]=useState(null);
  const [state,setState]=useState("loading");
  const [err,setErr]=useState(null);
  const [sync,setSync]=useState(null);
  const [busy,setBusy]=useState(false);

  const period=useMemo(()=>getPeriod(preset,customSince,customUntil),[preset,customSince,customUntil]);
  const periodKey=`${ymd(period.since)}_${ymd(period.until)}`;

  const pull=async(silent)=>{
    if(silent)setBusy(true); else setState("loading");
    try{
      const [r1,r2]=await Promise.all([
        fetch(`${WORKER}/insights?client=${CLIENT_ID}&since=${ymd(period.prevSince)}&until=${ymd(period.until)}`).then(r=>r.json()),
        fetch(`${WORKER}/ads?client=${CLIENT_ID}&since=${ymd(period.since)}&until=${ymd(period.until)}`).then(r=>r.json()),
      ]);
      if(r1.error)throw new Error(r1.error);
      if(r2.error)throw new Error(r2.error);
      setAll(toDays(r1.data));
      setAds({ads:r2.ads||[],adsets:r2.adsets||[],campaigns:r2.campaigns||[]});
      setState("ok"); setErr(null); setSync(new Date());
    }catch(e){ setErr(e.message); setState(p=>p==="ok"?"ok":"fail"); }
    finally{ setBusy(false); }
  };

  const firstRun=useRef(true);
  useEffect(()=>{
    if(firstRun.current){ pull(false); firstRun.current=false; }
    else{ pull(true); }
  },[periodKey]);
  useEffect(()=>{ if(!REFRESH_MIN)return; const t=setInterval(()=>pull(true),REFRESH_MIN*60000); return ()=>clearInterval(t); },[periodKey]);

  const days=useMemo(()=>all?all.filter(d=>d.date>=period.since&&d.date<=period.until):[],[all,period]);
  const prev=useMemo(()=>all?all.filter(d=>d.date>=period.prevSince&&d.date<=period.prevUntil):[],[all,period]);
  const sum=(a,k)=>a.reduce((x,y)=>x+(y[k]||0),0);
  const agg=useMemo(()=>{const g=a=>{const spend=sum(a,"spend"),messages=sum(a,"messages"),closed=sum(a,"closed"),
      impressions=sum(a,"impressions"),clicks=sum(a,"clicks"),reach=sum(a,"reach");
    return{spend,reach,impressions,clicks,messages,closed,
      reactions:sum(a,"reactions"),comments:sum(a,"comments"),
      revenue:closed*AOV,cpm:messages?spend/messages:0,
      ctr:impressions?(clicks/impressions)*100:0, cpc:clicks?spend/clicks:0,
      cpmImp:impressions?(spend/impressions)*1000:0,
      frequency:reach?impressions/reach:0,
      cpa:closed?spend/closed:0,
      roas:spend?(closed*AOV)/spend:0};};
    return{cur:g(days),prev:g(prev)};},[days,prev]);
  const delta=(a,b)=>b?((a-b)/b)*100:0;
  const cur=NAV.find(n=>n.id===tab);
  const compareLabel=COMPARE_LABEL[preset]||COMPARE_LABEL.custom;

  if(state==="loading") return <div style={{minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",flexDirection:"column",gap:14}}>
    <div className="num pulse" style={{width:44,height:44,borderRadius:12,background:`linear-gradient(135deg,${C.brand},${C.brandDim})`,
      display:"flex",alignItems:"center",justifyContent:"center",fontWeight:700,color:"#04150E",fontSize:20}}>W</div>
    <div style={{color:C.dim,fontSize:14}}>กำลังดึงข้อมูลจาก Meta...</div>
  </div>;

  if(state==="fail") return <div style={{minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",padding:20}}>
    <div style={{maxWidth:640,padding:18,borderRadius:14,background:C.neg+"16",border:`1px solid ${C.neg}55`}}>
      <div className="flex ac g2" style={{fontWeight:700,color:C.neg,marginBottom:8}}><Icon name="alert" size={17}/> ดึงข้อมูลไม่สำเร็จ</div>
      <div className="num" style={{fontSize:13,marginBottom:12,wordBreak:"break-all"}}>{err}</div>
      <div style={{fontSize:12.5,color:C.dim,lineHeight:1.8}}>
        1. <span className="num">ALLOWED_ORIGIN</span> ใน Worker ต้องเป็น <span className="num" style={{color:C.text}}>{location.origin}</span> เป๊ะๆ<br/>
        2. Worker ต้องเป็น v4.2 (มี <span className="num">/ads</span> และ <span className="num">/img</span>)<br/>
        3. <span className="num">META_TOKEN</span> / <span className="num">PAGE_TOKEN</span> ยังใช้ได้
      </div>
      <button onClick={()=>pull(false)} style={{marginTop:14,background:C.brand,color:"#04150E",borderRadius:10,padding:"10px 18px",fontSize:13.5,fontWeight:700}}>ลองใหม่</button>
    </div>
  </div>;

  return (
    <div className="flex">
      <aside className="side flex col">
        <div className="flex ac" style={{gap:10,padding:"0 16px",height:64}}>
          <div className="num" style={{width:34,height:34,borderRadius:9,background:`linear-gradient(135deg,${C.brand},${C.brandDim})`,
            display:"flex",alignItems:"center",justifyContent:"center",fontWeight:700,color:"#04150E"}}>W</div>
          <div><div style={{fontWeight:700,fontSize:15}}>{CLIENT_NAME}</div>
          <div style={{fontSize:10.5,color:C.faint,marginTop:-2}}>รายงานผลโฆษณา</div></div>
        </div>
        <nav className="flex col" style={{gap:4,padding:"8px 12px"}}>
          {NAV.map(n=><button key={n.id} onClick={()=>setTab(n.id)} style={{
            background:tab===n.id?C.panelHi:"transparent",color:tab===n.id?C.text:C.dim,
            border:`1px solid ${tab===n.id?C.line:"transparent"}`,borderRadius:10,padding:"10px 12px",
            fontSize:14,fontWeight:600,textAlign:"left",width:"100%"}}>{n.label}</button>)}
        </nav>
        <div style={{marginTop:"auto",padding:16,borderTop:`1px solid ${C.line}`}}>
          <div style={{fontSize:11,color:C.faint}}>Growth Syndicate Global</div>
          <div className="num" style={{fontSize:11,color:C.faint}}>v7.0 · อัปเดตสด</div>
        </div>
      </aside>

      <main className="fill">
        <header style={{position:"sticky",top:0,zIndex:10,background:C.bg+"ee",backdropFilter:"blur(8px)",borderBottom:`1px solid ${C.line}`}}>
          <div className="flex ac g3 wrap" style={{padding:"12px 16px"}}>
            <div>
              <div style={{fontSize:12,color:C.dim}}>{cur.sub}</div>
              <div style={{fontSize:18,fontWeight:700}}>{cur.label}</div>
            </div>
            <div className="flex ac g2">
              <span className={"num flex ac g2"+(busy?" pulse":"")} style={{fontSize:11,fontWeight:600,padding:"4px 10px",borderRadius:20,
                background:C.brand+"22",color:C.brand,border:`1px solid ${C.brand}55`}}>
                <span style={{width:6,height:6,borderRadius:3,background:C.brand,flexShrink:0}}/>
                {busy?"กำลังซิงก์":"สด · "+(sync?sync.toLocaleTimeString("th-TH",{hour:"2-digit",minute:"2-digit"}):"—")}
              </span>
              <button onClick={()=>pull(true)} title="รีเฟรช" className="flex ac" style={{background:C.panel,color:C.dim,
                border:`1px solid ${C.line}`,borderRadius:10,padding:"7px 11px"}}><Icon name="refresh" size={15} className={busy?"spin":""}/></button>
              <DateRangePicker preset={preset} setPreset={setPreset} customSince={customSince} customUntil={customUntil}
                setCustomSince={setCustomSince} setCustomUntil={setCustomUntil} period={period}/>
              <span className="num" style={{fontSize:12,color:C.faint,whiteSpace:"nowrap"}}>{fmtRangeShort(period.since,period.until)}</span>
            </div>
          </div>
          <nav className="mnav g2 scroll ovx" style={{padding:"0 12px 8px"}}>
            {NAV.map(n=><button key={n.id} onClick={()=>setTab(n.id)} style={{whiteSpace:"nowrap",
              background:tab===n.id?C.panelHi:"transparent",color:tab===n.id?C.text:C.dim,
              border:`1px solid ${tab===n.id?C.line:"transparent"}`,borderRadius:9,padding:"8px 12px",fontSize:13,fontWeight:600}}>{n.label}</button>)}
          </nav>
        </header>

        <div className="fade" style={{padding:20}} key={tab+periodKey}>
          {err&&state==="ok"&&<div style={{marginBottom:16}}><Note color={C.warn} icon="alert">
            รีเฟรชล่าสุดไม่สำเร็จ กำลังแสดงข้อมูลก่อนหน้า — <span className="num">{err}</span></Note></div>}
          {tab==="overview"&&<Overview agg={agg} days={days} delta={delta} compareLabel={compareLabel} period={period}/>}
          {tab==="ads"&&<AdsTab ads={ads}/>}
          {tab==="funnel"&&<Funnel agg={agg}/>}
          {tab==="content"&&<Content ads={ads}/>}
        </div>
      </main>
    </div>
  );
}

function Card({children,style,np}){return <div className="card" style={{...(np?{padding:0}:{}),...style}}>{children}</div>;}
function Note({color,icon,children}){
  return null;
}
function Kpi({label,value,delta,invert,unit,accent,sub,icon,compareLabel}){
  const up=delta>=0, good=invert?!up:up;
  return <Card>
    <div className="flex ac jb" style={{marginBottom:12}}>
      <div style={{fontSize:12.5,color:C.dim,fontWeight:500}}>{label}</div>
      <div className="flex ac" style={{width:30,height:30,borderRadius:8,background:(accent||C.brand)+"22",
        justifyContent:"center",color:accent||C.brand,flexShrink:0}}>{icon&&<Icon name={icon} size={15}/>}</div>
    </div>
    <div className="num" style={{fontSize:26,fontWeight:700,lineHeight:1}}>{value}
      {unit&&<span style={{fontSize:14,color:C.dim,marginLeft:3}}>{unit}</span>}</div>
    {delta!==undefined&&isFinite(delta)&&delta!==0
      ? <div className="flex ac" style={{gap:4,marginTop:10,fontSize:12,color:good?C.pos:C.neg}}>
          <Icon name={up?"arrowUp":"arrowDown"} size={12}/><span className="num" style={{fontWeight:600}}>{Math.abs(delta).toFixed(1)}%</span>
          <span style={{color:C.faint}}>{compareLabel||"เทียบช่วงก่อน"}</span></div>
      : sub?<div style={{marginTop:10,fontSize:11.5,color:C.faint}}>{sub}</div>:null}
  </Card>;
}

/* ---------- ตัวเลือกช่วงวันที่ ---------- */
function DateRangePicker({preset,setPreset,customSince,customUntil,setCustomSince,setCustomUntil,period}){
  const [open,setOpen]=useState(false);
  const [tmpSince,setTmpSince]=useState(ymd(customSince||period.since));
  const [tmpUntil,setTmpUntil]=useState(ymd(customUntil||period.until));
  const isCustom=preset==="custom";
  return <div style={{position:"relative"}}>
    <button onClick={()=>setOpen(o=>!o)} className="flex ac g2" style={{background:C.panel,
      border:`1px solid ${C.line}`,borderRadius:10,padding:"7px 12px",fontSize:13,color:C.text,fontWeight:600}}>
      <Icon name="calendar" size={15} style={{color:C.dim}}/>
      <span className="num">{period.label}</span>
      <Icon name="chevronDown" size={13} style={{color:C.faint}}/>
    </button>
    {open&&<React.Fragment>
      <div onClick={()=>setOpen(false)} style={{position:"fixed",inset:0,zIndex:20}}/>
      <div style={{position:"absolute",top:"calc(100% + 6px)",right:0,zIndex:30,background:C.panel,
        border:`1px solid ${C.line}`,borderRadius:12,padding:8,width:"min(230px, calc(100vw - 32px))",boxShadow:"0 12px 32px #04150Eaa"}}>
        {PRESETS.map(pr=><button key={pr.id} onClick={()=>{setPreset(pr.id);setOpen(false);}}
          className="flex ac jb" style={{width:"100%",textAlign:"left",
            background:(!isCustom&&preset===pr.id)?C.panelHi:"transparent",
            color:(!isCustom&&preset===pr.id)?C.text:C.dim,border:"none",borderRadius:8,
            padding:"8px 10px",fontSize:13,fontWeight:(!isCustom&&preset===pr.id)?600:500,marginBottom:2}}>
          {pr.label}{!isCustom&&preset===pr.id&&<Icon name="check" size={13} style={{color:C.brand}}/>}
        </button>)}
        <div style={{height:1,background:C.line,margin:"6px 2px"}}/>
        <div style={{padding:"4px 10px 8px",fontSize:12,color:C.faint,fontWeight:isCustom?700:500}}>
          กำหนดเอง{isCustom&&<Icon name="check" size={12} style={{color:C.brand,marginLeft:6}}/>}</div>
        <div className="flex col g2" style={{padding:"0 10px 10px"}}>
          <input type="date" value={tmpSince} onChange={e=>setTmpSince(e.target.value)}
            style={{background:C.bg,border:`1px solid ${C.line}`,borderRadius:8,padding:"6px 8px",color:C.text,fontSize:12.5}}/>
          <input type="date" value={tmpUntil} onChange={e=>setTmpUntil(e.target.value)}
            style={{background:C.bg,border:`1px solid ${C.line}`,borderRadius:8,padding:"6px 8px",color:C.text,fontSize:12.5}}/>
          <button onClick={()=>{
              if(!tmpSince||!tmpUntil)return;
              const s=new Date(tmpSince+"T00:00:00"), u=new Date(tmpUntil+"T00:00:00");
              if(s>u)return;
              setCustomSince(s); setCustomUntil(u); setPreset("custom"); setOpen(false);
            }} style={{background:C.brand,color:"#04150E",borderRadius:8,padding:"8px 10px",fontSize:12.5,fontWeight:700,marginTop:2}}>ใช้ช่วงนี้</button>
        </div>
      </div>
    </React.Fragment>}
  </div>;
}
function Stat({label,value,accent,big}){
  return <div className="flex ac jb" style={{marginTop:big?0:10}}>
    <span style={{fontSize:13,color:C.dim}}>{label}</span>
    <span className="num" style={{fontWeight:700,fontSize:big?24:15,color:accent||C.text}}>{value}</span></div>;
}
function M({label,v,accent}){
  return <div className="flex ac g2"><span style={{color:C.dim}}>{label}</span>
    <span className="num mla" style={{fontWeight:600,color:accent?C.brand:C.text}}>{v}</span></div>;
}
function Mini({label,v,hot,text}){
  return <Card><div style={{fontSize:12,color:C.dim,marginBottom:8}}>{label}</div>
    <div className="num" style={{fontSize:24,fontWeight:700,color:hot?C.gold:C.text}}>
      {text!==undefined?text:(isFinite(v)?v:0).toFixed(2)+"%"}</div></Card>;
}

/* ---------- OVERVIEW ---------- */
function Overview({agg,days,delta,compareLabel,period}){
  const c=agg.cur,p=agg.prev;
  const daysWithCpa=days.map(d=>({...d,cpa:d.closed?d.spend/d.closed:0}));
  const daysWithCpm=days.map(d=>({...d,cpm:d.messages?d.spend/d.messages:0}));
  return <div className="flex col g4">
    <div className="grid k7">
      <Kpi icon="wallet" label="งบยิงแอด" value={fmtB(c.spend)} delta={delta(c.spend,p.spend)} accent={C.gold} compareLabel={compareLabel}/>
      <Kpi icon="users" label="การเข้าถึง" value={fmtK(c.reach)} delta={delta(c.reach,p.reach)} compareLabel={compareLabel}/>
      <Kpi icon="eye" label="การแสดงผล" value={fmtK(c.impressions)} delta={delta(c.impressions,p.impressions)} compareLabel={compareLabel}/>
      <Kpi icon="trending" label="ความถี่" value={c.frequency.toFixed(2)} unit="ครั้ง/คน" delta={delta(c.frequency,p.frequency)} compareLabel={compareLabel}/>
      <Kpi icon="target" label="ต้นทุนต่อการแสดงผล 1000 ครั้ง" value={fmtB2(c.cpmImp)} delta={delta(c.cpmImp,p.cpmImp)} invert accent={C.gold} compareLabel={compareLabel}/>
      <Kpi icon="click" label="จำนวนคลิก" value={fmtN(c.clicks)} delta={delta(c.clicks,p.clicks)} compareLabel={compareLabel}/>
      <Kpi icon="card" label="ต้นทุนต่อคลิก" value={fmtB2(c.cpc)} delta={delta(c.cpc,p.cpc)} invert accent={C.gold} compareLabel={compareLabel}/>
      <Kpi icon="click" label="อัตราการคลิก" value={c.ctr.toFixed(2)} unit="%" delta={delta(c.ctr,p.ctr)} compareLabel={compareLabel}/>
      <Kpi icon="message" label="คนทัก (แชท)" value={fmtN(c.messages)} delta={delta(c.messages,p.messages)} compareLabel={compareLabel}/>
      <Kpi icon="target" label="ต้นทุน/การทัก" value={fmtB(c.cpm)} delta={delta(c.cpm,p.cpm)} invert accent={C.gold} compareLabel={compareLabel}/>
      <Kpi icon="cart" label="จำนวนการซื้อ" value={fmtN(c.closed)} delta={delta(c.closed,p.closed)} compareLabel={compareLabel}/>
      <Kpi icon="target" label="ต้นทุนต่อการซื้อ" value={c.closed?fmtB(c.cpa):"—"} delta={delta(c.cpa,p.cpa)} invert accent={C.gold} compareLabel={compareLabel}/>
    </div>
    {c.closed>0
      ? <Note color={C.brand}>ยอดซื้อที่ Meta track ได้ <b className="num">{fmtN(c.closed)}</b> ราย · ประมาณการยอดขาย <b className="num">{fmtB(c.revenue)}</b> (× AOV {fmtB(AOV)})</Note>
      : <Note color={C.warn}>แคมเปญนี้เป็นแบบ <b>Messages</b> — ตัวเลขที่วัดผลได้จริงคือ "คนทัก" และ "ต้นทุน/การทัก" ส่วนยอดขายต้องดูจากที่ร้านบันทึกเอง</Note>}
    <Card>
      <div style={{fontWeight:600}}>คนทัก vs ต้นทุน/การทัก รายวัน</div>
      <div style={{fontSize:12,color:C.dim,marginBottom:12}}>ดูว่าต้นทุนต่อการทักแต่ละวันเป็นอย่างไร</div>
      <TrendChart data={daysWithCpm} leftKey="messages" rightKey="cpm" leftLabel="คนทัก (แกนซ้าย)" rightLabel="ต้นทุน/การทัก (แกนขวา)"/>
    </Card>
    <Card>
      <div style={{fontWeight:600}}>คนซื้อ vs ต้นทุน/การซื้อ รายวัน</div>
      <div style={{fontSize:12,color:C.dim,marginBottom:12}}>ดูว่าการซื้อแต่ละวันมาในต้นทุนเท่าไหร่</div>
      <TrendChart data={daysWithCpa} leftKey="closed" rightKey="cpa" leftLabel="คนซื้อ (แกนซ้าย)" rightLabel="ต้นทุน/การซื้อ (แกนขวา)"/>
    </Card>
  </div>;
}

/* ---------- ADS TAB: เฉพาะระดับชิ้นงานโฆษณา ---------- */
function AdsTab({ads}){
  const [sort,setSort]=useState("spend");
  if(!ads) return <Card><span style={{color:C.dim,fontSize:13}}>กำลังโหลด...</span></Card>;
  const rows0=(ads.ads||[]).filter(a=>a.impressions>0);
  if(!rows0.length) return <Card><span style={{color:C.dim,fontSize:13}}>ไม่มีชิ้นงานโฆษณาที่มีการแสดงผลในช่วงนี้</span></Card>;

  const SORTS={
    spend:{label:"งบมากสุด",fn:(a,b)=>b.spend-a.spend},
    messages:{label:"คนทักมากสุด",fn:(a,b)=>b.messages-a.messages},
    cpm:{label:"ต้นทุน/ทัก ถูกสุด",fn:(a,b)=>(a.messages?a.costPerMessage:Infinity)-(b.messages?b.costPerMessage:Infinity)},
    purchases:{label:"คนซื้อมากสุด",fn:(a,b)=>b.purchases-a.purchases},
    cpa:{label:"ต้นทุนซื้อถูกสุด",fn:(a,b)=>(a.purchases?a.spend/a.purchases:Infinity)-(b.purchases?b.spend/b.purchases:Infinity)},
  };
  const rows=[...rows0].sort(SORTS[sort].fn);
  const withMsg=rows.filter(r=>r.messages>0);
  const best=withMsg.length?[...withMsg].sort((a,b)=>a.costPerMessage-b.costPerMessage)[0]:null;
  const worst=withMsg.length>1?[...withMsg].sort((a,b)=>b.costPerMessage-a.costPerMessage)[0]:null;
  const maxCpm=Math.max(...rows.map(r=>r.costPerMessage||0))||1;
  const totalSpend=rows.reduce((a,r)=>a+r.spend,0)||1;
  const maxSpend=Math.max(...rows.map(r=>r.spend))||1;
  const maxMessages=Math.max(...rows.map(r=>r.messages))||1;
  const noMsg=rows.filter(r=>!r.messages&&r.spend>0);
  const wasted=noMsg.reduce((a,r)=>a+r.spend,0);
  const freq=r=>sd(r.impressions,r.reach);
  const cpaOf=r=>r.purchases?r.spend/r.purchases:0;
  const maxPurchases=Math.max(...rows.map(r=>r.purchases||0))||1;
  const maxCpa=Math.max(...rows.map(r=>cpaOf(r)))||1;
  const withPurchases=rows.filter(r=>r.purchases>0);
  const bestCpa=withPurchases.length?[...withPurchases].sort((a,b)=>cpaOf(a)-cpaOf(b))[0]:null;
  const RANK={
    spend:{
      desc:"เรียงจากงบมากไปน้อย",
      valueLabel:r=>fmtB(r.spend),
      barPct:r=>(r.spend/maxSpend*100),
      barColor:()=>`linear-gradient(90deg,${C.brand},${C.brandDim})`,
      sub:r=>`แสดงผล ${fmtN(r.impressions)} · ความถี่ ${freq(r).toFixed(2)} · ทัก ${fmtN(r.messages)}`,
    },
    messages:{
      desc:"เรียงจากคนทักมากไปน้อย",
      valueLabel:r=>fmtN(r.messages)+" ทัก",
      barPct:r=>(r.messages/maxMessages*100),
      barColor:(r,i)=>i===0?`linear-gradient(90deg,${C.brand},${C.brandDim})`:C.brandDim+"77",
      sub:r=>`งบ ${fmtB(r.spend)} · ต้นทุน/ทัก ${r.messages?fmtB(r.costPerMessage):"—"} · ความถี่ ${freq(r).toFixed(2)}`,
    },
    cpm:{
      desc:"เรียงจากต้นทุน/ทักถูกสุดไปแพงสุด · เทาคือยังไม่มีคนทัก",
      valueLabel:r=>r.messages?fmtB(r.costPerMessage):"—",
      barPct:r=>r.messages?(r.costPerMessage/maxCpm*100):100,
      barColor:r=>r===best?C.brand:r.messages?C.brandDim+"99":C.line,
      sub:r=>`ทัก ${fmtN(r.messages)} · งบ ${fmtB(r.spend)} · แสดงผล ${fmtN(r.impressions)}`,
    },
    purchases:{
      desc:"เรียงจากคนซื้อมากไปน้อย",
      valueLabel:r=>fmtN(r.purchases)+" ครั้ง",
      barPct:r=>(r.purchases/maxPurchases*100),
      barColor:(r,i)=>i===0?`linear-gradient(90deg,${C.brand},${C.brandDim})`:C.brandDim+"77",
      sub:r=>`งบ ${fmtB(r.spend)} · ต้นทุน/ซื้อ ${r.purchases?fmtB(cpaOf(r)):"—"} · ทัก ${fmtN(r.messages)}`,
    },
    cpa:{
      desc:"เรียงจากต้นทุน/ซื้อถูกสุดไปแพงสุด · เทาคือยังไม่มีคนซื้อ",
      valueLabel:r=>r.purchases?fmtB(cpaOf(r)):"—",
      barPct:r=>r.purchases?(cpaOf(r)/maxCpa*100):100,
      barColor:r=>r===bestCpa?C.brand:r.purchases?C.brandDim+"99":C.line,
      sub:r=>`ซื้อ ${fmtN(r.purchases)} ครั้ง · งบ ${fmtB(r.spend)} · แสดงผล ${fmtN(r.impressions)}`,
    },
  };
  const rk=RANK[sort];
  const td={textAlign:"right",padding:"11px 14px"};
  const th={textAlign:"right",padding:"11px 14px",fontWeight:500};

  return <div className="flex col g4">
    <div className="flex g2 wrap ac">
      <div className="flex wrap" style={{background:C.panel,border:`1px solid ${C.line}`,borderRadius:10,padding:2}}>
        {Object.entries(SORTS).map(([id,s])=>
          <button key={id} onClick={()=>setSort(id)} style={{background:sort===id?C.brand:"transparent",
            color:sort===id?"#04150E":C.dim,borderRadius:8,padding:"7px 13px",fontSize:12.5,fontWeight:600}}>{s.label}</button>)}
      </div>
      <span className="num" style={{fontSize:12,color:C.faint}}>{rows.length} ชิ้นงาน</span>
    </div>

    {best&&<Note color={C.brand} icon="trophy"><b>คุ้มที่สุด: {best.name}</b> — ต้นทุนต่อการทัก <b className="num">{fmtB(best.costPerMessage)}</b>
      {" "}(ใช้งบ {fmtB(best.spend)} ได้ {fmtN(best.messages)} ทัก)
      {worst&&worst!==best&&<div style={{color:C.dim,marginTop:3}}>
        เทียบกับตัวแพงสุด "{worst.name}" ที่ {fmtB(worst.costPerMessage)}/ทัก —
        ต่างกัน <b className="num">{(worst.costPerMessage/best.costPerMessage).toFixed(1)} เท่า</b> พิจารณาย้ายงบมาทางตัวที่คุ้มกว่า</div>}
    </Note>}

    {wasted>0&&<Note color={C.warn} icon="alert">มี <b>{noMsg.length} ชิ้นงาน</b> ที่ใช้งบไปแล้ว <b className="num">{fmtB(wasted)}</b>
      {" "}({(wasted/totalSpend*100).toFixed(0)}% ของงบทั้งหมด) แต่<b>ยังไม่มีคนทักเลย</b> — ควรพิจารณาปิดหรือแก้ครีเอทีฟ</Note>}

    <Card>
      <div style={{fontWeight:600}}>{SORTS[sort].label}</div>
      <div style={{fontSize:12,color:C.dim,marginBottom:14}}>{rk.desc}</div>
      {rows.map((r,i)=><div key={i} style={{marginBottom:12}}>
        <div className="flex jb g2" style={{fontSize:12.5,marginBottom:5}}>
          <div className="flex ac g2" style={{minWidth:0,flex:1}}>
            <span className="num" style={{color:C.faint,fontSize:11,flexShrink:0,width:16}}>{i+1}</span>
            <span className="ell" title={r.name}>{r.name}</span>
          </div>
          <span className="num" style={{color:(sort==="cpm"&&r===best)||(sort==="cpa"&&r===bestCpa)?C.pos:C.text,fontWeight:600,whiteSpace:"nowrap",flexShrink:0}}>
            {rk.valueLabel(r)}</span>
        </div>
        <div style={{height:8,background:C.bg,borderRadius:4,overflow:"hidden"}}>
          <div style={{width:Math.max(3,rk.barPct(r))+"%",height:"100%",background:rk.barColor(r,i),borderRadius:4}}/>
        </div>
        <div style={{fontSize:11,color:C.faint,marginTop:4}}>{rk.sub(r)}</div>
      </div>)}
    </Card>

    <Card np>
      <div style={{padding:"16px 18px",borderBottom:`1px solid ${C.line}`,fontWeight:600}}>รายละเอียดรายชิ้นงาน</div>
      <div className="ovx scroll"><table style={{minWidth:860}}>
        <thead><tr style={{color:C.dim,fontSize:12}}>
          <th style={{textAlign:"left",padding:"11px 14px",fontWeight:500}}>ชิ้นงานโฆษณา</th>
          <th style={th}>งบ</th><th style={th}>แสดงผล</th><th style={th}>ความถี่</th><th style={th}>คลิกทั้งหมด</th>
          <th style={th}>อัตราการคลิก</th><th style={th}>CPC</th><th style={th}>คนทัก</th><th style={th}>ต้นทุน/ทัก</th></tr></thead>
        <tbody>{rows.map((r,i)=><tr key={i} style={{borderTop:`1px solid ${C.line}`}}>
          <td style={{padding:"11px 14px",fontWeight:500,maxWidth:260}}>
            <div className="flex ac g2">
              {r===best&&<span title="คุ้มที่สุด" style={{width:6,height:6,borderRadius:3,background:C.brand,flexShrink:0}}/>}
              {!r.messages&&r.spend>0&&<span title="ยังไม่มีคนทัก" style={{width:6,height:6,borderRadius:3,background:C.warn,flexShrink:0}}/>}
              <span className="ell" title={r.name}>{r.name}</span></div>
          </td>
          <td className="num" style={td}>{fmtB(r.spend)}</td>
          <td className="num" style={td}>{fmtN(r.impressions)}</td>
          <td className="num" style={td}>{freq(r).toFixed(2)}</td>
          <td className="num" style={td}>{fmtN(r.clicks)}</td>
          <td className="num" style={td}>{(r.ctr||0).toFixed(2)}%</td>
          <td className="num" style={td}>{fmtB2(r.cpc||0)}</td>
          <td className="num" style={{...td,fontWeight:600}}>{fmtN(r.messages)}</td>
          <td className="num" style={{...td,color:r===best?C.pos:C.text,fontWeight:600}}>{r.messages?fmtB(r.costPerMessage):"—"}</td>
        </tr>)}</tbody>
      </table></div>
    </Card>
  </div>;
}

/* ---------- FUNNEL: เข้าถึง → คลิกทั้งหมด → ทักแชท → ซื้อ ---------- */
function Funnel({agg}){
  const c=agg.cur;
  const stages=[
    {key:"reach",label:"การเข้าถึง",desc:"คนที่เห็นโฆษณา",value:c.reach,color:C.brand},
    {key:"click",label:"คลิกทั้งหมด",desc:"คนที่คลิกโฆษณา",value:c.clicks,color:"#5FB57A"},
    {key:"message",label:"ทักแชท",desc:"ลูกค้าที่ทักเข้ามา",value:c.messages,color:"#9CB86A"},
    {key:"closed",label:"ซื้อ (Purchases)",desc:"ที่ Meta track ได้",value:c.closed,color:C.gold}];
  const max=stages[0].value||1;
  let big={drop:0};
  for(let i=1;i<stages.length;i++){const pv=stages[i-1].value,cv=stages[i].value;
    if(pv>0&&cv>0){const conv=cv/pv,drop=1-conv; if(drop>big.drop)big={drop,from:stages[i-1].label,to:stages[i].label,conv};}}
  return <div className="flex col g4">
    {c.closed===0&&<Note color={C.warn} icon="alert">
      ยอด <b>ซื้อ (Purchases)</b> เป็น 0 ในช่วงนี้ — อาจเป็นเพราะยังไม่มีการซื้อจริง หรือยังไม่ได้ติดตั้ง
      Meta Pixel / Conversions API ให้ส่ง event <span className="num">Purchase</span> กลับมา ลองตรวจที่ Events Manager
    </Note>}
    {big.from&&<Note color={C.warn} icon="flame"><b>จุดรั่วที่ใหญ่ที่สุด: {big.from} → {big.to}</b> — เหลือแค่ <b className="num">{(big.conv*100).toFixed(1)}%</b> ที่ไปต่อ
      <div style={{color:C.dim,marginTop:3}}>ถ้าอุดจุดนี้ได้ ผลลัพธ์ปลายทางจะโตขึ้นโดยไม่ต้องเพิ่มงบแอดเลย</div></Note>}
    <Card>
      <div className="flex ac jb"><div style={{fontWeight:600}}>เส้นทางลูกค้า จากคนเห็น → คนซื้อ</div>
        <div style={{fontSize:12,color:C.dim}}>งบ {fmtB(c.spend)}</div></div>
      <div style={{fontSize:12,color:C.dim,marginBottom:20}}>ตัวเลขในวงเล็บ = สัดส่วนที่ผ่านมาจากด่านก่อนหน้า</div>
      <div className="flex col" style={{gap:12}}>
        {stages.map((s,i)=>{
          const w=Math.max(8,Math.sqrt(s.value/max)*100);
          const conv=i===0?100:(stages[i-1].value?(s.value/stages[i-1].value)*100:0);
          const cost=s.value?c.spend/s.value:0;
          return <div key={s.key} className="flex ac g3">
            <div style={{width:132,flexShrink:0}}>
              <div style={{fontSize:13.5,fontWeight:600}}>{s.label}</div>
              <div style={{fontSize:11,color:C.faint}}>{s.desc}</div></div>
            <div className="fill">
              <div className="flex ac jb" style={{width:w+"%",background:`linear-gradient(90deg,${s.color}dd,${s.color}77)`,
                borderRadius:8,padding:"12px 14px",minWidth:100,transition:"width .5s"}}>
                <span className="num" style={{fontWeight:700,fontSize:17,color:"#04150E"}}>{fmtN(s.value)}</span>
                {i>0&&s.value>0&&<span className="num" style={{fontSize:11.5,color:"#04150E",opacity:.7,fontWeight:600}}>({conv.toFixed(1)}%)</span>}
              </div></div>
            <div style={{width:92,flexShrink:0,textAlign:"right"}}>
              <div className="num" style={{fontSize:13,fontWeight:600}}>{s.value?fmtB(cost):"–"}</div>
              <div style={{fontSize:10.5,color:C.faint}}>ต้นทุน/ราย</div></div>
          </div>;})}
      </div>
    </Card>
    <div className="grid k3f">
      <Mini label="เข้าถึง → คลิก" v={sd(c.clicks,c.reach)*100}/>
      <Mini label="คลิก → ทัก" v={sd(c.messages,c.clicks)*100}/>
      <Mini label="ทัก → ซื้อ" v={sd(c.closed,c.messages)*100} hot/>
    </div>
  </div>;
}

/* ---------- CONTENT: masonry แบบ Pinterest ---------- */
function Content({ads}){
  if(!ads) return <Card><span style={{color:C.dim,fontSize:13}}>กำลังโหลด...</span></Card>;
  const list=(ads.ads||[]).filter(a=>a.impressions>0);
  if(!list.length) return <Card><span style={{color:C.dim,fontSize:13}}>ไม่มีโฆษณาที่มีการแสดงผลในช่วงนี้</span></Card>;
  const byMsg=[...list].sort((a,b)=>b.messages-a.messages);
  const top=byMsg[0];
  const totalMsg=list.reduce((a,p)=>a+p.messages,0);
  const totalReach=list.reduce((a,p)=>a+p.reach,0);
  const totalImp=list.reduce((a,p)=>a+p.impressions,0);
  const totalSpend=list.reduce((a,p)=>a+p.spend,0);
  const totalReactions=list.reduce((a,p)=>a+p.reactions,0);
  const totalComments=list.reduce((a,p)=>a+p.comments,0);
  const totalShares=list.reduce((a,p)=>a+(p.shares||0),0);
  const totalSaves=list.reduce((a,p)=>a+(p.saves||0),0);
  const totalProfileVisits=list.reduce((a,p)=>a+(p.profileVisits||0),0);
  const totalPageLikes=list.reduce((a,p)=>a+(p.pageLikes||0),0);
  const totalIgFollows=list.reduce((a,p)=>a+(p.igFollows||0),0);
  const cpmContent=totalImp?totalSpend/totalImp*1000:0;
  const freqContent=totalReach?totalImp/totalReach:0;

  return <div className="flex col g4">
    <div className="grid k7">
      <Kpi icon="image" label="จำนวนโฆษณาทั้งหมด" value={fmtN(list.length)}/>
      <Kpi icon="users" label="การเข้าถึง" value={fmtK(totalReach)}/>
      <Kpi icon="eye" label="การแสดงผล" value={fmtK(totalImp)}/>
      <Kpi icon="target" label="ต้นทุนต่อการแสดงผล 1000 ครั้ง" value={fmtB2(cpmContent)} accent={C.gold}/>
      <Kpi icon="trending" label="ความถี่" value={freqContent.toFixed(2)} unit="ครั้ง/คน"/>
      <Kpi icon="heart" label="กดถูกใจ" value={fmtN(totalReactions)} accent={C.brand}/>
      <Kpi icon="comment" label="คอมเมนต์" value={fmtN(totalComments)}/>
      <Kpi icon="share" label="แชร์" value={fmtN(totalShares)}/>
      <Kpi icon="bookmark" label="บันทึก" value={fmtN(totalSaves)}/>
      <Kpi icon="user" label="เข้าชมโปรไฟล์" value={fmtN(totalProfileVisits)}/>
      <Kpi icon="thumbsUp" label="ไลก์เพจ" value={fmtN(totalPageLikes)}/>
      <Kpi icon="userPlus" label="ผู้ติดตาม Instagram" value={fmtN(totalIgFollows)}/>
    </div>

    {top&&top.messages>0&&<Note color={C.brand} icon="flame"><b>ครีเอทีฟที่ดึงคนทักดีที่สุด:</b> {top.name} — ทำได้ <b className="num">{fmtN(top.messages)}</b> ทัก
      ที่ต้นทุน <b className="num">{fmtB(top.costPerMessage)}</b>/ทัก
      <div style={{color:C.dim,marginTop:3}}>ควรผลิตครีเอทีฟแนวนี้เพิ่มและเทงบต่อ</div></Note>}

    <div className="masonry">
      {byMsg.map((p,i)=>{
        const post=fbPostUrl(p.postId);
        const link=post||p.img;
        const isVid=p.creativeType==="VIDEO";
        return <div className="mitem" key={i}>
          <Card style={{padding:0,overflow:"hidden"}}>
            <a href={link} target="_blank" rel="noreferrer" className="thumb"
              title={post?(isVid?"เปิดวิดีโอบนเฟซบุ๊ก":"เปิดโพสต์จริงบนเฟซบุ๊ก"):"ดูภาพเต็ม"}
              style={{display:"block",background:C.bg,cursor:"pointer",lineHeight:0,position:"relative"}}>
              <img src={p.img} alt="" loading="lazy" style={{width:"100%",height:"auto",display:"block"}}
                onError={e=>{e.target.parentNode.innerHTML='<div style="height:120px;display:flex;align-items:center;justify-content:center;color:'+C.faint+';font-size:12.5px;line-height:1.5">ไม่พบรูปพรีวิว</div>';}}/>
              {isVid&&<span className="playbtn" style={{position:"absolute",top:"50%",left:"50%",
                transform:"translate(-50%,-50%)",width:56,height:56,borderRadius:"50%",
                background:"#04150Ecc",border:`1.5px solid ${C.text}88`,backdropFilter:"blur(4px)",
                display:"flex",alignItems:"center",justifyContent:"center",transition:"all .2s"}}>
                <span style={{width:0,height:0,borderTop:"9px solid transparent",borderBottom:"9px solid transparent",
                  borderLeft:`15px solid ${C.text}`,marginLeft:4}}/>
              </span>}
              <span className="flex ac g2" style={{position:"absolute",top:10,right:10,background:"#04150Ecc",color:C.text,
                fontSize:11,fontWeight:600,padding:"4px 9px",borderRadius:20,lineHeight:1.4,
                backdropFilter:"blur(4px)",border:`1px solid ${C.line}`}}>
                <Icon name={isVid?"video":"image"} size={12}/>{isVid?"วิดีโอ":"รูปภาพ"}{post&&<Icon name="external" size={11}/>}</span>
            </a>
            <div style={{padding:16,borderTop:`1px solid ${C.line}`}}>
              <div className="ell" style={{fontSize:11.5,color:C.faint,marginBottom:10}} title={p.campaignName}>
                {p.campaignName} · {p.adsetName}</div>
              {p.body&&<div style={{fontSize:12.5,color:C.dim,lineHeight:1.6,marginBottom:12,
                display:"-webkit-box",WebkitLineClamp:3,WebkitBoxOrient:"vertical",overflow:"hidden"}}>{p.body}</div>}
              <div className="grid k2" style={{gap:"9px 12px",fontSize:12.5}}>
                <M label="อัตรามีส่วนร่วม" v={(p.impressions?(p.reactions+p.comments+(p.shares||0)+(p.saves||0))/p.impressions*100:0).toFixed(2)+"%"}/>
                <M label="อัตราการคลิก" v={(p.ctr||0).toFixed(2)+"%"}/>
                <M label="อัตราการทัก" v={(p.impressions?p.messages/p.impressions*100:0).toFixed(2)+"%"}/>
                <M label="อัตราการซื้อ" v={(p.impressions?p.purchases/p.impressions*100:0).toFixed(2)+"%"}/>
              </div>
            </div>
          </Card>
        </div>;
      })}
    </div>

    <Note color={C.warn}>ข้อมูลหน้านี้เป็น<b>ผลจากการยิงแอดเท่านั้น</b> — ยอดกดใจ/คอมเมนต์ที่เกิดจากคนเห็นโพสต์แบบออร์แกนิกจะไม่รวมอยู่ในนี้</Note>
  </div>;
}

document.getElementById("boot").style.display="none";
ReactDOM.createRoot(document.getElementById("root")).render(<App/>);
