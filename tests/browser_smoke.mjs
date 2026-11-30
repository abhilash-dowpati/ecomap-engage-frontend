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
await check('aqi_model_forecast',async()=>{
 await page.waitForFunction(()=>document.querySelector('#mapped-count')?.textContent?.trim()==='63',undefined,{timeout:90000});
 await page.waitForFunction(()=>document.querySelector('#chart-status')?.textContent?.includes('prediction'),undefined,{timeout:70000});
 await page.waitForFunction(()=>document.querySelectorAll('.aqi-grid-number').length>=60,undefined,{timeout:20000}).catch(async e=>{
  console.log('AQI DIAGNOSTIC',JSON.stringify({
   count:await page.locator('.aqi-grid-number').count(),
   status:await page.locator('#chart-status').innerText(),
   note:await page.locator('#refresh-note').innerText(),
   mode:await page.locator('#time-view').inputValue()
  }));throw e;
 });
 return {mapped:await page.locator('#mapped-count').innerText(),
  chart:await page.locator('#chart-status').innerText(),
  chartPaths:await page.locator('#trend-chart path').count(),
  visibleGridNumbers:await page.locator('.aqi-grid-number').count(),
  visibleGridGrades:await page.locator('.aqi-grid-grade').count()};
});
for(const [key,count] of [['river',86],['carbon',7],['waste',7]]){
 await check('layer_'+key,async()=>{
  await page.locator('#layer-'+key).click();
  await page.waitForFunction(expected=>document.querySelector('#mapped-count')?.textContent?.trim()===String(expected),count,{timeout:35000});
  return {mapped:await page.locator('#mapped-count').innerText(),hasLegend:await page.locator('#map-legend').isVisible()};
 });
}
await check('district_area_interaction',async()=>{
 for(const name of ['carbon','waste']){
  await page.locator('#layer-'+name).click();
  await page.waitForFunction(()=>document.querySelectorAll('.district-reading').length===7,undefined,{timeout:30000}).catch(async e=>{
   console.log('DISTRICT DIAGNOSTIC',JSON.stringify({
    kind:name,
    mapped:await page.locator('#mapped-count').innerText(),
    detail:(await page.locator('#feature-details').innerText()).slice(0,1200),
    count:await page.locator('.district-reading').count(),
    mapLabels:await page.locator('.district-map-label').count(),
    year:await page.locator('#period').inputValue()
   }));throw e;
  });
  const readings=await page.locator('.district-reading').allTextContents();
  if(readings.some(x=>/N\/A/.test(x)))throw Error(name+' has one or more unavailable published district values');
  await page.locator('.district-reading').first().click();
  const title=await page.locator('#feature-details > strong').innerText();
  const detail=await page.locator('#feature-details').innerText();
  if(!detail.includes('Published value'))throw Error('No selected district value');
  report.results['district_'+name]={total:readings.length,selected:title,readings};
 }
 return {districts:7,clicks:'carbon and waste map controls verified'};
});
await check('flood_warning_panel',async()=>{
 const text=await page.locator('#flood-status').innerText();
 if(/loading/i.test(text))throw Error('Feed still loading');
 return {status:text,records:await page.locator('#warnings .warning-card').count()};
});
await check('aqi_observed_trend',async()=>{
 await page.locator('#layer-air').click();
 await page.locator('#time-view').selectOption('historical');
 await page.waitForFunction(()=>document.querySelector('#trend-chart path')?.getAttribute('d')?.length>20,undefined,{timeout:30000});
 return {chart:await page.locator('#chart-status').innerText(),paths:await page.locator('#trend-chart path').count()};
});
await page.screenshot({path:'ecomap-live-browser.png',fullPage:true});
fs.writeFileSync('browser_audit.json',JSON.stringify(report,null,2));
await browser.close();
console.log('BROWSER AUDIT',JSON.stringify({errors:report.errors,passed:Object.keys(report.results).length},null,2));
if(report.errors.length)process.exit(1);
