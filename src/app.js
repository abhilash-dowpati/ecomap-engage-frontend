/* EcoMap Engage environmental observatory — source-labelled interactive map. */
(() => {
"use strict";
const cfg=window.ECOMAP_CONFIG||{};
const $=id=>document.getElementById(id);
const CENTER=[52.4862,-1.8904], EA="https://environment.data.gov.uk/flood-monitoring", AQ="https://air-quality-api.open-meteo.com/v1/air-quality";
const map=L.map("map",{preferCanvas:false,zoomControl:true}).setView(CENTER,10);
const tileSources={
 topo:["https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}","Tiles © Esri and contributors"],
 osm:["https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png","© OpenStreetMap contributors"],
 light:["https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png","© OpenStreetMap contributors · © CARTO"]
};
let currentTiles=null,tileErrors=0;
function setBase(name){if(currentTiles)map.removeLayer(currentTiles);tileErrors=0;$("map-error").hidden=true;
 const [url,attr]=tileSources[name]||tileSources.topo;
 currentTiles=L.tileLayer(url,{attribution:attr,maxZoom:18,updateWhenIdle:true,keepBuffer:3}).addTo(map);
 currentTiles.on("tileerror",()=>{tileErrors++;if(tileErrors>5)$("map-error").hidden=false;});
 currentTiles.on("load",()=>{$("map-error").hidden=true;});
 setTimeout(()=>map.invalidateSize(true),150);
}
setBase("topo");
map.createPane("air");map.getPane("air").style.zIndex=480;map.getPane("air").style.pointerEvents="auto";
const aqiSvgRenderer=L.svg({pane:"air",padding:0.3});
map.createPane("flood");map.getPane("flood").style.zIndex=410;
map.createPane("river");map.getPane("river").style.zIndex=450;
map.createPane("aqi-labels");map.getPane("aqi-labels").style.zIndex=465;
map.getPane("aqi-labels").style.pointerEvents="none";
map.createPane("district-labels");map.getPane("district-labels").style.zIndex=470;
map.getPane("district-labels").style.pointerEvents="none";
const airLayer=L.layerGroup().addTo(map),riverLayer=L.layerGroup().addTo(map),floodLayer=L.layerGroup().addTo(map),featuresLayer=L.layerGroup().addTo(map);
let selected="air",view="current",airSamples=[],riverStations=[],floodItems=[],hasAir=false,selectedFeature=null;
let fetchedTimes={air:null,river:null,flood:null},requestNumber=0;
let annualBoundary=null;
let sevenAuthorityBoundaries=null;
let sevenAuthorityValues=null;
let predictedAqiGrid=null, lastPredictionRequest=0, forecastModel="ridge";
let riverRequest=0, annualRequest=0, aqiTrendRequest=0, refreshing=false, annualSelection=null;
let archivedAQI=null, archivedAQIRange=null, historicalRequest=0, historicalDateTimer=null;
const annualData={carbon:null,waste:null};
const annualPaths={carbon:'/api/v1/carbon/emissions',waste:'/api/v1/waste/management'};
const palette=["#25866b","#7bbf70","#e9c94c","#ed973d","#d84f52","#843f85"];
const categories=["Good","Fair","Moderate","Poor","Very poor","Extremely poor"];
const breaks=[20,40,60,80,100];
const numeric=v=>typeof v==="number"&&Number.isFinite(v)?v:typeof v==="string"&&v.trim()!==""&&Number.isFinite(Number(v))?Number(v):NaN;
const band=v=>{const n=numeric(v);if(!Number.isFinite(n)||n<0)return -1;const i=breaks.findIndex(t=>n<=t);return i<0?5:i};
const safe=(v,f="Unavailable")=>v===undefined||v===null||v===""?f:String(v);
function timeText(v){if(v===undefined||v===null||v==="")return "Unavailable";let d;
 if(typeof v==="number")d=new Date(v*1000);else if(typeof v==="string"&&!v.includes("Z")&&!/[+-]\d\d:\d\d$/.test(v)&&v.includes("T"))d=new Date(v+"Z");else d=new Date(v);
 return isNaN(d.getTime())?String(v):d.toLocaleString("en-GB",{timeZone:"Europe/London",dateStyle:"medium",timeStyle:"short"})+" UK";
}
function setMsg(id,message){$(id).textContent=message;}
function el(tag,text,cls){const e=document.createElement(tag);if(text!==undefined)e.textContent=String(text);if(cls)e.className=cls;return e}
function appendDetail(parent,title,value){parent.append(el("p",title+": "+safe(value)));}
async function getJSON(url,timeoutMs=30000){const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),timeoutMs);try{
const r=await fetch(url,{signal:controller.signal,headers:{Accept:"application/json"}});if(!r.ok)throw Error("HTTP "+r.status);return await r.json();}finally{clearTimeout(timeout)}}
const backend=p=>(cfg.apiBaseUrl||"https://ecomap-engage-backend-production.up.railway.app").replace(/\/$/,"")+p;
const pageStrings={
air:["ENVIRONMENT / AIR QUALITY","See the air around you.","CAMS · historical & 72-hour forecast"],
river:["ENVIRONMENT / RIVER MONITORING","Explore your local rivers.","Environment Agency · available monitoring stations"],
carbon:["ENVIRONMENT / CARBON EMISSIONS","Understand local carbon emissions.","DESNZ · annual greenhouse gas emissions"],
waste:["ENVIRONMENT / WASTE MANAGEMENT","Explore waste and recycling.","Defra · annual household recycling statistics"]
};
function currentPollutant(){return $("pollutant").value}
function setLayer(name){if(name!==selected){selectedFeature=null;annualSelection=null;riverRequest++;aqiTrendRequest++;annualRequest++;$("station-search").value="";}selected=name;document.querySelectorAll(".layer-card").forEach(e=>{e.classList.toggle("active",e.dataset.layer===name);e.setAttribute("aria-pressed",String(e.dataset.layer===name))});
 const t=pageStrings[name];setMsg("layer-kicker",t[0]);setMsg("layer-heading",t[1]);setMsg("layer-subtitle",t[2]);$("pollutant").disabled=name!=="air";
 $("time-view").querySelector('option[value="forecast"]').disabled=false;
 setView(view);
 if(name==="river"&&riverStations.length)showRiverExtent();
 
}
function dateLabel(ms){return new Date(ms).toISOString().slice(0,10)}
function historyBounds(){
 const now=Date.now();
 if(selected==="air")return ["2023-10-01",dateLabel(now)];
 return [dateLabel(now-365*86400000),dateLabel(now)];
}
function selectedAQISamples(){
 return view==="historical"&&archivedAQIRange===selectedHistoryPeriod()&&archivedAQI?.length
   ?archivedAQI:airSamples;
}
function locateSelectedAQISample(){
 const loc=selectedFeature;
 if(loc?.kind!=="air"&&!loc?.kind?.startsWith("air-"))return null;
 const coords=loc.sample||loc;
 return selectedAQISamples().find(s=>Math.abs(s.lat-coords.lat)<0.001&&Math.abs(s.lon-coords.lon)<0.001)||null;
}
async function loadArchivedAQI(){
 if(selected!=="air"||view!=="historical")return;
 const key=selectedHistoryPeriod();
 const request=++historicalRequest;
 const start=$("history-from").value,end=$("history-to").value;
 if(!start||!end||start>end)return;
 const days=Math.round((Date.parse(end+"T00:00:00Z")-Date.parse(start+"T00:00:00Z"))/86400000);
 if(days>30){
  archivedAQI=null;archivedAQIRange=null;
  $("history-date-help").textContent="Select up to 31 calendar days per request; wider historical ranges can be inspected one month at a time.";
  render();drawChart(null,"Choose a range of 31 days or fewer");
  return;
 }
 // For the recent rolling window use already-fetched CAMS model history.
 const rollingEarliest=airSamples.flatMap(s=>s.data?.hourly?.time||[]).map(t=>Number(t)*1000)
  .filter(t=>Number.isFinite(t)&&t<=Date.now());
 const earliest=rollingEarliest.length?dateLabel(Math.min(...rollingEarliest)):"";
 if(earliest&&start>=earliest&&end<=dateLabel(Date.now())){
  archivedAQI=null;archivedAQIRange=null;
  render();
  const sample=locateSelectedAQISample()||defaultAirSample();
  if(sample)renderAirChart(sample);
  return;
 }
 $("history-date-help").textContent="Loading archived CAMS Europe values for "+key+" · 63 grid locations…";
 setMsg("refresh-note","Retrieving real historic CAMS Europe model values for "+key+"…");
 try{
  const result=await getJSON(backend("/api/v1/spatial/aqi-grid/history?start_date="+start+"&end_date="+end),90000);
  if(request!==historicalRequest||selected!=="air"||view!=="historical"||selectedHistoryPeriod()!==key)return;
  if(result.type!=="FeatureCollection"||!Array.isArray(result.features)||result.features.length!==63)
   throw Error("Invalid historical grid response");
  const samples=result.features.map(f=>({
    lat:Number(f.properties.sampleLatitude),lon:Number(f.properties.sampleLongitude),
    data:{hourly:f.properties.hourly,current:null}
  })).filter(s=>Number.isFinite(s.lat)&&Number.isFinite(s.lon));
  archivedAQI=samples;archivedAQIRange=key;
  render();
  const sample=locateSelectedAQISample()||defaultAirSample();
  if(sample)renderAirChart(sample);
  $("history-date-help").textContent="Loaded "+(result.metadata?.cellsWithAQIData||0)+
   " / 63 grids with archived AQI values for "+key+". Model estimates, not ground sensors.";
  setMsg("refresh-note","Historical CAMS Europe archive loaded: "+key);
 }catch(e){
  if(request!==historicalRequest||selected!=="air"||view!=="historical"||selectedHistoryPeriod()!==key)return;
  archivedAQI=null;archivedAQIRange=null;
  render();
  $("history-date-help").textContent="Archived source unavailable: "+e.message+". No values have been estimated.";
  setMsg("refresh-note","Historical AQI archive request failed: "+e.message);
 }
}
function updateCalendar(){
 const show=view==="historical"&&(selected==="air"||selected==="river");
 $("historical-date-controls").hidden=!show;
 $("period").parentElement.hidden=show;
 if(!show)return;
 const [min,max]=historyBounds();
 const from=$("history-from"),to=$("history-to");
 for(const picker of [from,to]){picker.min=min;picker.max=max}
 if(!from.value||from.value<min||from.value>max)from.value=dateLabel(Date.now()-6*86400000);
 if(!to.value||to.value<min||to.value>max)to.value=max;
 $("history-date-help").textContent=(selected==="air"?
  "CAMS Europe model archive: October 2023 onward. Select up to 31 days at a time.":
  "River dates: select up to 31 days within the past year. Source may not retain older observations.")+
  " Available calendar dates: "+min+" to "+max+". No missing values are invented.";
}
function historyTarget(){
 const to=$("history-to").value;
 return view==="historical"&&to?Math.min(Date.now(),Date.parse(to+"T23:59:59Z")):Date.now();
}
function selectedHistoryPeriod(){
 if(view!=="historical")return "";
 return $("history-from").value+" to "+$("history-to").value;
}
function onHistoryDateChange(){
 const from=$("history-from"),to=$("history-to");
 if(from.value&&to.value&&from.value>to.value){
  $("history-date-help").textContent="Start date must not be after end date.";
  return;
 }
 $("history-date-help").textContent="Showing recorded data from "+selectedHistoryPeriod()+". Empty periods are not interpolated.";
 if(selected==="air"){
  clearTimeout(historicalDateTimer);
  historicalDateTimer=setTimeout(()=>loadArchivedAQI(),450);
  return;
 }
 else if(selected==="river"){
  if(selectedFeature?.kind==="river"&&selectedFeature.station)showRiverStation(selectedFeature.station);
  else drawChart(null,"Click a river station to inspect the chosen historical dates");
 }
}
function setView(value){

 riverRequest++;annualRequest++;aqiTrendRequest++;lastPredictionRequest++;historicalRequest++;
 view=value;$("time-view").value=value;
 $("model-control").hidden=value!=="forecast";
 const annual=selected==="carbon"||selected==="waste";
 updateCalendar();
 setMsg("time-label",annual?(value==="forecast"?"Annual ML":"Annual"):value==="forecast"?"Forecast":value==="historical"?"Historical":"Live");
 $("period-label").textContent=annual?(value==="forecast"?"Annual prediction horizon":"Published period"):value==="forecast"?"Forecast horizon":value==="historical"?"Historical period":"Latest reading";
 const previous=$("period").value;$("period").replaceChildren();
 let options;
 if(annual&&value==="forecast"){options=[[1,"+1 year"],[2,"+2 years"],[3,"+3 years"]];}
 else if(annual){
   const spec=sevenAuthorityValues?.[selected];
   const years=new Set((sevenAuthorityValues?.areas||[]).flatMap(a=>Object.keys(a[selected]||{})));
   if(spec?.year)years.add(spec.year);
   options=[...years].sort().reverse().map(y=>[String(y),String(y)]);
   if(!options.length)options=[["latest","Latest published"]];
 }else{
   options=value==="forecast"?(selected==="river"?[[1,"Next monitoring interval"],[4,"+4 monitoring intervals"],[12,"+12 monitoring intervals"]]:[[24,"+24 hours"],[48,"+48 hours"],[72,"+72 hours"]]):value==="historical"?[[0,"Use calendar dates below"]]:[[0,"Latest available"]];
 }
 for(const [key,label] of options){const opt=el("option",label);opt.value=key;$("period").append(opt)}
 if([...$("period").options].some(o=>o.value===previous))$("period").value=previous;
 render();if(selected==="air"&&view==="forecast")loadAqiPredictionGrid();
 if((selected==="carbon"||selected==="waste")&&view==="forecast")loadAnnualMLForecast();
 if(selected==="river"&&selectedFeature?.kind==="river")showRiverStation(selectedFeature.station);
 if(selected==="air"&&view==="historical"){clearTimeout(historicalDateTimer);historicalDateTimer=setTimeout(()=>loadArchivedAQI(),450)}
}
function pointData(sample){if(view==="forecast")return null;const d=sample.data;if(!d)return null;const key=currentPollutant();const hourly=d.hourly||{},times=hourly.time||[];const target=historyTarget();
 if(view==="current"&&d.current&&d.current.european_aqi!=null){
  const observed=Number(d.current.time)*1000;
  if(Number.isFinite(observed)&&observed<=Date.now()+3600000)
   return{values:d.current,time:d.current.time,forecast:false};
 }
 let best=-1,bestDiff=Infinity;
 for(let i=0;i<times.length;i++){
  const timestamp=Number(times[i])*1000;
  if(!Number.isFinite(timestamp)||timestamp>Date.now()+3600000)continue;
  if(view==="historical"&&(!inSelectedDates(timestamp)||timestamp>target))continue;
  const diff=Math.abs(timestamp-target);if(diff<bestDiff){bestDiff=diff;best=i}
 }
 if(best<0 || (view==="historical"&&bestDiff>4*3600000))return null;
 const values={};for(const k of ["european_aqi","pm2_5","pm10","nitrogen_dioxide","ozone"])values[k]=hourly[k]?.[best]??null;
 return{values,time:Number(times[best]),forecast:view==="forecast",nearestHours:bestDiff/3600000};
}
function legend(rows,title){const parent=$("legend-items");parent.replaceChildren();$("map-legend").querySelector("strong").textContent=title;for(const [name,color] of rows){const line=el("div",undefined,"legend-row");const s=el("span",undefined,"swatch");s.style.background=color;line.append(s,el("span",name));parent.append(line)}}
function addAqiCellLabel(lat,lon,value,grade,predicted){
 const n=value===null||value===undefined?NaN:Number(value);
 if(!Number.isFinite(lat)||!Number.isFinite(lon))return;
 const label=Number.isFinite(n)&&n>=0?Math.round(n).toString():"N/A";
 const abbreviation=grade<0?"N/A":categories[grade];
 // DivIcon is a non-interactive overlay; shaded cells remain selectable.
 const markup='<div class="aqi-grid-label '+(predicted?'aqi-prediction-label':'')+
  '" aria-label="'+(predicted?'Predicted ':'')+'European AQI '+label+
  '"><span class="aqi-grid-number">'+label+'</span><span class="aqi-grid-grade">'+abbreviation+'</span></div>';
 L.marker([lat,lon],{pane:"aqi-labels",interactive:false,keyboard:false,
   icon:L.divIcon({html:markup,className:"aqi-grid-label-anchor",iconSize:[66,42],iconAnchor:[33,21]})})
  .addTo(airLayer);
}
function AQILegend(){legend([["0–20 Good",palette[0]],[">20–40 Fair",palette[1]],[">40–60 Moderate",palette[2]],[">60–80 Poor",palette[3]],[">80–100 Very poor",palette[4]],[">100 Extremely poor",palette[5]]],"European AQI · model grid")}
function info(title,lines){const parent=$("feature-details");parent.replaceChildren();parent.append(el("strong",title));for(const line of lines)parent.append(el("p",line))}
function showSample(s,p){selectedFeature={kind:"air",sample:s,point:p};const a=numeric(p.values.european_aqi);const b=band(a);const v=p.values[currentPollutant()];let pollutant={"pm2_5":"PM₂.₅","pm10":"PM₁₀","nitrogen_dioxide":"NO₂","ozone":"O₃","european_aqi":"European AQI"}[currentPollutant()];
 info("AQI grid · "+s.lat.toFixed(3)+", "+s.lon.toFixed(3),[
 "Overall European AQI: "+(Number.isFinite(a)?a:"Unavailable")+" · "+(b<0?"Unknown":categories[b]),
 pollutant+": "+safe(v)+(currentPollutant()==="european_aqi"?"":" µg/m³"),
 "PM₂.₅: "+safe(p.values.pm2_5)+" µg/m³",
 "PM₁₀: "+safe(p.values.pm10)+" µg/m³",
 "NO₂: "+safe(p.values.nitrogen_dioxide)+" µg/m³",
 "O₃: "+safe(p.values.ozone)+" µg/m³",
 "Model time: "+timeText(p.time),
 "Source: CAMS Europe via Open-Meteo",
 "Model estimates at the selected sample location, not ground-level sensor observations."]);
 renderAirChart(s);
}
function renderAir(){
 AQILegend();let count=0,dataCount=0;const opacity=Number($("opacity").value)/100;
 if(view==="forecast"){
   const forecastFeatures=predictedAqiGrid?.features||[];
   const forecastCells=new Map(forecastFeatures.map(f=>[Number(f.properties?.sampleLatitude).toFixed(3)+","+Number(f.properties?.sampleLongitude).toFixed(3),f]));
   const sourceCells=airSamples.length?airSamples:airPoints();
   for(const loc of sourceCells){
     const key=Number(loc.lat).toFixed(3)+","+Number(loc.lon).toFixed(3);
     if(forecastCells.has(key))continue;
     const unavailable=L.rectangle([[loc.lat-.05,loc.lon-.05],[loc.lat+.05,loc.lon+.05]],{pane:"air",renderer:aqiSvgRenderer,interactive:true,weight:.5,color:"#ffffff",fillColor:"#aab5ae",fillOpacity:opacity*.7});
     unavailable.bindTooltip("AQI prediction unavailable at this grid location");
     unavailable.addTo(airLayer);

   }
   for(const feature of forecastFeatures){
     const props=feature.properties||{},value=props.predictedValue==null?NaN:Number(props.predictedValue),b=band(value);
     if(b<0||!Number.isFinite(value))continue;
     count++;dataCount++;
     const layer=L.geoJSON(feature,{pane:"air",renderer:aqiSvgRenderer,interactive:true,style:{color:"#fff",weight:.5,fillColor:palette[b],fillOpacity:opacity}});
     layer.bindTooltip("Predicted AQI "+value.toFixed(1)+" · "+categories[b]);
     const selectedLocation=Number(props.sampleLatitude).toFixed(3)+", "+Number(props.sampleLongitude).toFixed(3);
     layer.bindPopup("Grid: "+selectedLocation+" · predicted European AQI "+value.toFixed(1)+" · "+categories[b]+" · "+timeText(props.predictionTime));
     layer.on("click",()=>{
       selectedFeature={kind:"air-forecast",lat:Number(props.sampleLatitude),lon:Number(props.sampleLongitude)};
       const sample=airSamples.find(s=>Math.abs(s.lat-Number(props.sampleLatitude))<.001&&Math.abs(s.lon-Number(props.sampleLongitude))<.001);
       const sampleValues=sample?.data?.current||{};
       info("AQI grid · "+selectedLocation,[
         "Coordinates: "+selectedLocation,
         "Predicted European AQI: "+value.toFixed(2)+" · "+categories[b],
         "Predicted for: "+timeText(props.predictionTime),
         "Latest modelled AQI: "+safe(sampleValues.european_aqi),
         "PM₂.₅: "+safe(sampleValues.pm2_5)+" µg/m³",
         "PM₁₀: "+safe(sampleValues.pm10)+" µg/m³",
         "NO₂: "+safe(sampleValues.nitrogen_dioxide)+" µg/m³",
         "O₃: "+safe(sampleValues.ozone)+" µg/m³",
         "Historical model time: "+timeText(sampleValues.time),
         "Forecast method: "+safe(props.model),
         "Chronological test MAE: "+safe(props.validation?.modelMAE),
         "Persistence MAE: "+safe(props.validation?.persistenceMAE),
         "Historical data: CAMS Europe / Open-Meteo; forecast: local trained model",
         "Experimental estimate, not ground-sensor readings or an official warning."
       ]);
       if(sample)loadAQITrendForSample(sample);
       else drawChart(null,"Selected grid historical input unavailable","No historical data returned for these grid coordinates.");
     });
     layer.addTo(airLayer);

   }
   setMsg("mapped-count",sourceCells.length||"—");setMsg("data-count",dataCount||"—");$("map-legend").hidden=false;
   if(!count)drawChart(null,"Local AQI predictions not available","Model training requires sufficiently continuous past hourly data. No source forecast is substituted.");
   return;
 }
 for(const s of selectedAQISamples()){
  const p=pointData(s);count++;
  const raw=p?.values?.european_aqi,reading=raw===null||raw===undefined?NaN:Number(raw);
  const b=band(reading);
  if(b<0){const unavailable=L.rectangle([[s.lat-.05,s.lon-.05],[s.lat+.05,s.lon+.05]],{pane:"air",renderer:aqiSvgRenderer,interactive:true,weight:.5,color:"#ffffff",fillColor:"#aab5ae",fillOpacity:opacity*.7});
   unavailable.bindTooltip("AQI value unavailable for this selected time");unavailable.addTo(airLayer);
   continue;}
  dataCount++;
  const rect=L.rectangle([[s.lat-.05,s.lon-.05],[s.lat+.05,s.lon+.05]],{pane:"air",renderer:aqiSvgRenderer,weight:1,color:"#fff",fillColor:palette[b],fillOpacity:opacity,interactive:true,bubblingMouseEvents:false});
  rect.on("click",()=>showSample(s,p));
  rect.bindPopup("Grid: "+s.lat.toFixed(3)+", "+s.lon.toFixed(3)+" · European AQI "+Number(p.values.european_aqi).toFixed(1)+" · "+categories[b]+" · "+timeText(p.time));
  rect.bindTooltip("European AQI "+safe(p.values.european_aqi)+" · "+categories[b]);rect.addTo(airLayer);

 }
 $("map-legend").hidden=false;setMsg("mapped-count",count||"—");setMsg("data-count",dataCount||"—");
 if(!count)setMsg("refresh-note",hasAir?"No model readings for selected time":"Loading modelled AQI…");
 if(selectedFeature?.kind==="air"&&locateSelectedAQISample()){const s=locateSelectedAQISample(),p=pointData(s);if(p)showSample(s,p)}
 else if(selectedAQISamples().length)renderAirChart(defaultAirSample());
}
function renderAirList(){
 const list=$("list-items");list.replaceChildren();
 const wrap=el("div",undefined,"feature-list");list.append(wrap);
 const samples=selectedAQISamples().length?selectedAQISamples():airPoints();
 const query=$("station-search").value.trim().toLowerCase();
 const forecasts=new Map((predictedAqiGrid?.features||[]).map(f=>[Number(f.properties.sampleLatitude).toFixed(3)+","+Number(f.properties.sampleLongitude).toFixed(3),f.properties]));
 for(const sample of samples){
  const label=sample.lat.toFixed(3)+", "+sample.lon.toFixed(3);
  if(query&&!label.includes(query))continue;
  const p=view==="forecast"?forecasts.get(label.replace(", ",",")):pointData(sample);
  const value=numeric(view==="forecast"?p?.predictedValue:p?.values?.european_aqi);
  const button=el("button",label+" · "+(Number.isFinite(value)&&band(value)>=0?value.toFixed(1)+" AQI · "+categories[band(value)]:"Unavailable"));
  button.type="button";
  button.addEventListener("click",()=>{map.setView([sample.lat,sample.lon],11);if(!selectAQICellAt(L.latLng(sample.lat,sample.lon))){info("AQI grid · "+label,["No reading or prediction for the selected period."]);drawChart(null,"Unavailable at selected grid location")}});
  wrap.append(button);
 }
}
function selectAQICellAt(latlng){
 if(selected!=="air"||!latlng)return false;
 const near=(a,b)=>Math.abs(a-b)<0.0497;
 const sample=selectedAQISamples().find(s=>near(s.lat,latlng.lat)&&near(s.lon,latlng.lng));
 if(view==="forecast"){
  const feature=(predictedAqiGrid?.features||[]).find(f=>{
   const p=f.properties||{};
   return near(Number(p.sampleLatitude),latlng.lat)&&near(Number(p.sampleLongitude),latlng.lng);
  });
  if(!feature)return false;
  const p=feature.properties||{},value=numeric(p.predictedValue),grade=band(value);
  if(!Number.isFinite(value)||grade<0)return false;
  const lat=Number(p.sampleLatitude),lon=Number(p.sampleLongitude);
  selectedFeature={kind:"air-forecast",lat,lon};
  const coords=lat.toFixed(3)+", "+lon.toFixed(3);
  const last=sample?.data?.current||{};
  info("AQI grid · "+coords,[
   "Predicted European AQI: "+value.toFixed(1)+" · "+categories[grade],
   "Prediction time: "+timeText(p.predictionTime),
   "PM₂.₅ (latest model): "+safe(last.pm2_5)+" µg/m³",
   "PM₁₀ (latest model): "+safe(last.pm10)+" µg/m³",
   "NO₂ (latest model): "+safe(last.nitrogen_dioxide)+" µg/m³",
   "O₃ (latest model): "+safe(last.ozone)+" µg/m³",
   "Model: "+safe(p.model),
   "One-hour held-out MAE: "+safe(p.validation?.modelMAE),
   "Source: historical CAMS Europe values; experimental independent prediction"
  ]);
  map.openPopup(L.popup({maxWidth:290}).setLatLng(latlng).setContent(
   "<strong>Grid "+coords+"</strong><p>Predicted European AQI: "+value.toFixed(1)+
   " · "+categories[grade]+"</p><p>Predicted for: "+timeText(p.predictionTime)+"</p>"));
  if(sample)loadAQITrendForSample(sample);
  return true;
 }
 if(!sample)return false;
 const point=pointData(sample);
 if(!point)return false;
 showSample(sample,point);
 const value=point.values?.european_aqi;
 const grade=band(value);
 map.openPopup(L.popup({maxWidth:290}).setLatLng(latlng).setContent(
  "<strong>Grid "+sample.lat.toFixed(3)+", "+sample.lon.toFixed(3)+
  "</strong><p>European AQI: "+safe(value)+" · "+(grade>=0?categories[grade]:"N/A")+
  "</p><p>Model time: "+timeText(point.time)+"</p>"));
 return true;
}
// Capture clicks at the Leaflet map container before tile overlays or vector renderers
// can consume them; bind by geographical cell extent, never to another cell's series.
map.getContainer().addEventListener("click",event=>{
 if(selected!=="air"||event.target.closest(".leaflet-popup, .leaflet-control, #basemap-select"))return;
 const position=map.mouseEventToLatLng(event);
 if(selectAQICellAt(position)){event.stopPropagation();event.preventDefault()}
},true);
function defaultAirSample(){
 return selectedAQISamples().reduce((best,s)=>!best||(Math.abs(s.lat-CENTER[0])+Math.abs(s.lon-CENTER[1])<
 Math.abs(best.lat-CENTER[0])+Math.abs(best.lon-CENTER[1]))?s:best,null);
}
function measuresOf(station){const m=station.measures;const list=Array.isArray(m)?m:m?[m]:[];return list.find(x=>x.parameter==="level"&&x.qualifier==="Stage")||list.find(x=>x.parameter==="level")||null;}
function normalizeStation(station){if(!Number.isFinite(numeric(station.lat))||!Number.isFinite(numeric(station.long))||Math.abs(numeric(station.lat))>90||Math.abs(numeric(station.long))>180)return null;return {
 lat:Number(station.lat),lon:Number(station.long),name:Array.isArray(station.label)?station.label.join(", "):safe(station.label,"Unnamed station"),
 river:safe(station.riverName,"Not supplied"),id:safe(station.stationReference),measure:measuresOf(station)
}}
async function latestReading(station){const m=station.measure;if(!m?.["@id"])throw Error("No official level measure available");const u=new URL(m["@id"]);if(u.hostname!=="environment.data.gov.uk")throw Error("Unexpected reading source");u.protocol="https:";u.pathname=u.pathname.replace(/\/$/,"")+"/readings";u.search="?latest";const r=await getJSON(u.toString(),20000);return{reading:r.items?.[0]||null,measure:m}}
function showRiverStation(s){
 selectedFeature={kind:"river",station:s};
 const request=++riverRequest,mode=view,period=selectedHistoryPeriod(),method=forecastModel,steps=Number($("period").value)||1;
 const active=()=>request===riverRequest&&selected==="river"&&selectedFeature?.station===s&&view===mode&&selectedHistoryPeriod()===period&&forecastModel===method&&(Number($("period").value)||1)===steps;
 info(s.name,["River: "+s.river,"Station reference: "+s.id,"Loading official data…"]);
 drawChart(null,"Loading river data for "+s.name);
 fetchRiverAndHistory(s,active,mode,method,steps).catch(e=>{if(active()){info(s.name,["River: "+s.river,"Data unavailable: "+e.message]);drawChart(null,"River data unavailable")}});
}
async function fetchRiverAndHistory(s,active,mode,method,steps){
 const latestPromise=latestReading(s).then(x=>({ok:true,...x}),e=>({ok:false,error:e.message}));
 const from=$("history-from").value,to=$("history-to").value;
 const range=mode==="historical"?from+" to "+to:"latest available";
 const showLatest=latestPromise.then(latest=>{
  if(!active())return;
  const r=latest.reading;
  info(s.name,["River: "+s.river,"Station reference: "+s.id,
   "Latest reading: "+(latest.ok&&Number.isFinite(numeric(r?.value))?r.value+" "+safe(latest.measure.unitName):"Unavailable"),
   "Observed: "+timeText(r?.dateTime),"Measurement: "+safe(latest.measure?.qualifier||s.measure?.qualifier),
   "Source: Environment Agency","Latest reading is independent of the historical date filter. Water level alone does not establish flood risk."]);
 });
 if(!s.id||s.id==="Unavailable"){if(active())drawChart(null,"No station reference available");await showLatest;return}
 const days=(Date.parse(to+"T00:00:00Z")-Date.parse(from+"T00:00:00Z"))/86400000;
 if(mode==="historical"&&(!from||!to||days<0||days>30)){
  if(active())drawChart(null,"Select a valid range of up to 31 calendar days");await showLatest;return;
 }
 const historyPath=mode==="historical"?"/api/v1/river/history-range/"+encodeURIComponent(s.id)+"?start_date="+from+"&end_date="+to:
  "/api/v1/river/history/"+encodeURIComponent(s.id)+"?days=14";
 let points=[];
 try{
  const h=await getJSON(backend(historyPath),40000);
  if(!active())return;
  points=(h.items||[]).map(x=>({time:Date.parse(x.observedAt),value:numeric(x.value)}))
   .filter(x=>Number.isFinite(x.time)&&Number.isFinite(x.value)&&inSelectedDates(x.time)).sort((a,b)=>a.time-b.time);
  drawChart(points,points.length?"Official river observations · "+s.name+" · "+range:"No river observations · "+s.name+" · "+range,
   "Environment Agency · "+points.length+" readings within "+range+"; older records may be absent. Missing dates are not interpolated.");
 }catch(e){if(active())drawChart(null,"Historical readings unavailable: "+e.message)}
 if(mode==="forecast"&&active()){
  try{
   const result=await getJSON(backend("/api/v1/predictions/river/"+encodeURIComponent(s.id)+"?days=14&method="+encodeURIComponent(method)+"&steps="+steps),45000);
   if(!active())return;
   if(!result.available){setMsg("chart-status","River forecast unavailable · "+s.name);setMsg("chart-footnote","Prediction unavailable: "+safe(result.reason));return}
   const future=(result.points||[result.forecast]).filter(Boolean).map(p=>({time:Date.parse(p.forecastAt),value:numeric(p.value),predicted:true})).filter(p=>Number.isFinite(p.time)&&Number.isFinite(p.value));
   if(!future.length){setMsg("chart-footnote","No valid forecast points returned");return}
   const anchor=Date.parse(result.forecast?.observedLast?.observedAt);
   const history=points.filter(p=>!Number.isFinite(anchor)||p.time<=anchor);
   drawChart([...history,...future],"Experimental river forecast · "+s.name,
    result.method+" · "+safe(result.horizonSteps,steps)+" intervals ("+safe(result.horizonMinutes)+" minutes) · endpoint MAE "+safe(result.testMAE)+
    " vs persistence "+safe(result.persistenceMAE)+" · RMSE "+safe(result.testRMSE)+" vs persistence "+safe(result.persistenceRMSE)+". Not an official flood warning.");
  }catch(e){if(active())setMsg("chart-footnote","Experimental river prediction unavailable: "+e.message);}
 }
 await showLatest;
}
function showRiverExtent(){
 if(selected!=="river"||!riverStations.length)return;
 const bounds=L.latLngBounds(riverStations.map(s=>[s.lat,s.lon]));
 if(bounds.isValid())map.fitBounds(bounds,{padding:[24,24],maxZoom:11});
}
function renderRiver(){riverLayer.clearLayers();legend([["River monitoring station","#2478a5"]],"Environment Agency stations");$("map-legend").hidden=false;
 const search=$("station-search")?.value?.toLowerCase()||"";let count=0,withMeasures=0;const list=$("list-items");list.replaceChildren();
 const wrap=el("div",undefined,"feature-list");list.append(wrap);
 for(const s of riverStations){if(search&&!((s.name+" "+s.river).toLowerCase().includes(search)))continue;count++;if(s.measure)withMeasures++;
  const marker=L.circleMarker([s.lat,s.lon],{pane:"river",radius:7,color:"#fff",weight:2,fillColor:"#2478a5",fillOpacity:.9});
  marker.bindTooltip(s.name);marker.on("click",()=>showRiverStation(s));marker.addTo(riverLayer);
  const btn=el("button",s.name+" · "+s.river);btn.addEventListener("click",()=>{map.setView([s.lat,s.lon],13);showRiverStation(s)});wrap.append(btn);
 }
 setMsg("mapped-count",count||"—");setMsg("data-count",withMeasures);$("data-count-label").textContent="WITH LEVEL MEASURE";
}
function annualCategories(kind) {
 if(kind==="waste")return [
  {max:20,name:"≤20%",color:"#c8483f"},
  {max:30,name:">20–30%",color:"#eb9642"},
  {max:40,name:">30–40%",color:"#e4c54b"},
  {max:50,name:">40–50%",color:"#8cbd78"},
  {max:Infinity,name:">50%",color:"#238267"}
 ];
 return [
  {max:3,name:"≤3 tCO₂e/person",color:"#26866e"},
  {max:4,name:">3–4",color:"#a3c981"},
  {max:5,name:">4–5",color:"#eac94b"},
  {max:7,name:">5–7",color:"#e99843"},
  {max:Infinity,name:">7",color:"#c94c45"}
 ];
}
let annualMLCache=null;
async function loadAnnualMLForecast(){
 const kind=selected;
 if(!["carbon","waste"].includes(kind)||view!=="forecast")return;
 const period=Number($("period").value)||1,method=forecastModel,request=++annualRequest;
 const active=()=>request===annualRequest&&selected===kind&&view==="forecast"&&Number($("period").value)===period&&forecastModel===method;
 try{
  const response=await getJSON(backend("/api/v1/predictions/annual/"+kind+"?years_ahead="+period+"&method="+encodeURIComponent(method)),30000);
  if(!active())return;
  annualMLCache={kind,period,method,response};
  render();
  const available=response.districts.filter(x=>x.available).length;
  const notes=response.districts.map(d=>d.name+": "+(d.available?
   d.forecasts.map(x=>x.year+" = "+x.value).join(", "):
   "Prediction unavailable ("+d.historicalYears+" verified years; "+d.reason+")"));
  if(annualSelection?.kind===kind)return;
   info((kind==="carbon"?"Carbon":"Waste")+" · experimental annual ML",
    ["Predictions available for "+available+" / 7 districts.",
     "Latest published period: "+response.reportingPeriod,"Model: "+response.model,
     "This is not an official future statistic.",...notes]);
  drawChart(null,available?"Click a district to inspect modelled annual values":"Annual prediction unavailable",
   available+" / 7 district forecasts available after one-year validation; longer horizons are experimental.");
 }catch(err){if(active())
  info("Annual forecasting status",["Forecast service unavailable: "+err.message]);}
}
async function loadFloodMLStatus(){
 if(selected!=="flood"||view!=="forecast")return;
 try{
  const result=await getJSON(backend("/api/v1/predictions/flood-risk"),20000);
  if(selected!=="flood"||view!=="forecast")return;
  info("Flood risk · ML readiness",[result.available?"Experimental model available":"Prediction unavailable",
     result.reason||"Historic labels required","Source: "+result.source,
     "Official Environment Agency warnings continue to be displayed independently."]);
  drawChart(null,"Flood ML is not yet validated",result.reason||"Historic flood event labels required.");
 }catch(e){info("Flood ML readiness",["No validated flood-risk ML forecast: "+e.message])}
}
function yearOf(kind){const spec=sevenAuthorityValues?.[kind];return spec?.year || (kind==="carbon"?"2024":"2024/25")}
function showDataset(kind){
 const title=kind==="carbon"?"Carbon emissions":"Waste management";
 const spec=sevenAuthorityValues?.[kind];
 const areas=sevenAuthorityValues?.areas||[];
 const period=view==="forecast"?yearOf(kind):$("period").value||yearOf(kind);
 const cats=annualCategories(kind);
 const unit=kind==="carbon"?"tCO₂e/person/year":"%";
 legend([...cats.map(q=>[q.name,q.color]),["Unavailable","#b7c1bb"]],
  kind==="carbon"?"Greenhouse gases · tCO₂e/person":"Household recycling · %");
 $("map-legend").hidden=false;
 const features=sevenAuthorityBoundaries?.features||[];
 const list=$("list-items");list.replaceChildren();
 if(!features.length||!areas.length){
  const reason=features.length?"Official seven-district statistics not loaded":"Official seven-district boundaries not loaded";
  info(title,[reason,"Previous data remains available if already loaded; missing values are not invented."]);
  setMsg("mapped-count",features.length||"—");setMsg("data-count","—");drawChart(null,reason);return;
 }
 const byCode=new Map(areas.map(a=>[a.code,a]));
 const prepared=[];
 for(const feature of features){
  const code=feature.properties?.areaCode||feature.properties?.LAD25CD;
  const area=byCode.get(code);if(!area)continue;
  const forecast=view==="forecast"&&annualMLCache?.kind===kind&&annualMLCache?.period===Number($("period").value)&&annualMLCache?.method===forecastModel?annualMLCache.response.districts.find(d=>d.areaCode===code):null;
  const raw=view==="forecast"?(forecast?.available?forecast.forecasts.at(-1)?.value:null):area[kind]?.[period],value=numeric(raw);
  const valid=Number.isFinite(value)&&value>=0&&(kind!=="waste"||value<=100);
  const color=valid?(cats.find(q=>value<=q.max)?.color||"#b7c1bb"):"#b7c1bb";
  prepared.push({code,area,feature,forecast,name:area.name||feature.properties?.name||code,value,valid,color});
 }
 function selectArea(row,zoom=false){
  const areaName=row.name;
  annualSelection={kind,code:row.code};
   const forecastYear=row.forecast?.forecasts?.at(-1)?.year;
   const lines=["District: "+row.code,(view==="forecast"?"Forecast year: "+safe(forecastYear)+" · latest published: "+period:"Period: "+period),
   row.valid?(view==="forecast"?"Experimental forecast: ":"Published value: ")+row.value.toFixed(1)+" "+unit:(view==="forecast"?row.forecast?.reason||"Prediction pending or unavailable":"No verified record for this period"),
   "Publisher: "+safe(spec?.publisher),
   "Annual reporting period; not a live sensor reading."];
  if(view==="forecast"&&row.forecast?.validation){const v=row.forecast.validation;const hv=row.forecast.horizonValidation;lines.push("Model: "+safe(row.forecast.model),"Held-out one-year MAE: "+safe(v.MAE)+" "+unit,"Persistence MAE: "+safe(v.persistenceMAE)+" "+unit,"Holdout years: "+safe(v.holdoutYears?.join(", ")));if(hv?.available)lines.push(hv.horizonYears+"-year MAE: "+safe(hv.modelMAE)+" "+unit,"RMSE: "+safe(hv.modelRMSE)+" "+unit,"Persistence MAE at horizon: "+safe(hv.persistenceMAE)+" "+unit,"Held-out origins: "+safe(hv.testOrigins));else lines.push("Requested horizon validation unavailable: "+safe(hv?.reason,"not returned by backend"));}
  info(areaName,lines);
  const source=el("a","Official data source ↗");
  source.href=spec?.sourceUrl||"#";source.target="_blank";source.rel="noopener noreferrer";
  $("feature-details").append(source);
  const annual=Object.entries(row.area[kind]||{}).map(([yr,val])=>({
   time:Date.UTC(Number(String(yr).slice(0,4)),0,1),value:numeric(val)
  })).filter(p=>Number.isFinite(p.time)&&Number.isFinite(p.value)).sort((a,b)=>a.time-b.time);
  if(view==="forecast"&&row.forecast?.available){
   const future=row.forecast.forecasts.map(p=>({time:Date.UTC(p.year,0,1),value:numeric(p.value),predicted:true})).filter(p=>Number.isFinite(p.value));
   drawChart([...annual,...future],"Experimental annual forecast · "+areaName,"Green: published records. Orange dashed: experimental projections. "+future.length+" future year(s); not official statistics.");
  }else drawChart(annual,annual.length>=2?"Published annual trend · "+areaName:"Annual record · "+areaName,
   view==="forecast"?"Forecast unavailable: "+safe(row.forecast?.reason,"awaiting sufficient validated data")+". Published records only.":annual.length>=2?"Annual records, "+unit+". No missing-year interpolation.":"A trend requires two or more published years. No forecast is inferred from a single reading.");
  if(zoom){const bounds=L.geoJSON(row.feature).getBounds();if(bounds.isValid())map.fitBounds(bounds,{padding:[32,32],maxZoom:11})}
 }
 for(const row of prepared){
  const geo=L.geoJSON(row.feature,{style:{color:"#fff",weight:2.1,fillColor:row.color,
   fillOpacity:Math.max(.15,Number($("opacity").value)/100)}}).addTo(featuresLayer);
  const valueText=row.valid?row.value.toFixed(1)+(kind==="waste"?"%":" tCO₂e/person"):"N/A";
  const popup=el("div");
  popup.append(el("strong",row.name),el("p",view==="forecast"?("Experimental forecast · "+safe(row.forecast?.forecasts?.at(-1)?.year)):("Published "+period)),
    el("p","Reading: "+valueText),el("p","Click to inspect the district trend and source."));
  geo.bindPopup(popup);
  geo.on("click",()=>selectArea(row,false));
 }
 const summary=[view==="forecast"?"Latest published period: "+period+" · requested horizon +"+$("period").value+" year(s)":"Reporting period: "+period,
   prepared.filter(x=>x.valid).length+" / "+prepared.length+" district readings available.",
   "Click an area to reveal its reading, source and trend.",
   "Source: "+safe(spec?.publisher)];
 info(title,summary);

 setMsg("mapped-count",prepared.length);setMsg("data-count",prepared.filter(x=>x.valid).length);
 const listWrap=el("div",undefined,"feature-list");
 for(const row of prepared){if($("station-search").value.trim()&&!row.name.toLowerCase().includes($("station-search").value.trim().toLowerCase()))continue;const b=el("button",row.name+" · "+(row.valid?row.value.toFixed(1)+" "+unit:"N/A"));b.onclick=()=>selectArea(row,true);listWrap.append(b)}
 list.append(listWrap);
 const retained=annualSelection?.kind===kind?prepared.find(x=>x.code===annualSelection.code):null;
  if(retained)selectArea(retained);else drawChart(null,"Click a district for its historical trend","Records are published annually. Missing years are not predicted.");
}
function inSelectedDates(t){
 if(view!=="historical"||(selected!=="air"&&selected!=="river"))return true;
 const from=$("history-from")?.value,to=$("history-to")?.value;
 if(from&&t<Date.parse(from+"T00:00:00Z"))return false;
 if(to&&t>Date.parse(to+"T23:59:59Z"))return false;
 return true;
}
function render(){airLayer.clearLayers();riverLayer.clearLayers();featuresLayer.clearLayers();$("data-count-label").textContent="WITH DATA";
 if(selected==="air"){renderAir();renderAirList();}else if(selected==="river")renderRiver();else showDataset(selected);
}
const SVG="http://www.w3.org/2000/svg";
function svgNode(tag,attrs,text){const n=document.createElementNS(SVG,tag);for(const [k,v] of Object.entries(attrs||{}))n.setAttribute(k,String(v));if(text!==undefined)n.textContent=text;return n;}
function drawChart(points,message,footnote){points=Array.isArray(points)?points.filter(p=>Number.isFinite(p.time)&&Number.isFinite(p.value)).sort((a,b)=>a.time-b.time):[];const svg=$("trend-chart");svg.replaceChildren();setMsg("chart-status",message||"Select a feature");setMsg("chart-footnote",footnote||"Only retrieved measurements are charted.");
 if(points.length===0){svg.appendChild(svgNode("text",{x:30,y:105,fill:"#7a8e81","font-size":14},message||"No chart data available"));return}
 const values=points.map(p=>p.value),times=points.map(p=>p.time);
 let min=Math.min(...values),max=Math.max(...values);if(max<=min){min-=1;max+=1}
 const left=55,right=700,top=18,bottom=152,dt=Math.max(...times)-Math.min(...times)||1,dy=max-min;
 for(let i=0;i<4;i++){const y=top+(bottom-top)*i/3;svg.appendChild(svgNode("line",{x1:left,x2:right,y1:y,y2:y,stroke:"#e0ebe2"}));
 svg.appendChild(svgNode("text",{x:6,y:y+4,fill:"#728c80","font-size":11},(max-dy*i/3).toFixed(1)))}
 const firstPlotTime=Math.min(...times);
 const x=p=>left+(p.time-firstPlotTime)/dt*(right-left),y=p=>bottom-(p.value-min)/dy*(bottom-top);
 const pathOf=ps=>ps.map((p,i)=>(i?"L":"M")+x(p).toFixed(1)+","+y(p).toFixed(1)).join(" ");
 const observed=points.filter(p=>!p.predicted),forecast=points.filter(p=>p.predicted);
 if(observed.length>1)svg.appendChild(svgNode("path",{d:pathOf(observed),fill:"none",stroke:"#24866c","stroke-width":2.5,"stroke-linejoin":"round"}));
 if(observed.length===1)svg.appendChild(svgNode("circle",{cx:x(observed[0]),cy:y(observed[0]),r:3,fill:"#24866c"}));
 if(forecast.length){const combined=observed.length?[observed.at(-1),...forecast]:forecast;svg.appendChild(svgNode("path",{d:pathOf(combined),fill:"none",stroke:"#d17832","stroke-width":2.5,"stroke-dasharray":"6 4"}));for(const p of forecast)svg.appendChild(svgNode("circle",{cx:x(p),cy:y(p),r:2.5,fill:"#d17832"}));}
 const firstTime=Math.min(...times),lastTime=Math.max(...times);
 const axisLabel=t=>["carbon","waste"].includes(selected)?(selected==="waste"?new Date(t).getUTCFullYear()+"/"+String(new Date(t).getUTCFullYear()+1).slice(-2):String(new Date(t).getUTCFullYear())):new Date(t).toLocaleDateString("en-GB",{timeZone:"UTC",day:"2-digit",month:"short",year:"numeric"});
 // Four x-axis dates give visual confirmation that the entire selected range is plotted.
 for(let i=0;i<=3;i++){
  const t=firstTime+(lastTime-firstTime)*i/3,x=left+(right-left)*i/3;
  svg.appendChild(svgNode("line",{x1:x,x2:x,y1:bottom,y2:bottom+4,stroke:"#b9c9bf"}));
  svg.appendChild(svgNode("text",{x,y:179,fill:"#637e71","font-size":11,
   "text-anchor":i===0?"start":i===3?"end":"middle"},axisLabel(t)));
 }
}
function renderAirChart(s){
 const hourly=s.data?.hourly;if(!hourly){drawChart(null,"Selected grid history unavailable");return}
 const field=currentPollutant(),values=hourly[field]||[],times=hourly.time||[],points=[];
 const now=Date.now();
 for(let i=0;i<times.length;i++){
  const raw=values[i],t=Number(times[i])*1000;
  if(raw==null||!Number.isFinite(Number(raw))||!Number.isFinite(t)||t>now||!inSelectedDates(t))continue;
  points.push({time:t,value:Number(raw)});
 }
 const label="AQI grid "+s.lat.toFixed(3)+", "+s.lon.toFixed(3)+" · "+selectedHistoryPeriod();
 if(view==="historical"&&points.length===0){
  drawChart(null,"No historical AQI readings for "+label,
   "Available data do not cover this selected calendar range. No values were generated.");
  return;
 }
 const plotted=view==="historical"?points:points.slice(-168);
 drawChart(plotted,"Historical trend · "+label,
  "CAMS historical model estimates · "+field+" · "+plotted.length+" actual historical modelled hours plotted. No interpolation or external forecast.");
}
function updateFloods(){const box=$("warnings");box.replaceChildren();const list=floodItems.filter(x=>[1,2,3,4].includes(Number(x.severityLevel))).sort((a,b)=>Number(a.severityLevel)-Number(b.severityLevel));
 const regional=list.filter(x=>/west midlands|birmingham|worcestershire|warwickshire|staffordshire|shropshire|solihull|coventry/i.test([x.description,x.floodArea?.label,x.eaAreaName,x.floodArea?.county].join(" ")));
 const display=regional.length?regional:list.slice(0,6);
 for(const warning of display.slice(0,12)){const level=Number(warning.severityLevel);const card=el("div",undefined,"warning-card severity-"+level);const title=level===4?"Warning no longer in force":level===3?"Flood alert":level===2?"Flood warning":"Severe flood warning";
 card.append(el("strong",title),el("span",safe(warning.description||warning.floodArea?.label||warning.message,"Area not supplied")));box.append(card)}
 if(!display.length)box.append(el("p","No warnings returned by the available source; this does not establish an absence of flood risk.","smallprint"));
 setMsg("flood-status",(regional.length?regional.length+" text-matched regional entries":list.length+" unfiltered feed entries (may include other regions)")+
 " · Source checked "+timeText(fetchedTimes.flood)+" · "+(regional.length?"text matching only":"not geographically filtered"));
}
async function loadFloods(){try{let payload,stale=false,stamp=null;try{payload=await getJSON(EA+"/id/floods?lat=52.4862&long=-1.8904&dist=55&_limit=500",22000);stamp=Date.now()/1000}catch{const wrapped=await getJSON(backend(cfg.floodsPath||"/api/v1/floods"),20000);stamp=Number.isFinite(Date.parse(wrapped.fetchedAt))?Date.parse(wrapped.fetchedAt)/1000:null;stale=wrapped.stale===true;payload=wrapped.data||wrapped}
 if(!Array.isArray(payload.items))throw Error("Unexpected flood-warning format");floodItems=payload.items;fetchedTimes.flood=stamp;updateFloods();if(stale)setMsg("flood-status",$("flood-status").textContent+" · Cached/stale source");
 }catch(e){setMsg("flood-status","Flood feed unavailable: "+e.message);$("warnings").replaceChildren();}}
function warningGeometry(item){const area=item.floodAreaID||item.floodArea?.notation;if(!area)return null;return EA+"/id/floodAreas/"+encodeURIComponent(area)+"/polygon"}
async function loadFloodPolygons(){
 // Prefer GeoJSON polygons from the FastAPI service; fallback to the official feed.
 const severityColour=level=>Number(level)===1?"#8b1538":Number(level)===2?"#dc2626":"#d97706";
 try{
  const geo=await getJSON(backend("/api/v1/spatial/flood-areas?limit=35"),35000);
  if(geo.type!=="FeatureCollection"||!Array.isArray(geo.features))throw Error("Invalid polygon collection");
  floodLayer.clearLayers();
  for(const feature of geo.features){
   const level=feature.properties?.severityLevel;
   L.geoJSON(feature,{pane:"flood",style:{color:severityColour(level),fillColor:severityColour(level),weight:2,fillOpacity:.2}})
    .bindPopup(el("div","Official flood warning: "+safe(feature.properties?.description)+" · "+safe(feature.properties?.timeMessageChanged)))
    .on("click",()=>{
     info("Official flood warning",["Area: "+safe(feature.properties?.description),
       "Severity level: "+safe(level),"Last message change: "+timeText(feature.properties?.timeMessageChanged),
       "Source: Environment Agency official warning polygon","This is an issued warning, not an ML prediction."]);
     drawChart(null,"Flood warning history","See the separately collected warning-snapshot timeline in the right panel. No area-level prediction is inferred.");
    }).addTo(floodLayer);
  }
  if(geo.metadata?.unmappedWarnings)setMsg("flood-status",$("flood-status").textContent+" · Some boundaries unavailable");
 }catch(err){
  floodLayer.clearLayers();
  const active=floodItems.filter(x=>[1,2,3].includes(Number(x.severityLevel))).slice(0,12);
  for(const warning of active){
   try{
    const url=warningGeometry(warning);if(!url)continue;const geometry=await getJSON(url,13000);
    if(!geometry?.type)continue;
    const colour=severityColour(warning.severityLevel);
    L.geoJSON(geometry,{pane:"flood",style:{color:colour,fillColor:colour,weight:2,fillOpacity:.18}})
     .bindPopup(el("div","Official flood warning: "+safe(warning.description)))
     .on("click",()=>{info("Official flood warning",["Area: "+safe(warning.description),
      "Severity: "+safe(warning.severityLevel),"Source: Environment Agency",
      "Current official alert, not an ML forecast."]);}).addTo(floodLayer);
   }catch{ /* Keep other official warning areas on the map. */ }
  }
 }
}
async function loadRiver(){
 try{
  let collection;
  try{collection=await getJSON(backend("/api/v1/spatial/river-points"),25000)}
  catch{collection=null}
  let items;
  if(collection?.type==="FeatureCollection"&&Array.isArray(collection.features)){
   items=collection.features.map(f=>{
    const p=f.properties||{};const coordinates=f.geometry?.coordinates||[];
    return {lat:numeric(coordinates[1]),long:numeric(coordinates[0]),label:p.name,riverName:p.river,
      stationReference:p.stationReference,measures:p.measure?[p.measure]:[]}
   });
  }else{
   let raw;
   try{raw=await getJSON(backend(cfg.stationsPath||"/api/v1/river/stations"),25000)}
   catch{raw=await getJSON(EA+"/id/stations?parameter=level&lat=52.4862&long=-1.8904&dist=40&_limit=1000",30000)}
   items=raw.data?.items||raw.items;
  }
  if(!Array.isArray(items))throw Error("Unexpected river point data");
  const stations=items.map(normalizeStation).filter(Boolean);
  // Avoid duplicate markers for identical reference IDs while retaining stations without readings.
  const distinct=new Map();
  for(const s of stations){
    const id=s.id!=="Unavailable"?s.id:s.lat.toFixed(5)+","+s.lon.toFixed(5)+"|"+s.name;
    const prior=distinct.get(id);
    if(!prior||(!prior.measure&&s.measure))distinct.set(id,s);
  }
  if(!distinct.size)throw Error("No stations returned with valid coordinates");
  riverStations=[...distinct.values()];
  fetchedTimes.river=Date.now()/1000;
  if(selected==="river"){render();showRiverExtent();}
  setMsg("refresh-note",riverStations.length+" distinct Environment Agency river-monitoring locations loaded within 40 km of Birmingham; readings fetched when selected.");
 }catch(e){if(selected==="river")setMsg("refresh-note","River monitoring stations unavailable: "+e.message)}
}
function airPoints(){const pts=[];for(let r=-3;r<=3;r++)for(let c=-4;c<=4;c++)pts.push({lat:Number((CENTER[0]+r*.1).toFixed(4)),lon:Number((CENTER[1]+c*.1).toFixed(4))});return pts}
async function loadAir(){
 const points=airPoints();
 try{
  let values;
  try{
   const geo=await getJSON(backend("/api/v1/spatial/aqi-grid"),50000);
   if(geo.type!=="FeatureCollection"||!Array.isArray(geo.features))throw Error("Invalid AQI GeoJSON");
   values=geo.features.map(f=>({lat:Number(f.properties.sampleLatitude),lon:Number(f.properties.sampleLongitude),
    data:{current:f.properties.current,hourly:f.properties.hourly}})).filter(x=>Number.isFinite(x.lat)&&Number.isFinite(x.lon));
   if(!values.length)throw Error("AQI grid has no sample cells");
   fetchedTimes.air=Number.isFinite(Date.parse(geo.metadata?.fetchedAt))?Date.parse(geo.metadata.fetchedAt)/1000:null;
   if(geo.metadata?.stale)setMsg("refresh-note","AQI grid is using cached observations because the source is unavailable");
  }catch{
   // Direct source fallback, aligned with the original map's CAMS sampling grid.
   const query=new URLSearchParams({latitude:points.map(x=>x.lat).join(","),longitude:points.map(x=>x.lon).join(","),
    current:"european_aqi,pm2_5,pm10,nitrogen_dioxide,ozone",hourly:"european_aqi,pm2_5,pm10,nitrogen_dioxide,ozone",
    past_days:"7",forecast_days:"4",domains:"cams_europe",timeformat:"unixtime",timezone:"GMT"});
   const raw=await getJSON(AQ+"?"+query.toString(),45000);
   const list=Array.isArray(raw)?raw:points.length===1?[raw]:[];
   if(list.length!==points.length)throw Error("Unexpected CAMS model response");
   values=points.map((p,i)=>({...p,data:list[i]}));
   fetchedTimes.air=Date.now()/1000;
  }
  airSamples=values;hasAir=true;
  if(selected==="air"){updateCalendar();if(view==="historical"){clearTimeout(historicalDateTimer);historicalDateTimer=setTimeout(()=>loadArchivedAQI(),450)}else render()}
  setMsg("refresh-note",airSamples.length+" spatial air-model cells · "+timeText(fetchedTimes.air)+
   ". Point stations and official flood areas use separate layers.");
 }catch(e){hasAir=airSamples.length>0;if(selected==="air"&&!hasAir)render();
  setMsg("refresh-note","AQI source unavailable: "+e.message+". "+(hasAir?"Previous grid data retained and may be stale.":"No historical grid data has loaded yet."))}
}
async function loadAnnualBoundary(){
 try {
  const result=await getJSON(backend("/api/v1/spatial/seven-authorities"),40000);
  if(result.type!=="FeatureCollection"||!Array.isArray(result.features)||result.features.length<1)throw Error("Missing official district boundaries");
  sevenAuthorityBoundaries=result;
  if(selected==="carbon"||selected==="waste")render();
 }catch(err) {
  console.warn("Seven official district polygons unavailable; retaining previously loaded boundaries:",err.message);
 }
}
async function loadSevenAnnual(){
 try{
  const data=await getJSON(backend("/api/v1/areas/seven-district-statistics"),20000);
  if(!Array.isArray(data.areas)||data.areas.length!==7)throw Error("Expected seven areas");
  sevenAuthorityValues=data;
  if(selected==="carbon"||selected==="waste")setView(view);
 }catch(err){console.warn("Seven-authority annual comparisons unavailable; retaining previous records:",err.message)}
}
async function loadAnnual(kind){
 try{
  const data=await getJSON(backend(annualPaths[kind]),20000);
  if(data.areaCode!=="E08000025"||!Array.isArray(data.timeSeries)||data.timeSeries.length===0)throw Error("Invalid Birmingham published statistics");
  if(!data.timeSeries.every(p=>Number.isFinite(Number(p.value))))throw Error("Annual series contains nonnumeric values");
  annualData[kind]=data;
  if(selected===kind){setView(view);render()}
 }catch(err){
  if(selected===kind&&!annualData[kind])showDataset(kind);
  console.warn("Annual "+kind+" source unavailable:",err.message);
 }
}
async function loadFloodSnapshotTrend(){
 const status=$("flood-history-status"),svg=$("flood-history-chart");
 if(!status||!svg)return;
 try{
  const response=await getJSON(backend("/api/v1/spatial/flood-snapshot-trend?limit=100"),22000);
  const rows=(response.points||[]).map(r=>({time:Date.parse(r.capturedAt),value:numeric(r.warningCount)}))
   .filter(x=>Number.isFinite(x.time)&&Number.isFinite(x.value)&&inSelectedDates(x.time));
  svg.replaceChildren();
  if(rows.length<2){
   status.textContent="Only "+rows.length+" stored flood-warning snapshot(s) in the selected dates. No historical trend inferred.";
   return;
  }
  const values=rows.map(x=>x.value),times=rows.map(x=>x.time);
  const min=Math.min(...values),max=Math.max(...values),span=Math.max(1,max-min),first=Math.min(...times),duration=Math.max(1,Math.max(...times)-first);
  const d=rows.map((p,i)=>(i?"L":"M")+(12+270*(p.time-first)/duration).toFixed(1)+","+(72-58*(p.value-min)/span).toFixed(1)).join(" ");
  svg.appendChild(svgNode("path",{d,fill:"none",stroke:"#b67832","stroke-width":2}));
  svg.appendChild(svgNode("text",{x:8,y:84,fill:"#8a8d76","font-size":8},new Date(first).toLocaleDateString("en-GB")));
  svg.appendChild(svgNode("text",{x:228,y:84,fill:"#8a8d76","font-size":8},new Date(first+duration).toLocaleDateString("en-GB")));
  status.textContent=rows.length+" saved nationwide warning snapshots, "+timeText(first/1000)+" to "+timeText((first+duration)/1000)+
  ". These are collection-time snapshots, not complete historical warnings or forecasts.";
 }catch(e){status.textContent="Warning history unavailable: "+e.message;svg.replaceChildren();}
}
async function loadAqiPredictionGrid(){
 if(selected!=="air"||view!=="forecast")return;
 const request=++lastPredictionRequest;
 const horizon=Number($("period").value)||24;
 if(predictedAqiGrid&&(predictedAqiGrid.metadata?.horizonHours!==horizon||predictedAqiGrid.metadata?.method!==forecastModel)){predictedAqiGrid=null;render();}
 const variable="european_aqi"; // Map colours always use the European AQI scale, never pollutant concentration thresholds.
 setMsg("refresh-note","Updating AQI predictions; last loaded grid remains visible…");
 try{
  const url=backend("/api/v1/predictions/aqi-grid?variable="+encodeURIComponent(variable)+"&horizon="+horizon+"&method="+forecastModel);
  const result=await getJSON(url,100000);
  if(request!==lastPredictionRequest||selected!=="air"||view!=="forecast")return;
  if(result.type!=="FeatureCollection"||!Array.isArray(result.features))throw Error("Invalid model prediction collection");
  predictedAqiGrid=result;render();
  setMsg("refresh-note",result.features.length+" locally predicted cells · "+
    (result.metadata?.unavailableCells||0)+" cells with insufficient training data; method "+forecastModel);
  if(airSamples.length){
   const chosen=selectedFeature?.kind==="air-forecast"
    ?airSamples.find(s=>Math.abs(s.lat-selectedFeature.lat)<.001&&Math.abs(s.lon-selectedFeature.lon)<.001)
    :defaultAirSample();
   await loadAQITrendForSample(chosen||defaultAirSample());
  }
 }catch(e){
  if(request!==lastPredictionRequest||selected!=="air"||view!=="forecast")return;
  if(!predictedAqiGrid)render();
  setMsg("refresh-note","Forecast refresh failed: "+e.message+". Existing grid data retained where previously loaded; no provider forecast substituted.");
 }
}
async function loadAQITrendForSample(sample){
 if(!sample)return;
 const request=++aqiTrendRequest,variable=currentPollutant(),horizon=Number($("period").value)||24,method=forecastModel;
 const active=()=>request===aqiTrendRequest&&selected==="air"&&view==="forecast"&&currentPollutant()===variable&&Number($("period").value)===horizon&&forecastModel===method;
 const hourly=sample.data?.hourly||{};
 const times=hourly.time||[],values=hourly[currentPollutant()]||[];
 const cutoff=Date.now(),history=[];
 for(let i=0;i<times.length;i++){
  const t=Number(times[i])*1000,v=Number(values[i]);
  if(Number.isFinite(t)&&Number.isFinite(v)&&values[i]!=null&&t<=cutoff)history.push({time:t,value:v});
 }
 const recent=history.slice(-72);
 if(view!=="forecast"){drawChart(recent,"Grid "+sample.lat.toFixed(3)+", "+sample.lon.toFixed(3)+" · historical trend","Historical CAMS model estimates at selected grid · "+recent.length+" hourly records");return}
 drawChart(recent,"Selected grid "+sample.lat.toFixed(3)+", "+sample.lon.toFixed(3)+" · training forecast…","Historical input comes from this cell only.");
 try{
  const response=await getJSON(backend("/api/v1/predictions/aqi?latitude="+sample.lat+"&longitude="+sample.lon+
   "&variable="+encodeURIComponent(currentPollutant())+"&horizon="+(Number($("period").value)||24)+
   "&method="+forecastModel),55000);
  if(!active()||(selectedFeature?.kind==="air-forecast"&&(Math.abs(selectedFeature.lat-sample.lat)>.001||Math.abs(selectedFeature.lon-sample.lon)>.001)))return;
  if(!response.available){drawChart(recent,"Historical observations available; forecast unavailable","Reason: "+safe(response.reason));return}
  const forecast=(response.points||[]).map(p=>({time:Date.parse(p.time),value:numeric(p.value)})).filter(p=>Number.isFinite(p.time)&&Number.isFinite(p.value));
  drawForecastChart(recent,forecast,response);
 }catch(e){if(active())drawChart(recent,"Model training unavailable","Historical model estimates shown. Error: "+e.message)}
}
function drawForecastChart(history,forecast,metadata){
 const all=[...history,...forecast];if(!all.length)return;
 const svg=$("trend-chart");svg.replaceChildren();
 const yMin=Math.min(...all.map(p=>p.value)),yMax=Math.max(...all.map(p=>p.value)),span=Math.max(1,yMax-yMin);
 const xMin=Math.min(...all.map(p=>p.time)),xMax=Math.max(...all.map(p=>p.time)),duration=Math.max(1,xMax-xMin);
 const pathOf=points=>points.map((p,i)=>(i?"L":"M")+(48+650*(p.time-xMin)/duration).toFixed(1)+","+(155-130*(p.value-yMin)/span).toFixed(1)).join(" ");
 for(let i=0;i<4;i++){const y=25+i*130/3;svg.appendChild(svgNode("line",{x1:48,x2:698,y1:y,y2:y,stroke:"#e5ece6"}));svg.appendChild(svgNode("text",{x:4,y:y+4,fill:"#50675d","font-size":11},(yMin+span*(1-i/3)).toFixed(1)))}
 const first=history.length?history:forecast;
 if(history.length>1)svg.appendChild(svgNode("path",{d:pathOf(history),fill:"none",stroke:"#26866d","stroke-width":2.4}));
 if(forecast.length){
  const combined=history.length?[history[history.length-1],...forecast]:forecast;
  svg.appendChild(svgNode("path",{d:pathOf(combined),fill:"none",stroke:"#d17832","stroke-width":2.4,"stroke-dasharray":"6 4"}));
 }
 const date=timeText(xMin/1000),until=timeText(xMax/1000);
 svg.appendChild(svgNode("text",{x:48,y:178,fill:"#6e847a","font-size":10},date));
 svg.appendChild(svgNode("text",{x:485,y:178,fill:"#6e847a","font-size":10},until));
 setMsg("chart-status",metadata.model+" · "+metadata.horizonHours+"-hour prediction · "+currentPollutant()+(currentPollutant()==="european_aqi"?" (index)":" (µg/m³)"));
 setMsg("chart-footnote","Green: historical CAMS model estimates. Orange dashed: locally trained predictions. "+
 (metadata.horizonValidation?.available ? metadata.horizonHours+"-hour MAE "+safe(metadata.horizonValidation.modelMAE)+", RMSE "+safe(metadata.horizonValidation.modelRMSE)+", persistence MAE "+safe(metadata.horizonValidation.persistenceMAE)+" · "+safe(metadata.horizonValidation.testOrigins)+" held-out origins. CAMS estimates, not sensor truth." : "One-hour holdout MAE "+safe(metadata.validation?.modelMAE)+", persistence "+safe(metadata.validation?.persistenceMAE)+". Requested horizon validation unavailable: "+safe(metadata.horizonValidation?.reason,"not returned by backend")));
}
async function refreshSourceStatus(){
 const panel=$("source-status-entries");if(!panel)return;
 try{
  const status=await getJSON(backend("/api/v1/sources/status"),18000);
  panel.replaceChildren();
  const layers=status.layers||{};
  const names={river:"River levels",flood:"Flood warnings",air:"Air quality",carbon:"Carbon emissions",waste:"Waste management"};
  for(const key of ["river","flood","air","carbon","waste"]){
   const item=layers[key]||{};
   const row=el("div",undefined,"source-status-row");
   const label=el("strong",names[key]+": ");
   const description=item.dataType==="official_published_annual"
    ?("published "+safe(item.reportingPeriod,"period unavailable"))
    :(item.retrievedAt
      ?("retrieved "+timeText(item.retrievedAt)+(item.stale?" · cached/stale":""))
      :"source unavailable");
   row.append(label,el("span",description));
   if(item.sourceUrl){
    const link=el("a","Source");
    link.href=item.sourceUrl;link.target="_blank";link.rel="noopener noreferrer";
    row.append(document.createTextNode(" · "),link);
   }
   panel.append(row);
  }
 }catch(err){
  panel.textContent="Source status unavailable ("+err.message+"). Layer data may still be available.";
 }
}
async function refresh(){if(refreshing)return;refreshing=true;const btn=$("refresh");btn.disabled=true;try{setMsg("refresh-note","Retrieving official modelled, spatial and published datasets…");
 await Promise.allSettled([loadRiver(),loadFloods(),loadAir(),loadAnnual('carbon'),loadAnnual('waste'),loadAnnualBoundary(),loadSevenAnnual()]);await loadFloodPolygons();await loadFloodSnapshotTrend();await refreshSourceStatus();if(selected==="air"&&view==="forecast")await loadAqiPredictionGrid();}finally{btn.disabled=false;refreshing=false}}
$("basemap-select").addEventListener("change",e=>setBase(e.target.value));
document.querySelectorAll(".layer-card").forEach(b=>b.addEventListener("click",()=>setLayer(b.dataset.layer)));
$("time-view").addEventListener("change",e=>setView(e.target.value));
$("history-from").addEventListener("change",onHistoryDateChange);
$("history-to").addEventListener("change",onHistoryDateChange);
$("history-reset").addEventListener("click",()=>{
 $("history-from").value="";$("history-to").value="";
 updateCalendar();onHistoryDateChange();
});
$("period").addEventListener("change",()=>{if(selected==="air"&&view==="forecast")loadAqiPredictionGrid();else if(view==="forecast"&&(selected==="carbon"||selected==="waste"))loadAnnualMLForecast();else if(selected==="river"&&selectedFeature?.kind==="river")showRiverStation(selectedFeature.station);else render()});
$("pollutant").addEventListener("change",()=>{if(selected==="air"&&view==="forecast"){render();{const chosen=locateSelectedAQISample()||defaultAirSample();if(chosen)loadAQITrendForSample(chosen)}}else render()});
$("opacity").addEventListener("input",render);
$("reset-map").addEventListener("click",()=>{map.setView(CENTER,10);map.invalidateSize(true)});
$("list-view").addEventListener("click",()=>{$("list-panel").hidden=!$("list-panel").hidden;$("list-view").setAttribute("aria-expanded",String(!$("list-panel").hidden));if(!$("list-panel").hidden)render()});
$("station-search").addEventListener("input",()=>{if(selected==="river")renderRiver();else if(selected==="air")renderAirList();else render();});
$("forecast-model").addEventListener("change",e=>{forecastModel=e.target.value;if(view==="forecast")setView(view)});
$("flood-toggle").addEventListener("change",e=>{if(e.target.checked)floodLayer.addTo(map);else map.removeLayer(floodLayer)});
$("refresh").addEventListener("click",refresh);
$("auto-refresh").addEventListener("change",e=>{clearInterval(window.ecoRefreshTimer);if(e.target.checked)window.ecoRefreshTimer=setInterval(refresh,300000)});
window.ecoRefreshTimer=setInterval(refresh,300000);
$("map-error").addEventListener("click",()=>{$("basemap-select").value="osm";setBase("osm")});
setLayer("air");AQILegend();
requestAnimationFrame(()=>map.invalidateSize(true));
setTimeout(()=>map.invalidateSize(true),300);
refresh();
})();