// OVERDRIVE — transporte del dispositivo hacia Supabase.
// Igual que el firmware (red.h): escrituras por REST/RPC con cola de reintentos,
// y comandos/configuración en vivo por WebSocket (Realtime, protocolo Phoenix),
// con catch-up por REST al unirse y cada CATCHUP_MS mientras no hay socket.

export const LATIDO_WS_MS = 25_000;
export const CATCHUP_MS = 5_000;
const BACKOFF_MAX_MS = 30_000;

export function crearRest({ url, key, fetchImpl = globalThis.fetch }) {
  const base = `${url}/rest/v1/`;
  // La llave publicable va solo en `apikey` (no es un JWT; no se manda como Bearer).
  const headers = (extra = {}) => ({ apikey: key, 'Content-Type': 'application/json', ...extra });

  async function pedir(ruta, init) {
    const r = await fetchImpl(base + ruta, init);
    const texto = await r.text();
    if (!r.ok) {
      let msg = texto;
      try { msg = JSON.parse(texto).message ?? texto; } catch { /* texto plano */ }
      const e = new Error(`${r.status} ${ruta}: ${msg}`);
      e.status = r.status;
      throw e;
    }
    return texto ? JSON.parse(texto) : null;
  }

  return {
    rpc: (nombre, args = {}) =>
      pedir(`rpc/${nombre}`, { method: 'POST', headers: headers(), body: JSON.stringify(args) }),
    insertar: async (tabla, fila) => {
      await pedir(tabla, { method: 'POST', headers: headers({ Prefer: 'return=minimal' }), body: JSON.stringify(fila) });
    },
    leerConfig: async (id) => {
      const filas = await pedir(`configuracion?dispositivo_id=eq.${encodeURIComponent(id)}&select=*`, { headers: headers() });
      if (!filas?.length) throw new Error(`Sin configuración para ${id}`);
      return filas[0];
    },
    // El servidor caduca los pendientes de más de 2 min y devuelve el resto (el dispositivo no tiene reloj).
    pendientes: (id) =>
      pedir('rpc/comandos_pendientes', { method: 'POST', headers: headers(), body: JSON.stringify({ p_dispositivo: id }) }),
  };
}

const reintentable = (e) => e.status === undefined || e.status >= 500 || e.status === 408 || e.status === 429;

export function crearCola(rest, {
  reintentoMs = 2000,
  esperar = (ms) => new Promise((r) => setTimeout(r, ms)),
  log = () => {},
} = {}) {
  const cola = [];
  let enCurso = null;   // promesa de la corrida actual, para que bombear() espere

  async function ejecutar(op) {
    // args/fila pueden ser funciones: se evalúan al ejecutar, p. ej. para usar el
    // id de sesión que devolvió un iniciar_sesion encolado antes.
    const valor = (v) => (typeof v === 'function' ? v() : v);
    if (op.tipo === 'rpc') return rest.rpc(op.nombre, valor(op.args));
    if (op.tipo === 'insertar') return rest.insertar(op.tabla, valor(op.fila));
    throw new Error(`op desconocida: ${op.tipo}`);
  }

  function bombear() {
    enCurso ??= correr().finally(() => { enCurso = null; });
    return enCurso;
  }

  async function correr() {
    while (cola.length) {
      const op = cola[0];
      try {
        const r = await ejecutar(op);
        cola.shift();
        op.alResultado?.(r);
      } catch (e) {
        if (!reintentable(e)) {
          log(`[BD] descartada (${e.message})`);
          cola.shift();
          continue;
        }
        log(`[BD] reintento en ${reintentoMs} ms (${e.message})`);
        await esperar(reintentoMs);
      }
    }
  }

  return {
    encolar(op) { cola.push(op); bombear(); },
    pendientes: () => cola.length,
    bombear,
  };
}

export function crearCanal({
  url, key, dispositivoId,
  WebSocketImpl = globalThis.WebSocket,
  rest = crearRest({ url, key }),
  onComando = () => {}, onConfig = () => {}, onUnido = () => {}, log = () => {},
}) {
  const wsUrl = `${url.replace(/^http/, 'ws')}/realtime/v1/websocket?apikey=${encodeURIComponent(key)}&vsn=1.0.0`;
  const topic = `realtime:overdrive-${dispositivoId}`;
  const filtro = `dispositivo_id=eq.${dispositivoId}`;

  let ws = null;
  let ref = 0;
  let joinRef = null;
  let unido = false;
  let cerrado = false;
  let backoff = 1000;
  let latido = null;
  let catchup = null;
  let reconexion = null;

  const enviar = (msg) => { if (ws?.readyState === 1) ws.send(JSON.stringify(msg)); };

  async function ponerseAlDia() {
    try {
      for (const c of (await rest.pendientes(dispositivoId)) ?? []) onComando(c);
    } catch (e) { log(`[WS] catch-up falló: ${e.message}`); }
  }

  function iniciarCatchup() {
    if (catchup || cerrado) return;
    catchup = setInterval(ponerseAlDia, CATCHUP_MS);
  }
  function detenerCatchup() { clearInterval(catchup); catchup = null; }

  function alAbrir() {
    joinRef = String(++ref);
    enviar({
      topic, event: 'phx_join', ref: joinRef, join_ref: joinRef,
      payload: {
        config: {
          broadcast: { ack: false, self: false },
          presence: { key: '' },
          postgres_changes: [
            { event: 'INSERT', schema: 'public', table: 'comando', filter: filtro },
            { event: 'UPDATE', schema: 'public', table: 'configuracion', filter: filtro },
          ],
          private: false,
        },
      },
    });
    clearInterval(latido);
    latido = setInterval(() => enviar({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(++ref) }), LATIDO_WS_MS);
  }

  function alMensaje(ev) {
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }
    if (m.event === 'phx_reply' && m.ref === joinRef) {
      if (m.payload?.status === 'ok') {
        unido = true;
        backoff = 1000;
        detenerCatchup();
        log('[WS] unido');
        onUnido();
        ponerseAlDia();
      } else {
        log(`[WS] join rechazado: ${JSON.stringify(m.payload)}`);
      }
      return;
    }
    if (m.event === 'postgres_changes') {
      const d = m.payload?.data;
      if (d?.table === 'comando' && d.type === 'INSERT') onComando(d.record);
      else if (d?.table === 'configuracion' && d.type === 'UPDATE') onConfig(d.record);
      return;
    }
    if ((m.event === 'phx_error' || m.event === 'phx_close') && m.topic === topic) ws?.close();
  }

  function alCerrar() {
    unido = false;
    clearInterval(latido);
    latido = null;
    if (cerrado) return;
    iniciarCatchup();
    log(`[WS] desconectado; reintento en ${backoff} ms`);
    clearTimeout(reconexion);
    reconexion = setTimeout(abrirSocket, backoff);
    backoff = Math.min(backoff * 2, BACKOFF_MAX_MS);
  }

  function abrirSocket() {
    if (cerrado) return;
    ws = new WebSocketImpl(wsUrl);
    ws.onopen = alAbrir;
    ws.onmessage = alMensaje;
    ws.onclose = alCerrar;
    ws.onerror = () => {};
  }

  return {
    conectar() { cerrado = false; iniciarCatchup(); abrirSocket(); },
    cerrar() {
      cerrado = true;
      detenerCatchup();
      clearInterval(latido);
      clearTimeout(reconexion);
      ws?.close();
    },
    conectado: () => unido,
  };
}
