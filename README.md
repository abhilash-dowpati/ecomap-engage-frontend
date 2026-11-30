# EcoMap Engage — Birmingham Environmental Observatory

Frontend: https://ecomap-engage-frontend-production.up.railway.app/

Backend API: https://ecomap-engage-backend-production.up.railway.app/docs

## Overview

Interactive three-column environmental monitoring prototype with Leaflet, historical data charts, source-labelled time views, and an official warnings sidebar. The interface is reconstructed from the prior project design and is not claimed to be a byte-for-byte copy.

## Implemented spatial layers

| Layer | Spatial unit | Source | Period |
|---|---|---|---|
| River monitoring | Environment Agency station points | Environment Agency | Latest readings, observed historical series (up to 14 recent days from API), experimental one-step forecast where validated |
| Flood warnings | Official flood warning polygons | Environment Agency | Current alerts plus stored collection-time snapshot trends (not a complete archive) |
| Air quality | Display sample rectangles centred on model query locations | Open-Meteo / CAMS Europe | Current, available historical model series and 72-hour model forecast |
| Carbon emissions | Seven metropolitan local authority districts | DESNZ | Published annual emissions per capita; currently 2024 for all seven |
| Waste management | Identical seven district boundaries | Defra | Household recycling rates for 2024/25 and verified 2023/24 district records where available |

The same district geometries and codes are reused for carbon and waste, with separate colour legends. Missing years and district values must remain unavailable. Display grid rectangles are illustrative sample positions, not original atmospheric grid cells. Annual statistics are **not live sensor readings**. Air quality values are model estimates.

## Files

- `index.html` — page layout, map, timeline controls, layer selectors, warning sidebar, chart container
- `src/app.js` — Leaflet interactions, official data requests, choropleths, legends, time filters, chart rendering
- `src/config.js` — backend API URL and settings
- `src/styles.css` — responsive three-column layout
- `Dockerfile` — Nginx static hosting
- `.gitignore` — ignore local environment files

Backend JSON datasets, Python API, dependencies and deployment configuration are in `abhilash-dowpati/ecomap-engage-backend`.

## Reproduce

Serve the frontend from a local HTTP server:

```sh
python -m http.server 5173
```

Open `http://localhost:5173`. Configure the backend URL in `src/config.js`. No build step is required. Cross-origin requests require CORS support from FastAPI. Production deploys automatically on Railway when its GitHub source is updated.

## Data interpretation and limitations

- A selected calendar date never implies an annual DESNZ or Defra observation was collected on that date. Reporting periods are calendar years for emissions and financial years for recycling.
- The district comparison currently has one carbon year. A genuine multi-year carbon trend for each district requires more verified annual records from the full DESNZ historical dataset.
- Historical Defra coverage is incomplete; one district may lack the earlier period.
- Water-level forecasts use an experimental held-out evaluated model, where the server has sufficient continuous readings; they are not flood alerts.
- Source failures, unavailable official geometry and missing observations should be reported rather than replaced with invented figures.
- Map/source functionality and visual equivalence to the older version require a browser acceptance test.

## Dissertation reproducibility

Document the source URLs, retrieval date, spatial identifiers, measurement units, date conventions, data coverage, missing-data handling, preprocessing and model evaluation in the dissertation. Check all university rules for authorship, external assistance and acknowledgements.
