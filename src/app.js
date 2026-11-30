// Create a separate layer for river stations.
const riverStations = L.layerGroup().addTo(map);

// Display loading progress above the map.
const statusMessage = document.createElement("p");
statusMessage.style.cssText =
  "padding: 10px 20px; margin: 0; background: #eef5ee;";
statusMessage.setAttribute("role", "status");

document.querySelector("header").after(statusMessage);

async function loadRiverStations() {
  statusMessage.textContent = "Loading river stations...";

  const url =
    "https://environment.data.gov.uk/flood-monitoring/id/stations" +
    "?parameter=level&lat=52.4862&long=-1.8904" +
    "&dist=30&_limit=500";

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);

  try {
    const response = await fetch(url, {
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error("Source returned HTTP " + response.status);
    }

    const data = await response.json();

    if (!Array.isArray(data.items)) {
      throw new Error("Unexpected source data format");
    }

    riverStations.clearLayers();
    const locations = [];

    for (const station of data.items) {
      // Skip records without valid geographic coordinates.
      if (
        !Number.isFinite(station.lat) ||
        !Number.isFinite(station.long)
      ) {
        continue;
      }

      const popup = document.createElement("div");

      const title = document.createElement("strong");
      title.textContent = Array.isArray(station.label)
        ? station.label.join(", ")
        : station.label || "Unnamed station";

      const river = document.createElement("p");
      river.textContent =
        "River: " + (station.riverName || "Not supplied");

      const reference = document.createElement("p");
      reference.textContent =
        "Station reference: " +
        (station.stationReference || "Not supplied");

      const note = document.createElement("p");
note.textContent = "Click this station to load its latest reading.";

let readingLoaded = false;

// A station may have several measurement types.
const measures = Array.isArray(station.measures)
  ? station.measures
  : station.measures
    ? [station.measures]
    : [];

// Prefer the stage-level measurement.
const measure =
  measures.find(item =>
    item.parameter === "level" && item.qualifier === "Stage"
  ) ||
  measures.find(item => item.parameter === "level");

// Load a reading when this station's pop-up opens.
async function showLatestReading() {
  if (readingLoaded) return;

  if (!measure || !measure["@id"]) {
    note.textContent = "No water-level measurement is available.";
    return;
  }

  note.textContent = "Loading latest available reading...";

  const readingController = new AbortController();
  const readingTimeout = setTimeout(
    () => readingController.abort(),
    20000
  );

  try {
    const measureUrl = new URL(measure["@id"]);

    // Accept only the expected official source.
    if (measureUrl.hostname !== "environment.data.gov.uk") {
      throw new Error("Unexpected measurement source");
    }

    measureUrl.protocol = "https:";
    measureUrl.pathname += "/readings";
    measureUrl.search = "?latest";

    const response = await fetch(measureUrl, {
      signal: readingController.signal
    });

    if (!response.ok) {
      throw new Error("Source returned HTTP " + response.status);
    }

    const result = await response.json();
    const reading = Array.isArray(result.items)
      ? result.items[0]
      : null;

    if (!reading || !Number.isFinite(reading.value)) {
      note.textContent = "No valid reading was returned.";
      return;
    }

    const time = new Date(reading.dateTime);
    const timeText = Number.isNaN(time.getTime())
      ? "Time unavailable"
      : time.toLocaleString("en-GB", {
          timeZone: "Europe/London"
        }) + " UK time";

    note.style.whiteSpace = "pre-line";
    note.textContent =
      "Latest available level: " +
      reading.value + " " + (measure.unitName || "(unit unavailable)") +
      "\nObserved: " + timeText +
      "\nMeasurement: " + (measure.qualifier || "Not supplied") +
      "\nSource: Environment Agency" +
      "\nThis reading alone does not indicate flood risk.";

    readingLoaded = true;
  } catch (error) {
    note.textContent =
      "Reading unavailable. " +
      (error.name === "AbortError"
        ? "The request timed out."
        : error.message);
  } finally {
    clearTimeout(readingTimeout);
  }
}

      popup.append(title, river, reference, note);

      L.circleMarker([station.lat, station.long], {
        radius: 7,
        color: "#ffffff",
        weight: 2,
        fillColor: "#2478a5",
        fillOpacity: 0.9
      })
        .addTo(riverStations)
        .bindPopup(popup)
.on("popupopen", showLatestReading);

      locations.push([station.lat, station.long]);
    }

    if (locations.length > 0) {
      map.fitBounds(locations, {
        padding: [30, 30],
        maxZoom: 12
      });
    }

    statusMessage.textContent =
      locations.length +
      " river stations loaded from the Environment Agency.";

    map.invalidateSize();
  } catch (error) {
    statusMessage.textContent =
      "Could not load river stations. " +
      (error.name === "AbortError"
        ? "The request timed out."
        : error.message);

    console.error(error);
  } finally {
    clearTimeout(timeout);
  }
}

loadRiverStations();
// FLOOD WARNINGS — separate from river-level measurements.
const floodWarnings = L.layerGroup().addTo(map);

// Activate the existing flood-warning control.
const floodLabel = [...document.querySelectorAll("label.layer")]
  .find(label =>
    label.querySelector("strong")?.textContent.trim() ===
    "Flood warnings"
  );

const floodToggle = floodLabel.querySelector("input");
const floodStatus = floodLabel.querySelector("small");

floodLabel.classList.remove("pending");
floodToggle.disabled = false;
floodToggle.checked = true;
floodStatus.setAttribute("role", "status");

floodToggle.addEventListener("change", () => {
  if (floodToggle.checked) {
    floodWarnings.addTo(map);
  } else {
    map.removeLayer(floodWarnings);
  }
});

// Colours represent the official warning severity,
// not a risk estimate calculated by EcoMap.
const floodColours = {
  1: "#8b1538",
  2: "#dc2626",
  3: "#d97706"
};

const floodNames = {
  1: "Severe flood warning",
  2: "Flood warning",
  3: "Flood alert"
};

// Add the flood legend beneath the existing river legend.
const floodLegend = document.createElement("section");
floodLegend.className = "panel";

const floodHeading = document.createElement("h2");
floodHeading.className = "section-title";
floodHeading.textContent = "Flood-warning colours";
floodLegend.append(floodHeading);

for (const level of [1, 2, 3]) {
  const row = document.createElement("p");
  row.className = "legend-row";

  const swatch = document.createElement("span");
  swatch.className = "dot";
  swatch.style.background = floodColours[level];
  swatch.setAttribute("aria-hidden", "true");

  const text = document.createElement("span");
  text.textContent = floodNames[level];

  row.append(swatch, text);
  floodLegend.append(row);
}

document.querySelector("aside").append(floodLegend);

// Timeout and HTTP checks for each request.
async function fetchFloodJSON(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);

  try {
    const response = await fetch(url, {
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error("HTTP " + response.status);
    }

    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function loadFloodWarnings() {
  floodStatus.textContent = "Loading warnings within 30 km...";

  try {
    const result = await fetchFloodJSON(
      "https://environment.data.gov.uk/flood-monitoring/id/floods" +
      "?lat=52.4862&long=-1.8904&dist=30&_limit=500"
    );

    if (!Array.isArray(result.items)) {
      throw new Error("Unexpected warning data format");
    }

    // Level 4 means a warning is no longer in force.
    const active = result.items.filter(item =>
      [1, 2, 3].includes(Number(item.severityLevel))
    );

    floodWarnings.clearLayers();

    const checkedAt = new Date().toLocaleString("en-GB", {
      timeZone: "Europe/London"
    });

    if (active.length === 0) {
      floodStatus.textContent =
        "No active warnings returned for this search. " +
        "Checked: " + checkedAt + " UK time. " +
        "This does not establish that there is no flood risk.";
      return;
    }

    let mapped = 0;
    let failed = 0;

    for (const warning of active) {
      try {
        const areaID =
          warning.floodAreaID ||
          warning.floodArea?.notation;

        if (!areaID) {
          throw new Error("Missing flood-area identifier");
        }

        const geometry = await fetchFloodJSON(
          "https://environment.data.gov.uk/flood-monitoring/" +
          "id/floodAreas/" +
          encodeURIComponent(areaID) +
          "/polygon"
        );

        if (!geometry || ![
          "FeatureCollection", "Feature",
          "Polygon", "MultiPolygon", "GeometryCollection"
        ].includes(geometry.type)) {
          throw new Error("Unexpected area geometry");
        }

        const popup = document.createElement("div");

        const title = document.createElement("strong");
        title.textContent =
          warning.description || "Flood-warning area";

        function addDetail(label, value) {
          const line = document.createElement("p");
          line.textContent = label + ": " + value;
          popup.append(line);
        }

        popup.append(title);

        const level = Number(warning.severityLevel);

        addDetail("Status", floodNames[level]);
        addDetail(
          "River / sea",
          warning.floodArea?.riverOrSea || "Not supplied"
        );

        const changed = new Date(warning.timeMessageChanged);
        addDetail(
          "Message updated",
          Number.isNaN(changed.getTime())
            ? "Not supplied"
            : changed.toLocaleString("en-GB", {
                timeZone: "Europe/London"
              }) + " UK time"
        );

        if (warning.message) {
          addDetail("Agency message", warning.message);
        }

        addDetail("Source", "Environment Agency");
        addDetail("Fetched", checkedAt + " UK time");

        const officialLink = document.createElement("a");
        officialLink.href =
          "https://check-for-flooding.service.gov.uk/";
        officialLink.target = "_blank";
        officialLink.rel = "noopener noreferrer";
        officialLink.textContent = "Check official flood information";
        popup.append(officialLink);

        L.geoJSON(geometry, {
          style: {
            color: floodColours[level],
            fillColor: floodColours[level],
            weight: 2,
            fillOpacity: 0.25
          }
        })
          .bindPopup(popup)
          .addTo(floodWarnings);

        mapped++;
      } catch (error) {
        failed++;
        console.error("Flood-area loading failed:", error);
      }
    }

    floodStatus.textContent =
      active.length + " active warnings returned; " +
      mapped + " areas mapped. " +
      (failed ? failed + " boundaries unavailable. " : "") +
      "Checked: " + checkedAt + " UK time.";

  } catch (error) {
    floodStatus.textContent =
      "Flood warnings unavailable. " +
      (error.name === "AbortError"
        ? "Request timed out."
        : error.message);

    console.error(error);
  }
}

loadFloodWarnings();
// AIR QUALITY — modelled concentrations, not station observations.
const airLayer = L.layerGroup().addTo(map);

map.createPane("airPane");
map.getPane("airPane").style.zIndex = 350;

const airLabel = [...document.querySelectorAll("label.layer")]
  .find(label =>
    label.querySelector("strong")?.textContent.trim() === "Air quality"
  );

const airToggle = airLabel.querySelector("input");
const airStatus = airLabel.querySelector("small");
const pollutantSelect = document.getElementById("pollutant");

airLabel.classList.remove("pending");
airToggle.disabled = false;
airToggle.checked = true;
airStatus.setAttribute("role", "status");

pollutantSelect.disabled = false;
document.querySelector('label[for="pollutant"]').textContent =
  "Select a modelled pollutant";

airToggle.addEventListener("change", () => {
  if (airToggle.checked) airLayer.addTo(map);
  else map.removeLayer(airLayer);
});

// Hourly concentration bands documented by Open-Meteo.
// These are European bands, not the UK DAQI.
const airParameters = {
  pm25: {
    variable: "pm2_5",
    name: "PM₂.₅",
    limits: [5, 15, 50, 90, 140]
  },
  pm10: {
    variable: "pm10",
    name: "PM₁₀",
    limits: [15, 45, 120, 195, 270]
  },
  no2: {
    variable: "nitrogen_dioxide",
    name: "NO₂",
    limits: [10, 25, 60, 100, 150]
  },
  o3: {
    variable: "ozone",
    name: "O₃",
    limits: [60, 100, 120, 160, 180]
  }
};

const airColours = [
  "#50b8a6", "#91c95b", "#e6ca39",
  "#ed8936", "#da414b", "#853b85"
];

const airBandNames = [
  "Good", "Fair", "Moderate",
  "Poor", "Very poor", "Extremely poor"
];

const airLegend = document.createElement("section");
airLegend.className = "panel";
document.querySelector("aside").append(airLegend);

let airSamples = [];
let airFetchedAt = "";

function airBand(value, limits) {
  const index = limits.findIndex(limit => value <= limit);
  return index === -1 ? 5 : index;
}

function drawAirQuality() {
  airLayer.clearLayers();
  airLegend.replaceChildren();

  const parameter = airParameters[pollutantSelect.value];

  const heading = document.createElement("h2");
  heading.className = "section-title";
  heading.textContent = "Overall European AQI";
const aqiLimits = [20, 40, 60, 80, 100];
  airLegend.append(heading);

  airColours.forEach((colour, index) => {
    const row = document.createElement("p");
    row.className = "legend-row";

    const swatch = document.createElement("span");
    swatch.className = "dot";
    swatch.style.background = colour;
    swatch.setAttribute("aria-hidden", "true");

    const text = document.createElement("span");
    const lower = index === 0 ? 0 : aqiLimits[index - 1];
const upper = aqiLimits[index];

    text.textContent =
      airBandNames[index] + ": " +
      (index === 0
        ? "0–" + upper
        : upper !== undefined
          ? ">" + lower + "–" + upper
          : ">" + lower);

    row.append(swatch, text);
    airLegend.append(row);
  });

  const explanation = document.createElement("p");
  explanation.className = "note";
  explanation.textContent =
  "Colours show overall European AQI, a unitless index. " +
  "The pollutant selector changes the concentration shown " +
  "in pop-ups; map colours remain based on overall AQI. " +
  "Shading represents regional model estimates, not sensors. " +
  "Display tiles are not official model-cell boundaries.";
  airLegend.append(explanation);

  let available = 0;

  for (const sample of airSamples) {
    const value = sample.data.current?.[parameter.variable];
const aqi = sample.data.current?.european_aqi;

if (
  !Number.isFinite(value) || value < 0 ||
  !Number.isFinite(aqi) || aqi < 0
) continue;

available++;
const band = airBand(aqi, [20, 40, 60, 80, 100]);

    const popup = document.createElement("div");

    const title = document.createElement("strong");
    title.textContent =
      parameter.name + ": " + value.toFixed(1) + " µg/m³";
    popup.append(title);

    function detail(text) {
      const line = document.createElement("p");
      line.textContent = text;
      popup.append(line);
    }

    detail("Overall European AQI: " + aqi.toFixed(0));
detail("AQI category: " + airBandNames[band]);
detail("Map colour represents overall AQI.");
    detail("Data type: CAMS European model estimate");

    const timestamp = sample.data.current?.time;
    detail(
      "Model valid time: " +
      (Number.isFinite(timestamp)
        ? new Date(timestamp * 1000).toLocaleString("en-GB", {
            timeZone: "Europe/London"
          }) + " UK time"
        : "Unavailable")
    );

    detail("Fetched: " + airFetchedAt + " UK time");
    detail("Sample location: " +
      sample.lat.toFixed(4) + ", " + sample.lon.toFixed(4));
    detail(
      "Display tile represents a sampled regional estimate, " +
      "not measured conditions throughout this square."
    );

    const source = document.createElement("a");
    source.href = "https://open-meteo.com/en/docs/air-quality-api";
    source.target = "_blank";
    source.rel = "noopener noreferrer";
    source.textContent = "Source: CAMS via Open-Meteo";
    popup.append(source);

    L.rectangle(
      [
        [sample.lat - 0.05, sample.lon - 0.05],
        [sample.lat + 0.05, sample.lon + 0.05]
      ],
      {
       pane: "airPane",
stroke: false,
fillColor: airColours[band],
fillOpacity: 0.40
      }
    )
      .bindPopup(popup)
      .addTo(airLayer);
  }

  if (airSamples.length) {
    airStatus.textContent =
      available + " of " + airSamples.length +
      " sample tiles available · " + parameter.name +
      " · modelled data. Missing values are unshaded.";
  }
}

pollutantSelect.addEventListener("change", drawAirQuality);

async function loadAirQuality() {
  airStatus.textContent = "Loading modelled air quality...";

  // A 5 × 5 sampling grid around Birmingham.
  const points = [];

 for (let row = -4; row <= 4; row++) {
  for (let column = -6; column <= 6; column++) {
      points.push({
        lat: Number((52.4862 + row * 0.1).toFixed(4)),
        lon: Number((-1.8904 + column * 0.1).toFixed(4))
      });
    }
  }

  const query = new URLSearchParams({
    latitude: points.map(point => point.lat).join(","),
    longitude: points.map(point => point.lon).join(","),
    current: "european_aqi,pm2_5,pm10,nitrogen_dioxide,ozone",
    domains: "cams_europe",
    timeformat: "unixtime",
    timezone: "GMT"
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);

  try {
    const response = await fetch(
      "https://air-quality-api.open-meteo.com/v1/air-quality?" +
      query.toString(),
      { signal: controller.signal }
    );

    if (!response.ok) {
      throw new Error("Source returned HTTP " + response.status);
    }

    const result = await response.json();

    if (!Array.isArray(result) || result.length !== points.length) {
      throw new Error("Unexpected air-quality response");
    }

    airFetchedAt = new Date().toLocaleString("en-GB", {
      timeZone: "Europe/London"
    });

    airSamples = points.map((point, index) => ({
      ...point,
      data: result[index]
    }));

    drawAirQuality();
  } catch (error) {
    airStatus.textContent =
      "Air quality unavailable. " +
      (error.name === "AbortError"
        ? "Request timed out."
        : error.message);

    console.error(error);
  } finally {
    clearTimeout(timer);
  }
}

map.attributionControl.addAttribution(
  '<a href="https://open-meteo.com/">Open-Meteo</a> · ' +
  '<a href="https://atmosphere.copernicus.eu/">CAMS</a>'
);

drawAirQuality();
loadAirQuality();
