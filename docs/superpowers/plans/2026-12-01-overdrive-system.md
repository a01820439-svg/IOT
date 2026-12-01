# OVERDRIVE End-to-End System Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make OVERDRIVE work end to end: the ESP32 runs real Pomodoro sessions, the dashboard sees them live and controls the device over Realtime, and everything is persisted in Supabase.

**Architecture:**
- The device owns the session state machine and the clock.
- It writes over Supabase REST/RPC and receives `comando` inserts and `configuracion` updates over a raw Phoenix WebSocket to Supabase Realtime, with a REST catch-up fallback.
- A Node simulator runs the same state machine (a pure JS module) and the same wire protocol, so everything except the C++ port is tested without hardware.
- The dashboard talks to Supabase only through `dashboard/overdrive-api.js`. The UI agent owns `index.html`.

**Tech Stack:**
- Supabase: Postgres 17, RLS, Realtime, Auth.
- Node 24: built-in `WebSocket`, `fetch`, `node:test`.
- `@supabase/supabase-js@2`.
- ESP32 Arduino core with links2004 WebSockets 2.7.x, ArduinoJson 7, LiquidCrystal_I2C, DHT sensor library.

**Spec:** `docs/superpowers/specs/2026-12-01-overdrive-system-design.md`

## Global Constraints

- Supabase project ref `hryuetvttmewvnkqkedi`, URL `https://hryuetvttmewvnkqkedi.supabase.co`. The device and dashboard use the **publishable key** (fetch it with the Supabase MCP `get_publishable_keys`). It's public by design, so it may be committed. The service key never is.
- **Never commit `secrets.h`** (Wi-Fi credentials). The repo `a01820439-svg/IOT` is public.
- **Do not edit `index.html`.** Another agent is rewriting the UI.
- Identifiers, enums, LCD text and DB names are in Spanish, matching the existing schema.
- Device IDs: `OVERDRIVE-01` (real board, dashboard default) and `OVERDRIVE-SIM` (simulator).
- Pins (ESP32 Dev Module):

  | Part | Pin |
  |---|---|
  | LCD I2C | SDA 21, SCL 22, address 0x27 |
  | Buzzer | 25 |
  | HC-SR04 | Trig 26, Echo 27 |
  | DHT11 | 4 |
  | LDR | 34 |
  | LED (Freenove 8 RGB LED Module: 8 WS2812 in a ring; IN header S→13, V→5 V, G→GND) | 13 |

- LDR calibration: `LUZ_MIN_RAW=200`, `LUZ_MAX_RAW=3800`.
- Timing constants, shared by firmware and simulator under these exact names:

  | Constant | Value |
  |---|---|
  | `AUTO_INICIO_MS` | 5000 |
  | `MUESTREO_PRESENCIA_MS` | 250 |
  | `MUESTRAS_DEBOUNCE` | 2 |
  | `BEEP_ALERTA_MS` | 3000 |
  | `ABANDONO_MS` | 120000 |
  | `LATIDO_ESTADO_MS` | 30000 |
  | `LATIDO_WS_MS` | 25000 |
  | `CATCHUP_MS` | 5000 |
  | `DESCONECTADO_MS` (dashboard) | 90000 |

- Distance `<= 0` (no echo) counts as **phone absent**.
- Realtime URL: `wss://hryuetvttmewvnkqkedi.supabase.co/realtime/v1/websocket?apikey=<publishable>&vsn=1.0.0`. Channel topic `realtime:overdrive-<dispositivo_id>`.
- Commit locally on branch `overdrive-software`, as JP approves when he picks the execution method. Never push without asking.

## Review Focus

1. **Duplicate delivery.** The same `comando` arrives over the WebSocket and from REST catch-up. It must execute exactly once. Test: Task 3 `dedupe_comandos`.
2. **Noisy ultrasonic.** A single no-echo or far sample during focus must not count a pickup. Two consecutive samples do. Test: Task 3 `debounce_presencia`.
3. **Network loss mid-session.** A failed `finalizar_sesion` or `reportar_estado` call must be retried until it succeeds, in order, and must not block the loop. Test: Task 4 `cola_reintentos`.
4. **Config edited mid-phase.** The running countdown keeps its length. New durations apply from the next phase. Test: Task 3 `config_siguiente_fase`.
5. **Stale state on the dashboard.** If the device goes offline, the web timer clamps at 0 and reports `desconectado` once `actualizado_en` is older than 90 s, instead of counting negative. Test: Task 2 `timer_desconectado`.

---

### Task 1: Database — commands, live state, RLS, Realtime

**Files:**
- Create: `supabase/migrations/20261201120000_comandos_estado_rls.sql`
- Create: `supabase/tests/rls_y_rpc.sql`
- Create: `.gitignore` (`secrets.h`, `node_modules/`, `.env`)

**Interfaces:**
- Produces, used by every later task:
  - **Enums:**
    - `tipo_comando`: `iniciar | detener | sonar_buzzer | mensaje_lcd | led | recargar_config`
    - `estado_comando`: `pendiente | ejecutado | rechazado`
    - `fase_dispositivo`: `inactivo | enfoque | descanso | alerta`
  - **Table `comando`:** `id bigint identity PK`, `dispositivo_id text FK`, `tipo tipo_comando`, `parametros jsonb not null default '{}'`, `estado estado_comando not null default 'pendiente'`, `creado_por uuid default auth.uid()`, `creado_en timestamptz default now()`, `ejecutado_en timestamptz`, `resultado text`. Index on `(dispositivo_id, estado)`.
  - **Table `estado_dispositivo`:** `dispositivo_id text PK FK`, `fase fase_dispositivo not null default 'inactivo'`, `sesion_id bigint FK null`, `segundos_restantes int not null default 0`, `celular_presente bool not null default false`, `levantamientos smallint not null default 0`, `actualizado_en timestamptz not null default now()`. Seeded with one row per existing device.
  - **RPCs** (`security definer`, `set search_path = public`, executable by anon and authenticated):
    - `reportar_estado(p_dispositivo text, p_fase fase_dispositivo, p_sesion bigint, p_segundos int, p_presente bool, p_levantamientos smallint) returns void` upserts the row and sets `actualizado_en = now()`.
    - `marcar_comando(p_id bigint, p_estado estado_comando, p_resultado text) returns void` raises if the command isn't `pendiente` or `p_estado = 'pendiente'`. Sets `ejecutado_en = now()`.
  - Existing `iniciar_sesion` / `finalizar_sesion` are unchanged.

- [ ] **Step 1: Write `supabase/tests/rls_y_rpc.sql`.** Each check runs in a `begin … rollback` block. `set local role anon` or `authenticated` + `set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}'`. Each check `raise exception`s on a wrong outcome and finishes with `select 'ok <name>'`. Checks:
  - `anon_no_lee_lectura`: `select count(*) from lectura` as anon returns 0 rows visible.
  - `anon_lee_configuracion`: returns ≥ 1.
  - `anon_inserta_lectura`: insert for `OVERDRIVE-SIM` succeeds.
  - `anon_no_inserta_comando`: insert raises `42501`.
  - `anon_no_actualiza_configuracion`: update affects 0 rows.
  - `auth_inserta_comando`: insert succeeds and `creado_por` equals the claim's sub.
  - `auth_actualiza_configuracion`: update affects 1 row.
  - `auth_lee_vistas`: `select * from v_resumen_sesiones` works.
  - `marcar_doble`: `marcar_comando(id,'ejecutado',null)` twice. The second raises.
  - `marcar_a_pendiente`: raises.
  - `reportar_estado_upsert`: called twice for the same device leaves one row, with `actualizado_en` ≈ `now()`.
- [ ] **Step 2: Run it before migrating.** Use Supabase MCP `execute_sql` with the file contents. Expected: fails at `anon_no_lee_lectura` (anon can read today) or on a missing `comando`.
- [ ] **Step 3: Write the migration.**
  - Enums, the two tables and the seed rows.
  - Both RPCs, with `grant execute … to anon, authenticated`.
  - RLS on both new tables:
    - `comando`: SELECT for anon and authenticated, INSERT for authenticated with `with check (true)`, no UPDATE policy (updates go through `marcar_comando`).
    - `estado_dispositivo`: SELECT for authenticated, no direct writes.
  - Drop the anon SELECT policies `dashboard lee dispositivo|sesion|lectura|eventos` and `dashboard lee configuracion`. Keep `esp32 lee configuracion`.
  - Add authenticated SELECT policies on `dispositivo`, `sesion`, `lectura`, `evento_actuador`, `configuracion`.
  - `alter view … set (security_invoker = on)` for all six `v_*` views.
  - `alter publication supabase_realtime add table lectura, sesion, evento_actuador, estado_dispositivo, comando, configuracion`.
  - `alter table comando replica identity full; alter table configuracion replica identity full;`
- [ ] **Step 4: Apply it.** Use MCP `apply_migration` with name `comandos_estado_rls`. Expected: success.
- [ ] **Step 5: Re-run the tests.** Use `execute_sql`. Expected: every `ok <name>` row, no exception. Then run MCP `get_advisors` (security). Expected: no new ERROR-level findings.
- [ ] **Step 6: Commit** the migration, the test and `.gitignore`: `feat(db): comandos, estado en vivo, RLS con login y Realtime`.

### Task 2: Dashboard data layer + contract for the UI agent

**Files:**
- Create: `dashboard/overdrive-api.js` (ES module, no build step)
- Create: `dashboard/package.json` (`"type":"module"`, devDependency `@supabase/supabase-js@^2`, script `"test": "node --test"`)
- Create: `dashboard/overdrive-api.test.js`
- Create: `docs/dashboard-api.md`
- Create: `tools/smoke-dashboard.mjs` (JP runs it with his own credentials in env vars)

**Interfaces:**
- Consumes the Task 1 tables and RPCs.
- Produces:
  - `export const SUPABASE_URL`, `export const SUPABASE_KEY`, `export const DISPOSITIVO_DEFAULT = 'OVERDRIVE-01'`.
  - `export function crearOverdrive({ createClient, url = SUPABASE_URL, key = SUPABASE_KEY }) -> api`. In the browser the UI imports `createClient` from `https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm` and passes it in.
  - `api.auth`: `{ signIn(email, password) -> Promise<{user}>`, `signOut()`, `getSession() -> Promise<session|null>`, `onAuthChange(cb) -> unsubscribe }`.
  - `api.data`:
    - `listDevices()`, `getConfig(id)`, `updateConfig(id, patch)`.
    - `listSessions(id, {limit=20})`, `listReadings(id, {sessionId, limit=200})`, `listEvents(id, {sessionId, limit=50})`, `getState(id)`.
    - View helpers: `dailyFocus(id, {days=14})`, `streak(id)`, `sessionSummary(id)`, `sessionEnvironment(id, {limit=20})`, `focusByHour(id)`, `deviceHealth(id)`.
    - All return plain rows and throw `Error` with the Supabase message on failure.
  - `api.commands.send(id, tipo, parametros = {}) -> Promise<comandoRow>`.
  - `api.live.subscribe(id, { estado, lectura, sesion, evento, comando, config }) -> unsubscribe`. Each handler gets `(row, eventType)`.
  - `export function tiempoRestante(estado, ahora = Date.now()) -> { fase, segundos, pausado, desconectado }`. Pure.

- [ ] **Step 1: Write the failing tests** for `tiempoRestante` in `dashboard/overdrive-api.test.js`:
  - `enfoque_cuenta_regresiva`: `{fase:'enfoque', segundos_restantes:600, actualizado_en: T}` at `T+60s` gives `{fase:'enfoque', segundos:540, pausado:false, desconectado:false}`.
  - `alerta_pausado`: `fase:'alerta'`, 300 s, at `T+60s` gives `segundos:300, pausado:true`.
  - `nunca_negativo`: 10 s at `T+60s` gives `segundos:0`.
  - `timer_desconectado`: at `T+91s` gives `desconectado:true`.
  - `inactivo`: gives `segundos:0, pausado:false`.
  - `null_estado`: `null` gives `{fase:'inactivo', segundos:0, pausado:false, desconectado:true}`.
- [ ] **Step 2: Run** `cd dashboard && npm install && npm test`. Expected: FAIL, export missing.
- [ ] **Step 3: Implement `tiempoRestante`, then the rest of `crearOverdrive`.**
  - `live.subscribe` opens one channel `dash-<id>` with a `postgres_changes` binding per table, filtered `dispositivo_id=eq.<id>`.
  - `commands.send` inserts and returns `.select().single()`.
- [ ] **Step 4: Run** `npm test`. Expected: PASS (6 tests).
- [ ] **Step 5: Write `docs/dashboard-api.md`.**
  - The import snippet, a sign-in → subscribe → render-timer loop (`setInterval` 1 s calling `tiempoRestante`), and every function above with its row shapes, copied from the Task 1 columns.
  - The command `parametros` shapes: `sonar_buzzer {patron:'corto'|'largo'|'melodia'}`, `mensaje_lcd {texto ≤16 chars, segundos}`, `led {modo:'on'|'off'|'parpadeo', segundos}`. `iniciar`, `detener` and `recargar_config` take `{}`.
  - The `led_anillo` note: the actuator enum is `lcd|buzzer|led`.
- [ ] **Step 6: Write `tools/smoke-dashboard.mjs`.** It reads `OVERDRIVE_EMAIL`/`OVERDRIVE_PASSWORD` from env, signs in, subscribes to `OVERDRIVE-SIM`, sends `sonar_buzzer`, waits up to 10 s for that comando's UPDATE to `ejecutado`, and exits 0 or 1. It runs in Task 7 with the simulator up.
- [ ] **Step 7: Commit.** `feat(dashboard): capa de datos overdrive-api.js y contrato para la UI`. Then tell JP that `docs/dashboard-api.md` is ready to hand to the UI agent.

### Task 3: Session state machine (pure JS, the firmware's reference)

**Files:**
- Create: `tools/simulador/maquina.mjs`
- Create: `tools/simulador/maquina.test.mjs`
- Create: `tools/package.json` (`"type":"module"`, script `"test": "node --test"`, no dependencies)

**Interfaces:**
- Produces: `export const CONST = { AUTO_INICIO_MS, MUESTREO_PRESENCIA_MS, MUESTRAS_DEBOUNCE, BEEP_ALERTA_MS, ABANDONO_MS }` (values from Global Constraints).
- Produces: `export function crearMaquina(config) -> { paso(evento) -> Accion[], snapshot() -> Snapshot }`.
  - **`config`:** `{ duracion_enfoque_min, duracion_descanso_min, modo_silencioso }`.
  - **`evento`:**
    - `{tipo:'tick', ahora}`
    - `{tipo:'distancia', cm, umbral, ahora}`
    - `{tipo:'comando', comando:{id, tipo, parametros}, ahora}`
    - `{tipo:'config', config}`
    - `{tipo:'sesion_iniciada', sesionId}`
  - **`Accion`:**
    - `{tipo:'iniciar_sesion'}`
    - `{tipo:'finalizar_sesion', estado:'completada'|'abandonada', segundos, levantamientos}`
    - `{tipo:'reportar_estado'}`
    - `{tipo:'evento', actuador:'lcd'|'buzzer'|'led', accion, valor}`
    - `{tipo:'buzzer', patron:'corto'|'largo'|'melodia'|'alerta'}`
    - `{tipo:'led', modo:'on'|'off'|'parpadeo'|'parpadeo_rapido'|'lento'}`
    - `{tipo:'lcd', l1, l2}` (each ≤ 16 chars)
    - `{tipo:'marcar_comando', id, estado:'ejecutado'|'rechazado', resultado}`
    - `{tipo:'recargar_config'}`: the transport layer re-reads `configuracion` and feeds back a `config` event.
  - **`Snapshot`:** `{ fase, sesionId, segundosRestantes, presente, levantamientos }`.
  - Behavior is exactly the spec's state machine (INACTIVO / ENFOQUE / ALERTA / DESCANSO and the command rules). LCD lines are refreshed at most once a second on `tick`.

- [ ] **Step 1: Write the failing tests** (`node:test`, synthetic clock):
  - `auto_inicio`: present samples for 5000 ms in `inactivo` produce `iniciar_sesion`, `fase='enfoque'`, `segundosRestantes = duracion_enfoque_min*60`.
  - `auto_inicio_interrumpido`: present for 4000 ms, then 2 absent samples, then present for 4000 ms gives no `iniciar_sesion`.
  - `debounce_presencia`: in `enfoque`, one `cm:-1` sample between present samples gives no pickup. Two consecutive give `levantamientos=1` and `fase='alerta'`.
  - `alerta_pausa_timer`: in `alerta` for 60 s, `segundosRestantes` doesn't change. Back in `enfoque`, it resumes.
  - `alerta_beep`: one `buzzer alerta` every 3000 ms. With `modo_silencioso` there's no buzzer, only `led parpadeo_rapido`.
  - `abandono`: 120000 ms absent gives `finalizar_sesion{estado:'abandonada'}` and `fase='inactivo'`.
  - `completa_y_descanso`: focus counts down to 0, giving `finalizar_sesion{estado:'completada', segundos: enfoque*60}`, `buzzer melodia`, and `fase='descanso'`.
  - `descanso_luego_auto_inicio`: at the end of the break with the phone present, `fase='inactivo'`, then `iniciar_sesion` 5 s later.
  - `comando_detener`: in `enfoque` gives `finalizar_sesion abandonada` + `marcar_comando ejecutado`. In `inactivo` gives `marcar_comando rechazado`.
  - `comando_iniciar`: in `inactivo` gives `iniciar_sesion` + `ejecutado`. In `descanso` gives `iniciar_sesion` and `fase='enfoque'`. In `enfoque` gives `rechazado` with `resultado` containing `"ya hay sesión"`.
  - `dedupe_comandos`: the same `id` delivered twice is executed once. The second produces no actions.
  - `config_siguiente_fase`: changing `duracion_enfoque_min` mid-focus leaves `segundosRestantes` on its current track. The next focus uses the new value.
  - `comandos_actuadores`: `sonar_buzzer`, `mensaje_lcd` (the LCD shows the text on l2 for `segundos`, then reverts) and `led` each emit their actuator action, an `evento` action and `ejecutado` in any phase. `recargar_config` emits `{tipo:'recargar_config'}` + `ejecutado`.
  - `reportes`: every phase change and every pickup emits `reportar_estado`.
- [ ] **Step 2: Run** `cd tools && npm test`. Expected: FAIL, module missing.
- [ ] **Step 3: Implement `crearMaquina`** in `tools/simulador/maquina.mjs`.
  - Keep the dedupe set bounded to the last 50 IDs.
  - Count focus seconds by accumulating present-time milliseconds, not wall time.
- [ ] **Step 4: Run** `npm test`. Expected: PASS (14 tests).
- [ ] **Step 5: Commit.** `feat(sim): máquina de estados de sesión de referencia`.

### Task 4: Device transport + simulator CLI

**Files:**
- Create: `tools/simulador/supabase-dispositivo.mjs`
- Create: `tools/simulador/supabase-dispositivo.test.mjs`
- Create: `tools/simulador/index.mjs` (CLI)

**Interfaces:**
- Consumes: `crearMaquina` from Task 3, and the RPCs and tables from Task 1.
- Produces: `export function crearCanal({ url, key, dispositivoId, WebSocketImpl = globalThis.WebSocket, fetchImpl = globalThis.fetch, onComando, onConfig }) -> { conectar(), cerrar(), conectado() -> bool }`.
  - It speaks the Phoenix protocol: `phx_join` with `{config:{postgres_changes:[{event:'INSERT',schema:'public',table:'comando',filter:'dispositivo_id=eq.<id>'},{event:'UPDATE',schema:'public',table:'configuracion',filter:'dispositivo_id=eq.<id>'}]}}`, and `heartbeat` on topic `phoenix` every `LATIDO_WS_MS`.
  - It reconnects with backoff of 1, 2, 4… up to 30 s.
  - On every `phx_reply ok` to the join, and every `CATCHUP_MS` while disconnected, it GETs `comando?dispositivo_id=eq.<id>&estado=eq.pendiente&order=id` and calls `onComando` for each.
- Produces: `export function crearRest({ url, key, fetchImpl }) -> { rpc(nombre, args) -> Promise<any>, insertar(tabla, fila) -> Promise<void>, leerConfig(id) -> Promise<config> }`.
- Produces: `export function crearCola(rest, { reintentoMs = 2000 }) -> { encolar(op), pendientes() -> number, bombear() -> Promise<void> }`.
  - `op` is `{tipo:'rpc'|'insertar', …}`.
  - Ops run strictly in order. A failure keeps the op at the head and retries after `reintentoMs`.
  - Exception: an `iniciar_sesion` op's result is returned through a callback so the machine gets `sesion_iniciada`.

- [ ] **Step 1: Write the failing tests** with fake `WebSocketImpl`/`fetchImpl`:
  - `join_payload`: on open, the first message sent is a `phx_join` with exactly the two `postgres_changes` bindings above.
  - `heartbeat`: one heartbeat is sent per 25 s (fake timers via `node:test` `mock.timers`).
  - `entrega_comando`: a server `postgres_changes` message carrying `data.record` calls `onComando(record)`.
  - `catchup_al_unir`: `phx_reply ok` triggers a GET of pending commands, each passed to `onComando`.
  - `catchup_desconectado`: while closed, the GET runs every 5 s.
  - `cola_reintentos`: `fetch` fails twice, then succeeds. The op is sent 3 times, ops behind it wait, and order is preserved.
- [ ] **Step 2: Run** `npm test`. Expected: the new tests fail.
- [ ] **Step 3: Implement** `crearCanal`, `crearRest` and `crearCola`. REST requests send the `apikey` and `Authorization: Bearer <key>` headers.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Write `tools/simulador/index.mjs`.** `node tools/simulador/index.mjs [--id OVERDRIVE-SIM]`.
  - Loads config over REST, builds the machine, opens the channel, and wires machine actions to queue ops. Buzzer, LED and LCD actions print a coloured line.
  - Keys: `c` toggles phone on/off the base (the fake distance becomes 4 cm or -1), `q` quits.
  - Fake DHT and LDR values with small noise. Posts a `lectura` every `intervalo_lectura_s`, tagged with the current `sesion_id`.
  - Calls `reportar_estado` on every `reportar_estado` action, plus every `LATIDO_ESTADO_MS`.
- [ ] **Step 6: Live check.** Run the simulator. Insert a command through MCP `execute_sql`: `insert into comando(dispositivo_id,tipo,parametros) values('OVERDRIVE-SIM','sonar_buzzer','{"patron":"corto"}')`. Expected: the simulator prints the buzzer line within about 1 s, and `select estado from comando order by id desc limit 1` gives `ejecutado`.
- [ ] **Step 7: Fallback check.** Start the simulator with `--sin-ws` (skip the socket, catch-up only). Insert again. Expected: executed within 5 s.
- [ ] **Step 8: Commit.** `feat(sim): simulador con Realtime, catch-up REST y cola de reintentos`.

### Task 5: ESP32 firmware

**Files:**
- Create: `firmware/overdrive/overdrive.ino` (setup/loop, pins, sensors, actuators)
- Create: `firmware/overdrive/maquina.h` (a line-by-line port of `maquina.mjs`, same constants, states and actions)
- Create: `firmware/overdrive/red.h` (Wi-Fi, REST with retry queue, Realtime WebSocket + catch-up; mirrors `supabase-dispositivo.mjs`)
- Create: `firmware/overdrive/secrets.example.h` (same macros as the test sketch's `secrets.h`: `WIFI_SSID`, `WIFI_PASSWORD`, `SUPABASE_URL`, `SUPABASE_KEY`, `DISPOSITIVO_ID`, plus `SUPABASE_HOST "hryuetvttmewvnkqkedi.supabase.co"`)
- Create: `firmware/README.md` (libraries + versions, board "ESP32 Dev Module", the pin table, and the bring-up checklist)

**Interfaces:**
- Consumes the Task 3 behavior and the Task 4 wire protocol, unchanged.
- Hardware access reuses the T3.2 code: `medirPromedio()`, `leerLuzRaw()`, `buzzerInit()`/`tono()` with the core 2.x/3.x `#if`, `LiquidCrystal_I2C lcd(0x27,16,2)`, `DHT dht(4, DHT11)`.

- [ ] **Step 1: Port the machine** into `maquina.h` as a struct with `paso()` methods that fill a fixed-size action array (max 8 per step, no heap). Write a comment table mapping each Task 3 test name to the C++ branch that implements it, so a reviewer can check parity.
- [ ] **Step 2: Implement `red.h`.**
  - `WebSocketsClient` `beginSSL(SUPABASE_HOST, 443, "/realtime/v1/websocket?apikey=" SUPABASE_KEY "&vsn=1.0.0")`.
  - Join and heartbeat payloads byte-identical to Task 4 (built with ArduinoJson).
  - REST via `HTTPClient` + `WiFiClientSecure::setInsecure()`, with an 8 s timeout.
  - A ring buffer of 16 pending ops, retried every 2 s.
  - Catch-up GET on join, and every 5 s while the socket is down.
- [ ] **Step 3: Write `overdrive.ino`.**
  - The loop has no `delay()`. Ultrasonic every 250 ms. DHT and LDR every `intervalo_lectura_s`. Machine `tick` every 100 ms. Calls `webSocket.loop()` and pumps the queue.
  - The buzzer patterns are non-blocking note sequences driven by `millis()`.
  - Prints to Serial at 115200 with the tags `[WiFi] [WS] [BD] [CMD] [FASE]`.
- [ ] **Step 4: Compile check.** If JP agrees to install `arduino-cli` + `esp32:esp32`, run `arduino-cli compile --fqbn esp32:esp32:esp32 firmware/overdrive`. Expected: success. Otherwise, a teammate compiles it in the Arduino IDE, and this step is marked unverified in the handoff.
- [ ] **Step 5: Write the README bring-up checklist.** It lists the exact Serial lines to expect: `[WiFi] OK`, `[BD] GET configuracion -> 200`, `[WS] unido`, `[BD] POST lectura -> 201`. Then: place the phone, `[FASE] enfoque` after 5 s. A dashboard `sonar_buzzer` gives `[CMD] sonar_buzzer ejecutado`. For each line, what to check if it's missing.
- [ ] **Step 6: Commit.** `feat(firmware): firmware ESP32 con sesiones, Realtime y cola REST`. Before committing, confirm `git status` shows no `secrets.h`.

### Task 6: Diagrams for the report

**Files:**
- Create: `docs/diagramas/modelo-bd.md` (Mermaid `erDiagram`: all 8 tables, columns with types, PK/FK, enums listed under the diagram)
- Create: `docs/diagramas/arquitectura.md` (Mermaid `flowchart`: sensors → ESP32 → REST/WSS → Supabase → Realtime → dashboard; plus a `sequenceDiagram` for "dashboard sends iniciar → device runs session → dashboard timer")

- [ ] **Step 1: Generate the ER diagram from the live schema.** Run MCP `list_tables` verbose after Task 1. Every column and FK in the output appears in the diagram.
- [ ] **Step 2: Write the architecture and sequence diagrams.** They match Tasks 1–5.
- [ ] **Step 3: Render-check** both files with the Mermaid preview in the browser pane (mermaid.live) or VS Code. Expected: no syntax errors.
- [ ] **Step 4: Commit.** `docs: diagramas de BD y arquitectura`.

### Task 7: End-to-end verification and UI integration

**Files:**
- Modify: whatever page the UI agent delivers, only to wire it to `overdrive-api.js` if it isn't already.

- [ ] **Step 1: Run the simulator and `tools/smoke-dashboard.mjs`.** JP runs the smoke script with his credentials in env vars. Expected: exit 0.
- [ ] **Step 2: Check the UI agent's page against the simulator** in the browser pane, with JP signing in himself:
  - The timer counts down and freezes in `alerta`.
  - Each start/stop/buzzer/LCD/LED control results in an `ejecutado` command.
  - A config edit reaches the simulator, which prints the reloaded config.
  - The charts show `OVERDRIVE-SIM` history.
- [ ] **Step 3: Fix wiring gaps** in the UI page, keeping the UI agent's markup and styles intact.
- [ ] **Step 4: Run the hardware run-through** with the README checklist once the teammates flash the board. Record which lines passed.
- [ ] **Step 5: Hosting.** GitHub Pages (Francisco enables it on `a01820439-svg/IOT`) or Vercel. Expected: the hosted URL loads, sign-in works, and live updates arrive.
