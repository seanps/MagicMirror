# Devlog

This file records **decisions and rationale** — the _why_ behind non-trivial choices made in this project.

- It is **not a changelog**. Git owns what changed; this file owns why.
- Routine edits, config tweaks, and bug fixes do not belong here unless they reveal a non-obvious tradeoff.
- **Newest entries go on top.**

## 2026-07-26 — Pi provisioning: detect the display server at the seat, not the shell

**Context:** Preparing the first real Pi deployment. `pi-setup.sh` chose between the Wayland and X11 start scripts by reading `WAYLAND_DISPLAY`, and module presentation tweaks were accumulating in `config/custom.css`. Both are wrong in a way that only shows up on the target machine: the script is run over SSH, where `WAYLAND_DISPLAY` is never set, so it silently took the X11 branch on every run regardless of the actual session; and `config/` is gitignored, so anything put there never reaches the Pi via `git pull`.

**Decision:** Ask logind what the seat is actually running (`loginctl show-session -p Type`) rather than trusting the invoking shell's environment, falling back to the OS version only when there is no graphical session to inspect (headless first boot). Treat `config/` as machine-local state that travels by `scp`: anything a fresh clone must have — module styling, defaults — belongs in tracked module files instead. Also enable `ELECTRON_ENABLE_GPU=1`, since MagicMirror disables hardware acceleration by default and the Pi 4/5 VideoCore handles compositing better than the CPU.

**Alternatives rejected:** Probing for a Wayland socket in `/run/user/$UID` — rejected as more brittle than asking logind and still wrong when the script runs before any session exists. Committing `config/config.js` so settings travel with the code — rejected because it holds the Groq API key; the gitignore is load-bearing. Leaving hardware acceleration off — rejected, but flagged as the first thing to revert if the display misbehaves, since it is the one change here whose effect is hardware-dependent.

**Consequences:** Machine-local config and the repo can now drift silently — the deployment story depends on the `scp` step, and `displaypower`'s schedule lives only on the Pi. Presentation belonging to a module must go in that module's CSS even when `custom.css` would be more convenient. `displaypower` now requires `wlr-randr` to be installed, which the script handles; the `vcgencmd` fallback no longer controls display power on Pi 4/5, so a silent no-op there means the wrong driver was detected.

**Refs:** PR #6, `29051c5e` — `scripts/pi-setup.sh`, `defaultmodules/wind/wind.css`

## 2026-07-25 — Transit feed: conditional GET with client-side re-timing

**Context:** The transit helper downloaded Halifax's city-wide TripUpdates feed (~365 KB) every 30s and fully decoded it to display ~5 arrivals at one stop — roughly 1 GB/day of transfer plus constant protobuf decoding on ARM.

**Decision:** Use `If-None-Match`/ETag conditional GETs (verified: the HRM server returns 304 with an empty body) and cache _absolute departure timestamps_ rather than precomputed "minutes away". On a 304 we skip both download and decode, then recompute countdowns from the cache. Poll interval relaxed 30s → 60s.

**Alternatives rejected:** Caching the rendered arrivals and reusing them on 304 — rejected because "3 min away" decays with wall-clock time even when the feed is byte-identical, so the display would silently freeze. Gzip — measured, the server returns the protobuf uncompressed at the same size, so there is nothing to gain.

**Consequences:** The helper now has two distinct responsibilities (decode vs. publish) split into `extractDepartures()` and `publish()`. Any future change to arrival rendering must happen in `publish()`, which runs on every tick, not on the decode path, which does not.

**Refs:** `defaultmodules/transit/node_helper.js`

---

## 2026-07-18 — design polish: consistent sizing, wind width constraint, Groq prompt tuning

**Context:** After building transit, wind, and nature modules, the mirror layout was garbled — modules overlapped, font sizes varied wildly across modules (wind speed at 3.25rem, transit at 1.2em, forecast text at 3em), and the wind module's forecast text spanned the full viewport width.

**Decision:** Established a size hierarchy across all custom modules: clock as hero (8rem), key data at 2rem (transit routes/times, wind speed), species names at 1.8rem, body text at 1.1rem, metadata at 0.75rem. Wind module width constrained via inline style set from `wind.js` — CSS `max-width` approaches all failed because MagicMirror's absolutely-positioned regions have no explicit width, making percentage-based constraints ineffective, and `.region table { width: 100% }` forced tables to viewport width regardless of parent constraints. Nature module redesigned: dropped QR codes entirely in favour of a clean text list (species name + metadata line), which is more compact and readable at mirror distance. Transit module gained arrival times (e.g. "10:07 p.m.") computed from GTFS departure timestamps. Groq forecast prompt shortened to demand two sentences max with plain-language water descriptions and a clear verdict.

**Alternatives rejected:** CSS-only width constraints on `.wind-panel` via `max-width`, `display: inline-block`, `overflow: hidden`, ID selectors, `!important` — all failed due to the interaction between absolutely-positioned regions and `width: auto` parent chains. Inline style from the module's `start()` method was the only reliable approach.

**Consequences:** Wind module width depends on `#module_5_wind` element ID which is assigned by MagicMirror based on module order in config — reordering modules in config.js would change the ID, but the inline style approach targets `this.identifier` so it's actually stable. Nature module no longer has QR codes, so scanning individual sightings requires manually looking up the `#id`.

**Refs:** `defaultmodules/wind/wind.js`, `defaultmodules/wind/wind.css`, `defaultmodules/nature/`, `defaultmodules/transit/`, `config/custom.css`

---

## 2026-07-18 — nature module: iNaturalist nearby wildlife sightings with per-row QR codes

**Context:** Wanted a "what's been spotted nearby" feed on the mirror showing recent wildlife sightings near Halifax — birds, mammals, reptiles, and fungi — as a glanceable list with a way to quickly open any sighting on a phone.

**Decision:** Fetch from the iNaturalist public API (no key required), filtered to four `iconic_taxa` groups, polled every 3 hours (sightings aren't real-time). Originally built with photo thumbnails, but pivoted to a text-only table with a per-row QR code linking to `inaturalist.org/observations/{id}` — more compact and more useful since the QR opens the full observation with all photos, comments, and ID discussion. QR codes generated via `api.qrserver.com` img src (no dependency). Photos were dropped entirely, eliminating the need for CC license filtering at the API level. Node_helper caches last result and re-sends on browser reconnect to avoid "Loading…" flicker.

**Alternatives rejected:** Photo thumbnails with CC license filtering — dropped because photos at mirror-readable size consumed too much real estate and the licensing filter (`photo_license` param) reduced the result pool unnecessarily once photos weren't displayed. Single rotating QR at the bottom — rejected in favour of per-row QR since the list is short enough (10 items) and individual scanning is more useful. `qrcode` npm package for server-side generation — rejected to avoid a new dependency; the external QR API is reliable and degrades gracefully (broken img if API is down).

**Consequences:** Module depends on `api.qrserver.com` availability for QR images — if that service goes down, QR codes silently disappear but the sighting list still renders. The `#id` is shown as text fallback for manual lookup. iNaturalist API has no auth but expects polite rate limiting; the 3-hour default interval is well within their guidelines.

**Refs:** `defaultmodules/nature/`, `defaultmodules/defaultmodules.js`

---

## 2026-07-17 — wind module: three independent sources for Halifax Harbour wind

**Context:** As a boater, wind conditions in Halifax Harbour need to be immediately legible from the mirror — speed, gusts, direction, and active warnings. No single source is reliable alone: real-time buoys drop out for days, model data has no observation lag but isn't measured, and EC marine forecasts are prose issued 4×/day. Hiding a dropped-out source behind stale data is actively dangerous.

**Decision:** Three sources fetched and rendered independently, each failing on its own without blanking the panel. Open-Meteo GEM (modelled, always populated, knots returned directly) provides a live baseline. The SmartAtlantic Herring Cove ERDDAP buoy provides a real measurement, explicitly labelled with its observation age and greyed out past a configurable stale threshold — turning buoy dropouts into an obvious "don't trust this" signal rather than a silent failure. The Environment Canada marine RSS Atom feed (weather.gc.ca/rss/marine/06000_e.xml) provides the human-readable forecast and warning banner; parsed with regex on the server side.

**Alternatives rejected:** EC Datamart XML (`dd.weather.gc.ca/marine_weather/xml/06000_e.xml`) — confirmed 404, does not exist for this site. Single-source approach — rejected because each source answers a different question (current model / lagged measurement / issued forecast) and has distinct failure modes. Adding an XML parser dependency — rejected; the Atom feed is simple enough for regex extraction with no new deps.

**Consequences:** Buoy staleness is a first-class display concern, not an implementation detail — the stale threshold is user-configurable. Warning banner is only shown when EC issues one; the absence of a banner is meaningful. Module degrades gracefully: any source can be unavailable without affecting the others.

**Refs:** `defaultmodules/wind/`, `defaultmodules/defaultmodules.js`, `config/config.js`

---

## 2026-07-16 — transit module: Halifax Transit real-time arrivals via GTFS-RT

**Context:** Checking bus arrivals for routes 54/55/56/62 near Crichton Ave, Dartmouth NS required manually consulting Halifax Transit's schedule or app. Adding a mirror module to show upcoming arrivals at a specific stop eliminates that friction.

**Decision:** Use the Halifax Transit GTFS-RT TripUpdates protobuf feed (`gtfs.halifax.ca`) with `gtfs-realtime-bindings` for decoding. The node_helper polls every 30 s, filters by configured `stopId` and `routes`, computes minutes-away from departure timestamps, and sends sorted arrivals to the browser module. `undici` (already a production dep) handles the fetch; no API key is required.

**Alternatives rejected:** Static GTFS schedule parsing — rejected because it requires downloading and parsing a large zip on every deploy, has no real-time delay/cancellation data, and goes stale between feed refreshes. Third-party transit APIs — rejected to avoid API key management and external service dependency; the official HRM open data feed is free and direct.

**Consequences:** Adds `gtfs-realtime-bindings` as a production dependency (Protocol Buffers). The user must look up their exact `stopId` from Halifax Transit's static GTFS `stops.txt` before the module shows data. Route IDs in the feed are strings (e.g. `"56"`) and must match exactly in config.

**Refs:** `defaultmodules/transit/`, `defaultmodules/defaultmodules.js`, `package.json`

---

## 2026-07-16 — displaypower module: built-in display sleep/wake with driver auto-detection

**Context:** The previous MagicMirror installation required manually maintained cron jobs and shell scripts to sleep/wake the connected monitor on a schedule. These lived outside the mirror, were fragile across Pi OS upgrades (X11 vs Wayland command differences), and had no integration with the mirror itself (e.g. couldn't be triggered by other modules like a PIR sensor).

**Decision:** Implement display power control as a first-class default module (`displaypower`) with a `node_helper.js` that auto-detects the display driver at startup (`wlopm` → `wlr-randr` → `x11` → `vcgencmd` fallback), manages a cron schedule via the existing `croner` dependency, and exposes `DISPLAY_POWER` / `DISPLAY_POWER_STATE` notifications so future modules (e.g. PIR sensor) can control the display at runtime.

**Alternatives rejected:** External cron jobs — rejected because they break on OS upgrades, can't be triggered by mirror events, and add setup burden on each Pi deployment. A config-level `schedule` option on the server — rejected because it would couple display logic to core server code rather than keeping it modular.

**Consequences:** Future sensor modules can send `DISPLAY_POWER` notifications without knowing the underlying driver. The module must be added to `config.js` to activate — it ships inert. Wayland output name defaults to `HDMI-A-1` which may need overriding via `display` config on some Pi setups.

**Refs:** `e90630e4` — `defaultmodules/displaypower/`
