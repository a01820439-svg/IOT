// Pestaña Dispositivo: configuración (en vivo), control manual de actuadores, salud y cerrar sesión.
import { RANGOS, diffConfig, validarConfig } from '../model/config.js';
import { escapeHtml, formatCuando } from '../utils.js';

const CAMPOS = [
  ['duracion_enfoque_min', 'Enfoque', 'minutos'],
  ['duracion_descanso_min', 'Descanso', 'minutos'],
  ['umbral_distancia_cm', 'Distancia de la base', 'cm'],
  ['luz_minima_pct', 'Luz mínima', '%'],
  ['temp_maxima_c', 'Temperatura máxima', '°C'],
  ['intervalo_lectura_s', 'Intervalo de lectura', 'segundos'],
];
const SWATCHES = ['#e9a23b', '#ec5a3f', '#6fae7a', '#3b82f6', '#f5efe6'];
const MODOS_LED = [['on', 'Encendida'], ['parpadeo', 'Parpadeo'], ['off', 'Apagada']];
const LCD_MAX = 16;
const SEGUNDOS = 10;

export function contadorLcd(texto) {
  const n = [...(texto ?? '')].length;
  return { texto: `${n}/${LCD_MAX}`, puedeEnviar: n > 0 && n <= LCD_MAX };
}

// Estado local que debe sobrevivir a los re-render en vivo.
const borradores = new Map();   // id de dispositivo → { campo: valor del formulario }
const local = { errores: {}, mensaje: '', lcd: '', ledModo: 'on', ledColor: SWATCHES[0], guardando: false };
const cableados = new WeakSet();
let ultimo = null;

const borrador = (id) => borradores.get(id) ?? {};
const formulario = (config, id) => {
  const base = {};
  for (const [campo] of CAMPOS) base[campo] = config?.[campo] ?? '';
  base.modo_silencioso = Boolean(config?.modo_silencioso);
  return { ...base, ...borrador(id) };
};

function textoEstadoForm(store, ctx) {
  const n = Object.keys(diffConfig(store.config ?? {}, formulario(store.config, ctx.id))).length;
  return local.mensaje || (n === 0 ? 'Sin cambios pendientes' : `${n} ${n === 1 ? 'cambio' : 'cambios'} sin guardar`);
}

function pintarEstadoForm(root, store, ctx) {
  const el = root.querySelector?.('#d-estado');
  if (!el) return;
  el.textContent = textoEstadoForm(store, ctx);
  el.className = `lbl${local.mensaje ? ' tom' : ''}`;
}

function cablear(root) {
  if (cableados.has(root) || typeof root.addEventListener !== 'function') return;
  cableados.add(root);

  root.addEventListener('input', (e) => {
    if (!ultimo) return;
    const { store, ctx } = ultimo;
    const campo = e.target.dataset?.campo;
    if (campo) {
      borradores.set(ctx.id, { ...borrador(ctx.id), [campo]: e.target.value });
      delete local.errores[campo];
      local.mensaje = '';
      pintarEstadoForm(root, store, ctx);
    }
    if (e.target.id === 'd-lcd') {
      local.lcd = e.target.value;
      const c = contadorLcd(local.lcd);
      const cont = root.querySelector('#d-lcd-cont');
      const btn = root.querySelector('[data-accion="lcd"]');
      if (cont) { cont.textContent = c.texto; cont.classList.toggle('tom', !c.puedeEnviar && local.lcd.length > 0); }
      if (btn) btn.disabled = !c.puedeEnviar;
    }
  });

  root.addEventListener('click', async (e) => {
    const el = e.target.closest?.('[data-accion]');
    if (!el || !ultimo || el.disabled) return;
    const { store, ctx } = ultimo;
    const repintar = () => render(root, ultimo.store, ultimo.ctx);
    switch (el.dataset.accion) {
      case 'silencioso': {
        const f = formulario(store.config, ctx.id);
        borradores.set(ctx.id, { ...borrador(ctx.id), modo_silencioso: !f.modo_silencioso });
        local.mensaje = '';
        return repintar();
      }
      case 'guardar': {
        const patch = diffConfig(store.config ?? {}, formulario(store.config, ctx.id));
        local.errores = validarConfig(patch);
        if (Object.keys(local.errores).length || !Object.keys(patch).length) return repintar();
        local.guardando = true; repintar();
        try {
          await ctx.guardarConfig(patch);
          borradores.delete(ctx.id);
          local.mensaje = '';
        } catch (err) {
          local.mensaje = `No se guardó: ${err.message}`;
        }
        local.guardando = false;
        return render(root, ultimo.store, ultimo.ctx);
      }
      case 'descartar':
        borradores.delete(ctx.id); local.errores = {}; local.mensaje = '';
        return repintar();
      case 'recargar': return ctx.enviar('recargar_config', {}, 'dispositivo');
      case 'buzzer': return ctx.enviar('sonar_buzzer', { patron: el.dataset.patron }, 'dispositivo');
      case 'lcd':
        if (!contadorLcd(local.lcd).puedeEnviar) return;
        return ctx.enviar('mensaje_lcd', { texto: local.lcd, segundos: SEGUNDOS }, 'dispositivo');
      case 'led-modo': local.ledModo = el.dataset.modo; return repintar();
      case 'led-color': local.ledColor = el.dataset.color; return repintar();
      case 'led': {
        const p = { modo: local.ledModo, segundos: SEGUNDOS };
        if (local.ledModo !== 'off') p.color = local.ledColor;
        return ctx.enviar('led', p, 'dispositivo');
      }
      case 'salir':
        el.disabled = true;
        try { await ctx.api.auth.signOut(); } catch (err) { local.mensaje = err.message; el.disabled = false; }
        return undefined;
      default: return undefined;
    }
  });
}

function campoHtml([campo, nombre, unidad], valor, error) {
  const [min, max] = RANGOS[campo];
  return `
    <div class="field">
      <label for="d-${campo}">${nombre}</label>
      <input id="d-${campo}" class="in" type="number" inputmode="numeric" data-campo="${campo}" min="${min}" max="${max}" step="1" value="${escapeHtml(valor)}"${error ? ' aria-invalid="true"' : ''}>
      <small>${unidad} · ${min}–${max}</small>
      ${error ? `<span class="error">${escapeHtml(error)}</span>` : ''}
    </div>`;
}

function saludHtml(salud) {
  if (!salud) return '<p class="empty">Sin datos de salud.</p>';
  const fallas = Number(salud.lecturas_con_falla_24h) || 0;
  const total = Number(salud.lecturas_24h) || 0;
  const pct = total ? ` · ${((fallas / total) * 100).toFixed(1)} %` : '';
  return `
    <div class="meter"><span>Última conexión</span><span class="v">${escapeHtml(formatCuando(salud.ultima_conexion))}</span></div>
    <div class="meter"><span>Lecturas en 24 h</span><span class="v">${total.toLocaleString('es-MX')}</span></div>
    <div class="meter${fallas && fallas / Math.max(total, 1) > 0.05 ? ' bad' : ''}"><span>Lecturas con falla</span><span class="v">${fallas}${pct}</span></div>
    <div class="meter"><span>Eventos de actuadores</span><span class="v">${Number(salud.eventos_actuador_24h) || 0}</span></div>`;
}

export function render(root, store, ctx) {
  ultimo = { root, store, ctx };
  cablear(root);
  const f = formulario(store.config, ctx.id);
  const disp = store.dispositivos?.find((d) => d.id === ctx.id);
  const lcd = contadorLcd(local.lcd);
  const sinConfig = !store.config;

  root.innerHTML = `
    <div class="pagehead"><h1 class="serif">Dispositivo</h1>
      <p>${escapeHtml(ctx.id ?? '')}${disp?.version_firmware ? ` · firmware ${escapeHtml(disp.version_firmware)}` : ''}${disp?.ultima_conexion ? ` · última conexión ${escapeHtml(formatCuando(disp.ultima_conexion))}` : ''}</p>
    </div>
    <div class="cols" style="grid-template-columns:1.3fr 1fr">
      <div class="pad">
        <h2 class="serif">Configuración</h2>
        <p class="lbl" style="margin:0 0 6px">El dispositivo la recarga en vivo. Las duraciones aplican desde la siguiente fase.</p>
        ${sinConfig ? `<p class="error">${store.errores.config ? `No se pudo cargar la configuración: ${escapeHtml(store.errores.config)}` : 'Este dispositivo aún no tiene configuración.'}</p>` : ''}
        <div class="form">
          ${CAMPOS.map((c) => campoHtml(c, f[c[0]], local.errores[c[0]])).join('')}
          <div class="field">
            <label id="d-sil-lbl">Modo silencioso</label>
            <button type="button" class="switch" role="switch" aria-labelledby="d-sil-lbl" aria-checked="${f.modo_silencioso}" data-accion="silencioso"></button>
            <small>sin buzzer</small>
          </div>
        </div>
        <div class="row" style="margin-top:18px">
          <button type="button" class="btn" data-accion="guardar"${sinConfig || local.guardando ? ' disabled' : ''}>${local.guardando ? 'Guardando…' : 'Guardar cambios'}</button>
          <button type="button" class="btn ghost" data-accion="descartar">Descartar</button>
          <button type="button" class="btn ghost" data-accion="recargar">Recargar en el dispositivo</button>
          <span id="d-estado" class="lbl${local.mensaje ? ' tom' : ''}" aria-live="polite">${escapeHtml(textoEstadoForm(store, ctx))}</span>
        </div>
      </div>
      <div class="pad">
        <h2 class="serif">Control manual</h2>
        <div class="ctl"><h4>Buzzer</h4>
          <div class="row">
            <button type="button" class="btn ghost" data-accion="buzzer" data-patron="corto">Corto</button>
            <button type="button" class="btn ghost" data-accion="buzzer" data-patron="largo">Largo</button>
            <button type="button" class="btn ghost" data-accion="buzzer" data-patron="melodia">Melodía</button>
          </div>
        </div>
        <div class="ctl"><h4><label for="d-lcd">Mensaje en el LCD</label></h4>
          <div class="row">
            <input id="d-lcd" class="in" style="flex:1;min-width:140px" maxlength="32" placeholder="A ESTUDIAR!" value="${escapeHtml(local.lcd)}">
            <span id="d-lcd-cont" class="lbl mono${!lcd.puedeEnviar && local.lcd.length ? ' tom' : ''}">${lcd.texto}</span>
            <button type="button" class="btn ghost" data-accion="lcd"${lcd.puedeEnviar ? '' : ' disabled'}>Enviar ${SEGUNDOS} s</button>
          </div>
        </div>
        <div class="ctl"><h4>Anillo LED</h4>
          <div class="row" style="margin-bottom:10px">
            ${MODOS_LED.map(([m, t]) => `<button type="button" class="chip" data-accion="led-modo" data-modo="${m}" aria-pressed="${local.ledModo === m}">${t}</button>`).join('')}
          </div>
          <div class="row">
            ${SWATCHES.map((c) => `<button type="button" class="sw" style="background:${c}" data-accion="led-color" data-color="${c}" aria-pressed="${local.ledColor === c}" aria-label="Color ${c}"${local.ledModo === 'off' ? ' disabled' : ''}></button>`).join('')}
            <span class="lbl mono" style="margin-left:6px">${local.ledModo === 'off' ? '—' : local.ledColor}</span>
            <button type="button" class="btn ghost" style="margin-left:auto" data-accion="led">Aplicar ${SEGUNDOS} s</button>
          </div>
        </div>
        <div class="cmdline" id="d-cmd" aria-live="polite"></div>
        <h2 class="serif" style="margin-top:22px">Salud</h2>
        ${store.errores.salud ? `<p class="error">${escapeHtml(store.errores.salud)}</p>` : saludHtml(store.salud)}
        <div class="row" style="margin-top:18px"><button type="button" class="btn ghost" data-accion="salir">Cerrar sesión</button></div>
      </div>
    </div>`;

  pintarEstadoForm(root, store, ctx);
  tick(root, store, ctx);
}

export function tick(root, store, ctx) {
  const cmd = root.querySelector?.('#d-cmd');
  if (!cmd) return;
  // Mismo patrón que Inicio: los controles se bloquean mientras hay un comando en vuelo.
  const ocupado = ctx.seguimiento.pendiente();
  root.querySelectorAll('[data-accion="recargar"],[data-accion="buzzer"],[data-accion="led"]').forEach((b) => { b.disabled = ocupado; });
  const lcd = root.querySelector('[data-accion="lcd"]');
  if (lcd) lcd.disabled = ocupado || !contadorLcd(local.lcd).puedeEnviar;
  const linea = ctx.seguimiento.linea('dispositivo');
  cmd.className = `cmdline ${linea?.tono ?? ''}`;
  cmd.innerHTML = linea ? `${linea.tipo ? `<span class="mono">${escapeHtml(linea.tipo)}</span>` : ''}<span>${escapeHtml(linea.texto)}</span>` : '';
}
