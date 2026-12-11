import { chromium } from 'playwright';
import fs from 'node:fs';

const url='https://ecomap-engage-frontend-production.up.railway.app/';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const page=await browser.newPage({viewport:{width:1480,height:940}});
const report={url,visitedAt:new Date().toISOString(),results:{},errors:[]};
page.on('pageerror',e=>report.errors.push('JavaScript: '+e.message));
const check=async(label,fn)=>{try{report.results[label]=await fn();console.log(label,JSON.stringify(report.results[label]));}catch(e){report.errors.push(label+': '+e.message);console.error(label,e.message)}};
await check('load',async()=>{
 await page.goto(url,{waitUntil:'domcontentloaded',timeout:45000});
 await page.locator('#map.leaflet-container').waitFor({timeout:20000});
 return {title:await page.title(),mapPresent:true};
});
await check('aqi_current_grid',async()=>{
 await page.waitForFunction(()=>document.querySelector('#mapped-count')?.textContent?.trim()==='63',undefined,{timeout:85000});
 await page.waitForFunction(()=>Number(document.querySelector('#data-count')?.textContent)>0,undefined,{timeout:30000});
 if(await page.locator('.aqi-grid-label').count())throw Error("AQI has permanent labels instead of selection tooltips");
 const polygons=await page.locator('.leaflet-pane.leaflet-air-pane path').count();
 return {mode:await page.locator('#time-view').inputValue(),mapped:await page.locator('#mapped-count').innerText(),
     validCells:await page.locator('#data-count').innerText(),polygons};
});
await check('aqi_cell_click_popup',async()=>{
 await page.locator('#time-view').selectOption('current');
 await page.waitForFunction(()=>document.querySelector('#data-count')?.textContent?.trim()==='63',undefined,{timeout:60000});
 await page.waitForFunction(()=>document.querySelectorAll('.leaflet-air-pane path').length>40,undefined,{timeout:20000});
 await page.locator('#map').scrollIntoViewIfNeeded();
 const candidate=await page.evaluate(()=>{
  const map=document.querySelector('#map').getBoundingClientRect();
  const cells=[...document.querySelectorAll('.leaflet-air-pane path')];
  for(const cell of cells){
   const b=cell.getBoundingClientRect();
   const x=b.left+b.width/2,y=b.top+b.height/2;
   if(b.width>5&&b.height>5&&x>map.left+80&&x<map.right-65&&y>map.top+45&&y<map.bottom-120&&y<window.innerHeight-30&&y>30&&x<window.innerWidth-30)
    return {x,y,box:{width:b.width,height:b.height},count:cells.length};
  }
  return null;
 });
 if(!candidate)throw Error('No visible clickable AQI cell polygon in map viewport');
 const pre=await page.evaluate(({x,y})=>{
   const e=document.elementFromPoint(x,y),map=document.querySelector('#map'),b=map?.getBoundingClientRect();
   return {target:e?.tagName,className:String(e?.getAttribute('class')||''),
     parent:e?.parentElement?.tagName,screen:{x,y},mapBounds:b?{left:b.left,top:b.top,right:b.right,bottom:b.bottom}:null,
     popupCount:document.querySelectorAll('.leaflet-popup').length};
 },candidate);
 console.log('AQI CLICK TARGET BEFORE',JSON.stringify({candidate,pre}));
 await page.mouse.click(candidate.x,candidate.y);
 console.log('AQI CLICK RESULT',JSON.stringify(await page.evaluate(()=>({
   popupCount:document.querySelectorAll('.leaflet-popup').length,
   details:document.querySelector('#feature-details')?.innerText?.slice(0,600),
   mapClass:document.querySelector('#map')?.getAttribute('class')}))));
 await page.locator('.leaflet-popup-content').waitFor({timeout:10000});
 const popup=await page.locator('.leaflet-popup-content').innerText();
 const details=await page.locator('#feature-details').innerText();
 if(!popup.includes('European AQI')||!details.includes('PM₂.₅')||!details.includes('PM₁₀'))throw Error('Cell did not open its own pollutants and details: '+JSON.stringify({popup,details:details.slice(0,260)}));
 if(!details.includes('AQI grid'))throw Error('Selected cell coordinates missing from feature explorer');
 return {cellCount:candidate.count,popup,details:details.slice(0,300)};
});
await check('aqi_forecast_grid',async()=>{
 await page.locator('#time-view').selectOption('forecast');
 await page.waitForFunction(()=>Number(document.querySelector('#data-count')?.textContent)>=50,undefined,{timeout:100000});
 return {mapped:await page.locator('#mapped-count').innerText(),validCells:await page.locator('#data-count').innerText(),
   noPermanentLabels:(await page.locator('.aqi-grid-label').count())===0};
});
for(const [key,count] of [['river',null],['carbon',7],['waste',7]]){
 await check('layer_'+key,async()=>{
  await page.locator('#layer-'+key).click();
  await page.waitForFunction(expected=>{const shown=Number(document.querySelector('#mapped-count')?.textContent?.trim());return expected===null?shown>=100:shown===expected},count,{timeout:45000});
  return {mapped:await page.locator('#mapped-count').innerText(),hasLegend:await page.locator('#map-legend').isVisible()};
 });
}
await check('district_area_interaction',async()=>{
 const summary={};
 for(const kind of ['carbon','waste']){
  await page.locator('#layer-'+kind).click();
  await page.locator('#time-view').selectOption('current');
  await page.waitForFunction(()=>document.querySelector('#mapped-count')?.textContent?.trim()==='7',undefined,{timeout:30000});
  const labels=await page.locator('.district-map-label').count();
  if(labels!==0)throw Error('District values should not be permanently printed over map');
  if(!(await page.locator('#list-panel').isVisible()))await page.locator('#list-view').click();
  await page.waitForFunction(()=>document.querySelectorAll('#list-items .feature-list button').length===7,undefined,{timeout:15000});
  const buttons=await page.locator('#list-items .feature-list button').allTextContents();
  await page.locator('#list-items .feature-list button').first().click();
  const selection=await page.locator('#feature-details').innerText();
  if(!selection.includes('Published value'))throw Error('Selecting district failed to reveal value and period');
  const title=await page.locator('#feature-details > strong').innerText();
  summary[kind]={districtCount:buttons.length,selected:title,details:selection.slice(0,220)};
 }
 return summary;
});
await check('flood_warning_panel',async()=>{
 await page.waitForFunction(()=>{const t=document.querySelector('#flood-status')?.textContent||'';return t.trim()&&!/loading/i.test(t)},undefined,{timeout:50000});
 const text=await page.locator('#flood-status').innerText();
 if(/unavailable/i.test(text))throw Error('Flood warning service unavailable: '+text);
 return {status:text,records:await page.locator('#warnings .warning-card').count()};
});
await check('historical_calendar',async()=>{
 await page.locator('#layer-air').click();
 await page.locator('#time-view').selectOption('historical');
 const from=page.locator('#history-from'),to=page.locator('#history-to');
 if(!(await page.locator('#historical-date-controls').isVisible()))throw Error('Historical calendar did not appear');
 const earliest=await from.getAttribute('min'),latest=await to.getAttribute('max');
 if(!earliest||!latest)throw Error('Missing real historical availability bounds');
 await from.fill(latest);await to.fill(latest);
 await page.waitForFunction(()=>document.querySelector('#history-from')?.value===document.querySelector('#history-to')?.value,undefined,{timeout:10000});
 await page.waitForFunction(date=>document.querySelector('#chart-status')?.textContent?.includes(date),latest,{timeout:15000});
 const changedChartTitle=await page.locator('#chart-status').innerText();
 if(!changedChartTitle.includes(latest))throw Error('Chart does not reflect selected calendar day');
 if((await page.locator('#period').isVisible()))throw Error('Preset periods should be hidden when calendar dates are visible');
 await page.locator('#history-reset').click();
 if(await to.inputValue()!==latest)throw Error('Date reset did not restore latest day');
 const resetFrom=await from.inputValue();
 if(!resetFrom||resetFrom<earliest||resetFrom>latest)throw Error('Date reset start is outside archive range');
 // Verify actual CAMS Europe archived readings from before the rolling seven-day feed.
 await from.fill('2026-11-10');
 await to.fill('2026-11-12');
 await page.waitForFunction(()=>/Loaded [1-9][0-9]* \/ 63 grids/.test(document.querySelector('#history-date-help')?.textContent||''),undefined,{timeout:100000}).catch(async e=>{
  console.log("ARCHIVE DIAGNOSTIC",JSON.stringify({
    status:await page.locator('#history-date-help').innerText(),
    refresh:await page.locator('#refresh-note').innerText(),
    from:await from.inputValue(),to:await to.inputValue(),
    backendProbe:await page.evaluate(async()=>{
      try{const r=await fetch("https://ecomap-engage-backend-production.up.railway.app/api/v1/spatial/aqi-grid/history?start_date=2026-11-10&end_date=2026-11-12");return {status:r.status,body:(await r.text()).slice(0,500)}}
      catch(err){return String(err)}
    })
  }));throw e;
 });
 await page.waitForFunction(()=>Number(document.querySelector('#data-count')?.textContent)>0,undefined,{timeout:15000});
 const archivedChart=await page.locator('#chart-status').innerText();
 if(!archivedChart.includes('2026-11-10 to 2026-11-12'))throw Error('Archived chart did not reflect November 10–12 range: '+archivedChart);
 const archiveValid=await page.locator('#data-count').innerText();
 // Regression: a full November month must draw the entire date span, not only the final 168 hours.
 await from.fill('2026-11-01');
 await to.fill('2026-11-30');
 await page.waitForFunction(()=>document.querySelector('#history-date-help')?.textContent?.includes('Loaded 63 / 63 grids with archived AQI values for 2026-11-01 to 2026-11-30'),undefined,{timeout:110000});
 await page.waitForFunction(()=>document.querySelector('#chart-footnote')?.textContent?.includes('hours plotted'),undefined,{timeout:20000}).catch(async error=>{
  console.log("MONTH CHART DIAGNOSTIC",JSON.stringify({
   html:await page.locator('#chart-footnote').innerText(),
   status:await page.locator('#chart-status').innerText(),
   chart:await page.locator('#trend-chart').textContent(),
   source:await page.locator('#history-date-help').innerText(),
   version:await page.evaluate(async()=>{const t=await (await fetch('/src/app.js',{cache:'no-store'})).text();return {hasCompleteMonthPlot:t.includes('const plotted=view==="historical"?points:points.slice(-168)'),hasAxisLabel:t.includes('axisLabel(t)')}})
  }));throw error;
 });
 const month=await page.locator('#chart-footnote').innerText();
 const chartSVG=await page.locator('#trend-chart').textContent();
 if(!/\b7[0-2][0-9]\b/.test(month))throw Error('Full month has been truncated: '+month);
 if(!chartSVG.includes('01 Nov 2026')||!chartSVG.includes('30 Nov 2026'))throw Error('Chart x axis does not span full November: '+chartSVG);
 await page.locator('#layer-carbon').click();
 if(await page.locator('#historical-date-controls').isVisible())throw Error('Annual data should use reporting-year selector, not calendar');
 return {calendarVisible:true,availableFrom:earliest,availableTo:latest,resetWorks:true,archiveDates:"2026-11-10 to 2026-11-12",archiveGridCount:archiveValid};
});
await check('aqi_observed_trend',async()=>{
 await page.locator('#layer-air').click();
 await page.locator('#time-view').selectOption('historical');
 await page.waitForFunction(()=>document.querySelector('#trend-chart path')?.getAttribute('d')?.length>20,undefined,{timeout:30000});
 return {chart:await page.locator('#chart-status').innerText(),paths:await page.locator('#trend-chart path').count()};
});

await check('annual_prediction_charts',async()=>{
 const summary={};
 for(const kind of ['carbon','waste']){
  await page.locator('#layer-'+kind).click();
  await page.locator('#time-view').selectOption('forecast');
  await page.locator('#forecast-model').selectOption('ridge');
  await page.locator('#period').selectOption('1');
  await page.waitForFunction(k=>document.querySelector('#data-count')?.textContent?.trim()===(k==='carbon'?'7':'0'),kind,{timeout:60000});
  if(!(await page.locator('#list-panel').isVisible()))await page.locator('#list-view').click();
  await page.waitForFunction(()=>document.querySelectorAll('#list-items .feature-list button').length===7,undefined,{timeout:20000});
  await page.locator('#list-items .feature-list button').first().click();
  if(kind==='carbon'){
   await page.waitForFunction(()=>document.querySelector('#trend-chart path[stroke-dasharray]'),undefined,{timeout:30000});
  }else{
   if(await page.locator('#trend-chart path[stroke-dasharray]').count())throw Error('Unvalidated waste forecast was plotted');
  }
  summary[kind]={details:await page.locator('#feature-details').innerText(),chart:await page.locator('#chart-status').innerText(),footnote:await page.locator('#chart-footnote').innerText()};
 }
 return summary;
});
await check('flood_snapshot_chart',async()=>{
 await page.waitForFunction(()=>{const t=document.querySelector('#flood-history-status')?.textContent||'';return /saved nationwide warning snapshots|stored flood-warning snapshot/.test(t)},undefined,{timeout:60000});
 const status=await page.locator('#flood-history-status').innerText();
 if(/saved nationwide/.test(status)&&!(await page.locator('#flood-history-chart path').count()))throw Error('Snapshot trend path missing');
 return {status,paths:await page.locator('#flood-history-chart path').count()};
});
await page.screenshot({path:'ecomap-live-browser.png',fullPage:true});
fs.writeFileSync('browser_audit.json',JSON.stringify(report,null,2));
await browser.close();
console.log('BROWSER AUDIT',JSON.stringify({errors:report.errors,passed:Object.keys(report.results).length},null,2));
if(report.errors.length)process.exit(1);
