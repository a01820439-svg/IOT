# OVERDRIVE dashboard: "Cuaderno" UI redesign

Date: 2026-12-01 · Owner: JP + Claude (UI agent) · Due: ~2026-12-03 · Branch: `dashboard-ui` (from `overdrive-software`)

Approved mockup: [`docs/design/dashboard-mockup.html`](../../design/dashboard-mockup.html). Open it over http, not as a file. The striped strip at the top only exists in the mockup and is not part of the product.

## Intent

The dashboard is one long page that looks AI-generated. It also no longer works: the database now requires sign-in to read data (see `docs/dashboard-api.md`), so the current anonymous reads come back empty.

Rebuild the page as a tabbed, signed-in dashboard in the approved **Cuaderno** style, with light and dark themes. The dashboard shows the device live and can control it: start/stop sessions, change settings, and drive the buzzer, LCD and LED strip.

It's graded under *dashboard*, *DB connection* and *web/app interaction* (10 points each). It also anchors the **live demo** (20 points). In the demo, a phone is lifted off the base and the screen must react unmistakably.

## Goals

- Six tabs with a top navbar: **Inicio, Sesiones, Ambiente, Actividad, Insights, Dispositivo**. There's also a sign-in screen.
- A live Pomodoro timer that follows the device, with **Iniciar / Detener** controls and visible feedback for each command (pendiente → ejecutado / rechazado).
- **Full-screen alert** while the phone is off the base (`fase = 'alerta'`), on every tab.
- Light and dark themes with a toggle.
- Everything goes through `js/api/overdrive-api.js`, as the contract requires. No raw `supabase.from` calls.
- Works with the real board (`OVERDRIVE-01`) and the simulator (`OVERDRIVE-SIM`).

## Non-goals

- Multi-user features, sign-up, or password reset. There's one team account.
- Editing history, or exporting data.
- A mobile app. The page should be usable on a phone, but desktop is the demo target.
- Changes to the database, RPCs, the data module, the simulator or the firmware. Those belong to the other agent's plan.

## Anti-goals

These count as failures even if the page technically works:

- **AI-generated look.** No glow or "aurora" backgrounds, no purple/blue gradients, no Inter, no emoji icons. No status dots or pill badges on every label, no grid of identical shadowed cards, and only one accent colour.
- A timer that looks live when the device is offline. When `desconectado`, show "sin conexión", not a countdown.
- An alert that strobes. Max ~1 flash per 1.5 s (WCAG 2.3.1 allows ≤ 3/s), and `prefers-reduced-motion` gets a steady tint.
- Breaking the demo. A failed query or command shows a message in place, and the rest of the page keeps working.
- Editing files the other agent owns: `js/api/`, `tools/`, `supabase/`, `firmware/`, and their docs.

## Constraints

- Static site, plain ES modules, no build step. It must be served over http (Vercel or GitHub Pages later).
- supabase-js comes from `https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm`, as in the contract.
- The data contract is `docs/dashboard-api.md`: row shapes, `commands.send`, `live.subscribe`, `tiempoRestante`. **The device owns the clock.** The UI never counts time on its own except through `tiempoRestante(estado)`.
- Commands: `iniciar` and `detener` take no duration. Durations live in `configuracion` and apply from the **next** phase. `mensaje_lcd.texto` is ≤ 16 characters. `led.color` is `#rrggbb`.
- The repo is public. The URL and publishable key built into the data module are meant to be public. Never commit anything else secret.
- Deadline: about 2 days. Prefer simple and robust.

## Approaches considered

**Visual direction.** Shown as mockups, picked by JP:

| | Direction | Outcome |
|---|---|---|
| A | *Instrumento*: dark device panel, LCD-style timer, key-cap tabs | Not picked |
| **B** | ***Cuaderno*: editorial notebook, serif numerals, ruled rows, one tomato accent** | **Picked**, with a light/dark toggle added |
| C | *Lámpara*: the current dark amber look, cleaned up | Not picked |

**How to build it.**

| | How | Trade-off |
|---|---|---|
| 1. Restyle in place | Keep the current renderers and `js/data/supabase.js`, and swap the markup and CSS | Not viable. The data layer reads anonymously and is now blocked by RLS. The demo-data shapes are wrong too (`led_anillo`). |
| **2. New UI on the data module (chosen)** | Replace `js/data`, `js/ui`, `js/events`, `js/state` and the Tailwind setup with tab modules built on `overdrive-api.js` and hand-written CSS tokens | Most work, but it's the only way that follows the contract and the RLS change. Reuses the formatters and insight rules. |
| 3. Framework (React/Vite) | Rewrite as an SPA | A build step and new tooling two days before the deadline. Not worth it. |

## Design

### Visual system (from the mockup)

- **Type:** *Instrument Serif* for display (page titles, timer, big stats, insight headlines). *IBM Plex Sans* for UI text. *IBM Plex Mono* for data values, IDs, times and command names. All loaded from Google Fonts.
- **Tokens:** CSS custom properties on `:root[data-theme]`:
  - light: `--bg #f4f1ea`, `--ink #1c1b19`, `--mut #6f6a60`, `--faint #a39d92`, `--rule #d9d3c7`, `--soft #e6e0d4`, `--tom #d9432b`, `--on-tom #fff`, `--field #fbf9f4`
  - dark: `--bg #171614`, `--ink #ece6da`, `--mut #8f887c`, `--faint #5f5a51`, `--rule #2f2c27`, `--soft #25231f`, `--tom #ec5a3f`, `--on-tom #170d0a`, `--field #1e1d1a`
- **One accent:** tomato (`--tom`). It marks the active tab, the primary button, the timer arc, threshold ticks, out-of-range values and the alert.
  - The only other colours allowed are the LED-strip preview colours: amber `#e9a23b` for focus, green `#6fae7a` for break, and the user-picked LED swatches. They copy the hardware, so they don't count as accents.
- **Layout:** hairline rules and columns, not boxed cards. Radius only on pills, buttons and inputs. No shadows.
- **Theme:** the first visit follows `prefers-color-scheme`. The toggle (Claro / Oscuro) saves the choice to `localStorage` (wrapped in try/catch). Set `data-theme` before first paint with a tiny inline script in `<head>` so the page doesn't flash the wrong theme.

### Shell

- **Sign-in screen:**
  - Shown when `auth.onAuthChange` reports no session.
  - Email and password, inline error with Supabase's message ("Invalid login credentials" → "Correo o contraseña incorrectos.").
  - No sign-up.
- **Navbar:**
  - Left: the italic serif wordmark.
  - Middle: tab buttons.
  - Right: device `<select>` (from `listDevices()`, default `DISPOSITIVO_DEFAULT`, last choice remembered), a connection line, and the theme toggle.
  - The connection line combines the Realtime channel and the device heartbeat, and is updated by `onStatus` and by the 1 s tick:
    1. Channel not `SUBSCRIBED`: "reconectando…" (in mut).
    2. Channel up, but `tiempoRestante(estado).desconectado`: "dispositivo sin conexión" (in tomato).
    3. Otherwise: "en vivo".
  - Sticky at the top.
  - On narrow screens the tabs scroll horizontally with no visible scrollbar, and the device select and theme toggle wrap below.
- **Tabs:**
  - Shown and hidden in place (all sections exist in the DOM).
  - The current tab lives in `location.hash` (`#sesiones`) so reload and back/forward work.
  - Tab buttons use `role="tablist"` / `aria-selected`.
- **Changing device:** unsubscribe, reload all data for the new id, and resubscribe.
- **Cerrar sesión:** lives on the Dispositivo tab.

### Live data flow

1. On sign-in, load in parallel: `getState`, `getConfig`, `listSessions`, `listReadings`, `listEvents`, `dailyFocus`, `streak`, `sessionSummary`, `sessionEnvironment`, `focusByHour` and `deviceHealth`. Each call is wrapped on its own, so one failure only blanks its own section, which shows a short message.
2. `live.subscribe(id, {...})` merges each change into a single store:
   - `estado` replaces the state row.
   - `lectura`, `evento` and `comando` are prepended (keep the newest ~200).
   - `sesion` is upserted by `id`.
   - `config` replaces the config row.
   After each change, re-render only the affected tabs.
3. A 1 s interval calls `tiempoRestante(estado)` and repaints only the timer and the alert's "fuera hace" counter.
4. When a session closes (`sesion` event with `estado ≠ 'en_curso'`), refetch the summary views (`dailyFocus`, `streak`, `sessionSummary`, `sessionEnvironment`, `focusByHour`).

### Tabs

**Inicio:**
- **Timer ring:** a thin SVG arc in tomato. During the break it's ink-coloured.
  - Big serif `mm:ss`, a heading and a sentence for each phase:
    - `enfoque`: "Enfocando · sesión N" and the end time, computed as `actualizado_en + segundos_restantes`.
    - `alerta`: "¡Regresa el celular!", timer frozen, heading in tomato.
    - `descanso`: "Descansa", arc in ink.
    - `inactivo`: "Listo para enfocarte", full ring empty, shows the configured focus duration.
    - `desconectado`: `--:--`, "Dispositivo sin conexión", and a note that commands will be delivered when it reconnects.
- **LED-strip preview:** 8 bars copying the hardware.
  - Focus: `ceil(8 × elapsed/total)` lit in amber.
  - Alert: all tomato, pulsing.
  - Break: all green, slow pulse.
  - Idle: off.
- **Primary/secondary buttons by phase:**
  - idle: **Iniciar sesión** (`iniciar`).
  - focus or alert: **Detener sesión** (`detener`).
  - break: **Saltar descanso** (`iniciar`) and **Detener**.
  - disconnected: both disabled.
- **Duration chips** (15 / 25 / 50, current value highlighted): `updateConfig(id, { duracion_enfoque_min })`, captioned "aplica desde la siguiente fase".
- **Command feedback line:** "`detener` enviado · esperando al dispositivo…", then "ejecutado" or "rechazado · {resultado}". It disappears ~6 s after the command resolves. Buttons stay disabled while a command is `pendiente`. If nothing resolves within 10 s, it shows "el dispositivo no respondió".
- **"Ahora en tu escritorio":** four meter rows for Celular, Temperatura, Humedad and Luz.
  - Each shows the latest reading, a hairline bar and a tomato tick at the configured threshold.
  - A row turns tomato when it's out of range.
  - Ranges: humidity comfort is 35–65 %, as in today's page. Distance uses `umbral_distancia_cm`.
- **Stat row:** minutes focused today, completed today (x of y), pickups today, streak days.
- **"Último aviso":** the top insight in one line, linking to Insights.

**Sesiones:**
- Stat row from `sessionSummary`: closed sessions, % completed, average focus minutes, average pickups.
- Bar chart of `dailyFocus` over 14 days (today in tomato), and a bar chart of `focusByHour` with a one-line takeaway about the best hour.
- Filter chips: Todas / Completadas / Abandonadas.
- Sessions table, newest first. `en_curso` rows are italic and `abandonada` rows are tomato. Clicking a row sets the session filter and jumps to **Actividad**.

**Ambiente:**
- Three big serif readings (temperature, humidity, light) with their thresholds.
- A line chart of the last ~3 h of `lectura` for the chosen metric (chips: Temperatura / Humedad / Luz). The threshold is a dashed tomato line, and abandoned-session spans are shaded `--soft`.
- Table from `sessionEnvironment`. Out-of-range averages are in tomato.

**Actividad:**
- Three columns:
  - **Comandos:** the `comando` rows with status and `resultado`.
    - The data module has no way to list past commands. The other agent will be asked to add `data.listCommands(id, {limit=20})` to `overdrive-api.js` and the contract. The UI never edits `js/api/`.
    - Until that exists, the column only shows commands seen live since the page loaded, with the empty state "Aún no hay comandos en esta visita".
    - Once `listCommands` exists, its result also seeds the pending state, so a reload mid-command keeps the buttons disabled.
  - **Actuadores:** `evento_actuador` (lcd / buzzer / led).
  - **Lecturas:** a table with out-of-threshold cells in tomato.
- When a session filter is active, a removable chip "Sesión N ✕" sits in the page header, and events and readings are refetched with `{ sessionId }`.

**Insights:**
- A numbered editorial list: a serif headline, one paragraph, and evidence in mono on the right.
- Start from the rules in today's `renderInsights` (abandonment vs. light and heat, pickups vs. threshold, low light), adapted to the new data. Add a best-hour insight from `focusByHour`.
- Always show at least one item. If there's no data, show a "Todavía no hay suficientes sesiones" message.

**Dispositivo:**
- **Configuración form:**
  - All `configuracion` fields with their DB ranges as captions and as `min`/`max` on the inputs.
  - Modo silencioso is a switch.
  - **Guardar cambios** sends only the changed fields with `updateConfig`. DB errors show inline.
  - **Recargar en el dispositivo** sends `recargar_config`.
  - Shows "Sin cambios pendientes" or "N cambios sin guardar".
- **Control manual:**
  - Buzzer: Corto / Largo / Melodía.
  - LCD message: an input with a 16-character counter that blocks sending at 17, sent for 10 s.
  - LED strip: mode chips (on / blink / off), colour swatches plus a hex readout, applied for 10 s.
  - Each control uses the same command-feedback pattern as Inicio.
- **Salud:** from `deviceHealth`: last connection, readings in 24 h, failed readings, actuator events.
- **Cerrar sesión.**

### Phone-off-base alert

While `tiempoRestante(estado).fase === 'alerta'` and the device is not `desconectado`:

- A fixed full-viewport overlay that ignores clicks:
  - A 10 px inset tomato border.
  - A tomato fill pulsing between 0 and 0.32 opacity on a 1.6 s cycle.
  - `prefers-reduced-motion`: a steady 0.12 tint instead.
- A tomato band under the navbar with `role="alert"`:
  - "¡Regresa el celular a la base!"
  - "Sesión N en pausa · fuera hace m:ss" (counted from when the UI entered `alerta`)
  - "Levantamiento N de esta sesión" (`estado.levantamientos`)
  - A **Detener sesión** button.
- `document.title` becomes "⚠ Regresa el celular — Overdrive", and goes back to normal when the alert ends.
- Shown on every tab. It ends as soon as the phase leaves `alerta`.
- No sound. The device's buzzer handles that, and browsers block audio until the user interacts.

### Files

- **Replaces:**
  - `index.html`: shell, sign-in, six sections, alert band and overlay.
  - `css/styles.css`: tokens and components.
  - `js/main.js`
  - `js/state.js`: the store.
  - `js/dom.js`
  - `js/utils.js`: formatters, reused.
- **Removes:** `js/tailwind.config.js`, the Tailwind and Chart.js CDN tags, `js/config.js` (the paste-key storage), `js/data/*` and `js/ui/*`.
- **Adds:**
  - `js/app.js`: auth, device, subscribe and render orchestration.
  - `js/theme.js`
  - `js/tabs.js`
  - `js/alert.js`
  - `js/commands.js`: send plus the feedback lifecycle.
  - `js/charts.js`: small SVG/CSS bar and line helpers that read the CSS tokens.
  - `js/insights.js`: pure rules.
  - `js/views/{inicio,sesiones,ambiente,actividad,insights,dispositivo,login}.js`
- Pure logic (insight rules, phase → view model, LED count, formatters) goes in modules that don't touch the DOM, so it can be unit-tested with `node --test` next to the existing `tools/tests`. The test file goes in `tools/tests/ui-*.test.mjs`, which only adds files under `tools/tests`.

## Verification

**Signing in for tests (JP's decision):**
- The builder never types the team credentials.
- When the live checks are ready, JP signs in once himself in the app's browser pane. supabase-js keeps the session in `localStorage`, and the builder runs every signed-in check after that.
- There is no fixture or demo mode.
- Everything that doesn't need data is checked before JP signs in: the sign-in screen, the theme toggle, the tab shell, and the alert overlay, triggered by putting a fake `estado` into the store from the console.

- **Unit:** phase → timer view model, including every phase plus `desconectado`; LED count; insight rules on fixture rows; formatters. Run with `cd tools && npm test`.
- **Live with the simulator:**
  1. Sign in and select `OVERDRIVE-SIM`.
  2. Start from the web: the simulator runs it and the ring counts down.
  3. Press `c` in the simulator: the full-screen alert appears on any tab and clears when the phone returns.
  4. Stop from the web.
  5. Send a buzzer, LCD and LED command, and see each one marked `ejecutado`.
  6. Change the focus duration, then check that it applies to the next phase.
- **Browser checks:**
  - Both themes on every tab.
  - Reload keeps the tab and theme.
  - A 375 px wide screen has no horizontal scroll.
  - No console errors.
  - Sign out returns to the sign-in screen.
- **Offline:** stop the simulator. After 90 s the timer shows "sin conexión", and the buttons are disabled.

## Calls I made (JP can overrule)

- Light/dark follows the system on first visit, then remembers the choice.
- Duration chips change the saved focus duration and don't start anything.
- "Ajustes" is renamed **Dispositivo**, and it absorbs the manual actuator controls.
- Charts are hand-written SVG/CSS instead of Chart.js, so they follow the theme tokens and add no dependency.
- Tailwind is dropped for plain CSS tokens. The design uses only a few components, and the Play CDN isn't meant for production.
- The alert is a slow pulse with no browser sound.
- The navbar connection line also reports the device heartbeat, so it never says "en vivo" next to an offline timer.
- Command history depends on a new `listCommands` from the other agent, and works live-only until then.
- Development happens in its own worktree on branch `dashboard-ui`, cut from `overdrive-software`.

## Left to the builder

- Exact copy for the empty and error states.
- Chart axis tick density.
- How the session filter is cleared when switching devices.
- Pagination limits beyond the contract defaults.
- Small spacing changes for mobile.
