import React, { useMemo, useState } from "react";
import { formatCount, geometryFilterValues, getTagKeys, typeFilterValues } from "./features.js";
import { Checkboxes, toggled } from "./Checkboxes.jsx";

const layerRowStep = 60;

export const noFilters = {
  search: "",
  tagKey: "",
  tagValue: "",
  activeTypes: new Set(typeFilterValues),
  activeGeometries: new Set(geometryFilterValues)
};

const samplePicks = [
  { label: "Everything", tagKey: "", tagValue: "" },
  { label: "Schools", tagKey: "amenity", tagValue: "school" },
  { label: "Bakeries", tagKey: "shop", tagValue: "bakery" },
  { label: "Parks", tagKey: "leisure", tagValue: "park" },
  { label: "Railways", tagKey: "railway", tagValue: "" },
  { label: "Main roads", tagKey: "highway", tagValue: "primary" }
];

export function ExplorePanel({
  features, isSample, filters, onFilters, classMode, classTag, onClassMode, onClassTag,
  layers, colors, hiddenLayers, onHiddenLayers
}) {
  const tagKeys = useMemo(() => getTagKeys(features), [features]);
  const update = (patch) => onFilters({ ...filters, ...patch });

  function pick({ tagKey, tagValue }) {
    onFilters({ ...noFilters, tagKey, tagValue });
    onHiddenLayers(new Set());
  }

  return (
    <>
      {isSample ? (
        <section className="section">
          <h2>Try the sample</h2>
          <p className="hint">
            The map shows schools, bakeries, parks, water and roads cut out of the OpenStreetMap data for Saarland, Germany.
          </p>
          <div className="picks">
            {samplePicks.map((option) => (
              <button
                key={option.label}
                type="button"
                aria-pressed={filters.tagKey === option.tagKey && filters.tagValue === option.tagValue && !filters.search}
                onClick={() => pick(option)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <section className="section">
        <h2>Filter</h2>
        <div className="field">
          <label htmlFor="searchInput">Search names, tags and IDs</label>
          <input id="searchInput" type="search" value={filters.search} placeholder="Backwerk" onChange={(event) => update({ search: event.target.value })} />
        </div>
        <details className="more">
          <summary>More filters</summary>
          <p className="hint">
            OpenStreetMap describes everything with tags. A tag is a key and a value, such as <code>amenity=school</code>.
          </p>
          <div className="field-row">
            <div className="field">
              <label htmlFor="tagKeyInput">Tag key</label>
              <input id="tagKeyInput" list="tagKeys" value={filters.tagKey} placeholder="amenity" autoCapitalize="none" onChange={(event) => update({ tagKey: event.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="tagValueInput">Value contains</label>
              <input id="tagValueInput" value={filters.tagValue} placeholder="school" autoCapitalize="none" onChange={(event) => update({ tagValue: event.target.value })} />
            </div>
          </div>
          <datalist id="tagKeys">
            {tagKeys.map((key) => <option key={key} value={key} />)}
          </datalist>
          <Checkboxes
            title="Shape"
            options={[["Point", "Points"], ["LineString", "Lines"], ["Polygon", "Areas"]]}
            active={filters.activeGeometries}
            onChange={(activeGeometries) => update({ activeGeometries })}
          />
          <Checkboxes
            title="OpenStreetMap object"
            options={[["node", "Nodes"], ["way", "Ways"], ["relation", "Relations"]]}
            active={filters.activeTypes}
            onChange={(activeTypes) => update({ activeTypes })}
          />
        </details>
      </section>

      <section className="section">
        <h2>Layers</h2>
        <LayerList layers={layers} colors={colors} hidden={hiddenLayers} onHidden={onHiddenLayers} />
        <div className="field-row">
          <div className="field">
            <label htmlFor="classMode">One layer per</label>
            <select id="classMode" value={classMode} onChange={(event) => onClassMode(event.target.value)}>
              <option value="auto">Main tag</option>
              <option value="tag">Value of one key</option>
              <option value="geometry">Shape</option>
              <option value="type">OpenStreetMap object</option>
            </select>
          </div>
          {classMode === "tag" ? (
            <div className="field">
              <label htmlFor="classTagInput">Key</label>
              <input id="classTagInput" list="tagKeys" value={classTag} placeholder="amenity" autoCapitalize="none" onChange={(event) => onClassTag(event.target.value)} />
            </div>
          ) : null}
        </div>
      </section>
    </>
  );
}

function LayerList({ layers, colors, hidden, onHidden }) {
  const [query, setQuery] = useState("");
  const [rowLimit, setRowLimit] = useState(layerRowStep);
  const found = layers.filter((layer) => layer.name.toLowerCase().includes(query.trim().toLowerCase()));
  const searching = query.trim() !== "";
  const names = found.map((layer) => layer.name);

  if (!layers.length) {
    return <p className="hint">No layers, because no feature passes the filter.</p>;
  }

  return (
    <>
      <div className="field">
        <label htmlFor="layerSearch">Find a layer</label>
        <input id="layerSearch" type="search" value={query} placeholder="school" onChange={(event) => setQuery(event.target.value)} />
      </div>
      <div className="button-row">
        <button type="button" disabled={!found.length} onClick={() => onHidden(new Set([...hidden].filter((name) => !names.includes(name))))}>
          {searching ? `Show these ${found.length}` : "Show all"}
        </button>
        <button type="button" disabled={!found.length} onClick={() => onHidden(new Set([...hidden, ...names]))}>
          {searching ? `Hide these ${found.length}` : "Hide all"}
        </button>
      </div>
      {found.length ? (
        <ul className="layers">
          {found.slice(0, rowLimit).map((layer) => (
            <li key={layer.name}>
              <label title={layer.name}>
                <input type="checkbox" checked={!hidden.has(layer.name)} onChange={() => onHidden(toggled(hidden, layer.name))} />
                <span className="swatch" style={{ backgroundColor: colors.get(layer.name) }} />
                <span className="layer-name">{layer.name}</span>
                <span className="layer-count">{formatCount(layer.count)}</span>
              </label>
              <button
                type="button"
                aria-label={`Show only ${layer.name}`}
                onClick={() => onHidden(new Set(layers.map(({ name }) => name).filter((name) => name !== layer.name)))}
              >
                Only
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="hint">No layer name contains “{query.trim()}”.</p>}
      {found.length > rowLimit ? (
        <button className="wide" type="button" onClick={() => setRowLimit(rowLimit + layerRowStep)}>
          Show more layers ({formatCount(found.length - rowLimit)} left)
        </button>
      ) : null}
    </>
  );
}
