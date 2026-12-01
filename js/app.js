// Orquestación: acceso, dispositivo, carga inicial, Realtime, tic de 1 s y render por pestaña.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
import { crearOverdrive, tiempoRestante, DISPOSITIVO_DEFAULT } from './api/overdrive-api.js';
import { crearStore, aplicarCambio, sesionCerro } from './store.js';
import { crearSeguimiento } from './commands.js';
import { vistaTimer } from './model/timer.js';
import { lineaConexion } from './model/conexion.js';
import { escapeHtml } from './utils.js';
import { iniciarTema } from './theme.js';
import { iniciarTabs, irA, PESTANAS } from './tabs.js';
import { actualizarAlerta } from './alert.js';
import { renderLogin } from './views/login.js';
import * as inicio from './views/inicio.js';
import * as sesiones from './views/sesiones.js';
import * as ambiente from './views/ambiente.js';
import * as actividad from './views/actividad.js';
import * as insights from './views/insights.js';
import * as dispositivo from './views/dispositivo.js';

const CLAVE_DISPOSITIVO = 'overdrive_dispositivo';

const VISTAS = { inicio, sesiones, ambiente, actividad, insights, dispositivo };

let api;
let store = crearStore();
let seguimiento = crearSeguimiento();
let desuscribir = null;
let idActual = null;

const leer = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const escribir = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } };
const raiz = (tab) => document.getElementById(`tab-${tab}`);

const ctx = {
  get api() { return api; },
  get id() { return idActual; },
  get seguimiento() { return seguimiento; },
  ahora: () => Date.now(),
  filtro: { sessionId: null },
  ir(tab, opciones = {}) {
    if ('sessionId' in opciones) {
      ctx.filtro.sessionId = opciones.sessionId;
      store.filtradas = null;
      delete store.errores.filtradas;
      renderTabs(['actividad', 'sesiones']); // muestra "Cargando la sesión…" de inmediato
      recargar(['filtradas']);
    }
    irA(tab);
  },
  async enviar(tipo, parametros = {}, origen = 'inicio') {
    if (seguimiento.pendiente()) return; // un comando a la vez: evita doble clic y comandos encimados
    const id = idActual;
    const seg = seguimiento;
    seg.iniciarEnvio(tipo, origen);
    tick();
    try {
      const fila = await api.commands.send(id, tipo, parametros);
      if (id !== idActual) return;
      seg.enviado(fila, origen);
      // Si Realtime ya trajo el resultado, no lo pises con la fila 'pendiente' del insert.
      const previo = store.comandos.find((c) => c.id === fila.id);
      if (!previo || previo.estado === 'pendiente') renderTabs(aplicarCambio(store, 'comando', fila, 'INSERT'));
    } catch (err) {
      if (id === idActual) seg.error(origen, `No se pudo enviar «${tipo}»: ${err.message}`);
    }
    tick();
  },
  async guardarConfig(patch) {
    const fila = await api.data.updateConfig(idActual, patch); // lanza Error con el mensaje de la BD
    if (fila) renderTabs(aplicarCambio(store, 'config', fila, 'UPDATE'));
    return fila;
  },
  recargar: (partes) => recargar(partes),
};

function renderTab(tab) {
  const root = raiz(tab);
  if (!root) return;
  try {
    VISTAS[tab].render(root, store, ctx);
  } catch (err) {
    console.error(`Error al pintar ${tab}`, err);
    root.innerHTML = `<p class="error" style="padding:24px 0">No se pudo mostrar esta sección: ${escapeHtml(err.message)}</p>`;
  }
}

function renderTabs(tabs) { for (const t of tabs) renderTab(t); }
function renderTodo() { PESTANAS.forEach(renderTab); }

function tick() {
  const ahora = Date.now();
  for (const tab of PESTANAS) {
    const v = VISTAS[tab];
    if (typeof v.tick === 'function') {
      try { v.tick(raiz(tab), store, ctx, ahora); } catch (err) { console.error(`tick ${tab}`, err); }
    }
  }
  const t = tiempoRestante(store.estado, ahora);
  const con = lineaConexion(store.canal, t.desconectado);
  const el = document.getElementById('conexion');
  if (el) { el.textContent = con.texto; el.className = `live ${con.tono}`; }
  actualizarAlerta(vistaTimer({ estado: store.estado, config: store.config, ahora, planeadaMin: planeadaMin(store) }), store.estado, ahora);
  const detener = document.getElementById('alert-detener');
  if (detener) detener.disabled = seguimiento.pendiente();
}

export function planeadaMin(s) {
  const id = s.estado?.sesion_id;
  return id == null ? null : s.sesiones.find((x) => x.id === id)?.duracion_planeada_min ?? null;
}

// Cada lectura falla por separado: una vista caída no tumba las demás.
const LECTURAS = {
  estado: () => api.data.getState(idActual),
  config: () => api.data.getConfig(idActual),
  sesiones: () => api.data.listSessions(idActual, { limit: 20 }),
  lecturas: () => api.data.listReadings(idActual, { limit: 200 }),
  eventos: () => api.data.listEvents(idActual, { limit: 50 }),
  diario: () => api.data.dailyFocus(idActual, { days: 14 }),
  racha: () => api.data.streak(idActual),
  resumen: () => api.data.sessionSummary(idActual),
  ambiente: () => api.data.sessionEnvironment(idActual, { limit: 20 }),
  porHora: () => api.data.focusByHour(idActual),
  salud: () => api.data.deviceHealth(idActual),
};

async function cargar(partes) {
  const id = idActual;
  const tareas = partes.map(async (p) => {
    if (p === 'filtradas') {
      const sessionId = ctx.filtro.sessionId;
      if (sessionId == null) { store.filtradas = null; return; }
      const [lecturas, eventos] = await Promise.all([
        api.data.listReadings(id, { sessionId, limit: 200 }),
        api.data.listEvents(id, { sessionId, limit: 50 }),
      ]);
      if (id === idActual) store.filtradas = { sessionId, lecturas, eventos };
      return;
    }
    if (p === 'comandos') {
      if (typeof api.data.listCommands !== 'function') return;
      const filas = await api.data.listCommands(id, { limit: 20 });
      if (id === idActual) { store.comandos = filas; seguimiento.sembrar(filas); }
      return;
    }
    const valor = await LECTURAS[p]();
    if (id === idActual) { store[p] = valor; delete store.errores[p]; }
  });
  const resultados = await Promise.allSettled(tareas);
  resultados.forEach((r, i) => {
    if (r.status === 'rejected' && id === idActual) {
      store.errores[partes[i]] = r.reason?.message || String(r.reason);
      console.warn(`No se pudo cargar ${partes[i]}:`, r.reason);
    }
  });
}

async function recargar(partes = [...Object.keys(LECTURAS), 'comandos', 'filtradas']) {
  await cargar(partes);
  renderTodo();
  tick();
}

function suscribir() {
  desuscribir?.();
  const id = idActual;
  const manejar = (tipo) => (fila, evento) => {
    if (id !== idActual || !fila) return;
    const tabs = aplicarCambio(store, tipo, fila, evento);
    if (tipo === 'comando') seguimiento.actualizado(fila);
    if (tipo === 'sesion' && sesionCerro(fila)) recargar(['diario', 'racha', 'resumen', 'ambiente', 'porHora']);
    if ((tipo === 'lectura' || tipo === 'evento') && store.filtradas && fila.sesion_id === store.filtradas.sessionId) {
      const clave = tipo === 'lectura' ? 'lecturas' : 'eventos';
      store.filtradas[clave] = [fila, ...store.filtradas[clave].filter((f) => f.id !== fila.id)];
    }
    renderTabs(tabs);
    tick();
  };
  desuscribir = api.live.subscribe(id, {
    estado: manejar('estado'),
    lectura: manejar('lectura'),
    sesion: manejar('sesion'),
    evento: manejar('evento'),
    comando: manejar('comando'),
    config: manejar('config'),
    onStatus: (s) => { if (id === idActual) { store.canal = s; tick(); } },
  });
}

async function cambiarDispositivo(id) {
  idActual = id;
  escribir(CLAVE_DISPOSITIVO, id);
  const dispositivos = store.dispositivos;
  store = crearStore();
  store.dispositivos = dispositivos;
  seguimiento = crearSeguimiento();
  ctx.filtro.sessionId = null;
  renderTodo();
  suscribir();
  await recargar();
}

function pintarSelector() {
  const sel = document.getElementById('device-select');
  sel.innerHTML = store.dispositivos.map((d) =>
    `<option value="${escapeHtml(d.id)}" title="${escapeHtml(d.nombre ?? '')}">${escapeHtml(d.id)}</option>`).join('');
  sel.value = idActual;
}

async function entrar() {
  document.getElementById('login').hidden = true;
  document.getElementById('app').hidden = false;
  try {
    store.dispositivos = await api.data.listDevices();
  } catch (err) {
    store.errores.dispositivos = err.message;
    store.dispositivos = [];
  }
  const guardado = leer(CLAVE_DISPOSITIVO);
  const ids = store.dispositivos.map((d) => d.id);
  const id = ids.includes(guardado) ? guardado : ids.includes(DISPOSITIVO_DEFAULT) ? DISPOSITIVO_DEFAULT : ids[0] ?? DISPOSITIVO_DEFAULT;
  if (!ids.includes(id)) store.dispositivos.push({ id });
  idActual = id;
  pintarSelector();
  await cambiarDispositivo(id);
}

function salir() {
  desuscribir?.();
  desuscribir = null;
  idActual = null;
  store = crearStore();
  seguimiento = crearSeguimiento();
  actualizarAlerta(null, null);
  document.getElementById('app').hidden = true;
  const login = document.getElementById('login');
  login.hidden = false;
  renderLogin(login, { onSubmit: (email, pw) => api.auth.signIn(email, pw) });
}

export function iniciar() {
  iniciarTema();
  iniciarTabs(() => tick());
  api = crearOverdrive({ createClient });

  document.getElementById('device-select').addEventListener('change', (e) => cambiarDispositivo(e.target.value));
  document.getElementById('alert-detener').addEventListener('click', () => ctx.enviar('detener', {}, 'inicio'));

  // onAuthChange también dispara en TOKEN_REFRESHED y al enfocar la pestaña: solo se recarga
  // y se re-suscribe cuando cambia el usuario (contrato, "Minimal page loop").
  let usuario;
  api.auth.onAuthChange((session) => {
    const id = session?.user?.id ?? null;
    if (id === usuario) return;
    usuario = id;
    if (id) entrar(); else salir();
  });

  setInterval(tick, 1000);

  // Gancho de depuración para revisar estados desde la consola.
  window.overdrive = {
    get store() { return store; },
    renderTodo,
    aplicarCambio: (s, tipo, fila, evento = 'UPDATE') => aplicarCambio(s, tipo, fila, evento),
    ctx,
  };
}
