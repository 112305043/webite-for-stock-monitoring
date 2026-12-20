const industryByCode = {
  "2330":"半導體", "3661":"ASIC 設計", "3443":"ASIC 設計", "3035":"ASIC 設計",
  "2382":"AI 伺服器", "6669":"AI 伺服器", "2376":"AI 伺服器",
  "3017":"電子零組件", "2317":"電子零組件", "2308":"電子零組件",
  "3037":"PCB", "3711":"半導體", "2454":"半導體", "2881":"金融", "2603":"航運"
};
const pageNames=["market","institutions","industries","asic"];
let marketData=null;
let selectedIndustry="全部";
let trendDays=5;
let rankOrder="buy";
const LIVE_FEED_URL=String(window.TW_STOCK_LIVE?.endpoint||"").trim();
const LIVE_POLL_MS=Math.max(10000,Number(window.TW_STOCK_LIVE?.pollMs)||15000);
let dailyMarketData=null;

function esc(value){return String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function numeric(value){if(value===null||value===undefined||value==="")return null;const parsed=Number(value);return Number.isFinite(parsed)?parsed:null;}
function number(value,digits=2){const n=numeric(value);return n===null?"--":n.toLocaleString("zh-TW",{minimumFractionDigits:digits,maximumFractionDigits:digits});}
function signed(value,digits=2,suffix=""){const n=numeric(value);if(n===null)return "--";return `${n>0?"+":""}${n.toLocaleString("zh-TW",{minimumFractionDigits:digits,maximumFractionDigits:digits})}${suffix}`;}
function dateText(value){return value?String(value).replaceAll("-","/"):"--";}
function setChange(targetId,change,pct){
  const el=document.getElementById(targetId);if(!el)return;
  const changeValue=numeric(change),pctValue=numeric(pct);
  if(changeValue===null||pctValue===null){el.textContent="官方資料尚未提供";el.className="";return;}
  const direction=changeValue>0?"▲ ":changeValue<0?"▼ ":"";
  el.textContent=`${direction}${signed(changeValue,2)} 點　${signed(pctValue,2,"%")}`;
  el.className=changeValue>0?"up":changeValue<0?"down":"";
}

document.querySelectorAll("[data-page]").forEach(button=>button.addEventListener("click",()=>showPage(button.dataset.page)));
document.querySelectorAll("[data-goto]").forEach(button=>button.addEventListener("click",()=>showPage(button.dataset.goto)));
document.querySelectorAll("[data-trend-days]").forEach(button=>button.addEventListener("click",()=>{
  trendDays=Number(button.dataset.trendDays)||5;
  document.querySelectorAll("[data-trend-days]").forEach(item=>item.classList.toggle("active",item===button));
  renderInstitutionTrend();
}));
document.getElementById("trend-investor").addEventListener("change",renderInstitutionTrend);
document.getElementById("rank-market").addEventListener("change",renderInstitutionRanks);
document.getElementById("rank-investor").addEventListener("change",renderInstitutionRanks);
document.querySelectorAll("[data-rank-order]").forEach(button=>button.addEventListener("click",()=>{
  rankOrder=button.dataset.rankOrder;
  document.querySelectorAll("[data-rank-order]").forEach(item=>item.classList.toggle("active",item===button));
  renderInstitutionRanks();
}));
function showPage(name){
  document.querySelectorAll(".page").forEach(el=>el.classList.toggle("active",el.id===`page-${name}`));
  document.querySelectorAll(".nav-item").forEach(el=>el.classList.toggle("active",el.dataset.page===name));
  history.replaceState(null,"",`#${name}`);window.scrollTo({top:0,behavior:"smooth"});
}
const startPage=location.hash.slice(1);if(pageNames.includes(startPage))showPage(startPage);

function isTaipeiMarketOpen(){
  const parts=new Intl.DateTimeFormat("en-US",{timeZone:"Asia/Taipei",weekday:"short",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());
  const value=Object.fromEntries(parts.map(part=>[part.type,part.value]));
  const minutes=Number(value.hour)*60+Number(value.minute);
  return ["Mon","Tue","Wed","Thu","Fri"].includes(value.weekday)&&minutes>=540&&minutes<810;
}
function updateTime(value){const date=new Date(value);return Number.isNaN(date.getTime())?"--":date.toLocaleString("zh-TW",{timeZone:"Asia/Taipei",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false});}
function setMarketStatus(message){const status=document.getElementById("data-status");if(status)status.innerHTML="<i></i>"+esc(message);}
async function refreshLiveMarket(){
  if(!LIVE_FEED_URL||!isTaipeiMarketOpen())return;
  try{
    const response=await fetch(LIVE_FEED_URL,{cache:"no-store"});if(!response.ok)throw new Error("行情服務回應 "+response.status);
    const incoming=await response.json();
    const validIndex=index=>index&&numeric(index.close)>0&&numeric(index.change)!==null&&numeric(index.changePct)!==null&&/^\d{4}-\d{2}-\d{2}$/.test(String(index.date||""));
    const sourceName=String(incoming?.source||"").trim(),delaySeconds=numeric(incoming?.delaySeconds);
    if(!incoming?.updatedAt||!validIndex(incoming?.indices?.taiex)||!validIndex(incoming?.indices?.tpex)||!Array.isArray(incoming.sectors)||!Array.isArray(incoming.quotes)||!sourceName||delaySeconds===null||delaySeconds<0)throw new Error("盤中行情欄位不完整");
    if(!incoming.sectors.length||incoming.sectors.some(row=>!row?.name||numeric(row.changePct)===null))throw new Error("類股行情資料不完整");
    const expectedSectors=new Set((dailyMarketData?.sectors||[]).map(row=>String(row.name||"")));
    const receivedSectors=new Set(incoming.sectors.map(row=>String(row.name||"")));
    if(!expectedSectors.size||[...expectedSectors].some(name=>!receivedSectors.has(name))||receivedSectors.size!==incoming.sectors.length)throw new Error("行情服務未涵蓋全部類股");
    const time=Date.parse(incoming.updatedAt),ageMs=Date.now()-time;if(!Number.isFinite(time)||ageMs< -30000||ageMs>120000)throw new Error("行情資料時間無效或已超過兩分鐘");
    const key=row=>String(row.market||"")+"::"+String(row.code||"");
    const validQuote=row=>row&&String(row.market||"").trim()&&String(row.code||"").trim()&&String(row.name||"").trim()&&String(row.industry||"").trim()&&/^\d{4}-\d{2}-\d{2}$/.test(String(row.date||""))&&numeric(row.close)>0&&numeric(row.change)!==null&&numeric(row.changePct)!==null;
    if(!incoming.quotes.length||incoming.quotes.some(row=>!validQuote(row)))throw new Error("個股行情欄位不完整");
    const received=new Set(incoming.quotes.map(key)),expected=new Set((dailyMarketData?.quotes||[]).map(key));
    const missing=[...expected].filter(item=>!received.has(item)).length;if(!expected.size||missing||received.size!==expected.size||received.size!==incoming.quotes.length)throw new Error("行情服務標的重複或未涵蓋全部標的");
    marketData={...dailyMarketData,...incoming,institutions:dailyMarketData?.institutions||{},live:{source:sourceName,updatedAt:incoming.updatedAt,delaySeconds}};
    renderMarket();
    const age=Math.max(Number(marketData.live.delaySeconds)||0,Math.max(0,Math.floor((Date.now()-time)/1000)));
    setMarketStatus((age<=15?"盤中行情":"延遲約 "+age+" 秒")+" · "+marketData.live.source+" · "+updateTime(time));
  }catch(error){marketData=dailyMarketData;if(marketData)renderMarket();setMarketStatus("盤中行情連線中斷 · 顯示官方盤後資料");console.error("Live market update unavailable",error);}
}
async function refreshOfficialSnapshot(){if(isTaipeiMarketOpen())return;await loadMarketData();setMarketStatus(LIVE_FEED_URL?"官方盤後資料 · 盤中更新時間 09:00–13:30":"官方盤後快照 · 盤中行情待設定");}
async function startMarketUpdates(){
  await loadMarketData();
  if(!LIVE_FEED_URL){setMarketStatus(isTaipeiMarketOpen()?"盤中行情尚未設定 · 顯示官方盤後資料":"官方盤後快照 · 盤中行情待設定");window.setInterval(refreshOfficialSnapshot,120000);return;}
  setMarketStatus(isTaipeiMarketOpen()?"正在連線盤中行情":"官方盤後資料 · 盤中更新時間 09:00–13:30");
  await refreshLiveMarket();
  window.setInterval(()=>{if(isTaipeiMarketOpen())refreshLiveMarket();},LIVE_POLL_MS);
  window.setInterval(()=>{if(!isTaipeiMarketOpen())refreshOfficialSnapshot();},120000);
}
async function loadMarketData(){
  const status=document.getElementById("data-status");
  try{
    const response=await fetch(`data/market.json?v=${Date.now()}`,{cache:"no-store"});
    if(!response.ok)throw new Error(`market.json ${response.status}`);
    dailyMarketData=await response.json();
    marketData=dailyMarketData;
    renderMarket();
    const hasAnyOfficialData=Boolean(marketData?.indices?.taiex||marketData?.indices?.tpex||marketData?.quotes?.length);
    status.innerHTML=hasAnyOfficialData?"<i></i>官方盤後資料":"<i></i>官方資料尚未提供";
  }catch(error){
    status.innerHTML="<i></i>官方行情目前無法取得";
    document.getElementById("market-data-badge").textContent="行情資料載入失敗";
    document.getElementById("candle-chart").textContent="目前無法讀取已發布的官方行情快照；頁面不會以示範值填補。";
    document.getElementById("sector-chart").innerHTML="<p class='body-copy'>官方類股指數資料目前無法取得。</p>";
    document.getElementById("industry-bars").innerHTML="<p class='body-copy'>官方類股指數資料目前無法取得。</p>";
    document.getElementById("search-results").innerHTML="<p class='body-copy'>官方行情目前無法取得，請稍後重新整理。</p>";
    document.getElementById("industry-table").innerHTML="<tr><td colspan='7'>官方行情目前無法取得。</td></tr>";
    console.error("Unable to load official market snapshot",error);
  }
}

function renderIndustryBreadth(quotes,marketDate){const target=document.getElementById("industry-breadth");if(!target)return;const note=document.getElementById("breadth-note"),total=document.getElementById("breadth-total");const valid=quotes.filter(row=>(!marketDate||!row.date||row.date===marketDate)&&numeric(row.changePct)!==null);if(note)note.textContent=(marketDate?"資料日期 "+dateText(marketDate)+" · ":"")+"同日上市＋上櫃；未分類另列";if(total)total.textContent=valid.length.toLocaleString("zh-TW")+" 檔";if(!valid.length){target.innerHTML="<div class='data-message'>目前沒有可用的同日個股漲跌資料。</div>";return;}const byIndustry=new Map();for(const row of valid){const name=row.marketIndustry||row.industry||"未分類";if(!byIndustry.has(name))byIndustry.set(name,{name,up:0,down:0,flat:0,total:0});const group=byIndustry.get(name),change=numeric(row.changePct);group.total++;if(change>0)group.up++;else if(change<0)group.down++;else group.flat++;}const groups=[...byIndustry.values()].sort((a,b)=>b.total-a.total||a.name.localeCompare(b.name,"zh-Hant"));const sums=groups.reduce((result,group)=>({up:result.up+group.up,down:result.down+group.down,flat:result.flat+group.flat,total:result.total+group.total}),{up:0,down:0,flat:0,total:0});target.innerHTML="<div class='breadth-table-wrap'><table class='breadth-table'><thead><tr><th>產業</th><th>上漲</th><th>下跌</th><th>平盤</th><th>合計</th></tr></thead><tbody>"+groups.map(group=>"<tr><th scope='row'>"+esc(group.name)+"</th><td class='num-positive'>"+group.up.toLocaleString("zh-TW")+"</td><td class='num-negative'>"+group.down.toLocaleString("zh-TW")+"</td><td>"+group.flat.toLocaleString("zh-TW")+"</td><td>"+group.total.toLocaleString("zh-TW")+"</td></tr>").join("")+"</tbody><tfoot><tr><th scope='row'>總計</th><td class='num-positive'>"+sums.up.toLocaleString("zh-TW")+"</td><td class='num-negative'>"+sums.down.toLocaleString("zh-TW")+"</td><td>"+sums.flat.toLocaleString("zh-TW")+"</td><td>"+sums.total.toLocaleString("zh-TW")+"</td></tr></tfoot></table></div><p class='source-note'>只計算同一資料日且具備官方漲跌幅的個股；未分類標的獨立列示。</p>";}function renderNightFutures(){
  const target=document.getElementById("taifex-night-snapshot");if(!target)return;
  const night=marketData?.futures?.taiexNight;
  if(!night){target.innerHTML="<div class='data-message'>期交所最新已公布資料尚無可呈現的台股期貨夜盤行情。</div>";return;}
  const change=numeric(night.change),changePct=numeric(night.changePct),direction=change>0?"up":change<0?"down":"";
  const move=change===null?"期交所漲跌資料尚未提供":signed(change,0," 點")+(changePct===null?"":" · "+signed(changePct,2,"%"));
  target.innerHTML="<div class='futures-data'><div class='futures-price'><span>TX 主力月份 "+esc(night.contractMonth)+" · 資料日期 "+dateText(night.date)+"</span><strong>"+number(night.last,0)+"</strong><em class='"+direction+"'>"+move+"</em></div><div class='futures-stat'><small>夜盤開盤</small><strong>"+number(night.open,0)+"</strong></div><div class='futures-stat'><small>夜盤最高</small><strong>"+number(night.high,0)+"</strong></div><div class='futures-stat'><small>夜盤最低</small><strong>"+number(night.low,0)+"</strong></div><div class='futures-stat'><small>成交量（口）</small><strong>"+number(night.volume,0)+"</strong></div></div>";
}
function renderMarket(){
  const idx=marketData?.indices||{},taiex=idx.taiex||{},tpex=idx.tpex||{};
  const taiexDate=taiex.date||"",tpexDate=tpex.date||"";
  const quoteDate=marketData?.markets?.twse?.date||marketData?.markets?.tpex?.date||"";
  const overallDate=taiexDate||tpexDate||quoteDate;
  const quotes=Array.isArray(marketData?.quotes)?marketData.quotes:[];
  document.getElementById("ticker-taiex").textContent=number(taiex.close);
  document.getElementById("ticker-tpex").textContent=number(tpex.close);
  document.getElementById("ticker-date-label").textContent=marketData?.live?"行情更新":"資料日期";
  document.getElementById("ticker-date").textContent=marketData?.live?updateTime(marketData.live.updatedAt):dateText(overallDate);
  setChange("ticker-taiex-change",taiex.change,taiex.changePct);
  setChange("ticker-tpex-change",tpex.change,tpex.changePct);
  document.getElementById("taiex-close").textContent=number(taiex.close);
  document.getElementById("tpex-close").textContent=number(tpex.close);
  setChange("taiex-change",taiex.change,taiex.changePct);
  setChange("tpex-change",tpex.change,tpex.changePct);
  document.getElementById("index-date").textContent=marketData?.live?updateTime(marketData.live.updatedAt):dateText(overallDate);
  document.getElementById("industry-data-date").textContent=marketData?.live?updateTime(marketData.live.updatedAt):dateText(overallDate);
  document.getElementById("twse-date").textContent=`資料日期 ${dateText(marketData?.markets?.twse?.date)}`;
  document.getElementById("tpex-date").textContent=`資料日期 ${dateText(marketData?.markets?.tpex?.date)}`;
  document.getElementById("twse-count").textContent=number(marketData?.markets?.twse?.count,0);
  document.getElementById("tpex-count").textContent=number(marketData?.markets?.tpex?.count,0);
  renderNightFutures();
  document.getElementById("data-updated").textContent=marketData?.live?updateTime(marketData.live.updatedAt):(marketData?.updatedAt?new Date(marketData.updatedAt).toLocaleString("zh-TW",{timeZone:"Asia/Taipei",hour12:false}):"--");
  document.getElementById("market-data-badge").innerHTML=marketData?.live?"<i></i>盤中行情 · "+esc(marketData.live.source)+" · "+updateTime(marketData.live.updatedAt):overallDate?`<i></i>官方盤後資料 · ${dateText(overallDate)}`:"<i></i>官方指數資料尚未提供";
  renderStocks(quotes);
  renderSectors(Array.isArray(marketData?.sectors)?marketData.sectors:[]);renderIndustryBreadth(quotes,overallDate);
  renderInstitutions();
}

const investorNames={foreign:"外資",trust:"投信",dealer:"自營商"};
function amountYi(value,showSign=false){const n=numeric(value);return n===null?"--":`${showSign&&n>0?"+":""}${(n/100000000).toLocaleString("zh-TW",{minimumFractionDigits:2,maximumFractionDigits:2})}`;}
function amountTable(market){
  const tbody=document.getElementById(market==="twse"?"twse-amount-table":"tpex-amount-table");
  const record=marketData?.institutions?.markets?.[market];
  if(!record){tbody.innerHTML="<tr><td colspan='4'>此市場尚無同日官方法人金額。</td></tr>";return;}
  const rows=[...Object.keys(investorNames).map(key=>[investorNames[key],record[key]]),["三大法人合計",record.total]];
  tbody.innerHTML=rows.map(([label,entry])=>entry?`<tr><td>${label}</td><td>${amountYi(entry.buy)}</td><td>${amountYi(entry.sell)}</td><td class="${Number(entry.net)>0?"num-positive":Number(entry.net)<0?"num-negative":""}">${amountYi(entry.net,true)}</td></tr>`:`<tr><td>${label}</td><td colspan="3">官方資料尚未提供</td></tr>`).join("");
}
function renderInstitutions(){
  const data=marketData?.institutions||{},date=data.date;
  document.getElementById("inst-data-pill").innerHTML=date?`<i></i>官方盤後法人資料 · ${dateText(date)}`:"<i></i>官方法人資料尚未提供";
  document.getElementById("inst-amount-date").textContent=`資料日期 ${dateText(date)} · 單位：億元`;
  document.getElementById("inst-stock-date").textContent=`資料日期 ${dateText(date)} · 單位：股`;
  amountTable("twse");amountTable("tpex");
  const flowBrief=document.getElementById("flow-brief"),flowDate=document.getElementById("flow-brief-date");
  const twse=data.markets?.twse;
  flowDate.textContent=date?`官方資料 · ${dateText(date)}`:"官方資料尚未提供";
  if(twse){
    flowBrief.innerHTML=`<div class="brief-flows">${Object.keys(investorNames).map(key=>{const entry=twse[key];return `<div class="brief-flow"><span>${investorNames[key]} · 上市買賣超</span><strong class="${Number(entry?.net)>0?"up":Number(entry?.net)<0?"down":""}">${amountYi(entry?.net,true)} 億</strong></div>`;}).join("")}</div><p class="source-note">${dateText(date)} TWSE 官方統計，金額單位為新台幣億元。</p>`;
  }else flowBrief.innerHTML="<p class='body-copy'>上市市場法人金額暫無同日官方資料，資料公布後會自動更新。</p>";
  renderInstitutionTrend();renderInstitutionRanks();renderSynchronizedStocks();
}
function renderInstitutionTrend(){
  const target=document.getElementById("institution-trend"),key=document.getElementById("trend-investor").value;
  const history=Array.isArray(marketData?.institutions?.history)?marketData.institutions.history:[];
  const rows=history.filter(row=>row?.[key]?.net!==null&&row?.[key]?.net!==undefined).slice(-trendDays);
  if(!rows.length){target.innerHTML="<p class='body-copy'>目前沒有可呈現的上市市場法人歷史資料。</p>";return;}
  const values=rows.map(row=>Number(row[key].net)/100000000),max=Math.max(...values.map(Math.abs),0.01);
  target.innerHTML=`<div class="institution-bars">${rows.map((row,index)=>{const value=values[index],height=Math.max(2,Math.abs(value)/max*44);return `<div class="institution-bar-column" title="${dateText(row.date)}　${signed(value,2," 億")}"><div class="bar-space"><i class="bar-zero"></i><i class="bar-value ${value<0?"negative":""}" style="${value>=0?`height:${height}%;bottom:50%`:`height:${height}%;top:50%`}"></i></div><small>${dateText(row.date).slice(5)}</small><span class="${value>0?"up":value<0?"down":""}">${signed(value,1)}</span></div>`;}).join("")}</div><p class="source-note">${investorNames[key]} · 上市市場 · 買賣超（新台幣億元）</p>`;
}
function renderInstitutionRanks(){
  const target=document.getElementById("institution-rank-table"),market=document.getElementById("rank-market").value,key=document.getElementById("rank-investor").value;
  let rows=Array.isArray(marketData?.institutions?.stocks)?marketData.institutions.stocks.filter(row=>market==="全部"||row.market===market):[];
  rows=rows.filter(row=>Number(row[key]||0)!==0).sort((a,b)=>rankOrder==="buy"?Number(b[key])-Number(a[key]):Number(a[key])-Number(b[key])).slice(0,20);
  target.innerHTML=rows.length?rows.map(row=>`<tr><td>${esc(row.code)}</td><td>${esc(row.name)}</td><td>${esc(row.market)}</td><td class="${Number(row.foreignNet)>0?"num-positive":Number(row.foreignNet)<0?"num-negative":""}">${signed(row.foreignNet,0)}</td><td class="${Number(row.trustNet)>0?"num-positive":Number(row.trustNet)<0?"num-negative":""}">${signed(row.trustNet,0)}</td><td class="${Number(row.dealerNet)>0?"num-positive":Number(row.dealerNet)<0?"num-negative":""}">${signed(row.dealerNet,0)}</td><td class="${Number(row.totalNet)>0?"num-positive":Number(row.totalNet)<0?"num-negative":""}">${signed(row.totalNet,0)}</td></tr>`).join(""):"<tr><td colspan='7'>此範圍目前沒有可用的官方法人個股資料。</td></tr>";
}
function renderSynchronizedStocks(){
  const stocks=Array.isArray(marketData?.institutions?.stocks)?marketData.institutions.stocks:[];
  const render=(negative)=>{
    const matching=stocks.filter(row=>[row.foreignNet,row.trustNet,row.dealerNet].every(value=>negative?Number(value)<0:Number(value)>0));
    matching.sort((a,b)=>negative?Number(a.totalNet)-Number(b.totalNet):Number(b.totalNet)-Number(a.totalNet));
    return matching.slice(0,8).map(row=>`<div class="sync-row"><span>${esc(row.code)}</span><b>${esc(row.name)}</b><small>${esc(row.market)} · ${signed(row.totalNet,0)} 股</small></div>`).join("")||"<p class='body-copy'>當日無符合條件的標的。</p>";
  };
  document.getElementById("sync-buy-list").innerHTML=render(false);
  document.getElementById("sync-sell-list").innerHTML=render(true);
}

function stockRows(items){
  return items.map(s=>`<tr><td>${esc(s.code)}</td><td>${esc(s.name)}</td><td>${esc(s.market||"--")}</td><td>${esc(s.industry||"未分類")}</td><td>${number(s.close)}</td><td class="${Number(s.changePct)>0?"num-positive":Number(s.changePct)<0?"num-negative":""}">${signed(s.changePct,2,"%")}</td></tr>`).join("");
}

  const sectorForIndustry={"ASIC 設計":"半導體","半導體":"半導體","AI 伺服器":"電腦及週邊設備","PCB":"電子零組件","電子零組件":"電子零組件","金融":"金融保險","航運":"航運"};
function getStockOpinion(stock){let score=0,signalCount=0;const reasons=[];const pct=numeric(stock.changePct);if(pct===null)reasons.push("個股當日漲跌幅未取得。");else if(pct>=0.5){score++;signalCount++;reasons.push("個股當日上漲 "+signed(pct,2,"％")+"，達 +0.50% 偏多門檻。");}else if(pct<=-0.5){score--;signalCount++;reasons.push("個股當日下跌 "+signed(pct,2,"％")+"，達 -0.50% 偏空門檻。");}else reasons.push("個股當日漲跌 "+signed(pct,2,"％")+"，落在 ±0.50% 中性區間。");const sectorName=sectorForIndustry[stock.industry]||stock.industry;const sector=stock.market==="上市"&&sectorName?marketData?.sectors?.find(item=>item.name===sectorName):null;const sectorPct=numeric(sector?.changePct);if(stock.market!=="上市")reasons.push("上櫃市場目前沒有可對應的同市場官方類股指數，未納入類股訊號。");else if(!sector)reasons.push("未能對應上市官方類股指數，未納入類股訊號。");else if(sectorPct>=0.3){score++;signalCount++;reasons.push("所屬類股「"+sector.name+"」當日上漲 "+signed(sectorPct,2,"％")+"，達 +0.30% 偏多門檻。");}else if(sectorPct<=-0.3){score--;signalCount++;reasons.push("所屬類股「"+sector.name+"」當日下跌 "+signed(sectorPct,2,"％")+"，達 -0.30% 偏空門檻。");}else reasons.push("所屬類股「"+sector.name+"」當日漲跌 "+signed(sectorPct,2,"％")+"，落在 ±0.30% 中性區間。");const instDate=marketData?.institutions?.date;const inst=!marketData?.live&&(!stock.date||!instDate||stock.date===instDate)?marketData?.institutions?.stocks?.find(row=>row.code===stock.code&&row.market===stock.market&&(!row.date||!stock.date||row.date===stock.date)):null;const net=numeric(inst?.totalNet);if(marketData?.live)reasons.push("盤中官方三大法人個股買賣超尚未公布，未納入法人訊號。");else if(net===null)reasons.push("同日三大法人個股資料未提供，未納入法人訊號。");else if(net>0){score++;signalCount++;reasons.push("三大法人當日合計買超 "+number(net,0)+" 股，列偏多訊號。");}else if(net<0){score--;signalCount++;reasons.push("三大法人當日合計賣超 "+number(Math.abs(net),0)+" 股，列偏空訊號。");}else reasons.push("三大法人當日合計買賣超為 0 股，列中性訊號。");const mood=score>=2?"樂觀":score<=-2?"悲觀":"中立";if(mood==="中立")reasons.push(signalCount<2?"同向訊號不足兩項，暫列中立。":"偏多與偏空訊號未達一致，暫列中立。");else reasons.push(marketData?.live?"盤中行情觀察；法人官方資料仍依公布時間更新，不代表未來股價走勢。":"至少兩項當日訊號同向；這是盤後觀察，不代表未來股價走勢。");return {mood,reasons};}
function opinionBadgeClass(mood){return mood==="樂觀"?"opinion-positive":mood==="悲觀"?"opinion-negative":"opinion-neutral";}
function opinionTableMarkup(stock){const opinion=getStockOpinion(stock);return "<div class=\"opinion-table-cell\"><span class=\"opinion-badge "+opinionBadgeClass(opinion.mood)+"\">"+opinion.mood+"</span><details><summary>查看理由</summary><ul>"+opinion.reasons.map(reason=>"<li>"+esc(reason)+"</li>").join("")+"</ul></details></div>";}
function opinionCardMarkup(stock){const opinion=getStockOpinion(stock);return "<div class=\"stock-opinion\"><div class=\"opinion-heading\"><span class=\"opinion-badge "+opinionBadgeClass(opinion.mood)+"\">"+opinion.mood+"</span><strong>當日市場觀察</strong></div><ul>"+opinion.reasons.map(reason=>"<li>"+esc(reason)+"</li>").join("")+"</ul><small>依行情狀態及已公布資料套用固定門檻整理，不構成投資建議。</small></div>";}
function stockRows(items){return items.map(s=>"<tr><td>"+esc(s.code)+"</td><td>"+esc(s.name)+"</td><td>"+esc(s.market||"--")+"</td><td>"+esc(s.industry||"未分類")+"</td><td>"+number(s.close)+"</td><td class=\""+(Number(s.changePct)>0?"num-positive":Number(s.changePct)<0?"num-negative":"")+"\">"+signed(s.changePct,2,"％")+"</td><td>"+opinionTableMarkup(s)+"</td></tr>").join("");}
function renderStocks(quotes){
  const select=document.getElementById("industry-filter");
  const industries=[...new Set(quotes.map(stock=>stock.industry).filter(Boolean))].sort((left,right)=>left.localeCompare(right,"zh-Hant"));
  select.innerHTML="<option value=\"全部\">全部產業</option>"+industries.map(industry=>"<option value=\""+esc(industry)+"\">"+esc(industry)+"</option>").join("");select.value=selectedIndustry;
  if(!select.dataset.liveBound){select.addEventListener("change",()=>{selectedIndustry=select.value;renderIndustryTable(marketData?.quotes||[]);});select.dataset.liveBound="true";}
  const form=document.getElementById("stock-search");if(!form.dataset.liveBound){form.addEventListener("submit",event=>{event.preventDefault();renderStockSearchResults();});form.dataset.liveBound="true";}
  renderIndustryTable(quotes);renderStockSearchResults();
}
function renderStockSearchResults(){
  const query=document.getElementById("stock-query").value.trim().toLowerCase(),target=document.getElementById("search-results");if(!query){target.innerHTML="";return;}
  const quotes=Array.isArray(marketData?.quotes)?marketData.quotes:[],found=quotes.filter(stock=>String(stock.code).toLowerCase().includes(query)||String(stock.name).toLowerCase().includes(query)).slice(0,20);
  target.innerHTML=found.length?found.map(stock=>"<article class=\"result-card\"><span class=\"result-code\">"+esc(stock.code)+"</span><b>"+esc(stock.name)+"</b><small>"+esc(stock.market||"")+" · "+esc(stock.industry||"未分類")+" · "+(marketData?.live?"盤中行情 · "+updateTime(marketData.live.updatedAt):dateText(stock.date))+"</small><div class=\"result-price\"><strong>"+number(stock.close)+"</strong><small class=\""+(Number(stock.changePct)>=0?"up":"down")+"\">"+signed(stock.changePct,2,"%")+"</small></div>"+opinionCardMarkup(stock)+"</article>").join(""):"<p class=\"body-copy\">行情資料中找不到「"+esc(query)+"」。</p>";
}
function renderIndustryTable(quotes){
  const rows=selectedIndustry==="全部"?quotes:quotes.filter(s=>s.industry===selectedIndustry);
  document.getElementById("industry-table").innerHTML=rows.length?stockRows(rows.slice(0,200)):"<tr><td colspan='7'>官方行情資料中沒有此分類的標的。</td></tr>";
}
function renderSectors(sectors){
  const target=document.getElementById("sector-chart"),list=document.getElementById("industry-bars");
  if(!sectors.length){target.innerHTML="<p class='body-copy'>官方類股指數資料目前未載入。</p>";list.innerHTML="<p class='body-copy'>官方類股指數資料目前未載入。</p>";return;}
  const sorted=[...sectors].filter(s=>numeric(s.changePct)!==null).sort((a,b)=>Number(a.changePct)-Number(b.changePct));
  const max=Math.max(0.01,...sorted.map(s=>Math.abs(Number(s.changePct))));
  const markup=sorted.map(s=>`<div class="industry-row"><b>${esc(s.name)}</b><div class="industry-track"><i class="${Number(s.changePct)<0?"neg":""}" style="width:${Math.max(2,Math.abs(Number(s.changePct))/max*100)}%"></i></div><span class="industry-move ${Number(s.changePct)>=0?"up":"down"}">${signed(s.changePct,2,"%")}</span></div>`).join("");
  target.innerHTML=`<div class="industry-list">${markup}</div>`;list.innerHTML=markup;
}

startMarketUpdates();
