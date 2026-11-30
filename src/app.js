/* EcoMap Engage - Railway API integration. This is a reconstruction, not recovered original site source. */
(() => {
  'use strict';
  const config = window.ECOMAP_CONFIG;
  const $ = (selector) => document.querySelector(selector);
  const map = L.map('map', { preferCanvas: true }).setView([52.4862, -1.8904], 10);
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', {
    attribution: 'Tiles © Esri and contributors', maxZoom: 18
  }).addTo(map);
  L.circleMarker([52.4862, -1.8904], {
    radius: 8, color: '#fff', weight: 2, fillColor: '#145b48', fillOpacity: 1
  }).addTo(map).bindPopup('Birmingham — study-area centre');
  const stationLayer = L.layerGroup().addTo(map);
  const boundaryLayer = L.geoJSON(null, {style: { color: '#2a8267', weight: 2, fillColor: '#76a994', fillOpacity: .07 }}).addTo(map);
  let stations = [];
  let markerMap = new Map();
  let rendered = [];
  let lastStationMeta = null;
  const count = (id, value) => { $(id).textContent = String(value); };
  const format = (value, fallback = 'Not supplied') => value === undefined || value === null || value === '' ? fallback : String(value);
  const prettyTime = (time) => {
    if (!time) return 'Not provided';
    const d = new Date(time);
    return Number.isNaN(d.getTime()) ? String(time) : d.toLocaleString('en-GB', {dateStyle:'medium', timeStyle:'short', timeZone:'Europe/London'}) + ' UK';
  };
  async function request(path) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), config.timeoutMs || 20000);
    try {
      const response = await fetch(config.apiBaseUrl.replace(/\/$/, '') + path, {
        signal: controller.signal, headers: {Accept:'application/json'}
      });
      if (!response.ok) throw new Error('API HTTP ' + response.status);
      return await response.json();
    } finally {clearTimeout(timeout);}
  }
  function unpack(response, key) {
    if (!response || !response.data || typeof response.data !== 'object') throw new Error(key + ' response missing data envelope');
    return response.data;
  }
  function normalizeStation(raw) {
    const p = raw.properties || raw;
    const c = raw.geometry?.coordinates;
    const lat = Number(p.lat ?? p.latitude ?? (c ? c[1] : NaN));
    const lon = Number(p.long ?? p.longitude ?? p.lon ?? (c ? c[0] : NaN));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const latest = p.latestReading || p.latest || {};
    return {
      id: String(p.stationReference ?? p['@id'] ?? p.id ?? p.label ?? (lat + ',' + lon)),
      lat, lon,
      name: format(p.label ?? p.stationName ?? p.name, 'Unnamed station'),
      river: format(p.riverName ?? p.river, 'River not supplied'),
      value: latest.value ?? null,
      unit: format(latest.unit ?? p.unitName, ''),
      observed: latest.dateTime ?? latest.observed_at ?? p.observed_at ?? null,
      measure: format(latest.measure ?? p.parameterName, 'Not supplied')
    };
  }
  function safeRow(parent, tag, value, className) {
    const node = document.createElement(tag);node.textContent = value;
    if (className) node.className = className;
    parent.appendChild(node);return node;
  }
  function setStatus(message, error = false) {
    $('#status').textContent = message;
    $('#status').classList.toggle('error', error);
  }
  function popupFor(station) {
    const node = document.createElement('div');
    safeRow(node, 'strong', station.name);
    for (const line of [
      'River: ' + station.river,
      'Latest available level: ' + (station.value === null ? 'Unavailable' : station.value + ' ' + station.unit),
      'Observed: ' + prettyTime(station.observed),
      'Measurement: ' + station.measure,
      'Source: Environment Agency',
      'This reading alone does not indicate flood risk.'
    ]) safeRow(node, 'p', line);
    return node;
  }
  function filteredStations() {
    const q = $('#search').value.trim().toLowerCase();
    const river = $('#river-filter').value;
    return stations.filter(s => (!river || river === s.river) && (!q || (s.name + ' ' + s.river).toLowerCase().includes(q)));
  }
  function renderStations() {
    stationLayer.clearLayers();markerMap = new Map();
    const list = $('#stations');list.replaceChildren();
    rendered = filteredStations();
    const show = $('#river-toggle').checked;
    for (const s of rendered) {
      const marker = L.circleMarker([s.lat, s.lon], {radius: 6, color: '#fff', weight: 1.5, fillColor: '#2478a5', fillOpacity: .9}).bindPopup(popupFor(s));
      if (show) marker.addTo(stationLayer);
      markerMap.set(s.id, marker);
      const li = document.createElement('li'), button = document.createElement('button');
      button.type = 'button';button.textContent = s.name + ' · ' + s.river;
      button.addEventListener('click', () => {
        if (!$('#river-toggle').checked) {$('#river-toggle').checked = true;renderStations();}
        map.setView([s.lat, s.lon], 13);markerMap.get(s.id)?.openPopup();
      });
      li.appendChild(button);list.appendChild(li);
    }
    count('#visible-count', rendered.length);
    count('#reading-count', rendered.filter(s => s.value !== null).length);
    count('#river-count', new Set(rendered.map(s => s.river)).size);
  }
  function rebuildRiverFilter() {
    const previous = $('#river-filter').value;
    const select = $('#river-filter');
    select.replaceChildren();
    const all = document.createElement('option');all.value='';all.textContent='All rivers';select.appendChild(all);
    [...new Set(stations.map(s => s.river))].sort().forEach(name => {
      const opt=document.createElement('option');opt.value=name;opt.textContent=name;select.appendChild(opt);
    });
    if ([...select.options].some(x => x.value === previous)) select.value=previous;
  }
  async function loadStations() {
    const response = await request(config.stationsPath);
    const rows = unpack(response, 'River');
    if (!Array.isArray(rows.items)) throw new Error('River data.items is not an array');
    stations = rows.items.map(normalizeStation).filter(Boolean);
    lastStationMeta = response;
    rebuildRiverFilter();renderStations();
    return stations.length + ' mapped river stations · ' + (response.stale ? 'cached/stale' : 'latest fetched snapshot') + ' · retrieved ' + prettyTime(response.fetchedAt);
  }
  function floodItem(item) {
    return [format(item.severityLevel ?? item.severity, 'Unknown severity'), format(item.description ?? item.message ?? item.eaAreaName ?? item.floodArea?.label, 'Flood warning'), format(item.timeRaised ?? item.timeMessageChanged, '')].join(' · ');
  }
  async function loadFloods() {
    const panel = $('#flood-panel');panel.hidden = !$('#flood-toggle').checked;
    if (panel.hidden) return;
    const status = $('#flood-status'), list = $('#flood-list');
    status.textContent = 'Loading official warnings…';
    try {
      const response = await request(config.floodsPath);
      const items = unpack(response, 'Flood').items;
      if (!Array.isArray(items)) throw new Error('Flood data.items is not an array');
      list.replaceChildren();
      for (const item of items.slice(0, 12)) safeRow(list, 'li', floodItem(item));
      status.textContent = items.length + ' active warnings across England (not Birmingham-filtered) · ' + (response.stale ? 'stale cache' : 'latest snapshot') + ' · ' + prettyTime(response.fetchedAt);
    } catch (e) {status.textContent = 'Flood warning data unavailable: ' + e.message;list.replaceChildren();}
  }
  async function loadAir() {
    const panel = $('#air-panel');panel.hidden = !$('#air-toggle').checked;
    if (panel.hidden) return;
    const status=$('#air-status'), dl=$('#air-values');
    status.textContent='Loading modelled air quality…';
    try {
      const response = await request(config.airQualityPath);
      const data = unpack(response, 'Air quality');
      const current = data.current;
      if (!current || typeof current !== 'object') throw new Error('Air quality current object missing');
      const units = data.current_units || {};
      dl.replaceChildren();
      for (const [field,label] of [['european_aqi','European AQI'],['pm2_5','PM2.5'],['pm10','PM10'],['nitrogen_dioxide','Nitrogen dioxide'],['ozone','Ozone']]) {
        const wrap=document.createElement('div');
        safeRow(wrap,'dt',label);
        safeRow(wrap,'dd',current[field] == null ? 'Unavailable' : String(current[field])+' '+format(units[field], ''));
        dl.append(wrap);
      }
      status.textContent='Modelled estimate · '+(response.stale ? 'stale snapshot' : 'latest snapshot')+' · '+prettyTime(current.time || response.fetchedAt);
    }catch(e){status.textContent='Air quality unavailable: '+e.message;dl.replaceChildren();}
  }
  async function loadBoundary() {
    if (!$('#boundary-toggle').checked) {boundaryLayer.clearLayers();return;}
    try {
      const response=await request(config.boundariesPath);
      const geojson=unpack(response,'Boundaries');
      boundaryLayer.clearLayers();
      boundaryLayer.addData(geojson);
    }catch(e){boundaryLayer.clearLayers();setStatus('Boundary data unavailable: '+e.message,true);}
  }
  async function refresh() {
    $('#refresh').disabled = true;setStatus('Refreshing environmental data…');
    const results = await Promise.allSettled([loadStations(),loadFloods(),loadAir(),loadBoundary()]);
    const messages=[];
    if (results[0].status === 'fulfilled') messages.push(results[0].value);
    else messages.push('River data unavailable: '+results[0].reason.message);
    if (results[0].status === 'rejected') setStatus(messages.join(' · '),true);
    else setStatus(messages.join(' · '));
    $('#refresh').disabled=false;
  }
  $('#search').addEventListener('input',renderStations);
  $('#river-filter').addEventListener('change',renderStations);
  $('#river-toggle').addEventListener('change',renderStations);
  $('#flood-toggle').addEventListener('change',loadFloods);
  $('#air-toggle').addEventListener('change',loadAir);
  $('#boundary-toggle').addEventListener('change',loadBoundary);
  $('#refresh').addEventListener('click',refresh);
  $('#reset').addEventListener('click',() => {$('#search').value='';$('#river-filter').value='';map.setView([52.4862,-1.8904],10);renderStations();});
  $('#list-toggle').addEventListener('click',() => {
    const view=$('#station-list');view.hidden=!view.hidden;
    $('#list-toggle').setAttribute('aria-pressed',String(!view.hidden));
    $('#list-toggle').textContent=view.hidden?'List view':'Hide list';
  });
  refresh();
})();
