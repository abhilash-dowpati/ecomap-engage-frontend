# EcoMap Engage — Frontend

EcoMap Engage is an interactive Web GIS application for exploring environmental conditions across Birmingham and the West Midlands. The dashboard brings together air quality, river levels, flood warnings, carbon emissions and waste management through a common map interface.

[Live application](https://ecomap-engage-frontend-production.up.railway.app/) · [Backend repository](https://github.com/abhilash-dowpati/ecomap-engage-backend) · [API documentation](https://ecomap-engage-backend-production.up.railway.app/docs)

## Environmental layers

| Layer | Data source | Map representation | Available time views |
|---|---|---|---|
| Air quality | CAMS Europe via Open-Meteo | 63 spatial sampling tiles | Current estimates, historical records and experimental 24-, 48- and 72-hour predictions |
| River levels | Environment Agency | Monitoring station points | Latest readings, historical date ranges and next-interval predictions |
| Flood warnings | Environment Agency | Official warning area polygons | Current warnings and collected snapshot trends |
| Carbon emissions | DESNZ via ONS | Seven metropolitan district boundaries | Annual records, 2005–2024; experimental annual predictions where supported |
| Waste management | Defra | Seven metropolitan district boundaries | Published recycling rates for 2023/24 and 2024/25, subject to data availability |

The air-quality tiles represent sampling locations rather than the original atmospheric model grid. Carbon and waste statistics describe local-authority areas, not individual locations or real-time measurements.

## Dashboard functionality

- Interactive Leaflet map with layer selection, legends, opacity controls and feature popups.
- Historical date selection and location-specific trend charts.
- Searchable feature lists and source information for environmental records.
- Experimental forecasts using Ridge Regression and Random Forest, where sufficient historical data are available.
- Separate visual treatment of historical values and predicted values.
- Official flood warning information and a toggle for warning area polygons.

## Implementation

| File or directory | Description |
|---|---|
| `index.html` | Dashboard layout and interface controls |
| `src/app.js` | Map interactions, API requests, data presentation and chart rendering |
| `src/config.js` | Backend connection settings |
| `src/styles.css` | Dashboard styling and responsive layout |
| `tests/` | Structural, behavioural and browser tests |
| `.github/workflows/` | Automated testing workflows |
| `Dockerfile` | Nginx container configuration |

## Local setup

Python 3 is sufficient to serve the static frontend locally. The configured backend must be accessible.

```sh
git clone https://github.com/abhilash-dowpati/ecomap-engage-frontend.git
cd ecomap-engage-frontend
python -m http.server 5173
```

Open http://localhost:5173 in a browser. The backend URL can be changed in `src/config.js`. No frontend compilation step is required. Cross-origin requests depend on the backend CORS configuration.

## Testing

The test suite checks the dashboard structure, feature selection, historical data display, forecast presentation and selected failure scenarios.

| Test script | Purpose |
|---|---|
| `tests/ui_smoke.mjs` | Interface structure and required application controls |
| `tests/regression.mjs` | Behavioural regression tests, including missing values and outdated responses |
| `tests/browser_smoke.mjs` | Functional verification of the deployed dashboard using Playwright and Chromium |

Run the source checks with Node.js 22:

```sh
node --check src/app.js
node tests/ui_smoke.mjs
node tests/regression.mjs
```

The live browser workflow runs against the Railway application and saves a test report and screenshot as workflow artifacts. See [GitHub Actions](https://github.com/abhilash-dowpati/ecomap-engage-frontend/actions).

## Data Characteristics and Coverage

Air-quality values are hourly CAMS model estimates, while river levels are recorded at Environment Agency monitoring stations. Carbon emissions and household recycling rates are published annual district statistics, reported by calendar year and financial year respectively. Historical recycling coverage is incomplete for 2023/24. The availability of archived river and air-quality records depends on the upstream services. Missing records are displayed as unavailable.

Forecasts are experimental estimates. Official flood warnings are provided by the Environment Agency.

## Reproducibility

The frontend source, configuration, test scripts and deployment container are maintained in this repository. Environmental datasets, source adapters, model training and experimental evaluation are maintained in the [backend repository](https://github.com/abhilash-dowpati/ecomap-engage-backend). A repeat of a live browser test may return different environmental values because the upstream services are updated over time.
