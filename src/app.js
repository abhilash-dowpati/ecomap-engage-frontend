/* EcoMap Engage: recoverable-feature starter, NOT the original website's missing app.js. */
(() => {
  'use strict';
  const config = window.ECOMAP_CONFIG;
  const map = L.map('map').setView([52.4862, -1.8904], 11);
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', {
    attribution: 'Tiles © Esri and contributors', maxZoom: 18
  }).addTo(map);
  L.circleMarker([52.4862, -1.8904], {radius:9,color:'#fff',weight:2,fillColor:'#226c50',fillOpacity:1})
    .addTo(map).bindPopup('Birmingham — proposed study-area centre');
  const layer = L.layerGroup().addTo(map);
  let stations = [];
  const status = document.querySelector('#status');
  const list = document.querySelector('#stations');
  function text(value) { return String(value ?? 'Not supplied'); }
  function normalize(payload) {
    const values = Array.isArray(payload) ? payload : Array.isArray(payload?.stations) ? payload.stations : Array.isArray(payload?.data) ? payload.data : Array.isArray(payload?.items) ? payload.items : Array.isArray(payload?.features) ? payload.features : null;
    if (!values) throw new Error('Backend response schema is not yet mapped. Expected an array of stations, items, data or GeoJSON features.');
    return values.map(raw => {
      const p = raw.properties || raw;
      const coordinates = raw.geometry?.coordinates;
      const lat = Number(raw.lat ?? raw.latitude ?? p.lat ?? p.latitude ?? (Array.isArray(coordinates) ? coordinates[1] : NaN));
      const lon = Number(raw.long ?? raw.lon ?? raw.longitude ?? p.long ?? p.lon ?? p.longitude ?? (Array.isArray(coordinates) ? coordinates[0] : NaN));
      return { lat, lon, name: text(p.label ?? p.name ?? p.stationName ?? p.station ?? p.id), river: text(p.riverName ?? p.river ?? p.river_name), value: p.latestReading?.value ?? p.latest?.value ?? p.value ?? null, unit: p.latestReading?.unit ?? p.unit ?? '', observed: p.latestReading?.dateTime ?? p.latest?.dateTime ?? p.observed_at ?? p.dateTime ?? null };
    }).filter(s => Number.isFinite(s.lat) && Number.isFinite(s.lon));
  }
  function render() {
    layer.clearLayers();list.replaceChildren();
    const filter = document.querySelector('#search').value.trim().toLowerCase();
    const visible = stations.filter(s => (s.name+' '+s.river).toLowerCase().includes(filter));
    for (const s of visible) {
      const marker = L.circleMarker([s.lat,s.lon],{radius:6,color:'#fff',weight:1,fillColor:'#2478a5',fillOpacity:.9});
      const popup = document.createElement('div');
      const strong=document.createElement('strong'); strong.textContent=s.name; popup.append(strong);
      for(const line of ['River: '+s.river, 'Latest value: '+(s.value == null ? 'Unavailable': s.value+' '+s.unit), 'Observed: '+text(s.observed)]) {const p=document.createElement('p');p.textContent=line;popup.append(p);}
      marker.bindPopup(popup); if(document.querySelector('#river-toggle').checked) marker.addTo(layer);
      const li=document.createElement('li'), btn=document.createElement('button');btn.textContent=s.name+' — '+s.river;btn.addEventListener('click',()=>{map.setView([s.lat,s.lon],13);marker.openPopup();});li.append(btn);list.append(li);
    }
    document.querySelector('#metadata').textContent=visible.length+' station(s) shown';
  }
  async function refresh() {
    status.textContent='Loading from backend…';
    try {
      const base=config.apiBaseUrl.replace(/\/$/,'');
      const response=await fetch(base+config.stationsPath,{headers:{Accept:'application/json'}});
      if(!response.ok) throw new Error('HTTP '+response.status);
      stations=normalize(await response.json());render();
      status.textContent=stations.length+' stations loaded from the configured backend. Data freshness depends on the source response.';
    }catch(error){status.textContent='Station data unavailable: '+error.message+'. Check API URL, endpoint response and CORS.';}
  }
  document.querySelector('#refresh').addEventListener('click',refresh);
  document.querySelector('#search').addEventListener('input',render);
  document.querySelector('#river-toggle').addEventListener('change',render);
  refresh();
})();
