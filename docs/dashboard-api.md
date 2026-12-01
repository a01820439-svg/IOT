# OVERDRIVE dashboard data API

This is the contract between the dashboard UI and Supabase. **The UI talks to Supabase only through `js/api/overdrive-api.js`**, never with raw `supabase.from(...)` calls. It's plain ES modules with no build step.

> **Breaking change (2026-12-01):** the database now requires sign-in to read anything except `configuracion`. The current `js/data/supabase.js` reads as anonymous and the paste-your-key panel will see empty tables. Replace both with this module and a sign-in screen. The URL and publishable key are built in, so the key panel can go.

## Setup

```js
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
import { crearOverdrive, tiempoRestante, DISPOSITIVO_DEFAULT } from './js/api/overdrive-api.js';

const api = crearOverdrive({ createClient });
const id = DISPOSITIVO_DEFAULT;            // 'OVERDRIVE-01' (real board); 'OVERDRIVE-SIM' = simulator
```

## Minimal page loop

```js
let estado = null;
let usuarioActual = null;
let cancelar = null;                         // unsubscribe of the current live channel

// onAuthChange also fires on TOKEN_REFRESHED and when the tab regains focus.
// Only (re)load and (re)subscribe when the signed-in user actually changes,
// otherwise readings and events show up 2–3 times.
api.auth.onAuthChange(async (session) => {
  const uid = session?.user?.id ?? null;
  if (uid === usuarioActual) return;
  usuarioActual = uid;
  cancelar?.();
  cancelar = null;
  if (!session) return mostrarLogin();      // your sign-in form calls api.auth.signIn(email, pw)
  estado = await api.data.getState(id);
  cancelar = api.live.subscribe(id, {
    estado: (fila) => { estado = fila; },
    lectura: (fila) => agregarLectura(fila),
    sesion: (fila) => actualizarSesion(fila),
    evento: (fila) => agregarEvento(fila),
    comando: (fila) => actualizarComando(fila),   // pendiente → ejecutado | rechazado
    config: (fila) => pintarConfig(fila),
    onStatus: (s) => pintarConexion(s),           // 'SUBSCRIBED' | 'CHANNEL_ERROR' | 'TIMED_OUT' | 'CLOSED'
  });
});

setInterval(() => {
  const t = tiempoRestante(estado);         // { fase, segundos, pausado, desconectado }
  pintarTimer(t.fase, Math.floor(t.segundos / 60), t.segundos % 60, t.pausado, t.desconectado);
}, 1000);
```

Every function returns plain rows and **throws `Error`** with Supabase's message on failure. Wrap user actions in `try/catch` and show the message.

## `api.auth`

| Function | Returns |
|---|---|
| `signIn(email, password)` | `{ user }`. Throws `Invalid login credentials` on a bad password. |
| `signOut()` | — |
| `getSession()` | `session \| null` |
| `onAuthChange(cb)` | Fires right away with the current session, then on every change. Returns `unsubscribe()`. |

There's a single account, created by JP in Supabase Auth. There's no sign-up form.

## `api.data` (signed in)

| Function | Row shape |
|---|---|
| `listDevices()` | `dispositivo`: `{ id, nombre, ubicacion, version_firmware, ultima_conexion, usuario_id, creado_en }` |
| `getConfig(id)` | `configuracion`: `{ dispositivo_id, duracion_enfoque_min (1–120), duracion_descanso_min (1–60), umbral_distancia_cm (2–50), luz_minima_pct (0–100), temp_maxima_c (10–50), modo_silencioso, intervalo_lectura_s (5–600), actualizado_en }` |
| `updateConfig(id, patch)` | The updated `configuracion` row. Out-of-range values throw (DB check constraints). The device reloads it live. Durations apply from the **next** phase. |
| `listSessions(id, {limit=20})` | `sesion`, newest first: `{ id, dispositivo_id, inicio, fin, duracion_planeada_min, segundos_enfocados, levantamientos, estado: 'en_curso'\|'completada'\|'abandonada' }` |
| `listReadings(id, {sessionId?, limit=200})` | `lectura`, newest first: `{ id, dispositivo_id, sesion_id, registrado_en, distancia_cm, celular_presente, temperatura_c, humedad_pct, luz_raw, luz_pct }` (sensor fields may be `null` on a failed read) |
| `listEvents(id, {sessionId?, limit=50})` | `evento_actuador`, newest first: `{ id, dispositivo_id, sesion_id, actuador: 'lcd'\|'buzzer'\|'led', accion, valor, registrado_en }` |
| `listCommands(id, {limit=20})` | `comando`, newest first: `{ id, dispositivo_id, tipo, parametros, estado: 'pendiente'\|'ejecutado'\|'rechazado', creado_por, creado_en, ejecutado_en, resultado }`. Use it for command history and to keep Iniciar/Detener disabled while one is still `pendiente` after a reload. |
| `getState(id)` | `estado_dispositivo`: `{ dispositivo_id, fase: 'inactivo'\|'enfoque'\|'descanso'\|'alerta', sesion_id, segundos_restantes, celular_presente, levantamientos, actualizado_en }` |
| `dailyFocus(id, {days=14})` | `{ dispositivo_id, dia, minutos_enfocados, sesiones }`, newest day first |
| `streak(id)` | `{ dispositivo_id, dias_racha, desde, hasta } \| null` |
| `sessionSummary(id)` | `{ dispositivo_id, sesiones_cerradas, completadas, tasa_completadas_pct, levantamientos_promedio, minutos_promedio } \| null` |
| `sessionEnvironment(id, {limit=20})` | `{ sesion_id, dispositivo_id, inicio, estado, temp_promedio_c, humedad_promedio_pct, luz_promedio_pct, lecturas_fuera_rango_pct }` |
| `focusByHour(id)` | `{ dispositivo_id, hora (0–23), sesiones, minutos_promedio, levantamientos_promedio }` |
| `deviceHealth(id)` | `{ dispositivo_id, ultima_conexion, minutos_sin_conexion, lecturas_24h, lecturas_con_falla_24h, eventos_actuador_24h }` |

The actuator enum is `lcd | buzzer | led`. The old demo data used `led_anillo`, which doesn't exist.

## `api.commands.send(id, tipo, parametros = {})`

This inserts a `comando` row and returns it (`estado: 'pendiente'`). A command the device hasn't picked up within **2 minutes** (board off or offline) is moved to `rechazado` with `resultado: 'expirado: …'` the next time the device connects, so old clicks never replay. The device executes it within about 1 s and moves it to `ejecutado` or `rechazado`, with `resultado` saying why. Watch for that through `live.subscribe(..., { comando })`.

| `tipo` | `parametros` | Effect |
|---|---|---|
| `iniciar` | `{}` | Starts a focus session. Rejected if one is running. During a break, it skips the rest of the break. |
| `detener` | `{}` | Ends the current session (`abandonada` if during focus). Rejected if idle. |
| `sonar_buzzer` | `{ patron: 'corto' \| 'largo' \| 'melodia' }` | Plays a sound. |
| `mensaje_lcd` | `{ texto: string ≤ 16 chars, segundos: number }` | Shows the text on LCD row 2 for that many seconds. |
| `led` | `{ modo: 'on' \| 'off' \| 'parpadeo', color?: '#rrggbb', segundos: number }` | Overrides the 8-LED RGB ring for that many seconds, in `color` if given (otherwise amber). A badly formatted color is rejected. |
| `recargar_config` | `{}` | Forces the device to re-read `configuracion`. |

## `tiempoRestante(estado, ahora = Date.now())`

A pure function. The device owns the clock: it reports `segundos_restantes`, and Postgres stamps `actualizado_en`.

- `enfoque` / `descanso`: counts down from the stamp and never goes below 0.
- `alerta`: the phone is off the base, so the timer is paused (`pausado: true`) and the seconds stay frozen.
- `inactivo`: 0.
- `desconectado: true` when the last report is older than 90 s, or `estado` is `null`. Show "dispositivo sin conexión" instead of trusting the countdown.

## Testing without hardware

Run the simulator (`cd tools && npm install && npm run simulador`) and point the UI at `'OVERDRIVE-SIM'`. Press `c` in the simulator terminal to put the phone on or off the base.
