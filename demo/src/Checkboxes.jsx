import React from "react";

export function toggled(set, value) {
  const next = new Set(set);
  if (!next.delete(value)) {
    next.add(value);
  }
  return next;
}

export function Checkboxes({ title, options, active, onChange, error }) {
  return (
    <fieldset className="checks">
      <legend>{title}</legend>
      <div className="check-row">
        {options.map(([value, label]) => (
          <label className="check" key={value}>
            <input type="checkbox" checked={active.has(value)} aria-invalid={error ? true : undefined} onChange={() => onChange(toggled(active, value))} />
            {label}
          </label>
        ))}
      </div>
      {error ? <p className="field-error">{error}</p> : null}
    </fieldset>
  );
}
