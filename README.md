# EcoMap Engage frontend — partial recovery and starter

## Provenance / crucial limitations

- A saved earlier frontend HTML snapshot was located in the user's file library. Its original accompanying app.js and Leaflet assets were not present.
- `index.html` and `src/*` are a newly written reconstruction/starter based on visible recovered features, NOT the source code of the published ChatGPT Site.
- The published website may contain additional design and layers. Its live frontend has not been replaced.
- River-station integration needs validation against actual backend responses. Other GIS layers remain planned.

## Local preview
Run `python -m http.server 5173` in the repository folder and visit `http://localhost:5173`.

## Backend
Edit `src/config.js` to set the Railway API URL and endpoint. The current adapter recognises an array or objects with `stations`, `items`, `data`, or GeoJSON `features`. Validate field mapping and enable CORS on FastAPI.

## Source provenance
A recovered HTML snapshot is included separately in the downloadable recovery ZIP provided in this chat. It is not a complete standalone application because accompanying script/assets were absent.

## Next steps
Recover the original authored ChatGPT Site frontend, restore all environmental layers, run visual and functional comparisons, validate live API integrations and only then publish a replacement frontend.
