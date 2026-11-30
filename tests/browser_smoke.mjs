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
 const labels=await page.locator('.aqi-grid-label').count();
 if(labels!==0)throw Error('Numeric labels are permanently visible; expected click-to-inspect map');
 return {mapped:await page.locator('#mapped-count').innerText(),
  chart:await page.locator('#chart-status').innerText(),
  chartPaths:await page.locator('#trend-chart path').count(),
  permanentLabels:labels};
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
