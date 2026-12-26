const autoClassKeys = [
  "amenity",
  "shop",
  "highway",
  "building",
  "landuse",
  "natural",
  "waterway",
  "railway",
  "leisure",
  "tourism",
  "healthcare",
  "office",
  "craft",
  "boundary",
  "place",
  "route",
  "public_transport"
];

export const typeFilterValues = ["node", "way", "relation"];
export const geometryFilterValues = ["Point", "LineString", "Polygon"];
const mib = 1024 * 1024;

export function normalizeMany(values) {
  return values.map(normalizeFeature).filter(Boolean);
}

function normalizeFeature(feature, index = 0) {
  if (!feature || typeof feature !== "object") {
    return null;
  }

  if (feature.type === "Feature") {
    const properties = feature.properties || {};
    const osmType = properties.osm_type || parseGeojsonType(feature.id) || "feature";
    const osmId = properties.osm_id || parseGeojsonId(feature.id) || index + 1;
    const tags = {};
    for (const [key, value] of Object.entries(properties)) {
      if (key !== "osm_id" && key !== "osm_type" && value !== null && typeof value !== "object") {
        tags[key] = String(value);
      }
    }
    return normalizeFeature({ id: osmId, type: osmType, tags, geometry: feature.geometry }, index);
  }

  const geometry = normalizeGeometry(feature.geometry);
  if (!geometry) {
    return null;
  }

  const tags = {};
  for (const [key, value] of Object.entries(feature.tags || {})) {
    if (value !== null && value !== undefined && typeof value !== "object") {
      tags[key] = String(value);
    }
  }

  const type = String(feature.type || "feature").toLowerCase();
  const id = feature.id ?? index + 1;
  return {
    key: `${type}/${id}`,
    id,
    type,
    tags,
    geometry
  };
}

function normalizeGeometry(geometry) {
  if (!geometry || !["Point", "LineString", "Polygon", "MultiPolygon"].includes(geometry.type)) {
    return null;
  }
  return {
    type: geometry.type,
    coordinates: geometry.coordinates
  };
}

export function parseData(text) {
  const trimmed = text.trim();
  if (!trimmed) {
    return [];
  }

  if (trimmed[0] === "[" || trimmed[0] === "{") {
    try {
      const value = JSON.parse(trimmed);
      if (Array.isArray(value)) {
        return normalizeMany(value);
      }
      if (value.type === "FeatureCollection" && Array.isArray(value.features)) {
        return normalizeMany(value.features);
      }
      return normalizeMany([value]);
    } catch {
      if (trimmed[0] !== "{") {
        throw new Error("This file is not valid JSON. It may be cut off, or not an export from osmshrink.");
      }
    }
  }

  return normalizeMany(trimmed.split(/\r?\n/).filter(Boolean).map((line, index) => {
    try {
      return JSON.parse(line);
    } catch {
      throw new Error(`Line ${index + 1} of this file is not valid JSON. Expected GeoJSON, a JSON list, or one JSON object per line.`);
    }
  }));
}

export function formatFeaturesForDownload(features, format, fields) {
  if (!features.length) {
    return "";
  }
  if (format === "geojson") {
    if (!fields.has("geometry")) {
      throw new Error("GeoJSON files need the geometry field.");
    }
    return JSON.stringify({
      type: "FeatureCollection",
      features: features.map((feature) => toGeojsonFeature(feature, fields))
    }, null, 2);
  }

  const values = features.map((feature) => selectFields(feature, fields));
  if (format === "ndjson") {
    return values.map((value) => JSON.stringify(value)).join("\n") + "\n";
  }
  return JSON.stringify(values, null, 2);
}

function selectFields(feature, fields) {
  const value = {};
  if (fields.has("id")) {
    value.id = feature.id;
  }
  if (fields.has("type")) {
    value.type = feature.type;
  }
  if (fields.has("tags")) {
    value.tags = feature.tags;
  }
  if (fields.has("geometry")) {
    value.geometry = feature.geometry;
  }
  return value;
}

function toGeojsonFeature(feature, fields) {
  const properties = {};
  if (fields.has("id")) {
    properties.osm_id = feature.id;
  }
  if (fields.has("type")) {
    properties.osm_type = feature.type;
  }
  if (fields.has("tags")) {
    Object.assign(properties, feature.tags);
  }

  return {
    type: "Feature",
    id: fields.has("id") ? `${feature.type}/${feature.id}` : undefined,
    properties,
    geometry: feature.geometry
  };
}

export function formatFileSize(bytes) {
  if (bytes >= 1024 * mib) {
    return `${Number((bytes / (1024 * mib)).toFixed(1))} GiB`;
  }
  if (bytes >= mib) {
    return `${(bytes / mib).toFixed(bytes >= 100 * mib ? 0 : 1)} MiB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KiB`;
}

function parseGeojsonType(id) {
  if (typeof id !== "string") {
    return "";
  }
  const match = id.match(/^(node|way|relation)\//);
  return match ? match[1] : "";
}

function parseGeojsonId(id) {
  if (typeof id !== "string") {
    return "";
  }
  const match = id.match(/\/(-?\d+)$/);
  return match ? Number(match[1]) : "";
}

export function getTagKeys(features) {
  const keys = new Set();
  features.forEach((feature) => Object.keys(feature.tags).forEach((key) => keys.add(key)));
  return [...keys].sort((a, b) => a.localeCompare(b));
}

export function classifyFeature(feature, classMode, classTag) {
  if (classMode === "type") {
    return feature.type || "feature";
  }
  if (classMode === "geometry") {
    return geometryGroup(feature.geometry.type);
  }
  if (classMode === "tag") {
    const key = classTag.trim();
    if (!key) {
      return "no tag selected";
    }
    return feature.tags[key] ? `${key}=${feature.tags[key]}` : `${key} missing`;
  }

  for (const key of autoClassKeys) {
    if (feature.tags[key]) {
      return `${key}=${feature.tags[key]}`;
    }
  }
  if (feature.tags.name) {
    return "named feature";
  }
  return feature.type || geometryGroup(feature.geometry.type);
}

export function matchesFilters(feature, filters) {
  if (typeFilterValues.includes(feature.type) && !filters.activeTypes.has(feature.type)) {
    return false;
  }
  if (!filters.activeGeometries.has(geometryGroup(feature.geometry.type))) {
    return false;
  }

  const key = filters.tagKey.trim();
  const value = filters.tagValue.trim().toLowerCase();
  if (key && !(key in feature.tags)) {
    return false;
  }
  if (value && key && !String(feature.tags[key] || "").toLowerCase().includes(value)) {
    return false;
  }
  if (value && !key && !Object.values(feature.tags).some((tag) => tag.toLowerCase().includes(value))) {
    return false;
  }

  const query = filters.search.trim().toLowerCase();
  if (!query) {
    return true;
  }

  const haystack = [
    feature.id,
    feature.type,
    feature.geometry.type,
    ...Object.entries(feature.tags).flat()
  ].join(" ").toLowerCase();
  return haystack.includes(query);
}

export function summarizeLayers(features) {
  const counts = new Map();
  features.forEach((feature) => counts.set(feature.layer, (counts.get(feature.layer) || 0) + 1));
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function geometryGroup(type) {
  return type === "Point" || type === "LineString" ? type : "Polygon";
}

export function geometryLabel(type) {
  return { Point: "Point", LineString: "Line", Polygon: "Area" }[geometryGroup(type)];
}

export function titleFor(feature) {
  return feature.tags.name || `${feature.type}/${feature.id}`;
}

export function formatCount(count) {
  return count.toLocaleString("en-US");
}

export function countLabel(count, noun = "feature") {
  return `${formatCount(count)} ${noun}${count === 1 ? "" : "s"}`;
}

// 24 colours that stay apart from each other and from the pale map underneath.
const layerColors = [
  "#0f766e", "#2563eb", "#c2410c", "#7c3aed", "#15803d", "#be123c",
  "#a16207", "#0891b2", "#db2777", "#4d7c0f", "#1e3a8a", "#78350f",
  "#c026d3", "#0e7490", "#ef4444", "#334155", "#6366f1", "#065f46",
  "#d97706", "#881337", "#0284c7", "#9333ea", "#57534e", "#16a34a"
];

function layerColor(index) {
  return layerColors[index] ?? `hsl(${Math.round(index * 137.5) % 360} 70% ${index % 2 ? 32 : 42}%)`;
}

/** Colours follow the whole file, so a layer keeps its colour while filters change. */
export function colorsForLayers(features) {
  return new Map(summarizeLayers(features).map((layer, index) => [layer.name, layerColor(index)]));
}
