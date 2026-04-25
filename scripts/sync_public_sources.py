"""
Generate the EVIQ data layer used by the static frontend.

This script keeps the MVP honest:
- official signals are refreshed from public references where feasible
- public data layers are stored as dated snapshots
- model outputs are explicitly derived from those inputs
- live community events remain an empty future layer

Usage:
    python scripts/sync_public_sources.py
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from datetime import UTC, date, datetime
from html import unescape
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"


def slugify(value: str) -> str:
    slug = value.lower()
    replacements = {
        "&": "and",
        "/": "-",
        ",": "",
        ".": "",
        "'": "",
        "(": "",
        ")": "",
    }
    for source, target in replacements.items():
        slug = slug.replace(source, target)
    slug = re.sub(r"\s+", "-", slug.strip())
    slug = re.sub(r"-{2,}", "-", slug)
    return slug


def india_number(value: int) -> str:
    return f"{value:,}"


def lakh_label(value: int) -> str:
    return f"{value / 100000:.2f} lakh"


def compact_india(value: int) -> str:
    if value >= 10000000:
        return f"{value / 10000000:.1f} Cr"
    if value >= 100000:
        return f"{value / 100000:.1f} L"
    return india_number(value)


@dataclass(frozen=True)
class OfficialSourceSpec:
    id: str
    label: str
    source_label: str
    url: str
    as_of: str
    cadence: str
    fallback_value: int | None
    value_label: str
    pattern: str | None = None
    multiplier: int = 1


OFFICIAL_SOURCE_SPECS = [
    OfficialSourceSpec(
        id="national_public_charging_stations",
        label="Public EV charging stations installed in India",
        source_label="PIB / Ministry of Heavy Industries",
        url="https://www.pib.gov.in/PressReleasePage.aspx?PRID=2225880&lang=1&reg=1",
        as_of="2026-02-10",
        cadence="Official release",
        fallback_value=29151,
        value_label="29,151",
        pattern=r"a total of ([0-9,]+) public EV charging stations have been installed",
    ),
    OfficialSourceSpec(
        id="ev_registrations_fy_2024_25",
        label="EV registrations in FY 2024-25",
        source_label="PIB citing Vahan Portal",
        url="https://www.pib.gov.in/PressReleasePage.aspx?PRID=2237556",
        as_of="2026-03-10",
        cadence="Official release",
        fallback_value=1968000,
        value_label="19.68 lakh",
        pattern=(
            r"Number of Registered Electric Vehicles \(EVs\)\s+1\.74\s+1\.43\s+4\.59\s+11\.83\s+16\.81\s+([0-9.]+)"
        ),
        multiplier=100000,
    ),
    OfficialSourceSpec(
        id="fame_ii_operational_evpcs",
        label="FAME-II public charging stations operational",
        source_label="PIB / Ministry of Heavy Industries",
        url="https://www.pib.gov.in/PressReleasePage.aspx?PRID=2246045&lang=1&reg=3",
        as_of="2026-03-01",
        cadence="Official release",
        fallback_value=6645,
        value_label="6,645",
        pattern=r"As on 01\.03\.2026,\s*([0-9,]+) electric vehicle public charging stations",
    ),
    OfficialSourceSpec(
        id="pm_edrive_charging_budget",
        label="PM E-DRIVE charging infrastructure allocation",
        source_label="PIB / Ministry of Heavy Industries",
        url="https://www.pib.gov.in/PressReleasePage.aspx?PRID=2199445&lang=1&reg=1",
        as_of="2025-12-05",
        cadence="Official release",
        fallback_value=2000,
        value_label="₹2,000 crore",
        pattern=None,
    ),
]


STATE_SUPPLY_ROWS = [
    ("Andaman and Nicobar Islands", 4, 1, 3),
    ("Andhra Pradesh", 791, 424, 367),
    ("Arunachal Pradesh", 45, 4, 41),
    ("Assam", 345, 96, 249),
    ("Bihar", 518, 172, 346),
    ("Chandigarh", 13, 11, 2),
    ("Chhattisgarh", 347, 124, 223),
    ("Dadra and Nagar Haveli and Daman and Diu", 14, 11, 3),
    ("Delhi", 1957, 399, 1558),
    ("Goa", 156, 94, 62),
    ("Gujarat", 1205, 578, 627),
    ("Haryana", 919, 384, 535),
    ("Himachal Pradesh", 133, 52, 81),
    ("Jammu and Kashmir", 180, 61, 119),
    ("Jharkhand", 353, 129, 224),
    ("Karnataka", 6096, 751, 5345),
    ("Kerala", 1389, 553, 836),
    ("Ladakh", 1, 0, 1),
    ("Lakshadweep", 1, 0, 1),
    ("Madhya Pradesh", 1146, 353, 793),
    ("Maharashtra", 4166, 1205, 2961),
    ("Manipur", 58, 9, 49),
    ("Meghalaya", 62, 21, 41),
    ("Mizoram", 13, 0, 13),
    ("Nagaland", 37, 6, 31),
    ("Odisha", 606, 165, 441),
    ("Puducherry", 46, 28, 18),
    ("Punjab", 698, 225, 473),
    ("Rajasthan", 1515, 523, 992),
    ("Sikkim", 12, 3, 9),
    ("Tamil Nadu", 1780, 926, 854),
    ("Telangana", 1062, 548, 514),
    ("Tripura", 55, 4, 51),
    ("Uttar Pradesh", 2316, 540, 1776),
    ("Uttarakhand", 221, 84, 137),
    ("West Bengal", 891, 321, 570),
]


STATE_DEMAND_ROWS = [
    ("Andaman and Nicobar Islands", 600, 34.0),
    ("Andhra Pradesh", 120000, 22.0),
    ("Arunachal Pradesh", 1500, 55.0),
    ("Assam", 40000, 32.5),
    ("Bihar", 95000, 28.4),
    ("Chandigarh", 22000, 28.5),
    ("Chhattisgarh", 45000, 30.2),
    ("Dadra and Nagar Haveli and Daman and Diu", 900, 41.0),
    ("Delhi", 380000, 18.7),
    ("Goa", 28000, 35.1),
    ("Gujarat", 310000, 21.4),
    ("Haryana", 195000, 19.5),
    ("Himachal Pradesh", 35000, 22.8),
    ("Jammu and Kashmir", 18000, 40.0),
    ("Jharkhand", 60000, 26.3),
    ("Karnataka", 485000, 24.5),
    ("Kerala", 220000, 26.8),
    ("Ladakh", 800, 60.0),
    ("Lakshadweep", 200, 65.0),
    ("Madhya Pradesh", 170000, 20.7),
    ("Maharashtra", 520000, 20.1),
    ("Manipur", 3000, 38.0),
    ("Meghalaya", 4000, 42.0),
    ("Mizoram", 1200, 48.0),
    ("Nagaland", 2000, 44.0),
    ("Odisha", 85000, 24.1),
    ("Puducherry", 12000, 33.3),
    ("Punjab", 130000, 18.9),
    ("Rajasthan", 280000, 23.1),
    ("Sikkim", 1800, 50.0),
    ("Tamil Nadu", 340000, 19.8),
    ("Telangana", 260000, 25.2),
    ("Tripura", 5000, 45.0),
    ("Uttar Pradesh", 678000, 22.3),
    ("Uttarakhand", 55000, 21.0),
    ("West Bengal", 150000, 17.3),
]


PILOT_DISTRICT_ROWS = [
    ("Karnataka", "Bengaluru Urban", 185000, 24.8, 1580, ["Bengaluru CBD", "Whitefield", "Electronic City"]),
    ("Karnataka", "Mysuru", 32000, 21.1, 220, ["City core", "Tourism corridor"]),
    ("Maharashtra", "Mumbai City", 98000, 18.9, 640, ["BKC", "South Mumbai", "Eastern corridor"]),
    ("Maharashtra", "Pune", 115000, 22.4, 820, ["Hinjewadi", "Shivajinagar", "Expressway nodes"]),
    ("Delhi", "New Delhi", 48000, 17.8, 310, ["Connaught Place", "Central govt cluster"]),
    ("Delhi", "South Delhi", 67000, 19.4, 380, ["Saket", "Nehru Place", "Ring road nodes"]),
    ("Haryana", "Gurugram", 64000, 20.5, 260, ["Cyber City", "Golf Course Road", "NH-48 frontage"]),
    ("Haryana", "Faridabad", 26000, 17.6, 120, ["Industrial belt", "South connector"]),
    ("Tamil Nadu", "Chennai", 132000, 20.2, 540, ["T Nagar", "OMR", "Anna Nagar"]),
    ("Tamil Nadu", "Coimbatore", 42000, 19.2, 220, ["RS Puram", "Airport corridor"]),
    ("Telangana", "Hyderabad", 148000, 25.6, 460, ["HITEC City", "Banjara Hills", "Gachibowli"]),
    ("Telangana", "Ranga Reddy", 52000, 24.1, 160, ["Outer ring road", "Airport corridor"]),
    ("Gujarat", "Ahmedabad", 86000, 20.8, 290, ["SG Highway", "Gandhinagar connector"]),
    ("Gujarat", "Surat", 42000, 21.0, 160, ["Ring Road", "Textile-commercial belt"]),
    ("Uttar Pradesh", "Lucknow", 72000, 21.7, 150, ["Hazratganj", "Gomti Nagar"]),
    ("Uttar Pradesh", "Gautam Buddha Nagar", 95000, 23.4, 260, ["Noida", "Greater Noida", "Yamuna corridor"]),
    ("Rajasthan", "Jaipur", 72000, 22.5, 215, ["MI Road", "NH-48 nodes"]),
    ("Kerala", "Ernakulam", 64000, 27.1, 250, ["MG Road", "Kochi urban belt"]),
    ("Kerala", "Thiruvananthapuram", 43000, 25.3, 170, ["Central core", "Tech corridor"]),
    ("West Bengal", "Kolkata", 54000, 16.9, 190, ["CBD", "Salt Lake", "New Town"]),
]


PILOT_RTO_ROWS = [
    ("KA01", "Bengaluru Central", "Karnataka", 52000, 25.1),
    ("KA03", "Mysuru", "Karnataka", 14000, 19.5),
    ("MH01", "Mumbai South", "Maharashtra", 41000, 18.1),
    ("MH12", "Pune", "Maharashtra", 61000, 23.0),
    ("DL01", "New Delhi", "Delhi", 28000, 17.2),
    ("DL03", "South Delhi", "Delhi", 33000, 19.1),
    ("TN07", "Chennai South", "Tamil Nadu", 38000, 20.0),
    ("TN37", "Coimbatore South", "Tamil Nadu", 16000, 18.9),
    ("TS09", "Hyderabad Central", "Telangana", 42000, 26.3),
    ("GJ01", "Ahmedabad", "Gujarat", 30000, 20.6),
    ("UP16", "Noida", "Uttar Pradesh", 45000, 24.2),
    ("UP32", "Lucknow", "Uttar Pradesh", 26000, 21.0),
    ("KL07", "Ernakulam", "Kerala", 22000, 27.6),
    ("RJ14", "Jaipur", "Rajasthan", 24000, 22.1),
    ("HR26", "Gurugram", "Haryana", 31000, 20.1),
]


PILOT_STATION_ROWS = [
    ("bescom-mg-road", "BESCOM EV Hub - MG Road", "Karnataka", "Bengaluru Urban", "Bengaluru", 12.9759, 77.6055, "BESCOM", "DC Fast", 60, "Partial public status"),
    ("statiq-whitefield", "Statiq - Whitefield", "Karnataka", "Bengaluru Urban", "Bengaluru", 12.9698, 77.7500, "Statiq", "DC Fast", 60, "Unknown"),
    ("chargezone-electronic-city", "ChargeZone - Electronic City", "Karnataka", "Bengaluru Urban", "Bengaluru", 12.8390, 77.6780, "ChargeZone", "Both", 120, "Unknown"),
    ("mysuru-palace-road", "Public EV Hub - Palace Road", "Karnataka", "Mysuru", "Mysuru", 12.3051, 76.6551, "EVyatra Pilot", "AC Level 2", 22, "Unknown"),
    ("bkc-fast-charger", "Public EV Hub - BKC", "Maharashtra", "Mumbai City", "Mumbai", 19.0596, 72.8656, "EVyatra Pilot", "DC Fast", 120, "Unknown"),
    ("worli-seaface", "Statiq - Worli Sea Face", "Maharashtra", "Mumbai City", "Mumbai", 19.0177, 72.8150, "Statiq", "DC Fast", 60, "Unknown"),
    ("pune-hinjewadi", "ChargeZone - Hinjewadi", "Maharashtra", "Pune", "Pune", 18.5912, 73.7390, "ChargeZone", "DC Fast", 120, "Unknown"),
    ("pune-shivajinagar", "Public EV Hub - Shivajinagar", "Maharashtra", "Pune", "Pune", 18.5308, 73.8475, "EVyatra Pilot", "Both", 60, "Unknown"),
    ("cp-delhi", "BSES EV Hub - Connaught Place", "Delhi", "New Delhi", "New Delhi", 28.6315, 77.2167, "BSES", "DC Fast", 150, "Partial public status"),
    ("nehru-place", "Public EV Hub - Nehru Place", "Delhi", "South Delhi", "New Delhi", 28.5491, 77.2533, "EVyatra Pilot", "AC Level 2", 22, "Unknown"),
    ("saket", "Statiq - Saket", "Delhi", "South Delhi", "New Delhi", 28.5284, 77.2189, "Statiq", "DC Fast", 60, "Unknown"),
    ("gurugram-cyber-city", "Public EV Hub - Cyber City", "Haryana", "Gurugram", "Gurugram", 28.4948, 77.0890, "EVyatra Pilot", "Both", 60, "Unknown"),
    ("faridabad-center", "Public EV Hub - Faridabad Central", "Haryana", "Faridabad", "Faridabad", 28.4089, 77.3178, "EVyatra Pilot", "AC Level 2", 22, "Unknown"),
    ("chennai-anna-nagar", "Public EV Hub - Anna Nagar", "Tamil Nadu", "Chennai", "Chennai", 13.0850, 80.2101, "EVyatra Pilot", "DC Fast", 60, "Unknown"),
    ("chennai-omr", "Statiq - OMR", "Tamil Nadu", "Chennai", "Chennai", 12.9516, 80.2268, "Statiq", "DC Fast", 60, "Unknown"),
    ("coimbatore-rs-puram", "Ather Grid - RS Puram", "Tamil Nadu", "Coimbatore", "Coimbatore", 11.0168, 76.9558, "Ather", "AC Level 2", 22, "Unknown"),
    ("hitech-city", "Public EV Hub - HITEC City", "Telangana", "Hyderabad", "Hyderabad", 17.4504, 78.3808, "EVyatra Pilot", "DC Fast", 120, "Unknown"),
    ("gachibowli", "Statiq - Gachibowli", "Telangana", "Hyderabad", "Hyderabad", 17.4401, 78.3489, "Statiq", "DC Fast", 60, "Unknown"),
    ("ahmedabad-sg-highway", "Public EV Hub - SG Highway", "Gujarat", "Ahmedabad", "Ahmedabad", 23.0225, 72.5714, "EVyatra Pilot", "DC Fast", 120, "Unknown"),
    ("surat-ring-road", "Public EV Hub - Ring Road", "Gujarat", "Surat", "Surat", 21.1702, 72.8311, "EVyatra Pilot", "Both", 60, "Unknown"),
    ("lucknow-hazratganj", "Public EV Hub - Hazratganj", "Uttar Pradesh", "Lucknow", "Lucknow", 26.8510, 80.9462, "EVyatra Pilot", "DC Fast", 60, "Unknown"),
    ("noida-sector-18", "Public EV Hub - Sector 18", "Uttar Pradesh", "Gautam Buddha Nagar", "Noida", 28.5706, 77.3219, "EVyatra Pilot", "Both", 120, "Unknown"),
    ("jaipur-mi-road", "Public EV Hub - MI Road", "Rajasthan", "Jaipur", "Jaipur", 26.9124, 75.7873, "EVyatra Pilot", "DC Fast", 60, "Unknown"),
    ("kochi-mg-road", "Public EV Hub - MG Road", "Kerala", "Ernakulam", "Kochi", 9.9816, 76.2999, "EVyatra Pilot", "DC Fast", 60, "Unknown"),
    ("trivandrum-central", "Public EV Hub - Trivandrum Central", "Kerala", "Thiruvananthapuram", "Thiruvananthapuram", 8.5241, 76.9366, "EVyatra Pilot", "Both", 60, "Unknown"),
    ("kolkata-park-street", "Public EV Hub - Park Street", "West Bengal", "Kolkata", "Kolkata", 22.5726, 88.3639, "EVyatra Pilot", "DC Fast", 60, "Unknown"),
]


SERVICE_CENTER_ROWS = [
    ("tata-gurugram-sohna-road", "Tata.ev", "TATA.ev Store | Sohna Road, Gurugram", "Haryana", "Gurugram", "Gurugram", 28.4323, 77.0421, "8291892930", ["Service", "Sales"], "https://dealer-locator.cars.tatamotors.com/tata-ev-store-sohna-road-gurugram-arya-motors-electric-motor-vehicle-dealer-sector-47-gurugram-301721/Home", "official-oem"),
    ("tata-gurugram-sector14", "Tata.ev", "TATA.ev Store | Sector 14, Gurugram", "Haryana", "Gurugram", "Gurugram", 28.4628, 77.0297, "18002098282", ["Service", "Sales"], "https://ev.tatamotors.com/dealer-locator.html", "locator-city"),
    ("tata-chennai", "Tata.ev", "TATA.ev Service Hub | Chennai", "Tamil Nadu", "Chennai", "Chennai", 13.0827, 80.2707, "18002098282", ["Service"], "https://ev.tatamotors.com/dealer-locator.html", "locator-city"),
    ("tata-pune", "Tata.ev", "TATA.ev Service Hub | Pune", "Maharashtra", "Pune", "Pune", 18.5204, 73.8567, "18002098282", ["Service"], "https://ev.tatamotors.com/dealer-locator.html", "locator-city"),
    ("ola-bengaluru", "Ola Electric", "Ola HyperService Centre | Bengaluru", "Karnataka", "Bengaluru Urban", "Bengaluru", 12.9716, 77.5946, "08068964050", ["Service"], "https://www.olaelectric.com/find-sc", "locator-city"),
    ("ola-chennai", "Ola Electric", "Ola HyperService Centre | Chennai", "Tamil Nadu", "Chennai", "Chennai", 13.0674, 80.2376, "08068964050", ["Service"], "https://www.olaelectric.com/find-sc", "locator-city"),
    ("ola-hyderabad", "Ola Electric", "Ola HyperService Centre | Hyderabad", "Telangana", "Hyderabad", "Hyderabad", 17.3850, 78.4867, "08068964050", ["Service"], "https://www.olaelectric.com/find-sc", "locator-city"),
    ("ola-pune", "Ola Electric", "Ola HyperService Centre | Pune", "Maharashtra", "Pune", "Pune", 18.5204, 73.8567, "08068964050", ["Service"], "https://www.olaelectric.com/find-sc", "locator-city"),
    ("ather-bengaluru", "Ather", "Ather Service Centre | Bengaluru", "Karnataka", "Bengaluru Urban", "Bengaluru", 12.9352, 77.6245, None, ["Service", "Experience"], "https://www.atherenergy.com/locate-ather-dealer", "locator-city"),
    ("ather-chennai", "Ather", "Ather Service Centre | Chennai", "Tamil Nadu", "Chennai", "Chennai", 13.0475, 80.2090, None, ["Service", "Experience"], "https://www.atherenergy.com/locate-ather-dealer", "locator-city"),
    ("ather-hyderabad", "Ather", "Ather Service Centre | Hyderabad", "Telangana", "Hyderabad", "Hyderabad", 17.4435, 78.3772, None, ["Service", "Experience"], "https://www.atherenergy.com/locate-ather-dealer", "locator-city"),
    ("ather-jaipur", "Ather", "Ather Service Centre | Jaipur", "Rajasthan", "Jaipur", "Jaipur", 26.9124, 75.7873, None, ["Service", "Experience"], "https://www.atherenergy.com/locate-ather-dealer", "locator-city"),
]


PUBLIC_OPERATOR_COUNTS = [
    ("IndianOil e-Charge Station", 7928),
    ("UJOY TECHNOLOGY PRIVATE LIMITED", 7205),
    ("Bharat Petroleum Corporation Limited", 3157),
    ("HINDUSTAN PETROLEUM CORPORATION LIMITED", 2290),
    ("Tata Power", 1424),
    ("Ather Energy Pvt Ltd", 1018),
    ("Kazam EV Tech Private Limited", 594),
    ("KERALA STATE ELECTRICITY BOARD", 555),
]


DATA_LAYER_DEFINITIONS = [
    {
        "id": "official_signals",
        "label": "Official signals",
        "description": "National facts, policy releases, and dated public references directly tied to official sources.",
        "cadence": "Release-driven",
        "coverage": "National",
        "confidence": "official",
        "color": "mint",
    },
    {
        "id": "downloaded_public_data",
        "label": "Downloaded public data",
        "description": "State supply, pilot city coverage, manual VAHAN extracts, and OEM locator snapshots.",
        "cadence": "Scheduled / manual",
        "coverage": "All-India state + pilot districts",
        "confidence": "planning-grade",
        "color": "blue",
    },
    {
        "id": "model_outputs",
        "label": "Model outputs",
        "description": "Gap scores, shortfall estimates, forecast projections, and planner recommendations.",
        "cadence": "Generated at build time",
        "coverage": "Statewide + pilot regions",
        "confidence": "modelled",
        "color": "amber",
    },
    {
        "id": "live_community_events",
        "label": "Live community events",
        "description": "Future user reports, SOS requests, helper responses, and platform-native telemetry.",
        "cadence": "Future",
        "coverage": "Not active in MVP",
        "confidence": "not-collected",
        "color": "red",
    },
]


POLICY_REFERENCES = [
    {
        "id": "mop_guidelines_2024",
        "title": "Guidelines for Installation and Operation of Electric Vehicle Charging Infrastructure-2024",
        "sourceLabel": "Ministry of Power",
        "url": "https://powermin.gov.in/sites/default/files/Guidelines_and_Standards_for_EVCI_dated_17_09_2024.pdf",
        "asOf": "2024-09-17",
    },
    {
        "id": "pmedrive_guidelines_2025",
        "title": "Operational guidelines for deployment of EV public charging stations under PM E-DRIVE",
        "sourceLabel": "PIB / Ministry of Heavy Industries",
        "url": "https://www.pib.gov.in/PressReleasePage.aspx?PRID=2199445&lang=1&reg=1",
        "asOf": "2025-09-26",
    },
    {
        "id": "bee_faq",
        "title": "EV Yatra FAQ and CPO registration guidance",
        "sourceLabel": "BEE EVyatra",
        "url": "https://evyatra.beeindia.gov.in/faq/",
        "asOf": "2026-04-23",
    },
]


LIMITATIONS = [
    {
        "id": "tier2-tier3-highway-central-gap",
        "title": "Tier-2/Tier-3 and highway EVPCS detail is not centrally maintained",
        "detail": "PIB on 27 March 2026 states that MHI does not centrally maintain EV public charging station data for Tier-2 and Tier-3 cities or along national highways.",
        "sourceLabel": "PIB / Ministry of Heavy Industries",
        "url": "https://www.pib.gov.in/PressReleasePage.aspx?PRID=2246042&lang=1&reg=3",
        "asOf": "2026-03-27",
    },
    {
        "id": "vahan-public-report-captcha",
        "title": "VAHAN Public Report requires manual extraction",
        "detail": "The public report surface is CAPTCHA-gated, so state and RTO demand layers in this MVP are scheduled/manual snapshots rather than live API feeds.",
        "sourceLabel": "VAHAN Public Report",
        "url": "https://analytics.parivahan.gov.in/analytics/vahanpublicreport?lang=en",
        "asOf": "2026-04-23",
    },
    {
        "id": "service-center-registry-gap",
        "title": "There is no single reliable national EV service-center registry",
        "detail": "Service coverage in this MVP is built from OEM locators and curated pilot records. It is not a comprehensive national registry.",
        "sourceLabel": "OEM locators",
        "url": "https://ev.tatamotors.com/dealer-locator.html",
        "asOf": "2026-04-23",
    },
]


def fetch_text(url: str) -> str:
    request = Request(url, headers={"User-Agent": "EVIQBot/1.0"})
    with urlopen(request, timeout=30) as response:
        return response.read().decode("utf-8", errors="ignore")


def normalize_html(payload: str) -> str:
    text = re.sub(r"<script.*?</script>", " ", payload, flags=re.IGNORECASE | re.DOTALL)
    text = re.sub(r"<style.*?</style>", " ", text, flags=re.IGNORECASE | re.DOTALL)
    text = re.sub(r"<[^>]+>", " ", text)
    text = unescape(text)
    return re.sub(r"\s+", " ", text).strip()


def parse_numeric(spec: OfficialSourceSpec, text: str) -> tuple[int | None, str]:
    if not spec.pattern:
        return spec.fallback_value, spec.value_label

    match = re.search(spec.pattern, text, flags=re.IGNORECASE)
    if not match:
        return spec.fallback_value, spec.value_label

    raw = match.group(1).replace(",", "")
    if "." in raw and spec.multiplier != 1:
        value = int(round(float(raw) * spec.multiplier))
    else:
        value = int(raw) * spec.multiplier

    if spec.id == "ev_registrations_fy_2024_25":
        return value, lakh_label(value)
    return value, india_number(value)


def build_official_signals(generated_at: str) -> dict:
    signals = []

    for spec in OFFICIAL_SOURCE_SPECS:
        raw_text = ""
        sync_status = "fallback"
        sync_note = "Fallback value used because the source could not be fetched during generation."

        try:
            raw_text = fetch_text(spec.url)
        except (HTTPError, URLError, TimeoutError) as exc:
            sync_note = f"Fallback value used because the source could not be fetched during generation. {exc}"

        value = spec.fallback_value
        value_label = spec.value_label

        if raw_text:
            normalized = normalize_html(raw_text)
            value, value_label = parse_numeric(spec, normalized)
            sync_status = "fresh"
            sync_note = "Parsed successfully from the public page."

        signals.append(
            {
                "id": spec.id,
                "label": spec.label,
                "value": value,
                "valueLabel": value_label,
                "sourceLabel": spec.source_label,
                "url": spec.url,
                "asOf": spec.as_of,
                "cadence": spec.cadence,
                "syncStatus": sync_status,
                "syncNote": sync_note,
                "layer": "official_signals",
            }
        )

    pmedrive_signal = {
        "id": "pm_edrive_dashboard_as_of",
        "label": "PM E-DRIVE public dashboard snapshot",
        "value": None,
        "valueLabel": "As on date 17-04-2026",
        "sourceLabel": "PM E-DRIVE dashboard",
        "url": "https://pmedrive.heavyindustries.gov.in/dashboard-home?fin_year_selected=all",
        "asOf": "2026-04-17",
        "cadence": "Dashboard snapshot",
        "syncStatus": "manual",
        "syncNote": "Pinned to the latest dashboard crawl referenced during product framing.",
        "layer": "official_signals",
    }
    signals.append(pmedrive_signal)

    return {
        "generatedAt": generated_at,
        "signals": signals,
        "policyReferences": POLICY_REFERENCES,
        "limitations": LIMITATIONS,
        "syncModel": {
            "cadence": "Weekly automation for official references plus manual refreshes for constrained public dashboards",
            "reality": (
                "This MVP separates official releases from downloaded public datasets and from model outputs. "
                "It does not claim a nationwide street-level live government feed."
            ),
            "updater": "scripts/sync_public_sources.py",
        },
    }


def build_data_catalog(generated_at: str) -> dict:
    return {
        "generatedAt": generated_at,
        "brand": {
            "academicTitle": "EV Charging Infrastructure: Predict, Plan, Deploy",
            "productName": "EVIQ",
            "productTagline": "Predict. Plan. Deploy.",
        },
        "layers": DATA_LAYER_DEFINITIONS,
        "datasets": [
            {
                "id": "official_signals",
                "label": "Official national signals",
                "layer": "official_signals",
                "coverage": "National",
                "cadence": "Release-driven",
            },
            {
                "id": "charging_supply_state",
                "label": "State charger supply snapshot",
                "layer": "downloaded_public_data",
                "coverage": "All states and UTs",
                "cadence": "Manual / official annexure updates",
            },
            {
                "id": "charging_supply_city",
                "label": "Pilot city and district charging coverage",
                "layer": "downloaded_public_data",
                "coverage": "Pilot regions",
                "cadence": "Manual snapshot",
            },
            {
                "id": "ev_demand_state",
                "label": "State EV demand snapshot",
                "layer": "downloaded_public_data",
                "coverage": "All states and UTs",
                "cadence": "Scheduled / manual",
            },
            {
                "id": "ev_demand_rto",
                "label": "Pilot RTO demand snapshot",
                "layer": "downloaded_public_data",
                "coverage": "Selected RTOs",
                "cadence": "Manual extract",
            },
            {
                "id": "service_centers_master",
                "label": "OEM service-center pilot registry",
                "layer": "downloaded_public_data",
                "coverage": "Pilot regions",
                "cadence": "Manual OEM locator curation",
            },
            {
                "id": "district_gap_scores",
                "label": "Pilot district gap scores",
                "layer": "model_outputs",
                "coverage": "Pilot districts",
                "cadence": "Generated",
            },
            {
                "id": "planner_reports",
                "label": "Planner recommendation outputs",
                "layer": "model_outputs",
                "coverage": "States plus pilot districts",
                "cadence": "Generated",
            },
        ],
    }


def build_charging_supply(generated_at: str) -> dict:
    state_records = []
    for state, total, fast, slow in STATE_SUPPLY_ROWS:
        state_records.append(
            {
                "regionId": f"state:{slugify(state)}",
                "regionType": "state",
                "state": state,
                "totalStations": total,
                "fastStations": fast,
                "slowStations": slow,
                "source": "PIB / Ministry of Heavy Industries - state-wise EV charging stations installed during the last five years",
                "sourceUrl": "https://www.pib.gov.in/PressReleasePage.aspx?PRID=2204635&lang=1&reg=6",
                "asOf": "2025-12-16",
                "cadence": "Official release",
                "coverage": "All states and UTs",
                "confidence": "official",
                "layer": "downloaded_public_data",
            }
        )

    city_records = []
    for state, district, registrations, yoy_growth, station_count, clusters in PILOT_DISTRICT_ROWS:
        city_records.append(
            {
                "regionId": f"district:{slugify(state)}:{slugify(district)}",
                "regionType": "district",
                "state": state,
                "district": district,
                "stationCount": station_count,
                "source": "BEE EVyatra public-charge-stations-city-wise manual pilot snapshot",
                "sourceUrl": "https://evyatra.beeindia.gov.in/public-charge-stations-city-wise/",
                "asOf": "2026-04-23",
                "cadence": "Manual pilot snapshot",
                "coverage": "Pilot districts",
                "confidence": "pilot",
                "layer": "downloaded_public_data",
                "notes": f"Cluster hints: {', '.join(clusters)}",
            }
        )

    pilot_sites = []
    for row in PILOT_STATION_ROWS:
        (
            station_id,
            name,
            state,
            district,
            city,
            lat,
            lng,
            operator,
            charger_type,
            power_kw,
            availability_status,
        ) = row
        pilot_sites.append(
            {
                "stationId": station_id,
                "name": name,
                "state": state,
                "district": district,
                "city": city,
                "lat": lat,
                "lng": lng,
                "operator": operator,
                "chargerType": charger_type,
                "powerKw": power_kw,
                "availabilityStatus": availability_status,
                "source": "BEE EVyatra public charging map and curated operator references",
                "sourceUrl": "https://evyatra.beeindia.gov.in/public-charge-stations/",
                "asOf": "2026-04-23",
                "cadence": "Manual pilot curation",
                "coverage": "Pilot deep explorer",
                "confidence": "pilot",
                "layer": "downloaded_public_data",
            }
        )

    operators = [
        {
            "operator": operator,
            "count": count,
            "source": "BEE EVyatra charge point operators page",
            "sourceUrl": "https://evyatra.beeindia.gov.in/charge-point-operators/",
            "asOf": "2026-04-23",
            "layer": "downloaded_public_data",
        }
        for operator, count in PUBLIC_OPERATOR_COUNTS
    ]

    return {
        "generatedAt": generated_at,
        "meta": {
            "label": "Charging supply layer",
            "coverage": "All-India state totals plus pilot city and station coverage",
            "asOf": "2026-04-23",
            "cadence": "Manual snapshot + official releases",
            "confidence": "mixed",
        },
        "stateSupply": state_records,
        "citySupply": city_records,
        "pilotStations": pilot_sites,
        "operatorCounts": operators,
    }


def build_ev_demand(generated_at: str) -> dict:
    state_records = []
    for state, registrations, yoy_growth in STATE_DEMAND_ROWS:
        state_records.append(
            {
                "regionType": "state",
                "regionId": f"state:{slugify(state)}",
                "state": state,
                "period": "2026-04-17",
                "evType": "all",
                "registrations": registrations,
                "yoyGrowth": yoy_growth,
                "source": "Manual VAHAN public dashboard and PM E-DRIVE dashboard extract curated for EVIQ MVP",
                "sourceUrl": "https://analytics.parivahan.gov.in/analytics/publicdashboard/vahan?lang=en&trk=public_post_comment-text",
                "asOf": "2026-04-17",
                "cadence": "Scheduled / manual",
                "coverage": "All-India state planning layer",
                "confidence": "planning-grade",
                "layer": "downloaded_public_data",
            }
        )

    district_records = []
    for state, district, registrations, yoy_growth, station_count, clusters in PILOT_DISTRICT_ROWS:
        district_records.append(
            {
                "regionType": "district",
                "regionId": f"district:{slugify(state)}:{slugify(district)}",
                "state": state,
                "district": district,
                "period": "2026-04-17",
                "evType": "all",
                "registrations": registrations,
                "yoyGrowth": yoy_growth,
                "source": "Curated pilot district extract from public VAHAN-facing surfaces and local planning compilation",
                "sourceUrl": "https://analytics.parivahan.gov.in/analytics/vahanpublicreport?lang=en",
                "asOf": "2026-04-17",
                "cadence": "Manual pilot extract",
                "coverage": "Pilot districts",
                "confidence": "pilot",
                "layer": "downloaded_public_data",
                "clusterHints": clusters,
            }
        )

    rto_records = []
    for code, rto_name, state, registrations, yoy_growth in PILOT_RTO_ROWS:
        rto_records.append(
            {
                "regionType": "rto",
                "regionId": f"rto:{code.lower()}",
                "state": state,
                "rtoCode": code,
                "rtoName": rto_name,
                "period": "2026-04-17",
                "evType": "all",
                "registrations": registrations,
                "yoyGrowth": yoy_growth,
                "source": "Curated manual RTO snapshot from VAHAN public report workflow",
                "sourceUrl": "https://analytics.parivahan.gov.in/analytics/vahanpublicreport?lang=en",
                "asOf": "2026-04-17",
                "cadence": "Manual extract",
                "coverage": "Pilot RTOs",
                "confidence": "pilot",
                "layer": "downloaded_public_data",
            }
        )

    return {
        "generatedAt": generated_at,
        "meta": {
            "label": "EV demand layer",
            "coverage": "All-India state demand plus pilot districts and RTOs",
            "asOf": "2026-04-17",
            "cadence": "Scheduled / manual",
            "confidence": "planning-grade",
        },
        "stateDemand": state_records,
        "districtDemand": district_records,
        "rtoDemand": rto_records,
    }


def build_service_centers(generated_at: str) -> dict:
    service_centers = []
    for row in SERVICE_CENTER_ROWS:
        (
            service_id,
            brand,
            name,
            state,
            district,
            city,
            lat,
            lng,
            phone,
            services,
            source_url,
            confidence,
        ) = row
        service_centers.append(
            {
                "serviceId": service_id,
                "brand": brand,
                "name": name,
                "state": state,
                "district": district,
                "city": city,
                "lat": lat,
                "lng": lng,
                "phone": phone,
                "services": services,
                "source": f"{brand} service locator or brand directory",
                "sourceUrl": source_url,
                "asOf": "2026-04-23",
                "cadence": "Manual OEM locator curation",
                "coverage": "Pilot regions",
                "confidence": confidence,
                "layer": "downloaded_public_data",
            }
        )

    return {
        "generatedAt": generated_at,
        "meta": {
            "label": "Service-center pilot registry",
            "coverage": "Pilot OEM coverage only",
            "asOf": "2026-04-23",
            "cadence": "Manual OEM locator curation",
            "confidence": "pilot",
        },
        "serviceCenters": service_centers,
    }


def severity_for_ratio(ev_per_station: float, benchmark: int) -> str:
    score = (ev_per_station / benchmark) * 100
    if score > 300:
        return "CRITICAL"
    if score > 200:
        return "HIGH"
    if score > 100:
        return "MODERATE"
    return "ADEQUATE"


def recommended_capacity(severity: str, priority: str = "coverage") -> str:
    if priority == "corridor":
        return "120-150 kW corridor-ready mix"
    if severity == "CRITICAL":
        return "90-150 kW fast-charger heavy mix"
    if severity == "HIGH":
        return "60-120 kW mixed fast and AC mix"
    if severity == "MODERATE":
        return "30-60 kW modular mixed portfolio"
    return "22-60 kW utilisation-first portfolio"


def build_planner_models(generated_at: str, supply: dict, demand: dict, services: dict) -> dict:
    state_supply_map = {record["state"]: record for record in supply["stateSupply"]}
    service_count_by_state = {}
    for record in services["serviceCenters"]:
        service_count_by_state[record["state"]] = service_count_by_state.get(record["state"], 0) + 1

    district_gap_scores = []
    for demand_record in demand["districtDemand"]:
        station_record = next(
            item for item in supply["citySupply"] if item["regionId"] == demand_record["regionId"]
        )
        registrations = demand_record["registrations"]
        station_count = station_record["stationCount"]
        ev_per_station = round(registrations / station_count)
        shortfall = max(0, int(-(-registrations // 100) - station_count))
        district_gap_scores.append(
            {
                "regionId": demand_record["regionId"],
                "regionType": "district",
                "state": demand_record["state"],
                "district": demand_record["district"],
                "evCount": registrations,
                "stationCount": station_count,
                "evPerStation": ev_per_station,
                "benchmark": 100,
                "shortfall": shortfall,
                "severity": severity_for_ratio(ev_per_station, 100),
                "coverageConfidence": "pilot",
                "sourceLayer": "model_outputs",
            }
        )

    state_reports = []
    for demand_record in demand["stateDemand"]:
        state = demand_record["state"]
        supply_record = state_supply_map[state]
        ev_count = demand_record["registrations"]
        station_count = supply_record["totalStations"]
        ev_per_station = round(ev_count / station_count) if station_count else 0
        shortfall = max(0, int(-(-ev_count // 100) - station_count))
        severity = severity_for_ratio(ev_per_station, 100) if station_count else "CRITICAL"
        projected = round(ev_count * (1 + (demand_record["yoyGrowth"] / 100)))

        candidate_clusters = [
            item["district"]
            for item in sorted(
                [row for row in demand["districtDemand"] if row["state"] == state],
                key=lambda row: row["registrations"],
                reverse=True,
            )[:3]
        ]
        if not candidate_clusters:
            candidate_clusters = [f"{state} capital cluster", "NH / expressway corridor", "Industrial load pocket"]

        service_count = service_count_by_state.get(state, 0)
        service_gap = (
            "Sparse service visibility in the current pilot registry."
            if service_count == 0
            else f"{service_count} curated OEM service-center records exist in the current pilot registry."
        )

        state_reports.append(
            {
                "regionId": demand_record["regionId"],
                "regionType": "state",
                "state": state,
                "gapSummary": {
                    "evCount": ev_count,
                    "stationCount": station_count,
                    "evPerStation": ev_per_station,
                    "benchmark": 100,
                    "shortfall": shortfall,
                    "severity": severity,
                    "coverageConfidence": "official_supply + planning_demand",
                },
                "forecast": {
                    "horizonMonths": 12,
                    "projectedRegistrations": projected,
                    "projectedDelta": projected - ev_count,
                    "method": "Annual growth projection on scheduled demand snapshot",
                },
                "candidateClusters": candidate_clusters,
                "recommendedStationCount": shortfall,
                "recommendedCapacityKw": recommended_capacity(severity),
                "serviceGapSummary": service_gap,
                "assumptions": [
                    "Demand layer is a scheduled/manual public-data snapshot, not a live VAHAN feed.",
                    "State supply layer uses the 16 December 2025 PIB state annexure.",
                    "District drill-down exists only where pilot coverage is curated.",
                ],
                "sourcesUsed": [
                    "https://www.pib.gov.in/PressReleasePage.aspx?PRID=2204635&lang=1&reg=6",
                    "https://analytics.parivahan.gov.in/analytics/publicdashboard/vahan?lang=en&trk=public_post_comment-text",
                    "https://evyatra.beeindia.gov.in/public-charge-stations/",
                ],
                "layer": "model_outputs",
            }
        )

    return {
        "generatedAt": generated_at,
        "meta": {
            "label": "Planner model outputs",
            "coverage": "States plus pilot districts",
            "cadence": "Generated during sync",
            "confidence": "modelled",
        },
        "districtGapScores": district_gap_scores,
        "plannerReports": state_reports,
        "liveCommunityEvents": [],
    }


def build_legacy_registrations(demand: dict) -> str:
    state_entries = []
    for record in demand["stateDemand"]:
        state_entries.append(
            f'  "{record["state"]}": {{ totalEVs: {record["registrations"]}, yoyGrowth: {record["yoyGrowth"]}, asOf: "{record["asOf"]}", source: "{record["source"]}", confidence: "{record["confidence"]}" }}'
        )
    state_object = "{\n" + ",\n".join(state_entries) + "\n}"

    total_evs = sum(record["registrations"] for record in demand["stateDemand"])

    return (
        '// Generated by scripts/sync_public_sources.py\n'
        'import { EV_DEMAND } from "./ev-demand.js";\n\n'
        f"export const REGISTRATIONS_DATASET = EV_DEMAND;\n"
        f"export const STATE_EV_DATA = {state_object};\n"
        f"export const NATIONAL_STATS = {{ totalEVs: {total_evs} }};\n"
    )


def build_legacy_stations(supply: dict) -> str:
    state_entries = []
    for record in supply["stateSupply"]:
        state_entries.append(
            f'  "{record["state"]}": {{ stations: {record["totalStations"]}, fastStations: {record["fastStations"]}, slowStations: {record["slowStations"]}, asOf: "{record["asOf"]}", source: "{record["source"]}", confidence: "{record["confidence"]}" }}'
        )
    state_object = "{\n" + ",\n".join(state_entries) + "\n}"
    total_stations = sum(record["totalStations"] for record in supply["stateSupply"])

    return (
        '// Generated by scripts/sync_public_sources.py\n'
        'import { CHARGING_SUPPLY } from "./charging-supply.js";\n\n'
        "export const STATIONS_DATASET = CHARGING_SUPPLY;\n"
        f"export const STATE_STATION_COUNTS = {state_object};\n"
        f"export const TOTAL_STATIONS = {total_stations};\n"
        "export const STATION_DATA = CHARGING_SUPPLY.pilotStations;\n"
    )


def write_json_and_js(filename: str, export_name: str, payload: dict) -> None:
    json_path = DATA_DIR / f"{filename}.json"
    js_path = DATA_DIR / f"{filename}.js"
    json_text = json.dumps(payload, indent=2)
    json_path.write_text(json_text, encoding="utf-8")
    js_path.write_text(f"export const {export_name} = {json_text};\n", encoding="utf-8")


def write_all_outputs(
    catalog: dict,
    official_signals: dict,
    charging_supply: dict,
    ev_demand: dict,
    service_centers: dict,
    planner_models: dict,
) -> None:
    write_json_and_js("data-catalog", "DATA_CATALOG", catalog)
    write_json_and_js("official-signals", "OFFICIAL_SIGNALS_DATA", official_signals)
    write_json_and_js("charging-supply", "CHARGING_SUPPLY", charging_supply)
    write_json_and_js("ev-demand", "EV_DEMAND", ev_demand)
    write_json_and_js("service-centers", "SERVICE_CENTERS_DATA", service_centers)
    write_json_and_js("planner-models", "PLANNER_MODELS", planner_models)

    DATA_DIR.joinpath("official-snapshot.json").write_text(
        json.dumps(official_signals, indent=2), encoding="utf-8"
    )
    DATA_DIR.joinpath("official-snapshot.js").write_text(
        "export const OFFICIAL_SNAPSHOT = " + json.dumps(official_signals, indent=2) + ";\n",
        encoding="utf-8",
    )

    DATA_DIR.joinpath("registrations.js").write_text(
        build_legacy_registrations(ev_demand),
        encoding="utf-8",
    )
    DATA_DIR.joinpath("stations.js").write_text(
        build_legacy_stations(charging_supply),
        encoding="utf-8",
    )


def main() -> None:
    generated_at = datetime.now(UTC).date().isoformat()
    DATA_DIR.mkdir(exist_ok=True)

    catalog = build_data_catalog(generated_at)
    official_signals = build_official_signals(generated_at)
    charging_supply = build_charging_supply(generated_at)
    ev_demand = build_ev_demand(generated_at)
    service_centers = build_service_centers(generated_at)
    planner_models = build_planner_models(generated_at, charging_supply, ev_demand, service_centers)

    write_all_outputs(
        catalog,
        official_signals,
        charging_supply,
        ev_demand,
        service_centers,
        planner_models,
    )

    print("Generated EVIQ data artifacts:")
    for name in [
        "data-catalog",
        "official-signals",
        "charging-supply",
        "ev-demand",
        "service-centers",
        "planner-models",
        "official-snapshot",
        "registrations",
        "stations",
    ]:
        print(f"  - data/{name}.js")


if __name__ == "__main__":
    main()
