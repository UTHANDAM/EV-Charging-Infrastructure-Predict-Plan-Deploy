import { DATA_CATALOG } from "../data/data-catalog.js";
import { OFFICIAL_SIGNALS_DATA } from "../data/official-signals.js";
import { CHARGING_SUPPLY } from "../data/charging-supply.js";
import { EV_DEMAND } from "../data/ev-demand.js";
import { SERVICE_CENTERS_DATA } from "../data/service-centers.js";
import { PLANNER_MODELS } from "../data/planner-models.js";

const chartStore = new Map();
let deferredInstallPrompt = null;
let explorerMap = null;
let explorerMarkers = [];
let explorerMarkerById = new Map();
let userLocationMarker = null;
let currentPlannerOutput = null;

const officialSignals = OFFICIAL_SIGNALS_DATA.signals;
const policyReferences = OFFICIAL_SIGNALS_DATA.policyReferences;
const limitations = OFFICIAL_SIGNALS_DATA.limitations;
const stateSupply = CHARGING_SUPPLY.stateSupply;
const citySupply = CHARGING_SUPPLY.citySupply;
const pilotStations = CHARGING_SUPPLY.pilotStations;
const operatorCounts = CHARGING_SUPPLY.operatorCounts;
const stateDemand = EV_DEMAND.stateDemand;
const districtDemand = EV_DEMAND.districtDemand;
const rtoDemand = EV_DEMAND.rtoDemand;
const serviceCenters = SERVICE_CENTERS_DATA.serviceCenters;
const districtGapScores = PLANNER_MODELS.districtGapScores;
const plannerReports = PLANNER_MODELS.plannerReports;

const layerMap = new Map(DATA_CATALOG.layers.map((layer) => [layer.id, layer]));
const stateSupplyMap = new Map(stateSupply.map((record) => [record.regionId, record]));
const stateDemandMap = new Map(stateDemand.map((record) => [record.regionId, record]));
const citySupplyMap = new Map(citySupply.map((record) => [record.regionId, record]));
const districtDemandMap = new Map(districtDemand.map((record) => [record.regionId, record]));
const districtGapMap = new Map(districtGapScores.map((record) => [record.regionId, record]));
const plannerReportMap = new Map(plannerReports.map((record) => [record.regionId, record]));

const plannerRegionPositions = [
  { x: 62, y: 26 },
  { x: 42, y: 35 },
  { x: 54, y: 50 },
  { x: 38, y: 61 },
  { x: 57, y: 68 },
  { x: 47, y: 78 },
];

const assistantTools = [
  {
    id: "source_lookup",
    title: "Source lookup",
    text: "Reads official signals, policy references, limitations, and dataset metadata."
  },
  {
    id: "gap_score",
    title: "Gap score",
    text: "Computes EV-per-station pressure against a chosen benchmark."
  },
  {
    id: "forecast",
    title: "Forecast",
    text: "Applies scenario-adjusted growth to the current demand snapshot."
  },
  {
    id: "explorer_search",
    title: "Explorer search",
    text: "Counts visible pilot charging or service records by state, city, provider, or district."
  },
  {
    id: "route_to_page",
    title: "Page routing",
    text: "Moves the user to Signals, Explorer, Planner, or Report when explicitly requested."
  }
];

const assistantExamples = [
  "show Delhi pressure",
  "plan Bengaluru Urban",
  "service centers in Chennai",
  "explain data layers",
  "open planner"
];

function qs(id) {
  return document.getElementById(id);
}

function qsa(selector, root = document) {
  return [...root.querySelectorAll(selector)];
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatNumber(value) {
  return Number(value ?? 0).toLocaleString("en-IN");
}

function formatCompact(value) {
  const number = Number(value ?? 0);
  if (number >= 10000000) return `${(number / 10000000).toFixed(1)} Cr`;
  if (number >= 100000) return `${(number / 100000).toFixed(1)} L`;
  return formatNumber(number);
}

function statusColor(status) {
  const normalized = String(status ?? "").toLowerCase();
  if (normalized.includes("official") || normalized.includes("fresh")) return "mint";
  if (normalized.includes("pilot") || normalized.includes("manual") || normalized.includes("planning")) return "blue";
  if (normalized.includes("model") || normalized.includes("fallback")) return "amber";
  return "red";
}

function severityColor(severity) {
  switch (severity) {
    case "CRITICAL":
      return "red";
    case "HIGH":
      return "amber";
    case "MODERATE":
      return "blue";
    default:
      return "mint";
  }
}

function badge(label, color = "blue") {
  return `<span class="badge badge-${color}">${escapeHtml(label)}</span>`;
}

function layerBadge(layerId) {
  const layer = layerMap.get(layerId);
  if (!layer) return badge(layerId, "blue");
  return badge(layer.label, layer.color);
}

function getLayerDescription(layerId) {
  return layerMap.get(layerId)?.description ?? "";
}

function wait(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function getStateViews() {
  return stateDemand
    .filter((demand) => stateSupplyMap.has(demand.regionId))
    .map((demand) => {
      const supply = stateSupplyMap.get(demand.regionId);
      return {
        regionId: demand.regionId,
        regionType: "state",
        name: demand.state,
        state: demand.state,
        demand,
        supply,
        serviceCount: serviceCenters.filter((record) => record.state === demand.state).length,
        stationPointCount: pilotStations.filter((record) => record.state === demand.state).length,
      };
    });
}

function getDistrictViews() {
  return districtDemand
    .filter((demand) => citySupplyMap.has(demand.regionId))
    .map((demand) => {
      const supply = citySupplyMap.get(demand.regionId);
      const gap = districtGapMap.get(demand.regionId);
      return {
        regionId: demand.regionId,
        regionType: "district",
        name: `${demand.district}, ${demand.state}`,
        state: demand.state,
        district: demand.district,
        demand,
        supply,
        gap,
        serviceCount: serviceCenters.filter((record) => record.district === demand.district).length,
        stationPointCount: pilotStations.filter((record) => record.district === demand.district).length,
      };
    });
}

function computeGap(evCount, stationCount, benchmark = 100) {
  const safeStations = Math.max(0, Number(stationCount) || 0);
  if (!safeStations) {
    return {
      evPerStation: 0,
      benchmark,
      shortfall: Math.ceil(Number(evCount) / benchmark),
      severity: "CRITICAL",
      score: 999,
    };
  }

  const evPerStation = Math.round(Number(evCount) / safeStations);
  const score = (evPerStation / benchmark) * 100;
  let severity = "ADEQUATE";
  if (score > 300) severity = "CRITICAL";
  else if (score > 200) severity = "HIGH";
  else if (score > 100) severity = "MODERATE";

  return {
    evPerStation,
    benchmark,
    shortfall: Math.max(0, Math.ceil(Number(evCount) / benchmark) - safeStations),
    severity,
    score: Math.round(score),
  };
}

function scenarioMultiplier(scenario) {
  if (scenario === "conservative") return 0.82;
  if (scenario === "aggressive") return 1.24;
  return 1;
}

function capacityRecommendation(severity, priority) {
  if (priority === "corridor") return "120-150 kW corridor-ready fast-charger mix";
  if (priority === "equity") {
    if (severity === "CRITICAL" || severity === "HIGH") return "60-120 kW modular DC + AC mix";
    return "22-60 kW distributed AC + modular DC mix";
  }
  if (severity === "CRITICAL") return "90-150 kW fast-charger heavy mix";
  if (severity === "HIGH") return "60-120 kW mixed fast and AC mix";
  if (severity === "MODERATE") return "30-60 kW modular mixed portfolio";
  return "22-60 kW utilisation-first portfolio";
}

function monthlyFlowSeries(baseRegistrations, yoyGrowth, multiplier = 1) {
  const annualFlow = Math.max(1, Math.round(baseRegistrations * (yoyGrowth / 100)));
  const baseMonthly = annualFlow / 12;
  const seasonal = [0.88, 0.92, 0.9, 0.96, 1.01, 1.08, 1.16, 1.2, 1.05, 1.12, 1.1, 1.18];
  const adjustedGrowth = yoyGrowth * multiplier;
  let next = baseMonthly * 0.92;

  return seasonal.map((factor, index) => {
    const monthGrowth = Math.pow(1 + adjustedGrowth / 100, index / 12);
    next = baseMonthly * factor * monthGrowth;
    return Math.round(next);
  });
}

function getPressureRanking(limit = 8) {
  return getStateViews()
    .map((view) => ({
      ...view,
      gap: computeGap(view.demand.registrations, view.supply.totalStations, 100),
    }))
    .sort((a, b) => b.gap.score - a.gap.score)
    .slice(0, limit);
}

function buildFooterLinks() {
  const footer = qs("footer-source-links");
  if (!footer) return;

  const items = [
    officialSignals.find((signal) => signal.id === "national_public_charging_stations"),
    officialSignals.find((signal) => signal.id === "ev_registrations_fy_2024_25"),
    policyReferences.find((item) => item.id === "mop_guidelines_2024"),
    limitations.find((item) => item.id === "tier2-tier3-highway-central-gap"),
  ].filter(Boolean);

  footer.innerHTML = items.map((item) => `
    <a class="footer-link" href="${escapeHtml(item.url)}" target="_blank" rel="noreferrer">
      <strong>${escapeHtml(item.label ?? item.title)}</strong>
      <span>${escapeHtml(item.sourceLabel)} · as of ${escapeHtml(item.asOf)}</span>
    </a>
  `).join("");
}

function initMenu() {
  const menuToggle = qs("menu-toggle");
  const topnav = qs("topnav");
  if (!menuToggle || !topnav) return;

  menuToggle.addEventListener("click", () => {
    topnav.classList.toggle("open");
  });

  qsa("a", topnav).forEach((link) => {
    link.addEventListener("click", () => topnav.classList.remove("open"));
  });
}

function setActiveNav() {
  const page = document.body.dataset.page;
  qsa("[data-page-link]").forEach((link) => {
    if (link.dataset.pageLink === page) link.classList.add("active");
  });
}

function initReveal() {
  const revealItems = qsa(".reveal");
  if (!("IntersectionObserver" in window)) {
    revealItems.forEach((item) => item.classList.add("visible"));
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("visible");
          observer.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.12 }
  );

  revealItems.forEach((item) => observer.observe(item));
}

function initInstallPrompt() {
  const button = qs("install-app-button");
  if (!button) return;

  button.disabled = true;
  button.textContent = "Install app";

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    button.disabled = false;
  });

  button.addEventListener("click", async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    button.disabled = true;
    button.textContent = "Install requested";
  });
}

function initServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("service-worker.js").catch(() => {});
  });
}

function setupChartDefaults() {
  if (!window.Chart) return;
  window.Chart.defaults.color = "#99afba";
  window.Chart.defaults.font.family = "Space Grotesk";
  window.Chart.defaults.borderColor = "rgba(198, 231, 242, 0.08)";
}

function createOrUpdateChart(id, config) {
  const canvas = qs(id);
  if (!canvas || !window.Chart) return;
  if (chartStore.has(id)) chartStore.get(id).destroy();
  const chart = new window.Chart(canvas, config);
  chartStore.set(id, chart);
}

function renderHomePage() {
  const heroRibbon = qs("hero-source-ribbon");
  if (heroRibbon) {
    const ribbonItems = officialSignals.slice(0, 3);
    heroRibbon.innerHTML = ribbonItems.map((signal) => `
      <a class="source-pill" href="${escapeHtml(signal.url)}" target="_blank" rel="noreferrer">
        <span>${escapeHtml(signal.valueLabel)}</span>
        <span>${escapeHtml(signal.asOf)}</span>
      </a>
    `).join("");
  }

  const pressureStage = qs("hero-pressure-stage");
  if (pressureStage) {
    pressureStage.innerHTML = getPressureRanking(6).map((item, index) => {
      const position = plannerRegionPositions[index];
      return `
        <div class="pressure-node" style="left:${position.x}%;top:${position.y}%;">
          <span class="node-dot"></span>
          <strong>${escapeHtml(item.state.split(" ")[0])}</strong>
          <span>1:${item.gap.evPerStation}</span>
        </div>
      `;
    }).join("");
  }

  const audienceGrid = qs("audience-grid");
  if (audienceGrid) {
    const audiences = [
      {
        kicker: "Driver surface",
        title: "For EV users",
        text: "Find charging sites, service centers, and future support flows from one product surface.",
        features: ["Charging discovery", "Service-center discovery", "Navigation handoff", "Future SOS/helper workflows"],
      },
      {
        kicker: "Planner surface",
        title: "For government and operators",
        text: "Understand where charging pressure is building, what shortfall exists, and what capacity band fits.",
        features: ["Gap scoring", "Scenario forecast", "Capacity recommendation", "Downloadable decision report"],
      },
    ];

    audienceGrid.innerHTML = audiences.map((audience) => `
      <article class="audience-card reveal">
        <span class="card-kicker">${escapeHtml(audience.kicker)}</span>
        <h3>${escapeHtml(audience.title)}</h3>
        <p>${escapeHtml(audience.text)}</p>
        <div class="feature-list">
          ${audience.features.map((feature) => `<div class="feature-item">${escapeHtml(feature)}</div>`).join("")}
        </div>
      </article>
    `).join("");
  }

  const layerGrid = qs("layer-grid");
  if (layerGrid) {
    layerGrid.innerHTML = DATA_CATALOG.layers.map((layer) => `
      <article class="layer-card reveal">
        <span class="mini-badge badge-${escapeHtml(layer.color)}">${escapeHtml(layer.label)}</span>
        <h3>${escapeHtml(layer.cadence)}</h3>
        <p>${escapeHtml(layer.description)}</p>
        <div class="metric-meta">
          <span>${escapeHtml(layer.coverage)}</span>
          <span>${escapeHtml(layer.confidence)}</span>
        </div>
      </article>
    `).join("");
  }

  const coverageGrid = qs("pilot-coverage-grid");
  if (coverageGrid) {
    const coverage = [
      ["Official state/UT supply", stateSupply.length, "downloaded_public_data"],
      ["Pilot charging points", pilotStations.length, "downloaded_public_data"],
      ["Pilot districts", districtDemand.length, "model_outputs"],
      ["Service-center records", serviceCenters.length, "downloaded_public_data"],
    ];
    coverageGrid.innerHTML = coverage.map(([label, value, layer]) => `
      <article class="metric-card reveal">
        ${layerBadge(layer)}
        <h3>${escapeHtml(label)}</h3>
        <strong class="metric-value">${formatNumber(value)}</strong>
        <p>${escapeHtml(getLayerDescription(layer))}</p>
      </article>
    `).join("");
  }

  const pressureList = qs("home-pressure-list");
  if (pressureList) {
    pressureList.innerHTML = getPressureRanking(6).map((item) => `
      <article class="stack-item">
        <div class="table-topline">
          <strong>${escapeHtml(item.state)}</strong>
          ${badge(item.gap.severity, severityColor(item.gap.severity))}
        </div>
        <p>${formatCompact(item.demand.registrations)} EVs · ${formatNumber(item.supply.totalStations)} public chargers · 1:${item.gap.evPerStation}</p>
      </article>
    `).join("");
  }

  const credibilityList = qs("home-credibility-list");
  if (credibilityList) {
    credibilityList.innerHTML = [
      "No claim of a nationwide street-level live government feed.",
      "No claim that pilot map points equal total national coverage.",
      "No claim of real-time operator availability across all India.",
      "Future SOS and helper workflows are labelled as future platform-native events.",
    ].map((item) => `<article class="stack-item"><p>${escapeHtml(item)}</p></article>`).join("");
  }
}

function renderSignalsPage() {
  const signalsGrid = qs("signals-grid");
  if (signalsGrid) {
    signalsGrid.innerHTML = officialSignals.map((signal) => `
      <article class="signal-card reveal">
        ${layerBadge(signal.layer)}
        <h3>${escapeHtml(signal.label)}</h3>
        <strong class="signal-value">${escapeHtml(signal.valueLabel)}</strong>
        <p>${escapeHtml(signal.sourceLabel)} · as of ${escapeHtml(signal.asOf)}</p>
        <div class="metric-meta">
          <span>${escapeHtml(signal.cadence)}</span>
          <span>${escapeHtml(signal.syncStatus)}</span>
        </div>
        <a class="result-action" href="${escapeHtml(signal.url)}" target="_blank" rel="noreferrer">Open source</a>
      </article>
    `).join("");
  }

  const policyList = qs("policy-reference-list");
  if (policyList) {
    policyList.innerHTML = policyReferences.map((item) => `
      <a class="stack-item" href="${escapeHtml(item.url)}" target="_blank" rel="noreferrer">
        <strong>${escapeHtml(item.title)}</strong>
        <p>${escapeHtml(item.sourceLabel)} · ${escapeHtml(item.asOf)}</p>
      </a>
    `).join("");
  }

  const limitationList = qs("limitations-list");
  if (limitationList) {
    limitationList.innerHTML = limitations.map((item) => `
      <a class="stack-item" href="${escapeHtml(item.url)}" target="_blank" rel="noreferrer">
        <strong>${escapeHtml(item.title)}</strong>
        <p>${escapeHtml(item.detail)}</p>
      </a>
    `).join("");
  }

  const topStates = [...stateSupply].sort((a, b) => b.totalStations - a.totalStations).slice(0, 10);
  createOrUpdateChart("state-supply-chart", {
    type: "bar",
    data: {
      labels: topStates.map((item) => item.state),
      datasets: [
        {
          label: "Fast chargers",
          data: topStates.map((item) => item.fastStations),
          backgroundColor: "rgba(122, 240, 203, 0.72)",
        },
        {
          label: "Slow chargers",
          data: topStates.map((item) => item.slowStations),
          backgroundColor: "rgba(125, 194, 255, 0.45)",
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        x: { stacked: true, grid: { display: false } },
        y: { stacked: true },
      },
    },
  });

  createOrUpdateChart("operator-chart", {
    type: "bar",
    data: {
      labels: operatorCounts.slice(0, 8).map((item) => item.operator),
      datasets: [
        {
          label: "PCS count",
          data: operatorCounts.slice(0, 8).map((item) => item.count),
          backgroundColor: "rgba(217, 255, 106, 0.7)",
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: "y",
      plugins: { legend: { display: false } },
    },
  });

  const stateList = qs("state-supply-list");
  if (stateList) {
    stateList.innerHTML = topStates.map((item) => `
      <article class="table-row">
        <div class="table-topline">
          <strong>${escapeHtml(item.state)}</strong>
          <span class="card-value">${formatNumber(item.totalStations)}</span>
        </div>
        <div class="table-meta">
          <span>${formatNumber(item.fastStations)} fast</span>
          <span>${formatNumber(item.slowStations)} slow</span>
          <span>${escapeHtml(item.asOf)}</span>
          <span>${escapeHtml(item.confidence)}</span>
        </div>
      </article>
    `).join("");
  }
}

function normalizedExplorerRecords(assetType) {
  if (assetType === "service-centers") {
    return serviceCenters.map((record) => ({
      id: record.serviceId,
      assetType: "service-centers",
      name: record.name,
      state: record.state,
      district: record.district,
      city: record.city,
      lat: record.lat,
      lng: record.lng,
      provider: record.brand,
      type: record.services.join(", "),
      powerOrPhone: record.phone || "Phone not listed",
      status: record.confidence,
      source: record.source,
      sourceUrl: record.sourceUrl,
      asOf: record.asOf,
      confidence: record.confidence,
      layer: record.layer,
    }));
  }

  return pilotStations.map((record) => ({
    id: record.stationId,
    assetType: "stations",
    name: record.name,
    state: record.state,
    district: record.district,
    city: record.city,
    lat: record.lat,
    lng: record.lng,
    provider: record.operator,
    type: record.chargerType,
    powerOrPhone: `${record.powerKw} kW`,
    status: record.availabilityStatus,
    source: record.source,
    sourceUrl: record.sourceUrl,
    asOf: record.asOf,
    confidence: record.confidence,
    layer: record.layer,
  }));
}

function renderOptionList(select, options, initialLabel) {
  if (!select) return;
  const previous = select.value;
  select.innerHTML = `<option value="all">${escapeHtml(initialLabel)}</option>` +
    options.map((option) => `<option value="${escapeHtml(option)}">${escapeHtml(option)}</option>`).join("");
  if ([...select.options].some((option) => option.value === previous)) select.value = previous;
}

function updateExplorerOptionSets() {
  const asset = qs("explorer-asset")?.value ?? "stations";
  const state = qs("explorer-state")?.value ?? "all";
  const records = normalizedExplorerRecords(asset);
  const filteredByState = state === "all" ? records : records.filter((record) => record.state === state);
  const stateOptions = [...new Set(records.map((record) => record.state))].sort();
  const cityOptions = [...new Set(filteredByState.map((record) => record.city))].sort();
  const providerOptions = [...new Set(filteredByState.map((record) => record.provider))].sort();

  renderOptionList(qs("explorer-state"), stateOptions, "All covered states");
  if (state !== "all") qs("explorer-state").value = state;
  renderOptionList(qs("explorer-city"), cityOptions, "All covered cities");
  renderOptionList(qs("explorer-provider"), providerOptions, "All providers");
}

function createExplorerIcon(record) {
  const color = record.assetType === "service-centers"
    ? "#ffb067"
    : record.type.includes("DC")
      ? "#7af0cb"
      : "#d9ff6a";

  return window.L.divIcon({
    className: "",
    html: `<div style="width:15px;height:15px;border-radius:50%;background:${color};border:2px solid #061016;box-shadow:0 0 0 5px rgba(8,19,24,0.45);"></div>`,
    iconSize: [15, 15],
    iconAnchor: [7, 7],
  });
}

function renderExplorerMap(records) {
  if (!window.L || !explorerMap) return;
  explorerMarkers.forEach((marker) => marker.remove());
  explorerMarkers = [];
  explorerMarkerById = new Map();

  records.forEach((record) => {
    const marker = window.L.marker([record.lat, record.lng], { icon: createExplorerIcon(record) }).addTo(explorerMap);
    marker.bindPopup(`
      <div style="min-width:230px;font-family:Space Grotesk, sans-serif;">
        <strong style="display:block;margin-bottom:4px;">${escapeHtml(record.name)}</strong>
        <span style="display:block;color:#456;">${escapeHtml(record.city)}, ${escapeHtml(record.state)}</span>
        <span style="display:block;margin-top:8px;">${escapeHtml(record.type)} · ${escapeHtml(record.powerOrPhone)}</span>
        <span style="display:block;color:#456;">${escapeHtml(record.provider)} · ${escapeHtml(record.confidence)}</span>
        <a
          href="https://www.google.com/maps/dir/?api=1&destination=${record.lat},${record.lng}"
          target="_blank"
          rel="noreferrer"
          style="display:inline-block;margin-top:10px;padding:8px 12px;border-radius:999px;background:#0d1b23;color:#fff;text-decoration:none;"
        >Open navigation</a>
      </div>
    `);
    explorerMarkers.push(marker);
    explorerMarkerById.set(record.id, marker);
  });

  if (records.length) {
    const group = window.L.featureGroup(explorerMarkers);
    explorerMap.fitBounds(group.getBounds().pad(0.18));
  } else {
    explorerMap.setView([22.6, 79.1], 5);
  }
}

function filterExplorerRecords() {
  const asset = qs("explorer-asset")?.value ?? "stations";
  const state = qs("explorer-state")?.value ?? "all";
  const city = qs("explorer-city")?.value ?? "all";
  const provider = qs("explorer-provider")?.value ?? "all";
  const search = (qs("explorer-search")?.value ?? "").trim().toLowerCase();

  return normalizedExplorerRecords(asset).filter((record) => {
    if (state !== "all" && record.state !== state) return false;
    if (city !== "all" && record.city !== city) return false;
    if (provider !== "all" && record.provider !== provider) return false;
    if (!search) return true;
    const haystack = [record.name, record.state, record.district, record.city, record.provider, record.type]
      .join(" ")
      .toLowerCase();
    return haystack.includes(search);
  });
}

function applyExplorerFilters() {
  const records = filterExplorerRecords();
  const asset = qs("explorer-asset")?.value ?? "stations";
  const resultList = qs("explorer-results");
  const summary = qs("explorer-summary");
  const caption = qs("explorer-map-caption");
  const note = qs("explorer-coverage-note");

  renderExplorerMap(records);

  if (caption) {
    caption.textContent = `${records.length} ${asset === "stations" ? "charging" : "service"} records visible. Google Maps is used only as an optional navigation handoff.`;
  }

  if (note) {
    note.innerHTML = `
      <strong>${asset === "stations" ? "Pilot charging-site layer" : "Pilot OEM service-center layer"}</strong>
      <p>This explorer is a pilot deep layer. It is not a complete national street-level registry.</p>
    `;
  }

  if (summary) {
    const states = new Set(records.map((record) => record.state)).size;
    const providers = new Set(records.map((record) => record.provider)).size;
    const confidence = records.length ? [...new Set(records.map((record) => record.confidence))].join(", ") : "No records";
    summary.innerHTML = `
      <article class="metric-card">
        <span class="mini-label">Visible records</span>
        <strong class="metric-value">${formatNumber(records.length)}</strong>
      </article>
      <article class="metric-card">
        <span class="mini-label">States</span>
        <strong class="metric-value">${formatNumber(states)}</strong>
      </article>
      <article class="metric-card">
        <span class="mini-label">Providers</span>
        <strong class="metric-value">${formatNumber(providers)}</strong>
      </article>
      <article class="metric-card">
        <span class="mini-label">Confidence</span>
        <strong class="card-value">${escapeHtml(confidence)}</strong>
      </article>
    `;
  }

  if (resultList) {
    resultList.innerHTML = records.map((record) => `
      <article class="result-card" data-record-id="${escapeHtml(record.id)}">
        <div class="result-head">
          <strong>${escapeHtml(record.name)}</strong>
          ${badge(record.assetType === "stations" ? "charging" : "service", record.assetType === "stations" ? "mint" : "amber")}
        </div>
        <p>${escapeHtml(record.city)}, ${escapeHtml(record.district)}, ${escapeHtml(record.state)}</p>
        <div class="result-badges">
          ${badge(record.provider, "blue")}
          ${badge(record.type, "mint")}
          ${badge(record.confidence, statusColor(record.confidence))}
          ${layerBadge(record.layer)}
        </div>
        <p class="result-meta">Source: ${escapeHtml(record.source)} · as of ${escapeHtml(record.asOf)}</p>
        <div class="result-actions">
          <button class="result-action" type="button" data-focus-record="${escapeHtml(record.id)}">Focus on map</button>
          <a class="result-action" href="https://www.google.com/maps/dir/?api=1&destination=${record.lat},${record.lng}" target="_blank" rel="noreferrer">Navigate</a>
          <a class="result-action" href="${escapeHtml(record.sourceUrl)}" target="_blank" rel="noreferrer">Source</a>
        </div>
      </article>
    `).join("") || `<article class="stack-item"><p>No records match the current filters.</p></article>`;

    qsa("[data-focus-record]", resultList).forEach((button) => {
      button.addEventListener("click", () => {
        const marker = explorerMarkerById.get(button.dataset.focusRecord);
        const record = records.find((item) => item.id === button.dataset.focusRecord);
        if (!marker || !record) return;
        explorerMap.flyTo([record.lat, record.lng], 13, { duration: 0.7 });
        marker.openPopup();
      });
    });
  }
}

function initExplorerPage() {
  if (!qs("explorer-map") || !window.L) return;

  explorerMap = window.L.map("explorer-map", { zoomControl: false }).setView([22.6, 79.1], 5);
  window.L.control.zoom({ position: "bottomright" }).addTo(explorerMap);
  window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "&copy; OpenStreetMap contributors",
    maxZoom: 18,
  }).addTo(explorerMap);

  updateExplorerOptionSets();
  applyExplorerFilters();

  ["explorer-asset", "explorer-state"].forEach((id) => {
    qs(id)?.addEventListener("change", () => {
      updateExplorerOptionSets();
      applyExplorerFilters();
    });
  });

  ["explorer-city", "explorer-provider", "explorer-search"].forEach((id) => {
    qs(id)?.addEventListener(id === "explorer-search" ? "input" : "change", applyExplorerFilters);
  });

  qs("explorer-apply")?.addEventListener("click", applyExplorerFilters);
  qs("explorer-reset")?.addEventListener("click", () => {
    qs("explorer-asset").value = "stations";
    qs("explorer-state").value = "all";
    qs("explorer-search").value = "";
    updateExplorerOptionSets();
    applyExplorerFilters();
  });

  qs("explorer-locate")?.addEventListener("click", () => {
    if (!navigator.geolocation || !explorerMap) return;
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const coords = [position.coords.latitude, position.coords.longitude];
        if (userLocationMarker) userLocationMarker.remove();
        userLocationMarker = window.L.circleMarker(coords, {
          radius: 7,
          color: "#d9ff6a",
          fillColor: "#d9ff6a",
          fillOpacity: 0.9,
        }).addTo(explorerMap);
        explorerMap.flyTo(coords, 12, { duration: 0.8 });
      },
      () => {
        const note = qs("explorer-coverage-note");
        if (note) note.innerHTML = "<strong>Location unavailable</strong><p>Browser geolocation was blocked or unavailable.</p>";
      }
    );
  });

  const precision = qs("explorer-precision");
  if (precision) {
    precision.innerHTML = [
      ["Pilot precision", "Mapped points are curated pilot records, not proof of complete street-level India coverage."],
      ["Navigation handoff", "The app uses Google Maps links only after a user chooses navigation; Leaflet/OpenStreetMap remains the core map."],
      ["Future live layer", "Station-health reports, SOS events, and helper responses become live only when users generate them inside EVIQ."],
    ].map(([title, text]) => `<article class="stack-item"><strong>${escapeHtml(title)}</strong><p>${escapeHtml(text)}</p></article>`).join("");
  }
}

function populatePlannerRegions() {
  const type = qs("planner-region-type")?.value ?? "state";
  const regionSelect = qs("planner-region");
  if (!regionSelect) return;

  const views = type === "district" ? getDistrictViews() : getStateViews();
  regionSelect.innerHTML = `<option value="">Choose a region</option>` +
    views
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((view) => `<option value="${escapeHtml(view.regionId)}">${escapeHtml(view.name)}</option>`)
      .join("");
}

function getRegionView(type, regionId) {
  const views = type === "district" ? getDistrictViews() : getStateViews();
  return views.find((view) => view.regionId === regionId);
}

function buildPlannerOutput() {
  const type = qs("planner-region-type")?.value ?? "state";
  const regionId = qs("planner-region")?.value;
  const benchmark = Number(qs("planner-benchmark")?.value ?? 100);
  const scenario = qs("planner-scenario")?.value ?? "baseline";
  const priority = qs("planner-priority")?.value ?? "coverage";
  const view = getRegionView(type, regionId);
  if (!view) return null;

  const stationCount = type === "district" ? view.supply.stationCount : view.supply.totalStations;
  const baseGap = computeGap(view.demand.registrations, stationCount, benchmark);
  const growth = view.demand.yoyGrowth * scenarioMultiplier(scenario);
  const projectedRegistrations = Math.round(view.demand.registrations * (1 + growth / 100));
  const projectedGap = computeGap(projectedRegistrations, stationCount, benchmark);
  const candidateClusters = type === "district"
    ? view.demand.clusterHints
    : plannerReportMap.get(regionId)?.candidateClusters ?? [view.name];
  const serviceRecords = type === "district"
    ? serviceCenters.filter((record) => record.district === view.district)
    : serviceCenters.filter((record) => record.state === view.state);

  return {
    type,
    regionId,
    name: view.name,
    view,
    benchmark,
    scenario,
    priority,
    stationCount,
    baseGap,
    projectedGap,
    growth,
    projectedRegistrations,
    candidateClusters,
    serviceRecords,
    capacity: capacityRecommendation(projectedGap.severity, priority),
    recommendedStationCount: projectedGap.shortfall,
    assumptions: [
      "Demand is a scheduled/manual public-data snapshot, not live VAHAN streaming.",
      type === "district" ? "District output is pilot-grade and should not be presented as complete nationwide district coverage." : "State supply uses official public charger totals from the dated PIB annexure.",
      "Capacity recommendations are modelled planning bands, not grid-connection approvals.",
      "Service coverage comes from OEM locators and pilot curation, not a national service-center registry.",
    ],
    sourcesUsed: [
      view.demand.sourceUrl,
      type === "district" ? view.supply.sourceUrl : view.supply.sourceUrl,
      "https://evyatra.beeindia.gov.in/public-charge-stations/",
      "https://powermin.gov.in/sites/default/files/Guidelines_and_Standards_for_EVCI_dated_17_09_2024.pdf",
    ],
  };
}

function renderPlannerSummary(output) {
  const summary = qs("planner-summary");
  if (!summary) return;

  summary.innerHTML = `
    <p class="eyebrow">Planner report</p>
    <h3>${escapeHtml(output.name)}</h3>
    <p class="panel-caption">Region type: ${escapeHtml(output.type)} · Scenario: ${escapeHtml(output.scenario)} · Benchmark: 1:${output.benchmark}</p>
    <div class="metric-board compact-board">
      <article class="metric-card">
        <span class="mini-label">EV base</span>
        <strong class="metric-value">${formatCompact(output.view.demand.registrations)}</strong>
      </article>
      <article class="metric-card">
        <span class="mini-label">Public chargers</span>
        <strong class="metric-value">${formatNumber(output.stationCount)}</strong>
      </article>
      <article class="metric-card">
        <span class="mini-label">Current ratio</span>
        <strong class="metric-value">1:${output.baseGap.evPerStation}</strong>
      </article>
      <article class="metric-card">
        <span class="mini-label">Projected shortfall</span>
        <strong class="metric-value">${formatNumber(output.recommendedStationCount)}</strong>
      </article>
    </div>
    <div class="result-badges">
      ${badge(output.projectedGap.severity, severityColor(output.projectedGap.severity))}
      ${badge(output.view.demand.confidence, statusColor(output.view.demand.confidence))}
      ${layerBadge("model_outputs")}
    </div>
  `;
}

function renderPlannerRecommendation(output) {
  const recommendation = qs("planner-recommendation");
  if (!recommendation) return;

  recommendation.innerHTML = `
    <p class="eyebrow">Recommendation</p>
    <h3>${formatNumber(output.recommendedStationCount)} additional public charger sites to reach the selected projected benchmark.</h3>
    <div class="stack-list">
      <article class="stack-item">
        <strong>Capacity band</strong>
        <p>${escapeHtml(output.capacity)}</p>
      </article>
      <article class="stack-item">
        <strong>Candidate clusters</strong>
        <p>${escapeHtml(output.candidateClusters.join(", "))}</p>
      </article>
      <article class="stack-item">
        <strong>Service-center visibility</strong>
        <p>${output.serviceRecords.length ? `${output.serviceRecords.length} curated service records in this region scope.` : "No curated service-center record in the current pilot layer."}</p>
      </article>
      <article class="stack-item">
        <strong>Assumptions</strong>
        <p>${output.assumptions.map(escapeHtml).join("<br>")}</p>
      </article>
      <article class="stack-item">
        <strong>Sources used</strong>
        <p>${output.sourcesUsed.map((source) => `<a href="${escapeHtml(source)}" target="_blank" rel="noreferrer">${escapeHtml(source)}</a>`).join("<br>")}</p>
      </article>
    </div>
  `;
}

function renderPlannerChart(output) {
  const historical = monthlyFlowSeries(output.view.demand.registrations, output.view.demand.yoyGrowth, 0.78);
  const forecast = monthlyFlowSeries(output.view.demand.registrations, output.view.demand.yoyGrowth, scenarioMultiplier(output.scenario));
  const labels = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"];

  createOrUpdateChart("planner-forecast-chart", {
    type: "line",
    data: {
      labels,
      datasets: [
        {
          label: "Current monthly flow",
          data: historical,
          borderColor: "#7dc2ff",
          backgroundColor: "rgba(125, 194, 255, 0.12)",
          fill: true,
          tension: 0.28,
        },
        {
          label: `${output.scenario} projection`,
          data: forecast,
          borderColor: "#d9ff6a",
          backgroundColor: "rgba(217, 255, 106, 0.12)",
          fill: true,
          borderDash: [6, 6],
          tension: 0.28,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        x: { grid: { color: "rgba(198, 231, 242, 0.05)" } },
        y: { grid: { color: "rgba(198, 231, 242, 0.08)" } },
      },
    },
  });
}

async function renderPlannerLog(output) {
  const log = qs("planner-log");
  if (!log) return;
  log.innerHTML = "";

  const steps = [
    ["source_lookup", `Loaded ${formatCompact(output.view.demand.registrations)} EV registrations and ${formatNumber(output.stationCount)} charger supply records.`],
    ["gap_score", `Current pressure is 1:${output.baseGap.evPerStation}; projected pressure status is ${output.projectedGap.severity}.`],
    ["forecast", `Scenario-adjusted growth is ${output.growth.toFixed(1)}%, projecting ${formatCompact(output.projectedRegistrations)} EVs.`],
    ["site_shortlist", `Candidate clusters: ${output.candidateClusters.join(", ")}.`],
    ["capacity_estimator", `Recommended capacity band: ${output.capacity}.`],
  ];

  for (const [label, text] of steps) {
    const item = document.createElement("article");
    item.className = "audit-item audit-state-running";
    item.innerHTML = `<span class="audit-label">${escapeHtml(label)}</span><p>${escapeHtml(text)}</p>`;
    log.appendChild(item);
    await wait(160);
    item.className = "audit-item audit-state-complete";
  }
}

async function runPlanner() {
  const output = buildPlannerOutput();
  if (!output) {
    window.alert("Choose a region first.");
    return;
  }

  currentPlannerOutput = output;
  renderPlannerSummary(output);
  renderPlannerRecommendation(output);
  renderPlannerChart(output);
  await renderPlannerLog(output);
}

function buildPlannerText(output) {
  return [
    "EVIQ Planner Recommendation",
    `Region: ${output.name}`,
    `Region type: ${output.type}`,
    `Benchmark: 1 public charger per ${output.benchmark} EVs`,
    `Scenario: ${output.scenario}`,
    `Policy priority: ${output.priority}`,
    "",
    `EV base: ${formatNumber(output.view.demand.registrations)}`,
    `Current charger supply: ${formatNumber(output.stationCount)}`,
    `Current EV-per-station ratio: 1:${output.baseGap.evPerStation}`,
    `Projected EV base: ${formatNumber(output.projectedRegistrations)}`,
    `Recommended additional charger sites: ${formatNumber(output.recommendedStationCount)}`,
    `Capacity recommendation: ${output.capacity}`,
    `Candidate clusters: ${output.candidateClusters.join(", ")}`,
    "",
    "Assumptions:",
    ...output.assumptions.map((item) => `- ${item}`),
    "",
    "Sources:",
    ...output.sourcesUsed.map((item) => `- ${item}`),
  ].join("\n");
}

function downloadText(filename, text) {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function initPlannerPage() {
  if (!qs("planner-region-type")) return;
  populatePlannerRegions();
  qs("planner-region-type")?.addEventListener("change", populatePlannerRegions);
  qs("planner-run")?.addEventListener("click", runPlanner);
  qs("planner-download")?.addEventListener("click", () => {
    if (!currentPlannerOutput) {
      window.alert("Run the planner first.");
      return;
    }
    downloadText("eviq-planner-recommendation.txt", buildPlannerText(currentPlannerOutput));
  });
}

function matchRegion(text) {
  const stateViews = getStateViews().map((view) => ({ ...view, searchable: view.name.toLowerCase() }));
  const districtViews = getDistrictViews().map((view) => ({ ...view, searchable: view.district.toLowerCase() }));
  const all = [...districtViews, ...stateViews].sort((a, b) => b.searchable.length - a.searchable.length);
  return all.find((view) => text.includes(view.searchable));
}

function executeAssistantCommand(rawCommand) {
  const text = rawCommand.trim().toLowerCase();
  const audit = [];

  if (!text) {
    return {
      message: "Type a command such as 'show Delhi pressure' or 'explain data layers'.",
      audit: ["input_router: no command text received"],
    };
  }

  if (text.includes("open") || text.includes("go to")) {
    const routes = [
      ["signals", "signals.html"],
      ["explorer", "explorer.html"],
      ["map", "explorer.html"],
      ["planner", "planner.html"],
      ["report", "report.html"],
    ];
    const match = routes.find(([word]) => text.includes(word));
    if (match) {
      return {
        message: `Opening ${match[0]}.`,
        audit: ["route_to_page: matched explicit navigation command"],
        navigate: match[1],
      };
    }
  }

  if (text.includes("layer") || text.includes("source honesty") || text.includes("truth")) {
    audit.push("source_lookup: loaded DATA_CATALOG.layers");
    return {
      message: DATA_CATALOG.layers.map((layer) => `${layer.label}: ${layer.description}`).join("<br><br>"),
      audit,
    };
  }

  const region = matchRegion(text);
  if ((text.includes("pressure") || text.includes("gap") || text.includes("plan")) && region) {
    const stationCount = region.regionType === "district" ? region.supply.stationCount : region.supply.totalStations;
    const gap = computeGap(region.demand.registrations, stationCount, 100);
    audit.push("source_lookup: matched region demand and supply");
    audit.push("gap_score: computed EV-per-station benchmark pressure");
    return {
      message: `${region.name} pressure is 1:${gap.evPerStation}. Severity: ${gap.severity}. Shortfall to the 1:100 benchmark: ${formatNumber(gap.shortfall)} public charger sites.`,
      audit,
    };
  }

  if (text.includes("forecast") && region) {
    const projected = Math.round(region.demand.registrations * (1 + region.demand.yoyGrowth / 100));
    audit.push("source_lookup: matched region demand snapshot");
    audit.push("forecast: applied baseline annual growth projection");
    return {
      message: `${region.name} baseline forecast projects ${formatCompact(projected)} EV registrations after 12 months, from a current base of ${formatCompact(region.demand.registrations)}.`,
      audit,
    };
  }

  if (text.includes("service")) {
    const matched = serviceCenters.filter((record) => {
      const haystack = [record.name, record.brand, record.city, record.district, record.state].join(" ").toLowerCase();
      return text.split(/\s+/).some((word) => word.length > 3 && haystack.includes(word));
    });
    audit.push("explorer_search: searched pilot OEM service-center registry");
    return {
      message: matched.length
        ? `Found ${matched.length} matching service-center record(s): ${matched.slice(0, 5).map((item) => item.name).join(", ")}.`
        : "No matching service-center record in the current pilot registry. This does not mean the city has no service center; it means EVIQ has not curated it yet.",
      audit,
    };
  }

  if (text.includes("station") || text.includes("charger")) {
    const matched = pilotStations.filter((record) => {
      const haystack = [record.name, record.operator, record.city, record.district, record.state].join(" ").toLowerCase();
      return text.split(/\s+/).some((word) => word.length > 3 && haystack.includes(word));
    });
    audit.push("explorer_search: searched pilot charging-site layer");
    return {
      message: matched.length
        ? `Found ${matched.length} matching pilot charging record(s): ${matched.slice(0, 5).map((item) => item.name).join(", ")}.`
        : "No matching pilot charging record. Use the Explorer page for the current curated map layer.",
      audit,
    };
  }

  audit.push("assistant_router: no specific tool match");
  return {
    message: "Current commands: open pages, explain data layers, show region pressure, forecast a region, search service centers, or search pilot charging records.",
    audit,
  };
}

function renderAssistantAudit(audit) {
  const container = qs("assistant-audit");
  if (!container) return;
  container.innerHTML = audit.map((item) => `
    <article class="audit-item audit-state-complete">
      <span class="audit-label">${escapeHtml(item.split(":")[0])}</span>
      <p>${escapeHtml(item)}</p>
    </article>
  `).join("");
}

function initAssistantPage() {
  if (!qs("assistant-input")) return;

  const examples = qs("assistant-examples");
  if (examples) {
    examples.innerHTML = assistantExamples.map((example) => `
      <button class="example-pill" type="button" data-command="${escapeHtml(example)}">${escapeHtml(example)}</button>
    `).join("");
    qsa("[data-command]", examples).forEach((button) => {
      button.addEventListener("click", () => {
        qs("assistant-input").value = button.dataset.command;
      });
    });
  }

  const tools = qs("assistant-tools");
  if (tools) {
    tools.innerHTML = assistantTools.map((tool) => `
      <article class="tool-item">
        <strong>${escapeHtml(tool.id)}</strong>
        <span>${escapeHtml(tool.text)}</span>
      </article>
    `).join("");
  }

  const output = qs("assistant-output");
  const setOutput = (message) => {
    if (output) output.innerHTML = message;
  };
  setOutput("Assistant ready. Try 'show Delhi pressure' or 'explain data layers'.");
  renderAssistantAudit(["assistant_boot: local deterministic command surface ready"]);

  qs("assistant-run")?.addEventListener("click", () => {
    const result = executeAssistantCommand(qs("assistant-input").value);
    setOutput(result.message);
    renderAssistantAudit(result.audit);
    if (result.navigate) window.setTimeout(() => { window.location.href = result.navigate; }, 450);
  });

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const voiceButton = qs("assistant-voice");
  if (!SpeechRecognition || !voiceButton) {
    if (voiceButton) voiceButton.disabled = true;
    return;
  }

  const recognition = new SpeechRecognition();
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;

  voiceButton.addEventListener("click", () => {
    recognition.lang = qs("assistant-language")?.value ?? "en-IN";
    recognition.start();
    setOutput("Listening. Browser speech recognition controls the microphone permission prompt.");
  });

  recognition.addEventListener("result", (event) => {
    const transcript = event.results[0][0].transcript;
    qs("assistant-input").value = transcript;
    const result = executeAssistantCommand(transcript);
    setOutput(`<strong>Heard:</strong> ${escapeHtml(transcript)}<br><br>${result.message}`);
    renderAssistantAudit(result.audit);
    if (result.navigate) window.setTimeout(() => { window.location.href = result.navigate; }, 650);
  });

  recognition.addEventListener("error", (event) => {
    setOutput(`Voice input error: ${escapeHtml(event.error)}. Typed commands still work.`);
  });
}

function renderReportPage() {
  const brand = qs("report-brand");
  if (brand) {
    brand.innerHTML = [
      ["Academic title", DATA_CATALOG.brand.academicTitle],
      ["Product brand", DATA_CATALOG.brand.productName],
      ["One-line position", "An India-focused EV intelligence platform for drivers and public/private planners."],
      ["Differentiation", "It combines driver discovery, planner-side gap analysis, capacity guidance, and strict source honesty."],
    ].map(([title, text]) => `<article class="stack-item"><strong>${escapeHtml(title)}</strong><p>${escapeHtml(text)}</p></article>`).join("");
  }

  const architecture = qs("report-architecture");
  if (architecture) {
    const items = [
      ["Signal layer", "Official facts, policy releases, limitations, and dated public references."],
      ["Driver layer", "Pilot station and service discovery with map navigation handoff."],
      ["Planning layer", "Demand snapshots, charger supply, gap scoring, scenario forecasting, and capacity bands."],
      ["Assistant layer", "A traceable command surface that calls deterministic tools before explaining anything."],
      ["Automation layer", "A Python generator and weekly workflow that emits consistent JS/JSON data artifacts."],
    ];
    architecture.innerHTML = items.map(([title, text]) => `<article class="stack-item"><strong>${escapeHtml(title)}</strong><p>${escapeHtml(text)}</p></article>`).join("");
  }

  const layers = qs("report-layers");
  if (layers) {
    layers.innerHTML = DATA_CATALOG.layers.map((layer) => `
      <article class="stack-item">
        <strong>${escapeHtml(layer.label)}</strong>
        <p>${escapeHtml(layer.description)} Cadence: ${escapeHtml(layer.cadence)}. Coverage: ${escapeHtml(layer.coverage)}.</p>
      </article>
    `).join("");
  }

  const assumptions = qs("report-assumptions");
  if (assumptions) {
    const items = [
      "All-India state intelligence is available; nationwide street-level completeness is not claimed.",
      "VAHAN demand ingestion is scheduled/manual because public extraction is constrained.",
      "Live means platform-native future events such as station reports, SOS requests, and helper responses.",
      "Service-center coverage is pilot-grade and must expose brand/source confidence.",
      "SOS/helper marketplace is a post-semester phase.",
    ];
    assumptions.innerHTML = items.map((item) => `<article class="stack-item"><p>${escapeHtml(item)}</p></article>`).join("");
  }

  const datasets = qs("report-datasets");
  if (datasets) {
    datasets.innerHTML = DATA_CATALOG.datasets.map((dataset) => `
      <article class="table-row">
        <div class="table-topline">
          <strong>${escapeHtml(dataset.label)}</strong>
          ${layerBadge(dataset.layer)}
        </div>
        <div class="table-meta">
          <span>${escapeHtml(dataset.coverage)}</span>
          <span>${escapeHtml(dataset.cadence)}</span>
        </div>
      </article>
    `).join("");
  }

  const sources = qs("report-sources");
  if (sources) {
    const items = [
      ...officialSignals.map((signal) => ({
        title: signal.label,
        detail: `${signal.sourceLabel} · ${signal.asOf}`,
        url: signal.url,
      })),
      ...policyReferences.map((item) => ({
        title: item.title,
        detail: `${item.sourceLabel} · ${item.asOf}`,
        url: item.url,
      })),
      ...limitations.map((item) => ({
        title: item.title,
        detail: `${item.sourceLabel} · ${item.asOf}`,
        url: item.url,
      })),
    ];
    sources.innerHTML = items.map((item) => `
      <a class="stack-item" href="${escapeHtml(item.url)}" target="_blank" rel="noreferrer">
        <strong>${escapeHtml(item.title)}</strong>
        <p>${escapeHtml(item.detail)}</p>
      </a>
    `).join("");
  }

  qs("report-download")?.addEventListener("click", () => {
    const text = [
      "EVIQ / EV Charging Infrastructure: Predict, Plan, Deploy",
      "",
      "Position:",
      "An India-focused EV intelligence platform for drivers and public/private planners.",
      "",
      "Core layers:",
      ...DATA_CATALOG.layers.map((layer) => `- ${layer.label}: ${layer.description}`),
      "",
      "Critical assumptions:",
      "- All-India state intelligence is available; nationwide street-level completeness is not claimed.",
      "- VAHAN ingestion is scheduled/manual, not a live streaming feed.",
      "- SOS/helper workflows are future platform-native events.",
      "",
      "Generated data date:",
      DATA_CATALOG.generatedAt,
    ].join("\n");
    downloadText("eviq-report-summary.txt", text);
  });
}

function init() {
  setupChartDefaults();
  setActiveNav();
  initMenu();
  initReveal();
  initInstallPrompt();
  initServiceWorker();
  buildFooterLinks();

  switch (document.body.dataset.page) {
    case "home":
      renderHomePage();
      break;
    case "signals":
      renderSignalsPage();
      break;
    case "explorer":
      initExplorerPage();
      break;
    case "planner":
      initPlannerPage();
      break;
    case "assistant":
      initAssistantPage();
      break;
    case "report":
      renderReportPage();
      break;
    default:
      break;
  }

  initReveal();

  console.info("EVIQ initialized", {
    page: document.body.dataset.page,
    generatedAt: DATA_CATALOG.generatedAt,
    officialSignals: officialSignals.length,
    stateSupply: stateSupply.length,
    pilotStations: pilotStations.length,
    serviceCenters: serviceCenters.length,
  });
}

init();
