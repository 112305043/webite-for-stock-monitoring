const stocks = [
  { code:"2330", name:"台積電", industry:"半導體", price:1045, change:1.94, foreign:82.6, trust:41.2, dealer:7.8 },
  { code:"3661", name:"世芯-KY", industry:"ASIC 設計", price:2945, change:3.15, foreign:16.3, trust:4.9, dealer:1.6 },
  { code:"3443", name:"創意", industry:"ASIC 設計", price:1845, change:2.50, foreign:12.4, trust:6.8, dealer:0.9 },
  { code:"3035", name:"智原", industry:"ASIC 設計", price:285, change:1.42, foreign:4.2, trust:1.7, dealer:0.4 },
  { code:"2382", name:"廣達", industry:"AI 伺服器", price:312, change:2.30, foreign:28.1, trust:9.6, dealer:2.4 },
  { code:"6669", name:"緯穎", industry:"AI 伺服器", price:3425, change:3.01, foreign:14.7, trust:3.2, dealer:0.6 },
  { code:"3017", name:"奇鋐", industry:"電子零組件", price:695, change:1.61, foreign:7.3, trust:2.2, dealer:1.1 },
  { code:"2317", name:"鴻海", industry:"電子零組件", price:196.5, change:.77, foreign:20.4, trust:5.8, dealer:3.2 },
  { code:"3037", name:"欣興", industry:"PCB", price:178, change:1.14, foreign:8.6, trust:2.4, dealer:1.0 },
  { code:"3711", name:"日月光投控", industry:"半導體", price:157, change:.96, foreign:9.4, trust:3.6, dealer:.7 },
  { code:"2881", name:"富邦金", industry:"金融", price:82.1, change:-.61, foreign:-9.8, trust:-1.6, dealer:-.4 },
  { code:"2603", name:"長榮", industry:"航運", price:218, change:-1.58, foreign:-7.5, trust:-2.2, dealer:-.8 },
  { code:"2454", name:"聯發科", industry:"半導體", price:1320, change:1.54, foreign:18.7, trust:8.1, dealer:1.2 },
  { code:"2376", name:"技嘉", industry:"AI 伺服器", price:325, change:2.04, foreign:9.2, trust:2.6, dealer:.8 },
  { code:"2308", name:"台達電", industry:"電子零組件", price:438, change:1.27, foreign:11.6, trust:4.3, dealer:1.5 }
].map(s => ({...s, total:+(s.foreign+s.trust+s.dealer).toFixed(1)}));

const industries = [
  {name:"AI 伺服器", move:3.42, flow:186.4}, {name:"半導體", move:2.16, flow:312.8},
  {name:"ASIC 設計", move:1.88, flow:68.2}, {name:"電子零組件", move:1.21, flow:42.7},
  {name:"PCB", move:.76, flow:25.3}, {name:"金融", move:-.34, flow:-18.6}, {name:"航運", move:-1.12, flow:-44.2}
];
const flows = {
  foreign:[-48,32,71,-16,94,116,-28,62,41,-34,128,55,83,-11,106,139,51,92,156,201],
  trust:[12,-8,14,7,24,18,9,31,-4,20,35,13,28,16,19,42,25,30,37,52],
  dealer:[-6,11,3,-13,16,8,-4,14,7,-9,20,11,-3,9,13,18,-1,16,21,29]
};
const colors={foreign:"#6c9dff",trust:"#a88bff",dealer:"#42d6c5",total:"#38d99b"};
const pageNames=["market","institutions","industries","asic"];
let chartIndex="taiex", chartRange="day", flowDays=20;

function money(value){return `${value>0?"+":""}${value.toFixed(1)} 億`;}
function signed(value,digits=2){return `${value>0?"+":""}${value.toFixed(digits)}%`;}
function esc(value){return String(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}

document.querySelectorAll("[data-page]").forEach(button=>button.addEventListener("click",()=>showPage(button.dataset.page)));
document.querySelectorAll("[data-goto]").forEach(button=>button.addEventListener("click",()=>showPage(button.dataset.goto)));
function showPage(name){
  document.querySelectorAll(".page").forEach(el=>el.classList.toggle("active",el.id===`page-${name}`));
  document.querySelectorAll(".nav-item").forEach(el=>el.classList.toggle("active",el.dataset.page===name));
  history.replaceState(null,"",`#${name}`); window.scrollTo({top:0,behavior:"smooth"});
}
const startPage=location.hash.slice(1); if(pageNames.includes(startPage)) showPage(startPage);

document.querySelectorAll("[data-index]").forEach(button=>button.addEventListener("click",()=>{
  chartIndex=button.dataset.index; setActive("[data-index]",button); renderCandles();
}));
document.querySelectorAll("[data-range]").forEach(button=>button.addEventListener("click",()=>{
  chartRange=button.dataset.range; setActive("[data-range]",button); renderCandles();
}));
document.getElementById("ma-toggle").addEventListener("change",renderCandles);
document.querySelectorAll("[data-flow-range]").forEach(button=>button.addEventListener("click",()=>{
  flowDays=+button.dataset.flowRange;
  document.querySelectorAll("[data-flow-range]").forEach(el=>el.classList.toggle("active",+el.dataset.flowRange===flowDays));
  renderFlows();
}));
function setActive(selector,target){document.querySelectorAll(selector).forEach(el=>el.classList.toggle("active",el===target));}

function historyData(endValue,count=260,startRatio=.83){
  const arr=[]; const start=endValue*startRatio;
  for(let i=0;i<count;i++){
    const p=i/(count-1), close=start+(endValue-start)*p+endValue*.012*Math.sin(i/7)*Math.sin(Math.PI*p);
    const prev=i?arr[i-1].close*.999:close*.996;
    const open=prev+endValue*.0035*Math.sin(i*1.73), spread=endValue*(.003+.0018*Math.abs(Math.sin(i*.61)));
    arr.push({open,high:Math.max(open,close)+spread,low:Math.min(open,close)-spread*.88,close,volume:18000+6000*(1+Math.sin(i*.36))});
  }
  arr[arr.length-1].close=endValue; return arr;
}
function groupCandles(data,size){
  if(size===1)return data.slice(-60);
  const out=[]; for(let i=0;i<data.length;i+=size){const chunk=data.slice(i,i+size);if(!chunk.length)continue;out.push({open:chunk[0].open,high:Math.max(...chunk.map(x=>x.high)),low:Math.min(...chunk.map(x=>x.low)),close:chunk.at(-1).close,volume:chunk.reduce((a,x)=>a+x.volume,0)});}return out;
}
function renderCandles(){
  const end=chartIndex==="taiex"?28421.36:268.42;
  const raw=historyData(end), size=chartRange==="day"?1:chartRange==="week"?5:21, data=groupCandles(raw,size);
  const w=1100,h=390,pad={l:63,r:25,t:20,b:35}, plotW=w-pad.l-pad.r, plotH=h-pad.t-pad.b;
  const min=Math.min(...data.map(x=>x.low)),max=Math.max(...data.map(x=>x.high)),span=max-min||1;
  const y=v=>pad.t+(max-v)/span*plotH, step=plotW/data.length, body=Math.max(3,Math.min(10,step*.55));
  let svg=`<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg" aria-label="假設 K 線圖">`;
  for(let i=0;i<=4;i++){const yy=pad.t+plotH*i/4,val=max-span*i/4;svg+=`<line x1="${pad.l}" y1="${yy}" x2="${w-pad.r}" y2="${yy}" stroke="#213047"/><text x="${pad.l-9}" y="${yy+4}" fill="#7f91aa" text-anchor="end" font-size="11">${val.toLocaleString("zh-TW",{maximumFractionDigits:0})}</text>`;}
  const showMA=document.getElementById("ma-toggle").checked;
  for(let i=0;i<data.length;i++){
    const c=data[i],cx=pad.l+step*(i+.5),color=c.close>=c.open?"#38d99b":"#ff7185", top=Math.min(y(c.open),y(c.close)), bh=Math.max(1,Math.abs(y(c.close)-y(c.open)));
    svg+=`<g><title>開 ${c.open.toFixed(2)} · 高 ${c.high.toFixed(2)} · 低 ${c.low.toFixed(2)} · 收 ${c.close.toFixed(2)}</title><line x1="${cx}" y1="${y(c.high)}" x2="${cx}" y2="${y(c.low)}" stroke="${color}" stroke-width="1.4"/><rect x="${cx-body/2}" y="${top}" width="${body}" height="${bh}" fill="${color}" rx="1"/></g>`;
  }
  if(showMA){for(const [period,color] of [[5,"#42d6c5"],[20,"#6c9dff"]]){const points=[];for(let i=period-1;i<data.length;i++){const avg=data.slice(i-period+1,i+1).reduce((a,c)=>a+c.close,0)/period;points.push(`${pad.l+step*(i+.5)},${y(avg)}`);}svg+=`<polyline fill="none" stroke="${color}" stroke-width="1.6" points="${points.join(" ")}"/>`;}}
  const ticks=[0,.25,.5,.75,1].map(p=>{const i=Math.min(data.length-1,Math.round(p*(data.length-1)));return `<text x="${pad.l+step*(i+.5)}" y="${h-9}" fill="#71829a" text-anchor="middle" font-size="10">${["10/09","10/26","11/12","11/27","12/17"][Math.round(p*4)]}</text>`;}).join("");
  svg+=ticks+`</svg>`;document.getElementById("candle-chart").innerHTML=svg;
}

function svgLineChart(targetId,series,labels,days=20){
  const el=document.getElementById(targetId);if(!el)return;
  const w=760,h=240,pad={l:47,r:18,t:18,b:28},pw=w-pad.l-pad.r,ph=h-pad.t-pad.b;
  const all=series.flatMap(s=>s.values),min=Math.min(...all,0),max=Math.max(...all,0),range=max-min||1;
  const x=i=>pad.l+i*pw/Math.max(days-1,1),y=v=>pad.t+(max-v)/range*ph;
  let svg=`<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">`;
  for(let i=0;i<=4;i++){const yy=pad.t+ph*i/4,val=max-range*i/4;svg+=`<line x1="${pad.l}" y1="${yy}" x2="${w-pad.r}" y2="${yy}" stroke="#213047"/><text x="${pad.l-8}" y="${yy+3}" fill="#74869d" text-anchor="end" font-size="10">${val.toFixed(0)}</text>`;}
  series.forEach(s=>{const vals=s.values.slice(-days);const pts=vals.map((v,i)=>`${x(i)},${y(v)}`).join(" ");svg+=`<polyline fill="none" stroke="${s.color}" stroke-width="2.2" points="${pts}"/>`;vals.forEach((v,i)=>{if(i===vals.length-1)svg+=`<circle cx="${x(i)}" cy="${y(v)}" r="3" fill="${s.color}"/>`;});});
  const xlabels=["11/20","11/27","12/04","12/11","12/17"];xlabels.forEach((l,i)=>{const xx=pad.l+i*pw/4;svg+=`<text x="${xx}" y="${h-7}" fill="#71829a" text-anchor="middle" font-size="10">${l}</text>`;});
  svg+=`</svg>`;el.innerHTML=svg;
}
function renderFlows(){
  const days=flowDays;
  svgLineChart("flow-chart",[{name:"外資",values:flows.foreign,color:colors.foreign},{name:"投信",values:flows.trust,color:colors.trust},{name:"自營商",values:flows.dealer,color:colors.dealer}],[],days);
  svgLineChart("flow-chart-large",[{name:"外資",values:flows.foreign,color:colors.foreign},{name:"投信",values:flows.trust,color:colors.trust},{name:"自營商",values:flows.dealer,color:colors.dealer}],[],days);
  const target=document.getElementById("flow-industries");if(target){const top=[...industries].sort((a,b)=>b.flow-a.flow).slice(0,5);target.innerHTML=top.map(i=>`<div class="flow-row"><b>${esc(i.name)}</b><em class="${i.move>=0?"up":"down"}">${signed(i.move)}</em><span>${money(i.flow)}</span><div class="flow-track"><i style="width:${Math.min(100,Math.abs(i.flow)/3.4)}%" class="${i.flow<0?"negative":""}"></i></div></div>`).join("");}
}
function renderSectorChart(){
  const target=document.getElementById("sector-chart");if(!target)return;
  const max=Math.max(...industries.map(i=>Math.abs(i.move)));
  target.innerHTML=`<div class="industry-list">${[...industries].sort((a,b)=>a.move-b.move).map(i=>`<div class="industry-row"><b>${esc(i.name)}</b><div class="industry-track"><i class="${i.move<0?"neg":""}" style="width:${Math.abs(i.move)/max*100}%"></i></div><span class="industry-move ${i.move>=0?"up":"down"}">${signed(i.move)}</span><span class="industry-flow">${money(i.flow)}</span></div>`).join("")}</div>`;
}
function netCell(v){return `<span class="${v>=0?"num-positive":"num-negative"}">${v>0?"+":""}${v.toFixed(1)}</span>`;}
function stockRows(items){return items.map(s=>`<tr><td>${s.code}</td><td>${esc(s.name)}</td><td>${esc(s.industry)}</td><td>${s.price.toLocaleString("zh-TW")}</td><td>${netCell(s.change)}</td><td>${netCell(s.foreign)}</td><td>${netCell(s.trust)}</td><td>${netCell(s.dealer)}</td><td>${netCell(s.total)}</td></tr>`).join("");}
function renderTables(){
  document.getElementById("institution-table").innerHTML=stockRows([...stocks].sort((a,b)=>b.total-a.total));
  const select=document.getElementById("industry-filter");[...new Set(stocks.map(s=>s.industry))].sort().forEach(name=>select.add(new Option(name,name)));
  const update=()=>{const value=select.value;document.getElementById("industry-table").innerHTML=stockRows(stocks.filter(s=>value==="全部"||s.industry===value));};select.addEventListener("change",update);update();
}
document.getElementById("stock-search").addEventListener("submit",event=>{
  event.preventDefault();const query=document.getElementById("stock-query").value.trim().toLowerCase(),target=document.getElementById("search-results");
  if(!query){target.innerHTML="<p class='body-copy'>請輸入股票代號或名稱。</p>";return;}
  const found=stocks.filter(s=>s.code.toLowerCase().includes(query)||s.name.toLowerCase().includes(query));
  target.innerHTML=found.length?found.map(s=>`<article class="result-card"><span class="result-code">${s.code}</span><b>${esc(s.name)}</b><small>${esc(s.industry)}</small><div class="result-price"><strong>${s.price.toLocaleString("zh-TW")}</strong><small class="${s.change>=0?"up":"down"}">${signed(s.change)}</small></div></article>`).join(""):`<p class='body-copy'>展示清單中找不到「${esc(query)}」。正式版接入完整股票清單後可查詢更多標的。</p>`;
});

renderCandles();renderFlows();renderSectorChart();renderTables();
