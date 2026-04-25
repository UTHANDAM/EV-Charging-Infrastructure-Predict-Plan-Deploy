export const OFFICIAL_SIGNALS_DATA = {
  "generatedAt": "2026-04-23",
  "signals": [
    {
      "id": "national_public_charging_stations",
      "label": "Public EV charging stations installed in India",
      "value": 29151,
      "valueLabel": "29,151",
      "sourceLabel": "PIB / Ministry of Heavy Industries",
      "url": "https://www.pib.gov.in/PressReleasePage.aspx?PRID=2225880&lang=1&reg=1",
      "asOf": "2026-02-10",
      "cadence": "Official release",
      "syncStatus": "fallback",
      "syncNote": "Fallback value used because the source could not be fetched during generation. <urlopen error [WinError 10061] No connection could be made because the target machine actively refused it>",
      "layer": "official_signals"
    },
    {
      "id": "ev_registrations_fy_2024_25",
      "label": "EV registrations in FY 2024-25",
      "value": 1968000,
      "valueLabel": "19.68 lakh",
      "sourceLabel": "PIB citing Vahan Portal",
      "url": "https://www.pib.gov.in/PressReleasePage.aspx?PRID=2237556",
      "asOf": "2026-03-10",
      "cadence": "Official release",
      "syncStatus": "fallback",
      "syncNote": "Fallback value used because the source could not be fetched during generation. <urlopen error [WinError 10061] No connection could be made because the target machine actively refused it>",
      "layer": "official_signals"
    },
    {
      "id": "fame_ii_operational_evpcs",
      "label": "FAME-II public charging stations operational",
      "value": 6645,
      "valueLabel": "6,645",
      "sourceLabel": "PIB / Ministry of Heavy Industries",
      "url": "https://www.pib.gov.in/PressReleasePage.aspx?PRID=2246045&lang=1&reg=3",
      "asOf": "2026-03-01",
      "cadence": "Official release",
      "syncStatus": "fallback",
      "syncNote": "Fallback value used because the source could not be fetched during generation. <urlopen error [WinError 10061] No connection could be made because the target machine actively refused it>",
      "layer": "official_signals"
    },
    {
      "id": "pm_edrive_charging_budget",
      "label": "PM E-DRIVE charging infrastructure allocation",
      "value": 2000,
      "valueLabel": "\u20b92,000 crore",
      "sourceLabel": "PIB / Ministry of Heavy Industries",
      "url": "https://www.pib.gov.in/PressReleasePage.aspx?PRID=2199445&lang=1&reg=1",
      "asOf": "2025-12-05",
      "cadence": "Official release",
      "syncStatus": "fallback",
      "syncNote": "Fallback value used because the source could not be fetched during generation. <urlopen error [WinError 10061] No connection could be made because the target machine actively refused it>",
      "layer": "official_signals"
    },
    {
      "id": "pm_edrive_dashboard_as_of",
      "label": "PM E-DRIVE public dashboard snapshot",
      "value": null,
      "valueLabel": "As on date 17-04-2026",
      "sourceLabel": "PM E-DRIVE dashboard",
      "url": "https://pmedrive.heavyindustries.gov.in/dashboard-home?fin_year_selected=all",
      "asOf": "2026-04-17",
      "cadence": "Dashboard snapshot",
      "syncStatus": "manual",
      "syncNote": "Pinned to the latest dashboard crawl referenced during product framing.",
      "layer": "official_signals"
    }
  ],
  "policyReferences": [
    {
      "id": "mop_guidelines_2024",
      "title": "Guidelines for Installation and Operation of Electric Vehicle Charging Infrastructure-2024",
      "sourceLabel": "Ministry of Power",
      "url": "https://powermin.gov.in/sites/default/files/Guidelines_and_Standards_for_EVCI_dated_17_09_2024.pdf",
      "asOf": "2024-09-17"
    },
    {
      "id": "pmedrive_guidelines_2025",
      "title": "Operational guidelines for deployment of EV public charging stations under PM E-DRIVE",
      "sourceLabel": "PIB / Ministry of Heavy Industries",
      "url": "https://www.pib.gov.in/PressReleasePage.aspx?PRID=2199445&lang=1&reg=1",
      "asOf": "2025-09-26"
    },
    {
      "id": "bee_faq",
      "title": "EV Yatra FAQ and CPO registration guidance",
      "sourceLabel": "BEE EVyatra",
      "url": "https://evyatra.beeindia.gov.in/faq/",
      "asOf": "2026-04-23"
    }
  ],
  "limitations": [
    {
      "id": "tier2-tier3-highway-central-gap",
      "title": "Tier-2/Tier-3 and highway EVPCS detail is not centrally maintained",
      "detail": "PIB on 27 March 2026 states that MHI does not centrally maintain EV public charging station data for Tier-2 and Tier-3 cities or along national highways.",
      "sourceLabel": "PIB / Ministry of Heavy Industries",
      "url": "https://www.pib.gov.in/PressReleasePage.aspx?PRID=2246042&lang=1&reg=3",
      "asOf": "2026-03-27"
    },
    {
      "id": "vahan-public-report-captcha",
      "title": "VAHAN Public Report requires manual extraction",
      "detail": "The public report surface is CAPTCHA-gated, so state and RTO demand layers in this MVP are scheduled/manual snapshots rather than live API feeds.",
      "sourceLabel": "VAHAN Public Report",
      "url": "https://analytics.parivahan.gov.in/analytics/vahanpublicreport?lang=en",
      "asOf": "2026-04-23"
    },
    {
      "id": "service-center-registry-gap",
      "title": "There is no single reliable national EV service-center registry",
      "detail": "Service coverage in this MVP is built from OEM locators and curated pilot records. It is not a comprehensive national registry.",
      "sourceLabel": "OEM locators",
      "url": "https://ev.tatamotors.com/dealer-locator.html",
      "asOf": "2026-04-23"
    }
  ],
  "syncModel": {
    "cadence": "Weekly automation for official references plus manual refreshes for constrained public dashboards",
    "reality": "This MVP separates official releases from downloaded public datasets and from model outputs. It does not claim a nationwide street-level live government feed.",
    "updater": "scripts/sync_public_sources.py"
  }
};
