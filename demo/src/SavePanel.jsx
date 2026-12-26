import React, { useState } from "react";
import { countLabel, formatCount, formatFeaturesForDownload, formatFileSize } from "./features.js";
import { Checkboxes } from "./Checkboxes.jsx";

const formats = {
  geojson: { label: "GeoJSON", type: "application/geo+json", help: "Opens in most map programs, such as QGIS." },
  json: { label: "JSON", type: "application/json", help: "One list of features, handy for scripts." },
  ndjson: { label: "NDJSON", type: "application/x-ndjson", help: "One feature per line, for large data sets." }
};

export function SavePanel({ features, visibleFeatures, defaultName }) {
  const [scope, setScope] = useState("shown");
  const [format, setFormat] = useState("geojson");
  const [typedName, setTypedName] = useState(null);
  const [fields, setFields] = useState(() => new Set(["id", "type", "tags", "geometry"]));
  const [result, setResult] = useState(null);

  const chosen = scope === "shown" ? visibleFeatures : features;
  const name = typedName ?? defaultName;
  const fieldError = !fields.size
    ? "Select at least one field."
    : format === "geojson" && !fields.has("geometry") ? "GeoJSON files need the geometry field." : "";

  function change(setter) {
    return (value) => {
      setter(value);
      setResult(null);
    };
  }

  function save(event) {
    event.preventDefault();
    try {
      const blob = new Blob([formatFeaturesForDownload(chosen, format, fields)], { type: formats[format].type });
      const fileName = `${cleanName(name) || "osmshrink"}.${format}`;
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = fileName;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      setResult({ ok: true, text: `Saved ${countLabel(chosen.length)} as ${fileName} (${formatFileSize(blob.size)}). Look in your downloads.` });
    } catch {
      setResult({ ok: false, text: "The file is too large for the browser to write. Filter to fewer features and try again." });
    }
  }

  if (!features.length) {
    return (
      <section className="section">
        <h2>Save features</h2>
        <p className="hint">Nothing is loaded yet. Load the sample or open a file first.</p>
      </section>
    );
  }

  return (
    <form className="section" onSubmit={save}>
      <h2>Save features</h2>
      <fieldset className="checks">
        <legend>What to save</legend>
        <label className="check">
          <input type="radio" name="scope" checked={scope === "shown"} onChange={() => change(setScope)("shown")} />
          Features shown on the map ({formatCount(visibleFeatures.length)})
        </label>
        <label className="check">
          <input type="radio" name="scope" checked={scope === "all"} onChange={() => change(setScope)("all")} />
          All loaded features ({formatCount(features.length)})
        </label>
      </fieldset>
      <div className="field">
        <label htmlFor="outputFormat">Format</label>
        <select id="outputFormat" aria-describedby="formatHelp" value={format} onChange={(event) => change(setFormat)(event.target.value)}>
          {Object.entries(formats).map(([id, { label }]) => <option key={id} value={id}>{label}</option>)}
        </select>
        <p className="hint" id="formatHelp">{formats[format].help}</p>
      </div>
      <div className="field">
        <label htmlFor="fileName">File name</label>
        <div className="with-suffix">
          <input id="fileName" value={name} autoCapitalize="none" onChange={(event) => change(setTypedName)(event.target.value)} />
          <span>.{format}</span>
        </div>
      </div>
      <details className="more">
        <summary>Fields in the file</summary>
        <Checkboxes
          title="Fields"
          options={[["id", "ID"], ["type", "Object type"], ["tags", "Tags"], ["geometry", "Geometry"]]}
          active={fields}
          onChange={change(setFields)}
        />
      </details>
      {fieldError ? <p className="field-error" role="alert">{fieldError}</p> : null}
      <button className="primary wide" type="submit" disabled={!chosen.length || Boolean(fieldError)}>
        Save {countLabel(chosen.length)}
      </button>
      {!chosen.length ? <p className="hint">No feature is shown. Clear the filter or switch a layer on.</p> : null}
      <div role="status">
        {result ? <p className={`notice ${result.ok ? "done" : "error"}`}>{result.text}</p> : null}
      </div>
    </form>
  );
}

function cleanName(name) {
  return name.trim().replace(/[\\/:*?"<>|\p{Cc}]+/gu, "-");
}
