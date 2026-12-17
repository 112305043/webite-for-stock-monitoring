const industryByCode = {
  "2330":"半導體", "3661":"ASIC 設計", "3443":"ASIC 設計", "3035":"ASIC 設計",
  "2382":"AI 伺服器", "6669":"AI 伺服器", "2376":"AI 伺服器",
  "3017":"電子零組件", "2317":"電子零組件", "2308":"電子零組件",
  "3037":"PCB", "3711":"半導體", "2454":"半導體", "2881":"金融", "2603":"航運"
};
const pageNames=["market","institutions","industries","asic"];
let marketData=null;
let selectedIndustry="全部";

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
function showPage(name){
  document.querySelectorAll(".page").forEach(el=>el.classList.toggle("active",el.id===`page-${name}`));
  document.querySelectorAll(".nav-item").forEach(el=>el.classList.toggle("active",el.dataset.page===name));
  history.replaceState(null,"",`#${name}`);window.scrollTo({top:0,behavior:"smooth"});
}
const startPage=location.hash.slice(1);if(pageNames.includes(startPage))showPage(startPage);

async function loadMarketData(){
  const status=document.getElementById("data-status");
  try{
    const response=await fetch(`data/market.json?v=${Date.now()}`,{cache:"no-store"});
    if(!response.ok)throw new Error(`market.json ${response.status}`);
    marketData=await response.json();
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
    document.getElementById("industry-table").innerHTML="<tr><td colspan='6'>官方行情目前無法取得。</td></tr>";
    console.error("Unable to load official market snapshot",error);
  }
}

function renderMarket(){
  const idx=marketData?.indices||{},taiex=idx.taiex||{},tpex=idx.tpex||{};
  const taiexDate=taiex.date||"",tpexDate=tpex.date||"";
  const quoteDate=marketData?.markets?.twse?.date||marketData?.markets?.tpex?.date||"";
  const overallDate=taiexDate||tpexDate||quoteDate;
  const quotes=Array.isArray(marketData?.quotes)?marketData.quotes:[];
  document.getElementById("ticker-taiex").textContent=number(taiex.close);
  document.getElementById("ticker-tpex").textContent=number(tpex.close);
  document.getElementById("ticker-date").textContent=dateText(overallDate);
  setChange("ticker-taiex-change",taiex.change,taiex.changePct);
  setChange("ticker-tpex-change",tpex.change,tpex.changePct);
  document.getElementById("taiex-close").textContent=number(taiex.close);
  document.getElementById("tpex-close").textContent=number(tpex.close);
  setChange("taiex-change",taiex.change,taiex.changePct);
  setChange("tpex-change",tpex.change,tpex.changePct);
  document.getElementById("index-date").textContent=dateText(overallDate);
  document.getElementById("industry-data-date").textContent=dateText(overallDate);
  document.getElementById("twse-date").textContent=`資料日期 ${dateText(marketData?.markets?.twse?.date)}`;
  document.getElementById("tpex-date").textContent=`資料日期 ${dateText(marketData?.markets?.tpex?.date)}`;
  document.getElementById("twse-count").textContent=number(marketData?.markets?.twse?.count,0);
  document.getElementById("tpex-count").textContent=number(marketData?.markets?.tpex?.count,0);
  document.getElementById("data-updated").textContent=marketData?.updatedAt?new Date(marketData.updatedAt).toLocaleString("zh-TW",{timeZone:"Asia/Taipei",hour12:false}):"--";
  document.getElementById("market-data-badge").innerHTML=overallDate?`<i></i>官方盤後資料 · ${dateText(overallDate)}`:"<i></i>官方指數資料尚未提供";
  renderStocks(quotes);
  renderSectors(Array.isArray(marketData?.sectors)?marketData.sectors:[]);
}

function stockRows(items){
  return items.map(s=>`<tr><td>${esc(s.code)}</td><td>${esc(s.name)}</td><td>${esc(s.market||"--")}</td><td>${esc(s.industry||"未分類")}</td><td>${number(s.close)}</td><td class="${Number(s.changePct)>0?"num-positive":Number(s.changePct)<0?"num-negative":""}">${signed(s.changePct,2,"%")}</td></tr>`).join("");
}
function renderStocks(quotes){
  const select=document.getElementById("industry-filter");
  const industries=[...new Set(quotes.map(s=>s.industry).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"zh-Hant"));
  select.innerHTML="<option value='全部'>全部產業</option>"+industries.map(i=>`<option value="${esc(i)}">${esc(i)}</option>`).join("");
  select.value=selectedIndustry;
  select.addEventListener("change",()=>{selectedIndustry=select.value;renderIndustryTable(quotes);},{once:true});
  renderIndustryTable(quotes);
  document.getElementById("stock-search").addEventListener("submit",event=>{
    event.preventDefault();const query=document.getElementById("stock-query").value.trim().toLowerCase(),target=document.getElementById("search-results");
    if(!query){target.innerHTML="<p class='body-copy'>請輸入股票代號或名稱。</p>";return;}
    const found=quotes.filter(s=>String(s.code).toLowerCase().includes(query)||String(s.name).toLowerCase().includes(query)).slice(0,20);
    target.innerHTML=found.length?found.map(s=>`<article class="result-card"><span class="result-code">${esc(s.code)}</span><b>${esc(s.name)}</b><small>${esc(s.market||"")} · ${esc(s.industry||"未分類")} · ${dateText(s.date)}</small><div class="result-price"><strong>${number(s.close)}</strong><small class="${Number(s.changePct)>=0?"up":"down"}">${signed(s.changePct,2,"%")}</small></div></article>`).join(""):`<p class='body-copy'>官方收盤資料中找不到「${esc(query)}」。</p>`;
  });
}
function renderIndustryTable(quotes){
  const rows=selectedIndustry==="全部"?quotes:quotes.filter(s=>s.industry===selectedIndustry);
  document.getElementById("industry-table").innerHTML=rows.length?stockRows(rows.slice(0,200)):"<tr><td colspan='6'>官方行情資料中沒有此分類的標的。</td></tr>";
}
function renderSectors(sectors){
  const target=document.getElementById("sector-chart"),list=document.getElementById("industry-bars");
  if(!sectors.length){target.innerHTML="<p class='body-copy'>官方類股指數資料目前未載入。</p>";list.innerHTML="<p class='body-copy'>官方類股指數資料目前未載入。</p>";return;}
  const sorted=[...sectors].filter(s=>numeric(s.changePct)!==null).sort((a,b)=>Number(a.changePct)-Number(b.changePct));
  const max=Math.max(0.01,...sorted.map(s=>Math.abs(Number(s.changePct))));
  const markup=sorted.map(s=>`<div class="industry-row"><b>${esc(s.name)}</b><div class="industry-track"><i class="${Number(s.changePct)<0?"neg":""}" style="width:${Math.max(2,Math.abs(Number(s.changePct))/max*100)}%"></i></div><span class="industry-move ${Number(s.changePct)>=0?"up":"down"}">${signed(s.changePct,2,"%")}</span></div>`).join("");
  target.innerHTML=`<div class="industry-list">${markup}</div>`;list.innerHTML=markup;
}

loadMarketData();
