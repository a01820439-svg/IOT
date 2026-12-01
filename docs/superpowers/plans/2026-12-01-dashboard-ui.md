# OVERDRIVE Dashboard "Cuaderno" UI — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the single anonymous dashboard page with a signed-in, six-tab "Cuaderno" dashboard (light/dark) that mirrors and controls the OVERDRIVE device through `js/api/overdrive-api.js`.

**Architecture:** Static site, plain ES modules, no build step. Pure logic (timer view model, store merging, command tracking, insights, config diffing, chart markup) lives in DOM-free modules under `js/model/` and `js/` and is unit-tested with `node --test`. Thin view modules in `js/views/` render each tab from a single store; `js/app.js` wires auth, device selection, initial load, Realtime subscription and the 1 s tick.

**Tech Stack:** HTML + CSS custom properties, ES modules, supabase-js 2.45.4 (jsDelivr `+esm`), Google Fonts (Instrument Serif, IBM Plex Sans, IBM Plex Mono), Node 24 `node --test` for unit tests.

**Spec:** `docs/superpowers/specs/2026-12-01-dashboard-ui-design.md` (mockup: `docs/design/dashboard-mockup.html`; data contract: `docs/dashboard-api.md`).

## Global Constraints

- Never edit `js/api/`, `tools/` (except adding `tools/tests/ui-*.test.mjs`), `supabase/`, `firmware/`, `docs/dashboard-api.md`, or the other agent's spec/plan.
- All Supabase access goes through `crearOverdrive({ createClient })`; no `supabase.from(...)` and no use of `api.client`.
- supabase-js import URL exactly: `https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm`.
- No Tailwind, no Chart.js, no Inter, no gradients/glows, no shadows, no emoji icons. One accent: `--tom`. Only extra colours: LED amber `#e9a23b`, LED green `#6fae7a`, and user-picked LED swatches.
- Theme tokens exactly as in the spec's "Visual system" (light and dark values).
- All UI copy in Spanish; every value from the DB that goes into `innerHTML` passes through `escapeHtml` (from `js/utils.js`).
- The UI never runs its own countdown: remaining time always comes from `tiempoRestante(estado, ahora)`.
- Alert pulse ≥ 1.5 s per cycle (spec: 1.6 s, opacity 0 → 0.32); `prefers-reduced-motion: reduce` → steady 0.12 tint.
- `localStorage` access wrapped in try/catch. Keys: `overdrive_tema` (`'light'|'dark'`), `overdrive_dispositivo`.
- Tests run with: `cd tools && npm test` (Node 24, picks up `tools/tests/**/*.test.mjs`).
- The builder never types the team credentials. JP signs in himself in the browser pane before signed-in checks (Task 9).
- Commit after each task with a Spanish conventional message ending in `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Failed sensor reads (`temperatura_c`, `humedad_pct`, `luz_pct`, `distancia_cm` = `null`)** → meters show "—", charts leave a gap, insights skip the row; nothing renders `NaN` or `null`. Tests: Task 1 (`meterVista`), Task 2 (insights), Task 4 (`linea` gaps).
2. **Device with no `estado_dispositivo` / no `configuracion` row** (fresh device, failed fetch) → timer shows the `desconectado` view, duration chips fall back to 25/5 min, Inicio still renders. Test: Task 1 (`vistaTimer` with `estado: null, config: null`).
3. **Double-click or command that never resolves** → buttons disabled while a command is `pendiente`; after 10 s the line says "el dispositivo no respondió" and buttons re-enable; `rechazado` shows `resultado`. Tests: Task 3 (`crearSeguimiento`).
4. **HTML in device/user text** (`resultado`, `valor`, LCD message, device `nombre`) → rendered as text. Test: Task 6 (`renderActividad` escapes a `<img onerror>` payload).
5. **Out-of-range or blank config input and LCD text > 16 chars** → blocked before sending, inline message; DB errors still shown. Tests: Task 1 (`validarConfig`, `RANGOS`), Task 7 (LCD counter disables send at 17).

---

## File map

| File | Responsibility |
|---|---|
| `index.html` | Shell: pre-paint theme script, sign-in screen, navbar, alert band, six `<section>`s, flash overlay |
| `css/styles.css` | Tokens (light/dark), typography, rules/columns, buttons, chips, meters, tables, charts, alert, login, responsive |
| `js/main.js` | Entry: `import { iniciar } from './app.js'; iniciar();` |
| `js/app.js` | Auth gate, device select, initial load, `live.subscribe`, 1 s tick, render dispatch, `window.overdrive` debug hook |
| `js/theme.js` | Theme toggle + persistence |
| `js/tabs.js` | Hash-based tab switching, `aria-selected` |
| `js/alert.js` | Full-screen alert on/off, "fuera hace" counter, `document.title` |
| `js/store.js` | Store shape + `aplicarCambio` merge rules (pure) |
| `js/commands.js` | `crearSeguimiento` command lifecycle (pure) |
| `js/insights.js` | `generarInsights` rules (pure) |
| `js/charts.js` | `barras`, `linea` markup builders (pure strings) |
| `js/model/timer.js` | `vistaTimer` phase → view model, LED count (pure) |
| `js/model/conexion.js` | `lineaConexion` (pure) |
| `js/model/config.js` | `RANGOS`, `diffConfig`, `validarConfig`, `meterVista` (pure) |
| `js/views/login.js`, `inicio.js`, `sesiones.js`, `ambiente.js`, `actividad.js`, `insights.js`, `dispositivo.js` | One renderer per screen |
| `js/utils.js` | Kept: `escapeHtml`, `formatDurationFromSeconds`, `formatDateTime`, `formatTimeOnly` (+ `formatReloj`, `formatHora` added in Task 1) |
| Deleted | `js/tailwind.config.js`, `js/config.js`, `js/state.js`, `js/dom.js`, `js/events.js`, `js/data/`, `js/ui/` |

Shared view signature (all `js/views/*.js` except login):
`export function render(root: HTMLElement, store: Store, ctx: Ctx): void`, where
`Ctx = { api, id: string, seguimiento, ahora: () => number, ir(tab: string, opciones?: { sessionId?: number }): void, enviar(tipo: string, parametros?: object, origen?: 'inicio'|'dispositivo'): Promise<void>, recargar(partes?: string[]): Promise<void>, filtro: { sessionId: number|null } }`.

---

### Task 1: Pure view models — timer, connection line, config, meters

**Files:**
- Create: `js/model/timer.js`, `js/model/conexion.js`, `js/model/config.js`
- Modify: `js/utils.js` (add `formatReloj`, `formatHora`; delete `computeStreakDays`, unused)
- Test: `tools/tests/ui-model.test.mjs`

**Interfaces:**
- Consumes: `tiempoRestante` from `js/api/overdrive-api.js` (returns `{fase, segundos, pausado, desconectado}`).
- Produces:
  - `formatReloj(segundos: number) → 'mm:ss'` (minutes not capped at 59: 3000 s → `'50:00'`).
  - `formatHora(date: Date) → 'HH:MM'` (24 h, `es-MX`, local time).
  - `vistaTimer({ estado, config, ahora, pendiente = false }) → VistaTimer` where
    `VistaTimer = { fase: 'enfoque'|'descanso'|'alerta'|'inactivo'|'desconectado', reloj: string, sub: string, kicker: string, titulo: string, texto: string, fin: Date|null, progreso: number /*0..1, fraction of ring drawn*/, arco: 'tom'|'ink', leds: { encendidos: number /*0..8*/, modo: 'ambar'|'rojo'|'verde'|'apagado' }, botones: Array<{ etiqueta: string, comando: 'iniciar'|'detener', primario: boolean, habilitado: boolean }>, alerta: boolean }`.
  - `lineaConexion(canal: string|null, desconectado: boolean) → { texto: string, tono: 'normal'|'mut'|'tom' }`.
  - `RANGOS = { duracion_enfoque_min:[1,120], duracion_descanso_min:[1,60], umbral_distancia_cm:[2,50], luz_minima_pct:[0,100], temp_maxima_c:[10,50], intervalo_lectura_s:[5,600] }`.
  - `diffConfig(original: object, formulario: object) → object` (only changed keys; numeric fields coerced with `Number`, `modo_silencioso` boolean).
  - `validarConfig(patch: object) → Record<string, string>` (empty object = valid; message `'Entre {min} y {max}'` for out-of-range, `'Requerido'` for blank/NaN).
  - `meterVista(tipo: 'celular'|'temperatura'|'humedad'|'luz', lectura: object|null, config: object|null) → { valor: string, nota: string, relleno: number /*0..1*/, marca: number /*0..1*/, fuera: boolean }`.

- [ ] **Step 1: Write the failing tests** in `tools/tests/ui-model.test.mjs`

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vistaTimer } from '../../js/model/timer.js';
import { lineaConexion } from '../../js/model/conexion.js';
import { RANGOS, diffConfig, validarConfig, meterVista } from '../../js/model/config.js';
import { formatReloj } from '../../js/utils.js';

const T = Date.parse('2026-12-01T17:00:00Z');
const cfg = { duracion_enfoque_min: 25, duracion_descanso_min: 5, umbral_distancia_cm: 8, luz_minima_pct: 40, temp_maxima_c: 28 };
const est = (fase, s, extra = {}) => ({ fase, segundos_restantes: s, sesion_id: 32, levantamientos: 1, actualizado_en: new Date(T).toISOString(), ...extra });

test('reloj_formato', () => { assert.equal(formatReloj(1062), '17:42'); assert.equal(formatReloj(3000), '50:00'); assert.equal(formatReloj(0), '00:00'); });

test('timer_enfoque', () => {
  const v = vistaTimer({ estado: est('enfoque', 1062), config: cfg, ahora: T });
  assert.equal(v.reloj, '17:42'); assert.equal(v.titulo, 'Enfocando'); assert.equal(v.kicker, 'Sesión 32');
  assert.equal(v.sub, 'de 25:00'); assert.equal(v.fin.toISOString(), new Date(T + 1062_000).toISOString());
  assert.ok(Math.abs(v.progreso - 1062 / 1500) < 1e-9); assert.equal(v.arco, 'tom');
  assert.deepEqual(v.leds, { encendidos: 3, modo: 'ambar' });           // ceil(8 * 438/1500) = 3
  assert.deepEqual(v.botones.map(b => [b.etiqueta, b.comando, b.primario, b.habilitado]), [['Detener sesión', 'detener', true, true]]);
  assert.equal(v.alerta, false);
});

test('timer_alerta_congelado', () => {
  const v = vistaTimer({ estado: est('alerta', 1062), config: cfg, ahora: T + 30_000 });
  assert.equal(v.reloj, '17:42'); assert.equal(v.sub, 'en pausa'); assert.equal(v.titulo, '¡Regresa el celular!');
  assert.deepEqual(v.leds, { encendidos: 8, modo: 'rojo' }); assert.equal(v.alerta, true);
  assert.equal(v.botones[0].comando, 'detener');
});

test('timer_descanso', () => {
  const v = vistaTimer({ estado: est('descanso', 190), config: cfg, ahora: T });
  assert.equal(v.titulo, 'Descansa'); assert.equal(v.sub, 'de 05:00 · descanso'); assert.equal(v.arco, 'ink');
  assert.deepEqual(v.leds, { encendidos: 8, modo: 'verde' });
  assert.deepEqual(v.botones.map(b => [b.etiqueta, b.comando, b.primario]), [['Saltar descanso', 'iniciar', true], ['Detener', 'detener', false]]);
});

test('timer_inactivo_usa_config', () => {
  const v = vistaTimer({ estado: est('inactivo', 0), config: { ...cfg, duracion_enfoque_min: 50 }, ahora: T });
  assert.equal(v.reloj, '50:00'); assert.equal(v.titulo, 'Listo para enfocarte'); assert.equal(v.progreso, 0);
  assert.deepEqual(v.botones.map(b => [b.etiqueta, b.comando]), [['Iniciar sesión', 'iniciar']]);
});

test('timer_desconectado_sin_filas', () => {           // Review Focus 2
  const v = vistaTimer({ estado: null, config: null, ahora: T });
  assert.equal(v.fase, 'desconectado'); assert.equal(v.reloj, '--:--'); assert.equal(v.titulo, 'Dispositivo sin conexión');
  assert.ok(v.botones.length === 2 && v.botones.every(b => !b.habilitado)); assert.equal(v.alerta, false);
  const viejo = vistaTimer({ estado: est('alerta', 900), config: cfg, ahora: T + 91_000 });
  assert.equal(viejo.fase, 'desconectado'); assert.equal(viejo.alerta, false);
});

test('timer_pendiente_deshabilita', () => {
  const v = vistaTimer({ estado: est('enfoque', 600), config: cfg, ahora: T, pendiente: true });
  assert.ok(v.botones.every(b => !b.habilitado));
});

test('linea_conexion', () => {
  assert.deepEqual(lineaConexion('SUBSCRIBED', false), { texto: 'en vivo', tono: 'normal' });
  assert.deepEqual(lineaConexion('SUBSCRIBED', true), { texto: 'dispositivo sin conexión', tono: 'tom' });
  assert.deepEqual(lineaConexion('CHANNEL_ERROR', false), { texto: 'reconectando…', tono: 'mut' });
  assert.deepEqual(lineaConexion(null, true), { texto: 'reconectando…', tono: 'mut' });
});

test('config_diff_y_validacion', () => {                // Review Focus 5
  const orig = { ...cfg, intervalo_lectura_s: 30, modo_silencioso: false };
  assert.deepEqual(diffConfig(orig, { ...orig, duracion_enfoque_min: '50', modo_silencioso: true }), { duracion_enfoque_min: 50, modo_silencioso: true });
  assert.deepEqual(diffConfig(orig, { ...orig }), {});
  assert.deepEqual(validarConfig({ duracion_enfoque_min: 121 }), { duracion_enfoque_min: 'Entre 1 y 120' });
  assert.deepEqual(validarConfig({ temp_maxima_c: NaN }), { temp_maxima_c: 'Requerido' });
  assert.deepEqual(validarConfig({ luz_minima_pct: 0 }), {});
  assert.deepEqual(RANGOS.intervalo_lectura_s, [5, 600]);
});

test('meter_nulos_y_fuera', () => {                     // Review Focus 1
  assert.equal(meterVista('temperatura', { temperatura_c: null }, cfg).valor, '—');
  assert.equal(meterVista('temperatura', null, cfg).valor, '—');
  const t = meterVista('temperatura', { temperatura_c: 28.6 }, cfg);
  assert.equal(t.valor, '28.6 °C'); assert.equal(t.fuera, true); assert.equal(t.nota, 'máximo 28 °C');
  assert.equal(meterVista('luz', { luz_pct: 33 }, cfg).fuera, true);
  assert.equal(meterVista('humedad', { humedad_pct: 70 }, cfg).fuera, true);
  const c = meterVista('celular', { distancia_cm: 5, celular_presente: true }, cfg);
  assert.equal(c.valor, 'en base · 5.0 cm'); assert.equal(c.fuera, false);
  assert.equal(meterVista('celular', { distancia_cm: 11.2, celular_presente: false }, cfg).valor, 'fuera · 11.2 cm');
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `cd tools && npm test`
Expected: FAIL — `Cannot find module '../../js/model/timer.js'`.

- [ ] **Step 3: Implement the three modules and the two formatters**

Phase copy (exact; `kicker` = `Sesión {sesion_id}` when there is one, else `Sin sesión activa`; disconnected kicker `Sin reporte reciente`):

| fase | titulo | sub | texto |
|---|---|---|---|
| enfoque | `Enfocando` | `de {enfoque mm}:00` | `El celular está en la base. Termina a las {formatHora(fin)}.` |
| alerta | `¡Regresa el celular!` | `en pausa` | `El temporizador se detuvo. La base está parpadeando en rojo.` |
| descanso | `Descansa` | `de {descanso mm}:00 · descanso` | `Buen bloque. Levántate y estírate; el siguiente empieza solo.` |
| inactivo | `Listo para enfocarte` | `listo` | `Pon el celular en la base o inicia desde aquí.` |
| desconectado | `Dispositivo sin conexión` | `sin datos` | `Revisa que la base esté encendida y con Wi-Fi. Los comandos se entregarán al reconectar.` |

`desconectado` wins whenever `tiempoRestante(...).desconectado` is true. Defaults when `config` is null: 25 / 5 min. `fin = actualizado_en + segundos_restantes` only for `enfoque`/`descanso`. `progreso = segundos / total` (enfoque/descanso/alerta; alerta uses the enfoque total), 0 otherwise. LED count in enfoque `Math.min(8, Math.ceil(8 * (total - segundos) / total))`. Meter `marca`/`relleno` scales: celular 0–25 cm, temperatura 0–50 °C, humedad/luz 0–100 %; humidity comfort fixed 35–65 %, note `confort 35 – 65 %`; luz note `mínimo {luz_minima_pct} %`; celular note `umbral {umbral_distancia_cm} cm`.

- [ ] **Step 4: Run to verify they pass**

Run: `cd tools && npm test`
Expected: all `ui-model` tests PASS, existing tests still PASS.

- [ ] **Step 5: Commit**

```bash
git add js/model js/utils.js tools/tests/ui-model.test.mjs
git commit -m "feat(dashboard): modelos puros de temporizador, conexión y configuración"
```

---

### Task 2: Insights rules

**Files:**
- Create: `js/insights.js`
- Test: `tools/tests/ui-insights.test.mjs`

**Interfaces:**
- Produces: `generarInsights({ sesiones = [], lecturas = [], config = null, porHora = [] }) → Array<{ id: string, titulo: string, texto: string, evidencia: { valor: string, etiqueta: string } }>` — never empty; order = rule order below.

Rules (ids and titles exact; `texto` is the builder's, one or two sentences in the mockup's tone; thresholds default 40 % / 28 °C / 8 cm when `config` is null; rows with `null` sensor fields are ignored for that sensor):
1. `abandono-ambiente` — abandoned sessions that have ≥ 1 reading (`lectura.sesion_id`) with `luz_pct < luz_minima_pct` or `temperatura_c > temp_maxima_c`. Title `Abandonas cuando hay poca luz o calor.`; evidencia `{ valor: '{n} de {abandonadas}', etiqueta: 'abandonos con ambiente fuera de rango' }`.
2. `mejor-hora` — from `porHora` rows with `sesiones >= 2`, max `minutos_promedio`. Title `Tu mejor hora es a las {hora} h.`; evidencia `{ valor: levantamientos_promedio.toFixed(1), etiqueta: 'levantamientos promedio a esa hora' }`.
3. `umbral-estricto` — readings with `celular_presente === true` and `umbral < distancia_cm <= umbral + 2`. Title `El umbral de {umbral} cm podría ser muy estricto.`; evidencia `{ valor: String(n), etiqueta: 'lecturas justo arriba del umbral' }`.
4. `luz-baja` — distinct sessions with any reading `luz_pct < luz_minima_pct` (only if rule 1 did not fire). Title `La luz quedó bajo {min} % en {n} sesión(es).`
5. `foco-limpio` — ≥ 1 closed session and total `levantamientos` = 0. Title `No levantaste el celular en tus últimas sesiones.`
6. Fallback when nothing fired: id `sin-datos`, title `Todavía no hay suficientes sesiones.`

- [ ] **Step 1: Write the failing tests** — `insight_abandono_ambiente` (2 abandoned sessions, one with `luz_pct: 33` → item 0 id `abandono-ambiente`, evidencia.valor `'1 de 2'`); `insight_mejor_hora` (rows hora 10 `{sesiones:3, minutos_promedio:24, levantamientos_promedio:0.6}` and hora 16 `{sesiones:1, minutos_promedio:30}` → title `Tu mejor hora es a las 10 h.`, valor `'0.6'`); `insight_umbral` (readings 8.5 and 9 cm present, 11 cm absent → valor `'2'`); `insight_ignora_nulos` (abandoned session whose only reading has `luz_pct: null, temperatura_c: null` → no `abandono-ambiente`); `insight_fallback` (`generarInsights({})` → `[{ id: 'sin-datos', ... }]`, length 1).
- [ ] **Step 2: Run to verify they fail** — `cd tools && npm test` → FAIL, module not found.
- [ ] **Step 3: Implement `generarInsights` in `js/insights.js`.**
- [ ] **Step 4: Run to verify they pass** — `cd tools && npm test` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(dashboard): reglas de insights sobre sesiones, lecturas y umbrales"`

---

### Task 3: Store merging and command tracking

**Files:**
- Create: `js/store.js`, `js/commands.js`
- Test: `tools/tests/ui-store.test.mjs`

**Interfaces:**
- Produces (`js/store.js`):
  - `crearStore() → Store` with `{ dispositivos: [], estado: null, config: null, sesiones: [], lecturas: [], eventos: [], comandos: [], diario: [], racha: null, resumen: null, ambiente: [], porHora: [], salud: null, canal: null, errores: {} }`.
  - `aplicarCambio(store: Store, tipo: 'estado'|'lectura'|'sesion'|'evento'|'comando'|'config', fila: object, evento: 'INSERT'|'UPDATE'|'DELETE') → Set<string>` (tabs to re-render) — mutates `store`.
  - `sesionCerro(fila) → boolean` (`fila.estado !== 'en_curso'`).
  - `MAX_FILAS = 200`.
- Produces (`js/commands.js`):
  - `crearSeguimiento({ ahora = Date.now, timeoutMs = 10_000, retencionMs = 6_000 } = {}) → { enviado(fila, origen), actualizado(fila), pendiente(): boolean, linea(origen): { tipo: string|null, texto: string, tono: 'mut'|'normal'|'tom' } | null, sembrar(filas), error(origen, mensaje) }` — visible text is `tipo` (rendered `<span class="mono">`) followed by `texto`; `error()` records a send failure as `{ tipo: null, texto: mensaje, tono: 'tom' }`.

Merge rules: `estado`, `config` replace; `sesion` upsert by `id`, keep `inicio` desc; `lectura`/`evento` prepend, dedupe by `id`, cap `MAX_FILAS`; `comando` upsert by `id` (UPDATE changes `estado`), newest first; `DELETE` removes by `id`. Affected tabs: estado→`inicio`; lectura→`inicio, ambiente, actividad`; sesion→`inicio, sesiones, ambiente, insights`; evento→`actividad`; comando→`inicio, actividad, dispositivo`; config→`inicio, ambiente, dispositivo`.

Tracker copy (exact `texto`, with `tipo` = the command's `tipo`): pendiente `enviado · esperando al dispositivo…` (tono `mut`); ejecutado `ejecutado` (`normal`); rechazado `rechazado · {resultado}` (`tom`); timeout `el dispositivo no respondió` (`tom`, `tipo` kept). `linea` returns `null` once `retencionMs` has passed after resolution/timeout. `pendiente()` is true while any tracked command is `pendiente` and younger than `timeoutMs`. `sembrar(filas)` (from a future `listCommands`) tracks rows still `pendiente` with `origen: 'inicio'`.

- [ ] **Step 1: Write the failing tests** — `store_upsert_sesion` (insert 31, then UPDATE 31 to `completada` → one row, `estado: 'completada'`, returned Set has `sesiones`); `store_tope_lecturas` (201 inserts → length 200, newest first); `store_comando_update` (INSERT then UPDATE same id → 1 row `ejecutado`); `store_dedupe` (same lectura id twice → 1 row); `seguimiento_ciclo` (fake clock: `enviado({id:41,tipo:'detener',estado:'pendiente'},'inicio')` → `pendiente()` true, text contains `esperando al dispositivo`; `actualizado({id:41,estado:'rechazado',resultado:'no hay sesión'})` → `pendiente()` false, tono `tom`, text contains `rechazado · no hay sesión`; +6001 ms → `linea('inicio')` null); `seguimiento_timeout` (no update, +10 001 ms → `pendiente()` false, text `el dispositivo no respondió`); `seguimiento_por_origen` (command from `dispositivo` → `linea('inicio')` null).
- [ ] **Step 2: Run to verify they fail** — `cd tools && npm test` → FAIL.
- [ ] **Step 3: Implement `js/store.js` and `js/commands.js`.**
- [ ] **Step 4: Run to verify they pass** — `cd tools && npm test` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(dashboard): store en vivo y seguimiento de comandos"`

---

### Task 4: Chart markup builders

**Files:**
- Create: `js/charts.js`
- Test: `tools/tests/ui-charts.test.mjs`

**Interfaces:**
- Produces:
  - `barras(valores: number[], { etiquetas = [], resaltarUltimo = false } = {}) → string` — HTML `<div class="chart">` with one `<div style="height:{pct}%">` per value (pct relative to max; max 0 → all `2%`), last bar gets class `today` when `resaltarUltimo`; followed by `<div class="axis">` with `etiquetas`.
  - `linea(puntos: Array<{ t: number, v: number|null }>, { umbral = null, sombreados = [], ancho = 1000, alto = 180, min, max } = {}) → string` — `<svg viewBox="0 0 {ancho} {alto}" preserveAspectRatio="none">`; one `<polyline>` per run of non-null values (Review Focus 1); dashed `<line>` with `stroke="var(--tom)"` at `umbral`; one `<rect fill="var(--soft)">` per `{ desde, hasta }` span; strokes use `var(--ink)`. Empty input → `<p class="mut">Sin lecturas en este periodo.</p>`.

- [ ] **Step 1: Write the failing tests** — `barras_alturas` (`[0, 50, 100]` → heights `2%`/`50%`/`100%`; `resaltarUltimo` puts `class="today"` on the third); `barras_todo_cero` (all heights `2%`); `linea_huecos` (values `[1, 2, null, 3, 4]` → exactly 2 `<polyline`); `linea_umbral` (contains `stroke-dasharray` and `var(--tom)`); `linea_vacia` (contains `Sin lecturas`).
- [ ] **Step 2: Run to verify they fail** — `cd tools && npm test` → FAIL.
- [ ] **Step 3: Implement `barras` and `linea`.** Time axis scales `t` linearly between first and last point; y scales `min..max` (defaults: data min/max padded 10 %, including `umbral`).
- [ ] **Step 4: Run to verify they pass** — `cd tools && npm test` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(dashboard): gráficas SVG/CSS que siguen el tema"`

---

### Task 5: Shell — markup, styles, theme, tabs, sign-in, app wiring, alert

**Files:**
- Rewrite: `index.html`, `css/styles.css`, `js/main.js`
- Create: `js/app.js`, `js/theme.js`, `js/tabs.js`, `js/alert.js`, `js/views/login.js`, `js/views/inicio.js`
- Delete: `js/tailwind.config.js`, `js/config.js`, `js/state.js`, `js/dom.js`, `js/events.js`, `js/data/`, `js/ui/`

**Interfaces:**
- Consumes: everything from Tasks 1–3; `crearOverdrive`, `tiempoRestante`, `DISPOSITIVO_DEFAULT`.
- Produces:
  - `index.html` ids: `#login` (form `#login-form`, inputs `#login-email`, `#login-pw`, `#login-error`), `#app`, `nav[role=tablist]` with `button[data-tab]` for `inicio, sesiones, ambiente, actividad, insights, dispositivo`, `#device-select`, `#conexion`, `.theme button[data-th]`, `#alert-band` (`#alert-fuera`, `#alert-sesion`, `#alert-levantamientos`, `#alert-detener`), `#flash`, and `<section id="tab-{name}" role="tabpanel">` ×6.
  - `theme.js`: `iniciarTema()`; pre-paint inline `<script>` in `<head>` sets `document.documentElement.dataset.theme` from `localStorage.overdrive_tema` or `matchMedia('(prefers-color-scheme: dark)')`.
  - `tabs.js`: `iniciarTabs(onCambio: (tab) => void)`, `irA(tab: string)`; `location.hash` holds the tab, default `inicio`, unknown hash → `inicio`.
  - `alert.js`: `actualizarAlerta(vista: VistaTimer, estado, ahora: number)` — toggles `body.alerting`, tracks when alert began (resets when it ends), fills band text (`Sesión {n} en pausa · fuera hace {m:ss}`, `Levantamiento {levantamientos} de esta sesión`), swaps `document.title` (`⚠ Regresa el celular — Overdrive` ↔ `Overdrive`).
  - `app.js`: `iniciar()`; `ctx` as in the shared signature; `window.overdrive = { store, renderTodo, aplicarCambio }` for console checks.
  - `views/login.js`: `renderLogin(root, { onSubmit(email, pw) })`; maps `Invalid login credentials` → `Correo o contraseña incorrectos.`, other errors shown verbatim.
  - `views/inicio.js`: `render(root, store, ctx)` — timer ring (SVG, r=120, `stroke-dasharray` 754 × `progreso`), LED preview, buttons from `vista.botones` calling `ctx.enviar(b.comando, {}, 'inicio')`, command line from `ctx.seguimiento.linea('inicio')`, duration chips 15/25/50 → `ctx.api.data.updateConfig(ctx.id, { duracion_enfoque_min })` with caption `aplica desde la siguiente fase`, four meters (`meterVista`), stat row (today's minutes = today's `diario` row, completed today `x de y` from `sesiones`, pickups today, `racha.dias_racha`), "Último aviso" = `generarInsights(...)[0]` with link to Insights.

App flow (in `app.js`): `onAuthChange` → no session: show `#login`, hide `#app`, unsubscribe; session: hide login, `listDevices` → fill select (saved choice if present, else `DISPOSITIVO_DEFAULT`), `cargarTodo()` (all 11 reads from spec "Live data flow" step 1 via `Promise.allSettled`, failures recorded in `store.errores[parte]` and shown in that section), then `live.subscribe(id, handlers)` where each handler calls `aplicarCambio` and re-renders the returned tabs (plus `seguimiento.actualizado(fila)` for `comando`; plus refetch of `diario, racha, resumen, ambiente, porHora` when `sesionCerro`). If `api.data.listCommands` exists, call it in `cargarTodo` and `seguimiento.sembrar(...)`. Device change: unsubscribe, reset store, clear filter, reload, resubscribe. 1 s tick: `vistaTimer` → repaint only the timer block, `lineaConexion` → `#conexion`, `actualizarAlerta`. `ctx.enviar` wraps `api.commands.send` in try/catch; a thrown error becomes the command line with tono `tom`.

CSS: port the mockup's styles (`docs/design/dashboard-mockup.html`) minus `.mockbar`; tokens exactly per spec; navbar collapses below 760 px (tabs scroll horizontally with `scrollbar-width: none`, tools wrap to a second row); at 375 px no horizontal scroll; columns stack below 900 px.

- [ ] **Step 1: Delete the old modules and Tailwind/Chart.js tags; write `index.html`, `css/styles.css`, `theme.js`, `tabs.js`, `alert.js`, `views/login.js`, `views/inicio.js`, `app.js`, `main.js`.** Other five sections render a `Cargando…` placeholder until their tasks land.
- [ ] **Step 2: Run unit tests** — `cd tools && npm test` → PASS (nothing imports deleted files).
- [ ] **Step 3: Browser check, signed out** — `preview_start` with config `site` from `.claude/launch.json` (serves this worktree on port 5173). Expected: sign-in screen in the system theme; wrong credentials are not tried by the builder; no console errors; `grep -rn "supabase.from\|api.client\|tailwind\|chart.js" js index.html` prints nothing.
- [ ] **Step 4: Browser check, shell without data** — in the console run `document.getElementById('login').hidden = true; document.getElementById('app').hidden = false;` then: click each tab → hash updates and reload keeps it; theme toggle switches tokens and survives reload; `window.overdrive.aplicarCambio(window.overdrive.store, 'estado', { fase: 'alerta', segundos_restantes: 900, sesion_id: 32, levantamientos: 1, actualizado_en: new Date().toISOString() }); window.overdrive.renderTodo()` → within 1 s the red band + pulsing overlay appear on every tab, title changes, counter counts up; repeat with `fase: 'enfoque'` → alert clears; emulate `prefers-reduced-motion: reduce` → steady tint; 375 px width → no horizontal scroll.
- [ ] **Step 5: Commit** — `git commit -m "feat(dashboard): shell Cuaderno con acceso, pestañas, tema, Inicio y alerta"`

---

### Task 6: Sesiones, Ambiente, Actividad, Insights tabs

**Files:**
- Create: `js/views/sesiones.js`, `js/views/ambiente.js`, `js/views/actividad.js`, `js/views/insights.js`
- Modify: `js/app.js` (register the four renderers; Actividad filter refetch)
- Test: `tools/tests/ui-views.test.mjs` (uses a minimal fake `root` object `{ innerHTML: '', querySelector: () => null, querySelectorAll: () => [], addEventListener() {} }` — views wire events via `root.addEventListener` delegation or null-guarded `querySelector`, so they run against the fake)

**Interfaces:**
- Consumes: `barras`, `linea` (Task 4), `generarInsights` (Task 2), store fields (Task 3), `ctx.ir`, `ctx.filtro`.
- Produces: `render(root, store, ctx)` in each file. Sesiones: stat row from `store.resumen` (`sesiones_cerradas`, `tasa_completadas_pct` %, `minutos_promedio` min, `levantamientos_promedio`), `barras` of `store.diario` (14 days, oldest → newest, today highlighted), `barras` of `store.porHora` with the `mejor-hora` insight's title as takeaway, filter chips `Todas | Completadas | Abandonadas` (local module state) over the sessions table (columns: Sesión, Inicio, Fin, Planeada, Enfocado, Levantamientos, Estado). Ambiente also renders the `store.ambiente` table (Sesión, Estado, Temp. prom., Humedad prom., Luz prom., Lecturas fuera de rango) with out-of-range averages in tomato. Sesiones row click → `ctx.ir('actividad', { sessionId })`; `ctx.ir` sets `ctx.filtro.sessionId`, refetches `listReadings`/`listEvents` with `{ sessionId }`, switches tab. Actividad header chip `Sesión {n} ✕` clears the filter and refetches unfiltered. Ambiente metric chips `Temperatura | Humedad | Luz` (local state in the module), last 3 h of `store.lecturas`, umbral from config (humidity: no umbral line), shaded spans = abandoned sessions' `[inicio, fin]` from `store.sesiones`. Insights renders every item from `generarInsights` as numbered rows `01, 02…`.

- [ ] **Step 1: Write the failing test** `actividad_escapa_html` (Review Focus 4): store with `comandos: [{ id: 1, tipo: 'mensaje_lcd', estado: 'rechazado', resultado: '<img src=x onerror=alert(1)>', creado_en: new Date().toISOString() }]`, `eventos: [{ id: 2, actuador: 'lcd', accion: 'mensaje', valor: '<b>x</b>', registrado_en: new Date().toISOString() }]` → `root.innerHTML` contains `&lt;img` and `&lt;b&gt;`, not `<img` or `<b>`. Plus `sesiones_vacio` (empty store → contains `Todavía no hay sesiones`) and `insights_numerados` (two insights → contains `01` and `02`).
- [ ] **Step 2: Run to verify they fail** — `cd tools && npm test` → FAIL.
- [ ] **Step 3: Implement the four views and wire them in `app.js`.** Comandos column empty state: `Aún no hay comandos en esta visita` (when `listCommands` is absent) / `Sin comandos` (when present). Out-of-threshold reading cells get class `tom`. Abandoned sessions class `st-ab`, running `st-run`.
- [ ] **Step 4: Run to verify they pass** — `cd tools && npm test` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(dashboard): pestañas Sesiones, Ambiente, Actividad e Insights"`

---

### Task 7: Dispositivo tab

**Files:**
- Create: `js/views/dispositivo.js`
- Modify: `js/app.js` (register renderer)
- Test: `tools/tests/ui-views.test.mjs` (add)

**Interfaces:**
- Consumes: `RANGOS`, `diffConfig`, `validarConfig` (Task 1); `ctx.enviar`, `ctx.api.data.updateConfig`, `ctx.api.auth.signOut`, `ctx.seguimiento.linea('dispositivo')`.
- Produces: `render(root, store, ctx)` plus exported pure helper `contadorLcd(texto: string) → { texto: '{n}/16', puedeEnviar: boolean }` (`puedeEnviar` false when `n === 0` or `n > 16`).

Behaviour: form fields for every key of `RANGOS` with `min`/`max` and caption `{unidad} · {min}–{max}` (units: `minutos, minutos, cm, %, °C, segundos`), plus switch `modo_silencioso` (caption `sin buzzer`). Status text `Sin cambios pendientes` / `{n} cambios sin guardar`. **Guardar cambios** → `validarConfig(diff)`; errors inline under the field; else `updateConfig(id, diff)`, DB error message inline. **Recargar en el dispositivo** → `enviar('recargar_config')`. Buzzer buttons `Corto | Largo | Melodía` → `enviar('sonar_buzzer', { patron: 'corto'|'largo'|'melodia' }, 'dispositivo')`. LCD → `enviar('mensaje_lcd', { texto, segundos: 10 }, 'dispositivo')`. LED → mode chips `Encendida | Parpadeo | Apagada` (`on|parpadeo|off`), swatches `#e9a23b #ec5a3f #6fae7a #3b82f6 #f5efe6` + hex readout → `enviar('led', { modo, color, segundos: 10 }, 'dispositivo')` (omit `color` when `modo === 'off'`). Salud rows from `store.salud`. **Cerrar sesión** → `api.auth.signOut()`. Re-render must not wipe unsaved form edits: keep a module-level draft keyed by device id and re-apply it after `innerHTML`.

- [ ] **Step 1: Write the failing tests** — `lcd_contador` (`'A ESTUDIAR!'` → `'11/16'`, true; 17 chars → false; `''` → false); `dispositivo_campos` (render with config → contains `min="1" max="120"` and `segundos · 5–600`).
- [ ] **Step 2: Run to verify they fail** — `cd tools && npm test` → FAIL.
- [ ] **Step 3: Implement `js/views/dispositivo.js`; register in `app.js`.**
- [ ] **Step 4: Run to verify they pass** — `cd tools && npm test` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(dashboard): pestaña Dispositivo con configuración y control manual"`

---

### Task 8: Ask the other agent for `listCommands`

Not code in this branch. Send the other agent (the `overdrive-software` session) a request: add `data.listCommands(id, { limit = 20 })` → `comando` rows newest first (`order('creado_en', { ascending: false })`) to `js/api/overdrive-api.js`, document it in `docs/dashboard-api.md`, with a unit test. The UI already feature-detects it (Task 5/6), so nothing here waits on it.

- [ ] **Step 1: Send the request** (SendMessage to that session if it is listed by ListAgents; otherwise write the request in the final report for JP to forward).
- [ ] **Step 2: Note the outcome** in the final report.

---

### Task 9: Live verification with the simulator (JP signs in)

**Files:** fixes only, wherever the checks fail.

- [ ] **Step 1: Start the simulator in the background** — `cd tools && npm install && npm run simulador` (JP's own machine; requires no credentials). Expected: it logs that it is connected as `OVERDRIVE-SIM`.
- [ ] **Step 2: Ask JP to sign in** in the browser pane at `http://localhost:5173/`. Wait for his confirmation. Never type credentials.
- [ ] **Step 3: Run the spec's checks** with `OVERDRIVE-SIM` selected: every tab shows data in both themes; Iniciar → simulator runs it, ring counts down, command line goes `ejecutado`; press `c` in the simulator → full-screen alert on any tab, clears when `c` again; Detener; buzzer/LCD/LED each → `ejecutado` in Actividad; change focus to 15 via chips → applies next phase; reload keeps tab/theme/device; 375 px no horizontal scroll; zero console errors; stop simulator → after 90 s `--:--`, "dispositivo sin conexión" in navbar, buttons disabled; Cerrar sesión → sign-in screen.
- [ ] **Step 4: Fix anything that failed, re-run `cd tools && npm test`, commit** — `git commit -m "fix(dashboard): ajustes de la verificación en vivo"`.
