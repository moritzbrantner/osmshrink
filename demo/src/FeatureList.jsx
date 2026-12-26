import React, { useState } from "react";
import { countLabel, formatCount, geometryLabel, titleFor } from "./features.js";

const rowStep = 100;

export function FeatureList({ features, onSelect }) {
  const [open, setOpen] = useState(false);
  const [rowLimit, setRowLimit] = useState(rowStep);

  return (
    <section className="feature-list" aria-label="Features shown">
      <button className="list-toggle" type="button" aria-expanded={open} aria-controls="featureList" onClick={() => setOpen(!open)}>
        {open ? "Close the list" : `List ${countLabel(features.length)}`}
      </button>
      <div id="featureList" className="list-scroll" hidden={!open}>
        {open && features.length ? (
          <table>
            <thead>
              <tr><th scope="col">Name</th><th scope="col">Layer</th><th scope="col">Shape</th></tr>
            </thead>
            <tbody>
              {features.slice(0, rowLimit).map((feature) => (
                <tr key={feature.key}>
                  <td><button type="button" onClick={(event) => onSelect(feature, event.currentTarget)}>{titleFor(feature)}</button></td>
                  <td>{feature.layer}</td>
                  <td>{geometryLabel(feature.geometry.type)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        {open && !features.length ? <p className="hint">No feature is shown.</p> : null}
        {features.length > rowLimit ? (
          <button className="wide" type="button" onClick={() => setRowLimit(rowLimit + rowStep)}>
            Show {rowStep} more ({formatCount(features.length - rowLimit)} left)
          </button>
        ) : null}
      </div>
    </section>
  );
}
