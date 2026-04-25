# EV Charging Infrastructure: Predict, Plan, Deploy

EVIQ is the product interface for this project: an India-focused EV infrastructure intelligence platform for two audiences:

- EV drivers who need visibility into the charging network
- Governments and operators who need evidence on where infrastructure should be built next

## Current MVP
- Cinematic multi-page product shell
- Official signal board with source-labelled references and limitations
- Pilot charging and service explorer
- State-wide and pilot-district planning workflow
- Forecast and capacity recommendation layer
- Deterministic assistant command surface
- Installable PWA foundation
- Generated EVIQ data artifacts with layer labels

## Stack
- HTML
- CSS
- JavaScript
- Leaflet
- Chart.js
- Python 3.12
- GitHub Actions
- Service Worker + Web App Manifest

## Main Pages
- `index.html`
- `signals.html`
- `explorer.html`
- `planner.html`
- `assistant.html`
- `report.html`

## Run Locally
Because this is a static project, you can serve it with any simple web server.

### Python
```bash
python -m http.server 8000
```

Then open `http://localhost:8000`.

## Refresh Public Snapshot
The repo includes a no-cost sync script that generates the EVIQ data layer from official references, public snapshots, and model outputs.

```bash
python scripts/sync_public_sources.py
```

This updates:

- `data/data-catalog.js`
- `data/official-signals.js`
- `data/charging-supply.js`
- `data/ev-demand.js`
- `data/service-centers.js`
- `data/planner-models.js`
- `data/official-snapshot.js`
- `data/official-snapshot.json`
- `data/registrations.js`
- `data/stations.js`

## Automation
The workflow file `.github/workflows/weekly-public-sync.yml` is included for weekly GitHub Actions refreshes.

## Important Scope Note
This MVP does **not** claim:

- real-time all-India Vahan streaming
- full nationwide street-level charging coverage
- per-station live availability from every operator

It separates official public signals from the planning dataset used for the academic prototype.

## Project Vision
See [PROJECT_VISION.md](PROJECT_VISION.md).
