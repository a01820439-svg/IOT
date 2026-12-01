# OVERDRIVE — end-to-end system design

Date: 2026-12-01 · Owners (software): JP + Claude · Hardware: Gael, Francisco · Due: ~2026-12-03

## Intent

OVERDRIVE is an ESP32 desk base for the phone. While the phone rests on it, a Pomodoro focus session runs. Lifting the phone counts as a pickup and triggers an alert. The web dashboard shows live state and history and can control the device. It's the final deliverable for *Implementación del IoT*. The rubric puts the most weight on a **working live demo (20 pts)**, followed by DB build, DB diagrams, dashboard, DB connection, web interaction and programming (10 each).

## Goals

- Real sessions driven by the physical device, with the timer on the LCD and mirrored live on the web.
- Two-way: the dashboard (behind a login) starts and stops sessions, edits config, and pokes actuators. The device reacts within about a second.
- Everything is persisted in Supabase so the dashboard's charts and insights use real data.
- Testable without hardware, because Gael and Francisco have the board.

## Non-goals

Alexa, multi-user/device management UI, OTA updates, TLS certificate pinning, mobile app.

## Anti-goals

- A demo that dies if one path (WebSocket) hiccups.
- Secrets in the repo (`a01820439-svg/IOT` is **public**).
- Stepping on the UI rework that another agent is doing in parallel.

## Constraints

- Hardware per T3.2:
  - LCD1602 I2C: SDA 21 / SCL 22, address 0x27
  - Passive buzzer: GPIO 25
  - HC-SR04: Trig 26 / Echo 27, with a 1k/2k divider on Echo
  - DHT11: GPIO 4
  - LDR: GPIO 34 (ADC1)
  - LED: a **Freenove 8 RGB LED Module** (8 WS2812 LEDs in a ring, D0–D7; IN header S/V/G). S on GPIO 13, V on 5 V, G on GND, OUT unconnected. Driven with Adafruit NeoPixel. It's still the `led` actuator in the DB. Idle: off. Focus: amber LEDs light up one by one around the ring, like a clock, as the block passes. Alert: all flash red. Break: green breathing.
  - No button.
- The board talks to Supabase project `hryuetvttmewvnkqkedi` with the **publishable key** (anon role).
- Existing DB:
  - Tables: `usuario`, `dispositivo`, `configuracion`, `sesion`, `lectura`, `evento_actuador`.
  - The `actuador` enum is `lcd|buzzer|led`.
  - RPCs `iniciar_sesion` / `finalizar_sesion`, and the `lectura → ultima_conexion` trigger.
  - Six `v_*` views.
- A dashboard Auth user exists (created by JP). It doesn't need a link to `usuario`.
- The ESP32 Arduino core is not on JP's machine. Teammates flash the board.

## Approaches considered (dashboard → device)

| | How | Trade-off |
|---|---|---|
| A. REST polling | ESP32 GETs pending commands every 2 s | Simplest, reuses the proven HTTPS path. Up to 2 s of lag. |
| **B. Realtime WebSocket (chosen by JP)** | ESP32 holds a `wss://` Phoenix-channel connection to Supabase Realtime and receives `comando` inserts instantly | Near-instant and a stronger "interconexión" story. More firmware complexity. |
| C. MQTT broker + bridge | HiveMQ etc. plus a bridge to Supabase | Extra infra. No time. |

**Decision: B**, with A as an automatic fallback (my call). Whenever the socket is down, and once on every (re)connect, the firmware fetches pending commands over REST. Commands are rows in a table, so nothing is lost while the socket is down.

## Architecture

```
            HTTPS REST (writes, RPCs, catch-up)
ESP32  ───────────────────────────────────────►  Supabase (Postgres + RLS)
  ▲     wss Realtime: INSERT comando, UPDATE configuracion        │
  └──────────────────────────────────────────────────────────────┤
                                                                  │ Realtime (all live tables)
Dashboard (supabase-js, signed in) ◄──────────────────────────────┘
  writes: INSERT comando, UPDATE configuracion
```

The **device owns the clock.** It reports `fase` + `segundos_restantes`, and Postgres stamps `actualizado_en = now()`. The web computes `fin = actualizado_en + segundos_restantes`. That needs no NTP on the ESP32 and causes no drift.

## Database changes (one migration, `supabase/migrations/`)

1. **`comando`**:
   - Columns: `id bigint identity`, `dispositivo_id → dispositivo`, `tipo`, `parametros jsonb default '{}'`, `estado`, `creado_por uuid default auth.uid()`, `creado_en`, `ejecutado_en`, `resultado text`.
   - `tipo` is an enum: `iniciar | detener | sonar_buzzer | mensaje_lcd | led | recargar_config`.
   - `estado` is an enum `pendiente | ejecutado | rechazado`, default `pendiente`.
2. **`estado_dispositivo`**:
   - Columns: `dispositivo_id PK → dispositivo`, `fase`, `sesion_id`, `segundos_restantes int`, `celular_presente bool`, `levantamientos smallint`, `actualizado_en timestamptz`.
   - `fase` is an enum: `inactivo | enfoque | descanso | alerta`.
3. **RPCs** (`security definer`, executable by anon):
   - `reportar_estado(...)` upserts the row and sets `actualizado_en = now()`.
   - `marcar_comando(p_id, p_estado, p_resultado)` only moves a command from `pendiente` to `ejecutado`/`rechazado`.
4. **RLS after the change** (anon is the device; authenticated is the dashboard):
   - anon: SELECT `configuracion`, `comando`. INSERT `lectura`, `evento_actuador`. EXECUTE the 4 RPCs. Nothing else.
   - authenticated: SELECT on all tables and views. INSERT `comando`. UPDATE `configuracion`.
   - The current anon SELECT policies on `dispositivo`, `sesion`, `lectura` and `evento_actuador` are dropped, so data needs the login.
   - Views get `security_invoker = on` so they respect RLS.
5. **Realtime publication**: `lectura`, `sesion`, `evento_actuador`, `estado_dispositivo`, `comando`, `configuracion`.
6. The existing `OVERDRIVE-SIM` history stays (it fills the charts). `OVERDRIVE-01` is the real board and the dashboard's default. Each device gets a seeded `estado_dispositivo` row (`inactivo`).

## Firmware (`firmware/overdrive/overdrive.ino`)

A non-blocking `millis()` loop with no `delay()` in steady state. `secrets.h` is gitignored, and a `secrets.example.h` is committed.

**State machine**

- **INACTIVO**
  - LED off. LCD: `Coloca tu celular`.
  - The phone present for 5 s straight, or a `comando iniciar`, calls `iniciar_sesion` and moves to ENFOQUE.
- **ENFOQUE**
  - LED solid. LCD row 1 shows `ENFOQUE  mm:ss`, row 2 shows `Lev:n  Cel:SI`. The countdown runs only while the phone is present.
  - Phone removed (debounced over 2 consecutive reads, 250 ms apart): `levantamientos++`, then go to ALERTA.
  - Countdown reaches 0: `finalizar_sesion(completada)`, a chime, then DESCANSO.
- **ALERTA** (phone away during focus)
  - Timer paused.
  - The buzzer beeps every 3 s. If `modo_silencioso` is on, the LED blinks fast instead.
  - Phone back: return to ENFOQUE.
  - Away for more than 120 s, or a `detener` command: `finalizar_sesion(abandonada)`, then INACTIVO.
- **DESCANSO**
  - LED slow blink, countdown of `duracion_descanso_min`. The phone may leave freely.
  - At the end: a chime, then INACTIVO. If the phone is still on the base, the 5 s auto-start begins the next focus block.
- A `detener` command in ENFOQUE or DESCANSO closes the session (`abandonada` if it's during focus) and goes to INACTIVO.
- An `iniciar` command in DESCANSO skips the rest of the break and starts focus. In ENFOQUE or ALERTA it's `rechazado` ("ya hay sesión").

**Telemetry**

- Every `intervalo_lectura_s`: one `lectura` row with the current `sesion_id`. DHT and LDR are read only then. The ultrasonic sensor is read every 250 ms for presence.
- `reportar_estado` runs on every phase change, pickup or command, plus a heartbeat every 30 s.
- `evento_actuador` rows are written for meaningful actuator changes only (e.g. `lcd/inicio`, `led/enfoque`, `buzzer/alerta_celular`, `buzzer/fin`), not for every beep.

**Commands**

- `iniciar`, `detener`.
- `sonar_buzzer {patron?}`.
- `mensaje_lcd {texto, segundos}`: overrides row 2 temporarily.
- `led {modo: on|off|parpadeo, segundos}`.
- `recargar_config`.
- An UPDATE to `configuracion` received over Realtime also reloads the config. Durations apply to the next phase.
- Each command ends with `marcar_comando`. A command that's impossible in the current state is marked `rechazado` with a reason.

**Realtime client**

- Library: links2004 **WebSockets** (2.7.x, already installed on JP's machine) via `beginSSL`.
- URL: `wss://<ref>.supabase.co/realtime/v1/websocket?apikey=<publishable>&vsn=1.0.0`.
- On connect it sends `phx_join` on topic `realtime:overdrive-<id>`, with `postgres_changes` for INSERT on `public.comando` filtered by `dispositivo_id=eq.<id>`, and UPDATE on `public.configuracion` filtered the same way.
- It sends `heartbeat` on topic `phoenix` every 25 s, and reconnects with backoff.
- The REST catch-up runs on connect, and every 5 s while disconnected.

**Libraries**: WebSockets (links2004), ArduinoJson v7, LiquidCrystal_I2C, DHT sensor library + Adafruit Unified Sensor. TLS uses `setInsecure()` (accepted for a class project).

## Dashboard data layer (contract for the UI agent)

The UI agent owns the page markup and styling. **I don't edit `index.html`.** I ship:

- **`dashboard/overdrive-api.js`**: a framework-free ES module wrapping supabase-js. It has the URL and publishable key built in.
  - `auth`: `signIn(email, pw)`, `signOut()`, `getSession()`, `onAuthChange(cb)`.
  - `data`: `listDevices()`, `getConfig(id)`, `updateConfig(id, patch)`, `listSessions(id, {limit})`, `listReadings(id, {sessionId, limit})`, `listEvents(id, {sessionId, limit})`, `getState(id)`, and helpers for the views (`dailyFocus`, `streak`, `sessionSummary`, `sessionEnvironment`, `focusByHour`, `deviceHealth`).
  - `commands`: `send(id, tipo, parametros)`, which returns the row. `onResult` comes through `live`.
  - `live`: `subscribe(id, {estado, lectura, sesion, evento, comando, config})` returns an `unsubscribe()` function.
  - `timer`: `remaining(estado, now = Date.now())` returns `{fase, segundos, pausado}`.
- **`docs/dashboard-api.md`**: the contract, the row shapes, and a minimal usage example, to hand to the UI agent now.

## Device simulator (`tools/simulador.mjs`)

A Node script that acts as `OVERDRIVE-SIM`. It uses the **same raw Phoenix WebSocket protocol and REST calls as the firmware**, runs the same state machine, and fakes sensors (with a key to "lift the phone"). It serves three purposes:

1. It proves the publishable key + Realtime + RLS path before any firmware is flashed.
2. It lets the UI agent and JP test the dashboard with no hardware.
3. It's a demo fallback if the board misbehaves on the day.

## Diagrams (rubric: DB model, 10 pts)

`docs/diagramas/` holds a Mermaid ER diagram of all tables and enums, plus an architecture/data-flow diagram. Both are generated from the real schema after the migration.

## Verification

- **DB:** SQL checks as `anon` and `authenticated` (`set role`). Each allowed operation succeeds and each forbidden one fails. RPC edge cases: double finalize, and `marcar_comando` on an already-executed command.
- **Realtime:** run the simulator and insert a `comando` as the signed-in user. The simulator executes it and marks it within about 1 s. Kill the socket, and the REST fallback still delivers.
- **Data layer:** a small Node smoke script signs in, subscribes, sends commands, and checks that live events arrive.
- **Firmware:** compile check if an ESP32 core can be installed locally. Otherwise a teammate flashes it and runs it, following a short bring-up checklist (`firmware/README.md`) with the serial output to expect at each step.

## Left to the builder

Exact beep patterns and LCD wording, debounce constants, file layout within the firmware (single `.ino` vs a few tabs), and the hosting target (GitHub Pages needs Francisco to enable it; otherwise Vercel).
