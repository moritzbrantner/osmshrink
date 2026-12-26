import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { classifyFeature, colorsForLayers, countLabel, formatCount, matchesFilters, parseData, summarizeLayers } from "./features.js";
import { readArea } from "./conversion.js";
import { ExplorePanel, noFilters } from "./ExplorePanel.jsx";
import { FeatureList } from "./FeatureList.jsx";
import { MapView } from "./MapView.jsx";
import { OpenPanel } from "./OpenPanel.jsx";
import { SavePanel } from "./SavePanel.jsx";

const repositoryUrl = "https://github.com/moritzbrantner/osmshrink";
const sampleUrl = `${import.meta.env.BASE_URL}saarland-sample.json`;
const sampleData = { title: "Sample: Saarbrücken, Germany", saveName: "saarbruecken-sample", isSample: true };
const noFeatures = [];

const narrowLayout = matchMedia("(max-width: 880px)");
const watchLayout = (onChange) => {
  narrowLayout.addEventListener("change", onChange);
  return () => narrowLayout.removeEventListener("change", onChange);
};

const tabs = [["explore", "Explore"], ["open", "Open a file"], ["save", "Save"]];

export function App() {
  const narrow = useSyncExternalStore(watchLayout, () => narrowLayout.matches);
  const [dataset, setDataset] = useState({ version: 0, features: noFeatures, title: "", saveName: "" });
  const [loadState, setLoadState] = useState("loading");
  const [filters, setFilters] = useState(noFilters);
  const [classMode, setClassMode] = useState("auto");
  const [classTag, setClassTag] = useState("amenity");
  const [hiddenLayers, setHiddenLayers] = useState(() => new Set());
  const [selection, setSelection] = useState(null);
  const [area, setArea] = useState({ minLon: "", minLat: "", maxLon: "", maxLat: "" });
  const [drawing, setDrawing] = useState(false);
  const [enlarged, setEnlarged] = useState(false);
  const [tab, setTab] = useState("explore");
  const mapApiRef = useRef(null);
  const mapShellRef = useRef(null);
  const returnFocusRef = useRef(null);
  const sampleRequestRef = useRef(null);
  const mapFillsPage = narrow && enlarged;

  const classified = useMemo(
    () => dataset.features.map((feature) => ({ ...feature, layer: classifyFeature(feature, classMode, classTag) })),
    [dataset, classMode, classTag]
  );
  const colors = useMemo(() => colorsForLayers(classified), [classified]);
  const matching = useMemo(() => classified.filter((feature) => matchesFilters(feature, filters)), [classified, filters]);
  const layers = useMemo(() => summarizeLayers(matching), [matching]);
  const visible = useMemo(() => matching.filter((feature) => !hiddenLayers.has(feature.layer)), [matching, hiddenLayers]);
  const areaBounds = useMemo(() => readArea(area).bbox, [area]);

  const showDataset = useCallback((features, description) => {
    sampleRequestRef.current?.abort();
    setDataset((current) => ({ ...description, features, version: current.version + 1 }));
    setLoadState("ready");
    setFilters(noFilters);
    setHiddenLayers(new Set());
    setSelection(null);
  }, []);

  const loadSample = useCallback(async () => {
    sampleRequestRef.current?.abort();
    const request = new AbortController();
    sampleRequestRef.current = request;
    setDataset((current) => ({ version: current.version, features: noFeatures, title: "", saveName: "" }));
    setLoadState("loading");
    try {
      const response = await fetch(sampleUrl, { signal: request.signal });
      if (!response.ok) {
        throw new Error(`The sample request returned ${response.status}.`);
      }
      const features = parseData(await response.text());
      if (!request.signal.aborted) {
        showDataset(features, sampleData);
      }
    } catch {
      if (!request.signal.aborted) {
        setLoadState("failed");
      }
    }
  }, [showDataset]);

  useEffect(() => {
    loadSample();
    return () => sampleRequestRef.current?.abort();
  }, [loadSample]);

  useEffect(() => {
    if (!mapFillsPage) {
      return undefined;
    }
    document.body.classList.add("map-fills-page");
    const shrinkOnEscape = (event) => {
      if (event.key === "Escape") {
        setEnlarged(false);
      }
    };
    window.addEventListener("keydown", shrinkOnEscape);
    return () => {
      document.body.classList.remove("map-fills-page");
      window.removeEventListener("keydown", shrinkOnEscape);
    };
  }, [mapFillsPage]);

  const select = useCallback((next) => {
    setSelection(next);
    if (!next) {
      returnFocusRef.current?.focus({ preventScroll: true });
      returnFocusRef.current = null;
    }
  }, []);

  function selectFromList(feature, button) {
    setSelection({ key: feature.key, moveFocus: true });
    returnFocusRef.current = button;
    showMap();
  }

  function showMap() {
    if (narrow) {
      mapShellRef.current.scrollIntoView({ block: "start" });
    }
  }

  function setAreaFromBounds(bounds) {
    const degrees = (value) => String(Number(value.toFixed(5)));
    const clamp = (value, limit) => Math.min(Math.max(value, -limit), limit);
    setArea({
      minLon: degrees(clamp(bounds.getWest(), 180)),
      minLat: degrees(clamp(bounds.getSouth(), 90)),
      maxLon: degrees(clamp(bounds.getEast(), 180)),
      maxLat: degrees(clamp(bounds.getNorth(), 90))
    });
  }

  const finishDrawing = useCallback((bounds) => {
    setAreaFromBounds(bounds);
    setDrawing(false);
  }, []);
  const cancelDrawing = useCallback(() => setDrawing(false), []);

  function clearMap() {
    sampleRequestRef.current?.abort();
    setDataset((current) => ({ version: current.version + 1, features: noFeatures, title: "", saveName: "" }));
    setLoadState("empty");
    setSelection(null);
  }

  function openTab(id) {
    setTab(id);
    document.getElementById(`tab-${id}`).focus();
  }

  function moveTab(event) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (step) {
      const index = tabs.findIndex(([id]) => id === tab);
      openTab(tabs[(index + step + tabs.length) % tabs.length][0]);
    }
  }

  const loaded = dataset.features.length;
  const panels = {
    explore: loaded ? (
      <ExplorePanel
        key={dataset.version}
        features={dataset.features}
        isSample={dataset.isSample}
        filters={filters}
        onFilters={setFilters}
        classMode={classMode}
        classTag={classTag}
        onClassMode={(mode) => { setClassMode(mode); setHiddenLayers(new Set()); }}
        onClassTag={(key) => { setClassTag(key); setHiddenLayers(new Set()); }}
        layers={layers}
        colors={colors}
        hiddenLayers={hiddenLayers}
        onHiddenLayers={setHiddenLayers}
      />
    ) : (
      <section className="section">
        <p className="hint">{loadState === "loading" ? "Filters and layers appear here once the sample has loaded." : "Filters and layers appear here once data is loaded."}</p>
      </section>
    ),
    open: (
      <OpenPanel
        hasData={loaded > 0}
        area={area}
        onArea={setArea}
        onDraw={() => { setDrawing(true); showMap(); }}
        onUseView={() => setAreaFromBounds(mapApiRef.current.viewArea())}
        onLoaded={(features, fileName) => showDataset(features, {
          title: fileName,
          saveName: fileName.replace(/(\.osm)?\.[^.]+$/, "")
        })}
        onLoadSample={() => { loadSample(); openTab("explore"); }}
        onClear={clearMap}
        onShowLayers={() => openTab("explore")}
      />
    ),
    save: <SavePanel key={dataset.version} features={dataset.features} visibleFeatures={visible} defaultName={dataset.saveName} />
  };

  return (
    <main className="app">
      <header className="brand" inert={mapFillsPage}>
        <h1>osmshrink</h1>
        <p>Cuts an OpenStreetMap download down to the features you need and saves them as GeoJSON or JSON.</p>
        <nav aria-label="Project links">
          <a href={repositoryUrl}>Source on GitHub</a>
          <a href={`${repositoryUrl}#install`}>Install the command-line tool</a>
        </nav>
      </header>

      <section className={`map-shell ${mapFillsPage ? "fills-page" : ""}`} ref={mapShellRef} aria-label="Map">
        <div className="toolbar">
          <strong>{dataset.title || (loadState === "loading" ? "Loading the sample" : "No data loaded")}</strong>
          <span role="status">{loaded ? `${countLabel(loaded)} loaded, ${formatCount(visible.length)} shown` : ""}</span>
        </div>
        <MapView
          features={visible}
          colors={colors}
          datasetVersion={dataset.version}
          selection={selection}
          onSelect={select}
          area={tab === "open" ? areaBounds : null}
          drawing={drawing}
          onDrawn={finishDrawing}
          onDrawCancel={cancelDrawing}
          narrow={narrow}
          enlarged={enlarged}
          onToggleEnlarged={() => setEnlarged(!enlarged)}
          mapApiRef={mapApiRef}
        >
          {visible.length || drawing || tab === "open" && loadState !== "loading" ? null : (
            <EmptyMap
              loadState={loadState}
              filteredOut={loaded > 0 && !matching.length}
              onRetry={loadSample}
              onOpen={() => { setEnlarged(false); openTab("open"); }}
              onClearFilters={() => setFilters(noFilters)}
              onShowLayers={() => setHiddenLayers(new Set())}
            />
          )}
        </MapView>
        <FeatureList key={dataset.version} features={visible} onSelect={selectFromList} />
      </section>

      <section className="controls" aria-label="Controls" inert={mapFillsPage}>
        <div className="tabs" role="tablist" aria-label="Controls" onKeyDown={moveTab}>
          {tabs.map(([id, label]) => (
            <button
              key={id}
              id={`tab-${id}`}
              type="button"
              role="tab"
              aria-selected={tab === id}
              aria-controls={`panel-${id}`}
              tabIndex={tab === id ? 0 : -1}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>
        {tabs.map(([id]) => (
          <div key={id} id={`panel-${id}`} className="panel" role="tabpanel" aria-labelledby={`tab-${id}`} hidden={tab !== id}>
            {panels[id]}
          </div>
        ))}
      </section>
    </main>
  );
}

function EmptyMap({ loadState, filteredOut, onRetry, onOpen, onClearFilters, onShowLayers }) {
  if (loadState === "loading") {
    return <div className="empty-state" role="status"><p>Loading the sample.</p></div>;
  }
  if (loadState === "failed") {
    return (
      <div className="empty-state" role="alert">
        <strong>The sample could not be loaded</strong>
        <p>Check your connection and try again, or open a file from this device.</p>
        <button className="primary" type="button" onClick={onRetry}>Try again</button>
        <button type="button" onClick={onOpen}>Open a file</button>
      </div>
    );
  }
  if (loadState === "empty") {
    return (
      <div className="empty-state">
        <strong>No data loaded</strong>
        <button className="primary" type="button" onClick={onRetry}>Load the sample</button>
        <button type="button" onClick={onOpen}>Open a file</button>
      </div>
    );
  }
  return filteredOut ? (
    <div className="empty-state">
      <strong>No feature passes the filter</strong>
      <button className="primary" type="button" onClick={onClearFilters}>Clear the filter</button>
    </div>
  ) : (
    <div className="empty-state">
      <strong>All matching layers are hidden</strong>
      <button className="primary" type="button" onClick={onShowLayers}>Show all layers</button>
    </div>
  );
}
