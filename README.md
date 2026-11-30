# EcoMap Engage — Environmental Observatory Frontend

Live frontend (Railway): https://ecomap-engage-frontend-production.up.railway.app/

FastAPI backend: https://ecomap-engage-backend-production.up.railway.app/docs

## Current implementation

- Leaflet map centred on Birmingham and surroundings, Esri topographic tiles
- River station search, river filter, map markers, popups and list view
- Environment Agency river station observations via FastAPI `/api/v1/river/stations`
- England-wide flood warnings in a separate panel via `/api/v1/floods` (not geographically filtered)
- Open-Meteo **modelled** Birmingham-centre air-quality values via `/api/v1/air-quality/current`
- Optional local-authority boundary from `/api/v1/boundaries`
- Backend snapshot retrieval time and stale/cache indication; error handling and refresh

## Limitations

This is a recreated frontend based on saved project material, **not a byte-for-byte recovery** of the previously hosted UI. Precise visual parity and browser-based integration checks have not yet been signed off.

Carbon emissions, waste statistics, and waste facilities are not implemented in the backend and are clearly marked as planned. River observations should not be interpreted as official flood-risk judgements.

## Development

Static HTML/CSS/JavaScript, no build step.
Run a local static server:

```sh
python -m http.server 5173
```

Visit http://localhost:5173, then inspect browser developer-console errors if environmental services are unavailable.

## Deployment

`Dockerfile` packages the static frontend with Nginx on port 80 for Railway. GitHub main is connected to Railway's `ecomap-engage-frontend` service. The public Railway-generated domain is linked to port 80.

The backend base URL and API paths are in `src/config.js`. Cross-origin requests require a suitable CORS policy on FastAPI.

## Source provenance

An earlier HTML snapshot was located in the user's project files; the original accompanying script was missing. This repository is an independently reconstructed implementation of currently available features, with source adapters mapped against the existing FastAPI repository. Do not present it as the complete recovered original.

## Follow-on work

Verify live map behaviour and source responses end-to-end, visually compare with the original design, and implement the three remaining environmental datasets. Add automated tests and a repeatable data quality audit before dissertation release.
