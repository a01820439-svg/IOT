// OVERDRIVE — simulador del dispositivo.
// Corre la misma máquina de estados y el mismo protocolo que el firmware.
// Uso:  node simulador/index.mjs [--id OVERDRIVE-SIM] [--sin-ws]
// Teclas: c = poner/quitar el celular de la base · q = salir
import { crearMaquina } from './maquina.mjs';
import { crearCanal, crearRest, crearCola } from './supabase-dispositivo.mjs';

const SUPABASE_URL = 'https://hryuetvttmewvnkqkedi.supabase.co';
const SUPABASE_KEY = 'sb_publishable_QXP1siCpMxAqV8XqWfGszg_GI_nyP6W';
const LATIDO_ESTADO_MS = 30_000;
const MUESTREO_PRESENCIA_MS = 250;
const LUZ_MIN_RAW = 200, LUZ_MAX_RAW = 3800;

const args = process.argv.slice(2);
const id = args.includes('--id') ? args[args.indexOf('--id') + 1] : 'OVERDRIVE-SIM';
const sinWs = args.includes('--sin-ws');

const color = { gris: '\x1b[90m', amarillo: '\x1b[33m', verde: '\x1b[32m', cian: '\x1b[36m', rojo: '\x1b[31m', fin: '\x1b[0m' };
const log = (msg, c = 'gris') => console.log(`${color[c]}${new Date().toLocaleTimeString()} ${msg}${color.fin}`);

const rest = crearRest({ url: SUPABASE_URL, key: SUPABASE_KEY });
const cola = crearCola(rest, { log: (m) => log(m, 'rojo') });
let cfg = await rest.leerConfig(id);
log(`[CFG] ${JSON.stringify(cfg)}`, 'cian');

const maquina = crearMaquina(cfg);
let sesionActual = null;
let celular = false;
let ultimaLcd = '';     // la consola solo imprime el LCD cuando cambia (el countdown, cada 10 s)
let ultimaLcdMs = 0;

const conSesion = () => (['enfoque', 'alerta'].includes(maquina.snapshot().fase) ? sesionActual : null);

function reportarEstado() {
  // El estado se toma al ENVIAR (no al encolar): si la cola tardó, segundos_restantes
  // sigue coincidiendo con el now() que sella el servidor.
  cola.encolar({
    tipo: 'rpc', nombre: 'reportar_estado',
    args: () => { const s = maquina.snapshot(); return {
      p_dispositivo: id, p_fase: s.fase, p_sesion: ['enfoque', 'alerta'].includes(s.fase) ? sesionActual : null,
      p_segundos: s.segundosRestantes, p_presente: s.presente, p_levantamientos: s.levantamientos,
    }; },
  });
}

async function recargarConfig() {
  try {
    cfg = await rest.leerConfig(id);
    procesar(maquina.paso({ tipo: 'config', config: cfg }));
    log(`[CFG] recargada: enfoque=${cfg.duracion_enfoque_min} min, umbral=${cfg.umbral_distancia_cm} cm`, 'cian');
    reprogramarLecturas();
  } catch (e) { log(`[CFG] ${e.message}`, 'rojo'); }
}

function procesar(acciones) {
  for (const a of acciones) {
    switch (a.tipo) {
      case 'iniciar_sesion':
        cola.encolar({
          tipo: 'rpc', nombre: 'iniciar_sesion', args: { p_dispositivo: id },
          alResultado: (sid) => { sesionActual = sid; log(`[BD] sesión ${sid} abierta`, 'verde'); procesar(maquina.paso({ tipo: 'sesion_iniciada', sesionId: sid })); },
        });
        break;
      case 'finalizar_sesion':
        cola.encolar({
          tipo: 'rpc', nombre: 'finalizar_sesion',
          args: () => ({ p_sesion: sesionActual, p_estado: a.estado, p_segundos: a.segundos, p_levantamientos: a.levantamientos }),
          alResultado: () => log(`[BD] sesión cerrada: ${a.estado}, ${a.segundos} s, ${a.levantamientos} lev.`, 'verde'),
        });
        break;
      case 'reportar_estado': reportarEstado(); break;
      case 'evento':
        cola.encolar({
          tipo: 'insertar', tabla: 'evento_actuador',
          fila: () => ({ dispositivo_id: id, sesion_id: conSesion(), actuador: a.actuador, accion: a.accion, valor: a.valor }),
        });
        break;
      case 'marcar_comando':
        log(`[CMD] ${a.id} → ${a.estado} (${a.resultado})`, a.estado === 'ejecutado' ? 'verde' : 'amarillo');
        cola.encolar({ tipo: 'rpc', nombre: 'marcar_comando', args: { p_id: a.id, p_estado: a.estado, p_resultado: a.resultado } });
        break;
      case 'recargar_config': recargarConfig(); break;
      case 'buzzer': log(`[BUZZER] ♪ ${a.patron}`, 'amarillo'); break;
      case 'led': log(`[LED] ${a.modo}`, 'amarillo'); break;
      case 'lcd': {
        const linea = `|${a.l1.padEnd(16)}| |${a.l2.padEnd(16)}|`;
        if (linea !== ultimaLcd && (!a.l1.match(/\d\d:\d\d/) || !ultimaLcd.startsWith(`|${a.l1.slice(0, 8)}`) || Date.now() - ultimaLcdMs > 10_000)) {
          log(`[LCD] ${linea}`, 'cian'); ultimaLcdMs = Date.now();
        }
        ultimaLcd = linea;
        break;
      }
      default: break;
    }
  }
}

// ---- Sensores falsos ----
const ruido = (n) => (Math.random() - 0.5) * n;
setInterval(() => {
  const cm = celular ? 4 + ruido(0.6) : -1;
  procesar(maquina.paso({ tipo: 'distancia', cm, umbral: cfg.umbral_distancia_cm, ahora: Date.now() }));
}, MUESTREO_PRESENCIA_MS);

let lecturas = null;
function reprogramarLecturas() {
  clearInterval(lecturas);
  lecturas = setInterval(() => {
    const s = maquina.snapshot();
    const luzRaw = Math.round(2600 + ruido(300));
    cola.encolar({
      tipo: 'insertar', tabla: 'lectura',
      fila: () => ({
        dispositivo_id: id, sesion_id: conSesion(),
        distancia_cm: celular ? +(4 + ruido(0.6)).toFixed(1) : null,
        celular_presente: s.presente,
        temperatura_c: +(24.5 + ruido(1)).toFixed(1), humedad_pct: Math.round(48 + ruido(4)),
        luz_raw: luzRaw, luz_pct: Math.round(Math.min(100, Math.max(0, (luzRaw - LUZ_MIN_RAW) / (LUZ_MAX_RAW - LUZ_MIN_RAW) * 100))),
      }),
    });
  }, cfg.intervalo_lectura_s * 1000);
}
reprogramarLecturas();

setInterval(() => procesar(maquina.paso({ tipo: 'tick', ahora: Date.now() })), 1000);
setInterval(reportarEstado, LATIDO_ESTADO_MS);
reportarEstado();

// ---- Realtime ----
const canal = crearCanal({
  url: SUPABASE_URL, key: SUPABASE_KEY, dispositivoId: id, rest,
  WebSocketImpl: sinWs ? class { constructor() { setTimeout(() => this.onclose?.({ code: 1006 }), 0); } send() {} close() {} } : globalThis.WebSocket,
  onComando: (c) => { log(`[CMD] recibido ${c.id} ${c.tipo} ${JSON.stringify(c.parametros)}`, 'cian'); procesar(maquina.paso({ tipo: 'comando', comando: c, ahora: Date.now() })); },
  onConfig: () => recargarConfig(),
  onUnido: () => recargarConfig(),
  log: (m) => log(m, 'cian'),
});
canal.conectar();

// ---- Teclado ----
log(`Simulador ${id} listo${sinWs ? ' (sin WebSocket, solo catch-up REST)' : ''}. Teclas: c = celular on/off, q = salir`, 'verde');
if (process.stdin.isTTY) process.stdin.setRawMode(true);
process.stdin.setEncoding('utf8');
process.stdin.on('data', (k) => {
  if (k === 'c') { celular = !celular; log(`[SIM] celular ${celular ? 'EN la base' : 'FUERA de la base'}`, 'verde'); }
  if (k === 'q' || k === '\u0003') { canal.cerrar(); process.exit(0); }
});
