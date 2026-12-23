# osmshrink

A Rust library and CLI that downloads OpenStreetMap extracts, filters them and converts between geospatial formats. `docs/formats.md` lists the formats and what each conversion loses.

## Boundaries

- The library works without the CLI. Downloading, progress bars and argument parsing sit behind the `cli` feature; `cargo check --no-default-features` has to pass.
- `src/filter` owns OSM filtering. `src/geo.rs` is the format-neutral model. OSM nodes, ways and relations do not leak into it.
- A conversion that loses information reports it. Never drop data silently.
- Extracts are large. Filtering streams its input; `src/index.rs` owns the node index in memory or on disk.
- `src/geofabrik.rs` is the only place that knows Geofabrik addresses.
- `wasm/` and `demo/` use the library in the browser and own no filter rules.

## Checks

- `cargo fmt --all -- --check`, `cargo check --no-default-features`, `cargo check --no-default-features --features flatgeobuf`, `cargo clippy --all-targets --all-features`, `cargo test --all-features`.
- Demo: `bun install --frozen-lockfile` and the Playwright tests in `demo/`.
- `benches/` measures filtering and the node index. Run it before and after a change to either.
