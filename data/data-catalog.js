export const DATA_CATALOG = {
  "generatedAt": "2026-04-23",
  "brand": {
    "academicTitle": "EV Charging Infrastructure: Predict, Plan, Deploy",
    "productName": "EVIQ",
    "productTagline": "Predict. Plan. Deploy."
  },
  "layers": [
    {
      "id": "official_signals",
      "label": "Official signals",
      "description": "National facts, policy releases, and dated public references directly tied to official sources.",
      "cadence": "Release-driven",
      "coverage": "National",
      "confidence": "official",
      "color": "mint"
    },
    {
      "id": "downloaded_public_data",
      "label": "Downloaded public data",
      "description": "State supply, pilot city coverage, manual VAHAN extracts, and OEM locator snapshots.",
      "cadence": "Scheduled / manual",
      "coverage": "All-India state + pilot districts",
      "confidence": "planning-grade",
      "color": "blue"
    },
    {
      "id": "model_outputs",
      "label": "Model outputs",
      "description": "Gap scores, shortfall estimates, forecast projections, and planner recommendations.",
      "cadence": "Generated at build time",
      "coverage": "Statewide + pilot regions",
      "confidence": "modelled",
      "color": "amber"
    },
    {
      "id": "live_community_events",
      "label": "Live community events",
      "description": "Future user reports, SOS requests, helper responses, and platform-native telemetry.",
      "cadence": "Future",
      "coverage": "Not active in MVP",
      "confidence": "not-collected",
      "color": "red"
    }
  ],
  "datasets": [
    {
      "id": "official_signals",
      "label": "Official national signals",
      "layer": "official_signals",
      "coverage": "National",
      "cadence": "Release-driven"
    },
    {
      "id": "charging_supply_state",
      "label": "State charger supply snapshot",
      "layer": "downloaded_public_data",
      "coverage": "All states and UTs",
      "cadence": "Manual / official annexure updates"
    },
    {
      "id": "charging_supply_city",
      "label": "Pilot city and district charging coverage",
      "layer": "downloaded_public_data",
      "coverage": "Pilot regions",
      "cadence": "Manual snapshot"
    },
    {
      "id": "ev_demand_state",
      "label": "State EV demand snapshot",
      "layer": "downloaded_public_data",
      "coverage": "All states and UTs",
      "cadence": "Scheduled / manual"
    },
    {
      "id": "ev_demand_rto",
      "label": "Pilot RTO demand snapshot",
      "layer": "downloaded_public_data",
      "coverage": "Selected RTOs",
      "cadence": "Manual extract"
    },
    {
      "id": "service_centers_master",
      "label": "OEM service-center pilot registry",
      "layer": "downloaded_public_data",
      "coverage": "Pilot regions",
      "cadence": "Manual OEM locator curation"
    },
    {
      "id": "district_gap_scores",
      "label": "Pilot district gap scores",
      "layer": "model_outputs",
      "coverage": "Pilot districts",
      "cadence": "Generated"
    },
    {
      "id": "planner_reports",
      "label": "Planner recommendation outputs",
      "layer": "model_outputs",
      "coverage": "States plus pilot districts",
      "cadence": "Generated"
    }
  ]
};
