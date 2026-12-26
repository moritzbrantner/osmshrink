import React, { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { formatCount, geometryGroup, titleFor } from "./features.js";

const osmTypes = ["node", "way", "relation"];
const drawOrder = { Polygon: 0, LineString: 1, Point: 2 };
// More shapes than this make panning stall; the list and the saved file still have all of them.
const drawLimit = 20000;
const selectedColor = "#111827";

/**
 * `narrow` means the map sits in a scrolling page, so one finger and the wheel belong to the page
 * until the map is enlarged.
 */
export function MapView({
  features, colors, datasetVersion, selection, onSelect, area, drawing, onDrawn, onDrawCancel,
  narrow, enlarged, onToggleEnlarged, mapApiRef, children
}) {
  const nodeRef = useRef(null);
  const mapRef = useRef(null);
  const groupRef = useRef(null);
  const shapesRef = useRef(new Map());
  const popupRef = useRef(null);
  const fittedVersionRef = useRef(-1);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const [tilesFailed, setTilesFailed] = useState(false);
  const [fingerHint, setFingerHint] = useState(false);
  const scrollsWithPage = narrow && !enlarged;

  useEffect(() => {
    const map = L.map(nodeRef.current, {
      renderer: L.canvas({ padding: 0.3, tolerance: matchMedia("(pointer: coarse)").matches ? 10 : 3 })
    }).setView([49.235, 6.997], 12);

    let tileLoaded = false;
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    })
      .on("tileload", () => { tileLoaded = true; setTilesFailed(false); })
      .on("tileerror", () => { if (!tileLoaded) setTilesFailed(true); })
      .addTo(map);

    const group = L.featureGroup().addTo(map);
    group.bindTooltip((shape) => tooltipContent(shape.feature), { sticky: true, className: "feature-tooltip" });
    group.on("click", (event) => onSelectRef.current({ key: event.layer.feature.key, latlng: event.latlng }));

    const popup = L.popup({ minWidth: 250, maxWidth: 300, maxHeight: 240, autoPanPadding: [12, 12] });
    map.on("popupclose", () => onSelectRef.current(null));

    const resizeObserver = new ResizeObserver(() => map.invalidateSize({ animate: false }));
    resizeObserver.observe(nodeRef.current);

    mapRef.current = map;
    groupRef.current = group;
    popupRef.current = popup;
    mapApiRef.current = {
      fitToData: () => fitTo(map, group),
      viewArea: () => map.getBounds()
    };

    return () => {
      resizeObserver.disconnect();
      map.off("popupclose");
      map.remove();
    };
  }, [mapApiRef]);

  useEffect(() => {
    const map = mapRef.current;
    const coarse = matchMedia("(pointer: coarse)").matches;
    map.dragging[scrollsWithPage && coarse ? "disable" : "enable"]();
    map.scrollWheelZoom[scrollsWithPage ? "disable" : "enable"]();
    if (!scrollsWithPage || !coarse) {
      return undefined;
    }

    const node = nodeRef.current;
    let hideTimer;
    const showHint = (event) => {
      if (event.touches.length !== 1) {
        setFingerHint(false);
        return;
      }
      setFingerHint(true);
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => setFingerHint(false), 1400);
    };
    node.addEventListener("touchmove", showHint, { passive: true });
    return () => {
      clearTimeout(hideTimer);
      setFingerHint(false);
      node.removeEventListener("touchmove", showHint);
    };
  }, [scrollsWithPage]);

  useEffect(() => {
    const group = groupRef.current;
    group.closeTooltip();
    group.clearLayers();
    shapesRef.current = new Map();
    features
      .slice(0, drawLimit)
      .sort((a, b) => drawOrder[geometryGroup(a.geometry.type)] - drawOrder[geometryGroup(b.geometry.type)])
      .forEach((feature) => {
        const shape = createShape(feature, colors.get(feature.layer));
        if (shape) {
          shape.feature = feature;
          shapesRef.current.set(feature.key, shape);
          group.addLayer(shape);
        }
      });

    if (fittedVersionRef.current !== datasetVersion && fitTo(mapRef.current, group)) {
      fittedVersionRef.current = datasetVersion;
    }
  }, [features, colors, datasetVersion]);

  useEffect(() => {
    const map = mapRef.current;
    const popup = popupRef.current;
    const shape = selection && shapesRef.current.get(selection.key);
    if (!shape) {
      map.closePopup(popup);
      return undefined;
    }

    const highlight = shape instanceof L.CircleMarker
      ? { fillColor: selectedColor, radius: 10 }
      : { color: selectedColor, weight: 6 };
    const originalStyle = Object.fromEntries(Object.keys(highlight).map((name) => [name, shape.options[name]]));
    shape.setStyle(highlight);

    const content = popupContent(shape.feature);
    content.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        map.closePopup(popup);
      }
    });
    let position = selection.latlng;
    if (!position) {
      position = centerOf(shape);
      map.setView(position, Math.max(map.getZoom(), 15), { animate: false });
    }
    popup.setLatLng(position).setContent(content).openOn(map);
    if (selection.moveFocus) {
      content.focus({ preventScroll: true });
    }

    return () => shape.setStyle(originalStyle);
  }, [selection, features, colors]);

  useEffect(() => {
    if (!area) {
      return undefined;
    }
    const [west, south, east, north] = area;
    const rectangle = L.rectangle([[south, west], [north, east]], {
      color: selectedColor, weight: 2, dashArray: "6 5", fillOpacity: 0.06, interactive: false
    }).addTo(mapRef.current);
    return () => rectangle.remove();
  }, [area]);

  return (
    <div className="stage">
      <div className="leaflet-map" ref={nodeRef} role="region" aria-label="Map of the features shown" />

      {drawing ? <DrawArea mapRef={mapRef} onDrawn={onDrawn} onCancel={onDrawCancel} /> : (
        <div className="map-buttons">
          <button type="button" disabled={!features.length} onClick={() => fitTo(mapRef.current, groupRef.current)}>
            Zoom to data
          </button>
          {narrow ? (
            <button type="button" onClick={onToggleEnlarged}>{enlarged ? "Smaller map" : "Larger map"}</button>
          ) : null}
        </div>
      )}

      {fingerHint ? <div className="finger-hint" aria-hidden="true">Use two fingers to move the map</div> : null}
      <div className="map-notes" role="status">
        {tilesFailed ? <p>The background map could not be loaded. Your features are still drawn.</p> : null}
        {features.length > drawLimit ? (
          <p>The map draws the first {formatCount(drawLimit)} of {formatCount(features.length)} features. Filter to see the rest.</p>
        ) : null}
      </div>
      {children}
    </div>
  );
}

function DrawArea({ mapRef, onDrawn, onCancel }) {
  const [corners, setCorners] = useState(null);

  useEffect(() => {
    const cancelOnEscape = (event) => {
      if (event.key === "Escape") {
        onCancel();
      }
    };
    window.addEventListener("keydown", cancelOnEscape);
    return () => window.removeEventListener("keydown", cancelOnEscape);
  }, [onCancel]);

  function pointFrom(event) {
    const box = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.min(Math.max(event.clientX - box.left, 0), box.width),
      y: Math.min(Math.max(event.clientY - box.top, 0), box.height)
    };
  }

  function start(event) {
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = pointFrom(event);
    setCorners([point, point]);
  }

  function finish(event) {
    if (!corners) {
      return;
    }
    const [from] = corners;
    const to = pointFrom(event);
    setCorners(null);
    if (Math.abs(from.x - to.x) < 8 || Math.abs(from.y - to.y) < 8) {
      return;
    }
    const map = mapRef.current;
    onDrawn(L.latLngBounds(
      map.containerPointToLatLng([from.x, from.y]),
      map.containerPointToLatLng([to.x, to.y])
    ));
  }

  const box = corners && {
    left: Math.min(corners[0].x, corners[1].x),
    top: Math.min(corners[0].y, corners[1].y),
    width: Math.abs(corners[0].x - corners[1].x),
    height: Math.abs(corners[0].y - corners[1].y)
  };

  return (
    <>
      <div
        className="draw-surface"
        onPointerDown={start}
        onPointerMove={(event) => corners && setCorners([corners[0], pointFrom(event)])}
        onPointerUp={finish}
        onPointerCancel={() => setCorners(null)}
      >
        {box ? <div className="draw-box" style={box} /> : null}
      </div>
      <div className="draw-help">
        <span role="status">Drag across the map to mark the area.</span>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </>
  );
}

function fitTo(map, group) {
  const bounds = group.getBounds();
  if (!bounds.isValid()) {
    return false;
  }
  map.fitBounds(bounds, { animate: false, maxZoom: 16, padding: [16, 16] });
  return true;
}

function centerOf(shape) {
  if (shape.getLatLng) {
    return shape.getLatLng();
  }
  // The middle vertex is on the line; the centre of the bounds often is not.
  let points = shape.getLatLngs();
  while (Array.isArray(points[0])) {
    points = points[0];
  }
  return shape instanceof L.Polygon ? shape.getBounds().getCenter() : points[Math.floor(points.length / 2)];
}

function element(tag, properties = {}, children = []) {
  const node = Object.assign(document.createElement(tag), properties);
  node.append(...children);
  return node;
}

function tooltipContent(feature) {
  const tags = Object.entries(feature.tags).filter(([key]) => key !== "name");
  const lines = tags.slice(0, 4).map(([key, value]) => element("div", { textContent: `${key} = ${value}` }));
  if (tags.length > 4) {
    lines.push(element("div", { className: "more", textContent: `Click for ${tags.length - 4} more` }));
  }
  return element("div", {}, [element("strong", { textContent: titleFor(feature) }), ...lines]);
}

function popupContent(feature) {
  const rows = Object.entries(feature.tags).flatMap(([key, value]) => [
    element("dt", { textContent: key }),
    element("dd", { textContent: value })
  ]);
  const content = element("div", { className: "popup", tabIndex: -1 }, [
    element("h2", { textContent: titleFor(feature) }),
    rows.length
      ? element("dl", {}, rows)
      : element("p", { textContent: "This feature has no tags." })
  ]);
  if (osmTypes.includes(feature.type) && Number(feature.id) > 0) {
    content.append(element("a", {
      href: `https://www.openstreetmap.org/${feature.type}/${Number(feature.id)}`,
      target: "_blank",
      rel: "noreferrer",
      textContent: `${feature.type} ${feature.id} on OpenStreetMap`
    }));
  }
  content.setAttribute("aria-label", `Tags of ${titleFor(feature)}`);
  content.setAttribute("role", "group");
  return content;
}

function createShape(feature, color) {
  const { type, coordinates } = feature.geometry;
  if (type === "Point") {
    const point = toLatLng(coordinates);
    return point && L.circleMarker(point, { radius: 7, color: "white", weight: 2, fillColor: color, fillOpacity: 0.95 });
  }
  const ring = (points) => points.map(toLatLng).filter(Boolean);
  if (type === "LineString") {
    return L.polyline(ring(coordinates), { color, weight: 3, opacity: 0.9 });
  }
  return L.polygon(
    type === "Polygon" ? coordinates.map(ring) : coordinates.map((polygon) => polygon.map(ring)),
    { color, fillColor: color, weight: 2, opacity: 0.9, fillOpacity: 0.35 }
  );
}

function toLatLng(coordinate) {
  if (!Array.isArray(coordinate) || coordinate.length < 2) {
    return null;
  }
  const [lon, lat] = coordinate.map(Number);
  return Number.isFinite(lon) && Number.isFinite(lat) ? [lat, lon] : null;
}
