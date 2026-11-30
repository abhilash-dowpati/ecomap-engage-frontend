// Railway FastAPI deployment. No secrets belong in browser-side configuration.
window.ECOMAP_CONFIG = Object.freeze({
  apiBaseUrl: 'https://ecomap-engage-backend-production.up.railway.app',
  stationsPath: '/api/v1/river/stations',
  floodsPath: '/api/v1/floods',
  airQualityPath: '/api/v1/air-quality/current',
  boundariesPath: '/api/v1/boundaries',
  layersPath: '/api/v1/layers',
  timeoutMs: 20000
});
