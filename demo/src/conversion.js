const mib = 1024 * 1024;

// Above `confirm` the visitor has to agree first; above `refuse` the browser cannot hold the file.
export const extractLimits = { confirm: 100 * mib, refuse: 1024 * mib };

// `exists: false` and `not` are how the filter library writes the negative operators.
export const ruleOperators = [
  { id: "exists", label: "exists", value: "none", build: () => ({ exists: true }) },
  { id: "missing", label: "does not exist", value: "none", build: () => ({ exists: false }) },
  { id: "is", label: "is", value: "one", build: (value) => ({ value }) },
  { id: "is-not", label: "is not", value: "one", build: (value) => ({ value, not: true }) },
  { id: "one-of", label: "is one of", value: "list", build: (values) => ({ values }) },
  { id: "none-of", label: "is none of", value: "list", build: (values) => ({ values, not: true }) },
  { id: "matches", label: "matches pattern", value: "pattern", build: (regex) => ({ regex }) },
  { id: "matches-not", label: "does not match pattern", value: "pattern", build: (regex) => ({ regex, not: true }) }
];

export const ruleExamples = [
  { label: "highway exists", key: "highway", operator: "exists", value: "" },
  { label: "amenity is cafe", key: "amenity", operator: "is", value: "cafe" },
  { label: "shop is one of bakery, butcher", key: "shop", operator: "one-of", value: "bakery, butcher" }
];

let nextRuleId = 1;

export function createRule(rule = {}) {
  return { key: "", operator: "is", value: "", ...rule, id: nextRuleId++ };
}

export function operatorFor(rule) {
  return ruleOperators.find((operator) => operator.id === rule.operator);
}

function buildRule(rule) {
  const key = rule.key.trim();
  const value = rule.value.trim();
  const operator = operatorFor(rule);

  if (!key) {
    return { error: "Enter a key, such as amenity." };
  }
  if (operator.value === "none") {
    return { condition: { key, ...operator.build() } };
  }
  if (operator.value === "list") {
    const values = value.split(",").map((item) => item.trim()).filter(Boolean);
    return values.length
      ? { condition: { key, ...operator.build(values) } }
      : { error: `Enter at least one value for ${key}, separated by commas.` };
  }
  if (!value) {
    return { error: `Enter a value for ${key}.` };
  }
  if (operator.value === "pattern") {
    try {
      new RegExp(value);
    } catch {
      return { error: `The pattern for ${key} is not a valid regular expression.` };
    }
  }
  return { condition: { key, ...operator.build(value) } };
}

export function readArea(area) {
  const values = [area.minLon, area.minLat, area.maxLon, area.maxLat].map((value) => value.trim());
  if (!values.some(Boolean)) {
    return { bbox: null };
  }
  if (!values.every(Boolean)) {
    return { error: "Fill in all four edges, or clear the area." };
  }
  const bbox = values.map(Number);
  if (!bbox.every(Number.isFinite)) {
    return { error: "The edges must be numbers in degrees, such as 6.99." };
  }
  const [west, south, east, north] = bbox;
  if (west < -180 || east > 180 || south < -90 || north > 90) {
    return { error: "Longitude runs from -180 to 180 and latitude from -90 to 90." };
  }
  if (west >= east || south >= north) {
    return { error: "West must be smaller than east, and south smaller than north." };
  }
  return { bbox };
}

/** Returns the filter spec, or the errors that belong next to each field. */
export function readSettings({ types, area, geometryMode, matchAll, keepRules, dropRules }) {
  const ruleErrors = {};
  const build = (rules) => rules.flatMap((rule) => {
    const { condition, error } = buildRule(rule);
    if (error) {
      ruleErrors[rule.id] = error;
    }
    return condition ? [condition] : [];
  });
  const include = build(keepRules);
  const exclude = build(dropRules);
  const { bbox, error: areaError } = readArea(area);
  const typesError = types.size ? "" : "Select at least one kind of object.";

  const errors = { rules: ruleErrors, area: areaError || "", types: typesError };
  if (areaError || typesError || Object.keys(ruleErrors).length) {
    return { spec: null, errors };
  }

  const filter = { types: [...types], exclude };
  if (bbox) {
    filter.bbox = bbox;
  }
  if (include.length) {
    filter.include = matchAll ? { all: include, any: [] } : { any: include, all: [] };
  }
  return { spec: { filter, output: { geometry: geometryMode } }, errors };
}

/** The browser build only has the in-memory index and hands back whole features. */
export function browserSpec(spec) {
  return {
    ...spec,
    processing: { index: { mode: "memory", memory_node_limit: 5000000, disk_dir: null } },
    output: { ...spec.output, format: "json", fields: ["id", "type", "tags", "geometry"] }
  };
}

function shellQuote(value) {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

export function commandFor(spec, fileName) {
  return `osmshrink filter --input ${shellQuote(fileName)} --format geojson --output features.geojson ${shellQuote(JSON.stringify(spec))}`;
}

export function explainConversionError(message) {
  if (/pbf parsing failed/i.test(message)) {
    return "This file could not be read as an OpenStreetMap extract. Check that it is a complete .osm.pbf download.";
  }
  if (/regex/i.test(message)) {
    return "One of the patterns uses regular expression syntax the converter does not support. Look-ahead and back-references are not available.";
  }
  if (/unreachable|memory|allocation|string length/i.test(message)) {
    return "The browser ran out of memory. Pick a smaller area or stricter tag rules, start from a smaller extract, or use the command-line tool.";
  }
  return `The conversion failed: ${message}`;
}

/** Reads a file with progress. Aborting the signal rejects with an AbortError. */
export function readFileBytes(file, { signal, onProgress }) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    signal.addEventListener("abort", () => reader.abort(), { once: true });
    reader.onprogress = (event) => onProgress(event.total ? event.loaded / event.total : 0);
    reader.onload = () => resolve(reader.result);
    reader.onabort = () => reject(new DOMException("Cancelled", "AbortError"));
    reader.onerror = () => reject(new Error(
      "The browser could not read this file. It may be too large for the memory that is free, or it may have moved."
    ));
    reader.readAsArrayBuffer(file);
  });
}

/** Runs the converter in a worker. Aborting the signal stops the worker. */
export function runConversion(buffer, spec, signal) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./convertWorker.js", import.meta.url), { type: "module" });
    const finish = (settle, value) => {
      worker.terminate();
      settle(value);
    };
    signal.addEventListener("abort", () => finish(reject, new DOMException("Cancelled", "AbortError")), { once: true });
    worker.onmessage = ({ data }) => {
      if (data.type === "done") {
        finish(resolve, data.result);
      } else if (data.type === "load-error") {
        finish(reject, new Error(loadErrorText));
      } else {
        finish(reject, new Error(explainConversionError(data.error)));
      }
    };
    worker.onerror = (event) => finish(reject, new Error(
      event.message ? explainConversionError(event.message) : loadErrorText
    ));
    worker.postMessage({ type: "convert", buffer, spec }, [buffer]);
  });
}

const loadErrorText = "The converter could not be loaded. Check your connection and try again.";
