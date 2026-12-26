import React, { useEffect, useRef, useState } from "react";
import { countLabel, formatFileSize, normalizeMany, parseData } from "./features.js";
import {
  browserSpec, commandFor, createRule, extractLimits, operatorFor, readFileBytes, readSettings,
  ruleExamples, ruleOperators, runConversion
} from "./conversion.js";
import { Checkboxes } from "./Checkboxes.jsx";

const installUrl = "https://github.com/moritzbrantner/osmshrink#install";
const noArea = { minLon: "", minLat: "", maxLon: "", maxLat: "" };

export function OpenPanel({ onLoaded, onLoadSample, onClear, hasData, area, onArea, onDraw, onUseView, onShowLayers }) {
  const [extract, setExtract] = useState(null);
  const [notice, setNotice] = useState(null);

  async function openFile(event) {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    setNotice(null);
    if (/\.pbf$/i.test(file.name)) {
      setExtract(file);
      return;
    }
    setExtract(null);
    if (/\.(zip|gz|bz2|osm|xml|shp|gpkg|kml|gpx)$/i.test(file.name)) {
      setNotice({ kind: "error", text: `${file.name} is not a supported kind of file. Use .osm.pbf, .geojson, .json or .ndjson.` });
      return;
    }
    try {
      setNotice({ kind: "", text: `Reading ${file.name}.` });
      const features = parseData(await file.text());
      if (!features.length) {
        setNotice({ kind: "error", text: `${file.name} has no features with a position, so there is nothing to show. The map still shows the earlier data.` });
        return;
      }
      onLoaded(features, file.name);
      setNotice({ kind: "done", text: `Opened ${countLabel(features.length)} from ${file.name}.` });
    } catch (error) {
      const text = error instanceof RangeError || error?.name === "NotReadableError"
        ? "The browser could not read this file. It may be too large for the memory that is free."
        : error.message;
      setNotice({ kind: "error", text });
    }
  }

  return (
    <>
      <section className="section">
        <h2>Open a file</h2>
        <p className="hint">
          Use an OpenStreetMap extract (<code>.osm.pbf</code>, the packed file for one region) or a file saved by osmshrink
          (<code>.geojson</code>, <code>.json</code>, <code>.ndjson</code>). The file stays on this device.
        </p>
        <p className="hint">
          Extracts up to {formatFileSize(extractLimits.confirm)} work best. Above {formatFileSize(extractLimits.refuse)} you need the command-line tool.
          You can <a href="https://download.geofabrik.de/">download an extract from Geofabrik</a>.
        </p>
        <div className="field">
          <label htmlFor="fileInput">Map data file</label>
          <input id="fileInput" type="file" accept=".pbf,.json,.ndjson,.geojson,application/json,application/geo+json,application/octet-stream" onChange={openFile} />
        </div>
        <div role={notice?.kind === "error" ? "alert" : "status"}>
          {notice ? <p className={`notice ${notice.kind}`}>{notice.text}</p> : null}
        </div>
        <div className="button-row">
          <button type="button" onClick={onLoadSample}>Load the sample</button>
          <button type="button" disabled={!hasData} onClick={onClear}>Clear the map</button>
        </div>
      </section>
      {extract ? (
        <ConvertForm
          key={`${extract.name}/${extract.size}/${extract.lastModified}`}
          file={extract}
          area={area}
          onArea={onArea}
          onDraw={onDraw}
          onUseView={onUseView}
          onLoaded={onLoaded}
          onShowLayers={onShowLayers}
        />
      ) : null}
    </>
  );
}

function ConvertForm({ file, area, onArea, onDraw, onUseView, onLoaded, onShowLayers }) {
  const [keepRules, setKeepRules] = useState([]);
  const [dropRules, setDropRules] = useState([]);
  const [matchAll, setMatchAll] = useState(false);
  const [types, setTypes] = useState(() => new Set(["node", "way", "relation"]));
  const [geometryMode, setGeometryMode] = useState("full");
  const [confirmed, setConfirmed] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [run, setRun] = useState({ state: "idle" });
  const abortRef = useRef(null);
  const countedRef = useRef(null);
  const formRef = useRef(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const { spec, errors } = readSettings({ types, area, geometryMode, matchAll, keepRules, dropRules });
  const signature = JSON.stringify(spec);
  const tooLarge = file.size > extractLimits.refuse;
  const needsConfirm = !tooLarge && file.size > extractLimits.confirm;
  const running = run.state === "reading" || run.state === "converting";
  const shownErrors = showErrors ? errors : { rules: {}, area: "", types: "" };

  function showFirstError() {
    setShowErrors(true);
    requestAnimationFrame(() => {
      const field = formRef.current.querySelector("[aria-invalid=true]");
      field?.closest("details")?.setAttribute("open", "");
      field?.focus();
    });
  }

  async function convert(showOnMap) {
    if (!spec) {
      showFirstError();
      return;
    }

    let converted = countedRef.current?.signature === signature ? countedRef.current : null;
    if (!converted) {
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        setRun({ state: "reading", progress: 0 });
        const buffer = await readFileBytes(file, {
          signal: controller.signal,
          onProgress: (progress) => setRun({ state: "reading", progress })
        });
        setRun({ state: "converting" });
        const result = await runConversion(buffer, browserSpec(spec), controller.signal);
        converted = { signature, features: normalizeMany(result.features), report: result.report };
      } catch (error) {
        setRun(error.name === "AbortError"
          ? { state: "cancelled" }
          : { state: "failed", message: error.message });
        return;
      }
    }

    const count = converted.features.length;
    if (showOnMap && count) {
      countedRef.current = null;
      onLoaded(converted.features, file.name);
      setRun({ state: "shown", count, report: converted.report });
    } else {
      countedRef.current = converted;
      setRun({ state: count ? "counted" : "nothing", count, report: converted.report, signature });
    }
  }

  if (tooLarge) {
    return (
      <section className="section">
        <h2>Choose what to keep</h2>
        <div className="notice error" role="alert">
          <p>
            {file.name} is {formatFileSize(file.size)}, too large to convert in the browser. Choose an extract of a smaller
            region, or use the <a href={installUrl}>command-line tool</a>, which also handles large files.
          </p>
        </div>
      </section>
    );
  }

  return (
    <form
      ref={formRef}
      className="section"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        convert(true);
      }}
    >
      <h2>Choose what to keep</h2>
      <p className="hint">{file.name}, {formatFileSize(file.size)}</p>

      <RuleList
        title="Keep features where"
        rules={keepRules}
        errors={shownErrors.rules}
        onRules={setKeepRules}
        emptyText="No rule yet, so every feature is kept. For a whole region that can be more than the browser can draw."
        examples
      />
      {keepRules.length > 1 ? (
        <div className="field">
          <label htmlFor="includeMode">A feature is kept when it matches</label>
          <select id="includeMode" value={matchAll ? "all" : "any"} onChange={(event) => setMatchAll(event.target.value === "all")}>
            <option value="any">any of these rules</option>
            <option value="all">all of these rules</option>
          </select>
        </div>
      ) : null}

      <fieldset className="checks">
        <legend>Area</legend>
        <p className="hint">Optional. Without an area the whole extract is used.</p>
        <div className="button-row">
          <button type="button" onClick={onDraw}>Draw on the map</button>
          <button type="button" onClick={onUseView}>Use the current view</button>
        </div>
        <div className="edges">
          {[["minLon", "West"], ["minLat", "South"], ["maxLon", "East"], ["maxLat", "North"]].map(([edge, label]) => (
            <div className="field" key={edge}>
              <label htmlFor={`area-${edge}`}>{label}</label>
              <input
                id={`area-${edge}`}
                inputMode="text"
                value={area[edge]}
                placeholder="degrees"
                aria-invalid={shownErrors.area ? true : undefined}
                aria-describedby={shownErrors.area ? "areaError" : undefined}
                onChange={(event) => onArea({ ...area, [edge]: event.target.value })}
              />
            </div>
          ))}
        </div>
        {shownErrors.area ? <p className="field-error" id="areaError">{shownErrors.area}</p> : null}
        {Object.values(area).some(Boolean) ? (
          <button className="wide" type="button" onClick={() => onArea(noArea)}>Clear the area</button>
        ) : null}
      </fieldset>

      <details className="more">
        <summary>Advanced</summary>
        <RuleList
          title="Leave out features where"
          rules={dropRules}
          errors={shownErrors.rules}
          onRules={setDropRules}
          emptyText="Nothing is left out."
        />
        <Checkboxes
          title="Kinds of object"
          options={[["node", "Nodes"], ["way", "Ways"], ["relation", "Relations"]]}
          active={types}
          onChange={setTypes}
          error={shownErrors.types}
        />
        <p className="hint">Nodes are single points, ways are lines or outlines, relations here are areas made of several ways.</p>
        <div className="field">
          <label htmlFor="geometryMode">Closed outlines, such as buildings</label>
          <select id="geometryMode" value={geometryMode} onChange={(event) => setGeometryMode(event.target.value)}>
            <option value="full">stay lines</option>
            <option value="polygon">become filled areas</option>
          </select>
        </div>
        {spec ? <CommandLine command={commandFor(spec, file.name)} /> : null}
      </details>

      {needsConfirm ? (
        <label className="notice warn check">
          <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
          <span>This file is {formatFileSize(file.size)}. Converting it can take minutes and a lot of memory. Convert it anyway.</span>
        </label>
      ) : null}

      {running ? (
        <RunProgress run={run} onCancel={() => abortRef.current.abort()} />
      ) : (
        <div className="button-row">
          <button className="primary" type="submit" disabled={needsConfirm && !confirmed}>Convert</button>
          <button type="button" disabled={needsConfirm && !confirmed} onClick={() => convert(false)}>Count only</button>
        </div>
      )}
      {showErrors && !spec ? <p className="field-error" role="alert">Some settings need a correction before converting.</p> : null}
      <RunResult run={run} fileName={file.name} settingsChanged={run.signature !== signature} onShow={() => convert(true)} onShowLayers={onShowLayers} />
    </form>
  );
}

function RuleList({ title, rules, errors, onRules, emptyText, examples }) {
  const update = (id, patch) => onRules(rules.map((rule) => (rule.id === id ? { ...rule, ...patch } : rule)));

  return (
    <fieldset className="checks rules">
      <legend>{title}</legend>
      {rules.length ? null : <p className="hint">{emptyText}</p>}
      {rules.map((rule, index) => {
        const error = errors[rule.id];
        const operator = operatorFor(rule);
        const invalid = error ? { "aria-invalid": true, "aria-describedby": `rule-error-${rule.id}` } : {};
        const keyInvalid = error && !rule.key.trim();
        return (
          <div className="rule" key={rule.id} role="group" aria-label={`Rule ${index + 1}`}>
            <input
              aria-label="Tag key" value={rule.key} placeholder="amenity" autoCapitalize="none" autoComplete="off"
              {...(keyInvalid ? invalid : {})}
              onChange={(event) => update(rule.id, { key: event.target.value })}
            />
            <select aria-label="Comparison" value={rule.operator} onChange={(event) => update(rule.id, { operator: event.target.value })}>
              {ruleOperators.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
            </select>
            {operator.value === "none" ? null : (
              <input
                className="rule-value"
                aria-label={operator.value === "list" ? "Values, separated by commas" : "Value"}
                value={rule.value}
                placeholder={{ one: "cafe", list: "school, hospital", pattern: "^primary" }[operator.value]}
                autoCapitalize="none" autoComplete="off"
                {...(keyInvalid ? {} : invalid)}
                onChange={(event) => update(rule.id, { value: event.target.value })}
              />
            )}
            <button type="button" aria-label={`Remove rule ${index + 1}`} onClick={() => onRules(rules.filter(({ id }) => id !== rule.id))}>
              Remove
            </button>
            {error ? <p className="field-error" id={`rule-error-${rule.id}`}>{error}</p> : null}
          </div>
        );
      })}
      <button className="wide" type="button" onClick={() => onRules([...rules, createRule()])}>Add a rule</button>
      {examples && !rules.length ? (
        <div className="picks" role="group" aria-label="Example rules">
          <span className="hint">Or start from an example:</span>
          {ruleExamples.map(({ label, ...rule }) => (
            <button key={label} type="button" onClick={() => onRules([...rules, createRule(rule)])}>{label}</button>
          ))}
        </div>
      ) : null}
    </fieldset>
  );
}

function CommandLine({ command }) {
  const [copied, setCopied] = useState("");
  return (
    <div className="field">
      <span className="label">The same with the <a href={installUrl}>command-line tool</a></span>
      <pre tabIndex={0}>{command}</pre>
      <button
        type="button"
        onClick={() => navigator.clipboard.writeText(command).then(
          () => setCopied(command),
          () => setCopied("failed")
        )}
      >
        {copied === command ? "Copied" : copied === "failed" ? "Select the text to copy it" : "Copy the command"}
      </button>
    </div>
  );
}

function RunProgress({ run, onCancel }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);
  const reading = run.state === "reading";

  return (
    <div className="notice">
      <p id="runLabel" role="status">{reading ? "Reading the file" : "Finding matching features"}</p>
      <progress aria-labelledby="runLabel" {...(reading ? { value: run.progress, max: 1 } : {})} />
      <p>{seconds} seconds so far</p>
      <button type="button" onClick={onCancel}>Cancel</button>
    </div>
  );
}

function RunResult({ run, fileName, settingsChanged, onShow, onShowLayers }) {
  if (run.state === "shown") {
    return (
      <div className="notice done">
        <p role="status">{countLabel(run.count)} from {fileName} loaded.</p>
        <button type="button" onClick={onShowLayers}>See the layers</button>
        <SkippedObjects report={run.report} />
      </div>
    );
  }
  if (run.state === "counted" && !settingsChanged) {
    return (
      <div className="notice done">
        <p role="status">{countLabel(run.count)} {run.count === 1 ? "matches" : "match"}. The map has not changed.</p>
        <button type="button" onClick={onShow}>Show on the map</button>
        <SkippedObjects report={run.report} />
      </div>
    );
  }
  if (run.state === "nothing" && !settingsChanged) {
    return (
      <div className="notice warn" role="status">
        <p>No feature in {fileName} matches. Check that the area lies inside the extract and that the tags are spelled as in OpenStreetMap.</p>
        <SkippedObjects report={run.report} />
      </div>
    );
  }
  if (run.state === "failed") {
    return <p className="notice error" role="alert">{run.message}</p>;
  }
  if (run.state === "cancelled") {
    return <p className="notice" role="status">Cancelled. The map has not changed.</p>;
  }
  return null;
}

function SkippedObjects({ report }) {
  const reasons = [
    [report.ways_skipped_missing_nodes, "way", "points missing from the extract"],
    [report.relations_skipped_non_area, "relation", "not an area"],
    [report.relations_skipped_missing_members, "relation", "parts missing from the extract"],
    [report.relations_skipped_invalid_rings, "relation", "outline does not close"]
  ].filter(([count]) => count > 0);

  if (!reasons.length) {
    return null;
  }
  return (
    <details>
      <summary>Left out by the converter</summary>
      <ul>
        {reasons.map(([count, noun, reason]) => <li key={reason}>{countLabel(count, noun)}: {reason}</li>)}
      </ul>
    </details>
  );
}
