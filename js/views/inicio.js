// Pestaña Inicio: temporizador con controles, tira LED, sensores ahora, resumen de hoy y último aviso.
import { vistaTimer } from '../model/timer.js';
import { meterVista } from '../model/config.js';
import { generarInsights } from '../insights.js';
import { escapeHtml, diaLocal } from '../utils.js';

const CIRC = 2 * Math.PI * 120; // r = 120 → ≈ 754
const DURACIONES = [15, 25, 50];
const cableados = new WeakSet();
let ctxActual = null;

function cablear(root) {
  if (cableados.has(root) || typeof root.addEventListener !== 'function') return;
  cableados.add(root);
  root.addEventListener('click', async (e) => {
    const el = e.target.closest?.('[data-cmd],[data-enfoque],[data-go]');
    if (!el || !ctxActual || el.disabled) return;
    if (el.dataset.cmd) { el.disabled = true; return ctxActual.enviar(el.dataset.cmd, {}, 'inicio'); }
    if (el.dataset.go) return ctxActual.ir(el.dataset.go);
    if (el.dataset.enfoque) {
      const minutos = Number(el.dataset.enfoque);
      el.disabled = true;
      try {
        await ctxActual.guardarConfig({ duracion_enfoque_min: minutos });
      } catch (err) {
        ctxActual.seguimiento.error('inicio', `No se guardó la duración: ${err.message}`);
      } finally {
        el.disabled = false;
      }
    }
  });
}

const meterHtml = (nombre, m) => `
  <div class="meter${m.fuera ? ' bad' : ''}">
    <span>${nombre}</span><span class="v">${escapeHtml(m.valor)}</span>
    <span class="bar2"><i style="width:${Math.round(m.relleno * 100)}%"></i><u style="left:${Math.round(m.marca * 100)}%"></u></span>
    <span class="note">${escapeHtml(m.nota)}</span>
  </div>`;

function resumenHoy(store) {
  const hoy = diaLocal();
  const deHoy = store.sesiones.filter((s) => s.inicio && diaLocal(new Date(s.inicio)) === hoy);
  const cerradas = deHoy.filter((s) => s.estado !== 'en_curso');
  const completadas = cerradas.filter((s) => s.estado === 'completada');
  const filaDiario = store.diario.find((d) => String(d.dia).slice(0, 10) === hoy);
  const minutos = filaDiario
    ? Math.round(Number(filaDiario.minutos_enfocados) || 0)
    : Math.round(deHoy.reduce((a, s) => a + (Number(s.segundos_enfocados) || 0), 0) / 60);
  return {
    minutos,
    completadas: `${completadas.length} de ${cerradas.length}`,
    levantamientos: deHoy.reduce((a, s) => a + (Number(s.levantamientos) || 0), 0),
    racha: Number(store.racha?.dias_racha) || 0,
  };
}

export function render(root, store, ctx) {
  ctxActual = ctx;
  cablear(root);
  const lectura = store.lecturas[0] ?? null;
  const r = resumenHoy(store);
  const aviso = generarInsights({ sesiones: store.sesiones, lecturas: store.lecturas, config: store.config, porHora: store.porHora })[0];
  const enfoque = Number(store.config?.duracion_enfoque_min) || 25;

  root.innerHTML = `
    <div class="cols bb" style="grid-template-columns:1.25fr 1fr">
      <div class="pad" style="padding-top:34px">
        <div class="timer">
          <div class="ring">
            <svg viewBox="0 0 260 260" aria-hidden="true">
              <circle cx="130" cy="130" r="120" fill="none" stroke="var(--soft)" stroke-width="3"/>
              <circle class="arc" id="t-arc" cx="130" cy="130" r="120" fill="none" stroke="var(--tom)" stroke-width="3"
                stroke-dasharray="${CIRC.toFixed(1)}" stroke-dashoffset="${CIRC.toFixed(1)}" transform="rotate(-90 130 130)" stroke-linecap="round"/>
            </svg>
            <div class="t" role="timer" aria-live="off"><b id="t-reloj">--:--</b><span id="t-sub"></span></div>
          </div>
          <div>
            <div class="lbl" id="t-kicker"></div>
            <h2 class="serif" id="t-titulo" style="font-size:32px"></h2>
            <p class="mut" id="t-texto" style="margin:0 0 4px"></p>
            <div class="ledrow">
              <div class="leds" id="t-leds" aria-hidden="true">${Array.from({ length: 8 }, (_, k) => `<i style="--k:${k}"></i>`).join('')}</div>
              <div class="lbl" id="t-leds-lbl"></div>
            </div>
            <div class="row" id="t-botones"></div>
            <div class="row" style="margin-top:14px">
              <span class="lbl">Enfoque</span>
              ${DURACIONES.map((m) => `<button type="button" class="chip" data-enfoque="${m}" aria-pressed="${m === enfoque}">${m}${m === 50 ? ' min' : ''}</button>`).join('')}
              <span class="lbl" style="margin-left:6px">aplica desde la siguiente fase</span>
            </div>
          </div>
        </div>
        <div class="cmdline" id="t-cmd" aria-live="polite"></div>
      </div>
      <div class="pad" style="padding-top:28px">
        <div class="lbl" style="margin-bottom:4px">Ahora en tu escritorio</div>
        ${meterHtml('Celular', meterVista('celular', lectura, store.config))}
        ${meterHtml('Temperatura', meterVista('temperatura', lectura, store.config))}
        ${meterHtml('Humedad', meterVista('humedad', lectura, store.config))}
        ${meterHtml('Luz', meterVista('luz', lectura, store.config))}
        ${store.errores.lecturas ? `<p class="error">No se pudieron cargar las lecturas: ${escapeHtml(store.errores.lecturas)}</p>` : ''}
      </div>
    </div>
    <div class="statrow">
      <div class="stat"><b>${r.minutos} min</b><span>enfocado hoy</span></div>
      <div class="stat"><b>${r.completadas}</b><span>sesiones completadas hoy</span></div>
      <div class="stat"><b>${r.levantamientos}</b><span>veces levantaste el celular</span></div>
      <div class="stat"><b>${r.racha} ${r.racha === 1 ? 'día' : 'días'}</b><span>de racha</span></div>
    </div>
    <div class="aviso">
      <span class="serif">Último aviso</span>
      <span><strong style="font-weight:500">${escapeHtml(aviso.titulo)}</strong> <span class="mut">${escapeHtml(aviso.texto)}</span></span>
      <button type="button" class="lbl link" data-go="insights">Ver insights →</button>
    </div>`;

  tick(root, store, ctx);
}

// Repinta solo lo que cambia cada segundo: reloj, anillo, LEDs, botones y línea de comando.
export function tick(root, store, ctx, ahora = Date.now()) {
  ctxActual = ctx;
  const $ = (id) => root.querySelector?.(`#${id}`);
  if (!$('t-reloj')) return;
  const sesion = store.estado?.sesion_id != null ? store.sesiones.find((s) => s.id === store.estado.sesion_id) : null;
  const v = vistaTimer({ estado: store.estado, config: store.config, ahora, pendiente: ctx.seguimiento.pendiente(), planeadaMin: sesion?.duracion_planeada_min ?? null });

  $('t-reloj').textContent = v.reloj;
  $('t-sub').textContent = v.sub;
  $('t-kicker').textContent = v.kicker;
  $('t-titulo').textContent = v.titulo;
  $('t-titulo').classList.toggle('tom', v.alerta);
  $('t-texto').textContent = v.texto;
  const arc = $('t-arc');
  arc.setAttribute('stroke-dashoffset', (CIRC * (1 - v.progreso)).toFixed(1));
  arc.setAttribute('stroke', v.arco === 'ink' ? 'var(--ink)' : 'var(--tom)');

  const leds = $('t-leds');
  leds.className = `leds ${v.leds.modo}`;
  [...leds.children].forEach((i, n) => i.classList.toggle('lit', n < v.leds.encendidos));
  $('t-leds-lbl').textContent = v.leds.modo === 'apagado' ? 'Anillo LED del dispositivo · apagada'
    : v.leds.modo === 'ambar' ? `Anillo LED del dispositivo · ${v.leds.encendidos} de 8`
      : v.leds.modo === 'rojo' ? 'Anillo LED del dispositivo · parpadeo rojo' : 'Anillo LED del dispositivo · verde';

  const firma = v.botones.map((b) => `${b.etiqueta}|${b.comando}|${b.primario}|${b.habilitado}`).join(';');
  const cont = $('t-botones');
  if (cont.dataset.firma !== firma) {
    cont.dataset.firma = firma;
    cont.innerHTML = v.botones.map((b) =>
      `<button type="button" class="btn${b.primario ? '' : ' ghost'}" data-cmd="${b.comando}"${b.habilitado ? '' : ' disabled'}>${escapeHtml(b.etiqueta)}</button>`).join('');
  }

  const linea = ctx.seguimiento.linea('inicio');
  const cmd = $('t-cmd');
  cmd.className = `cmdline ${linea?.tono ?? ''}`;
  cmd.innerHTML = linea ? `${linea.tipo ? `<span class="mono">${escapeHtml(linea.tipo)}</span>` : ''}<span>${escapeHtml(linea.texto)}</span>` : '';
}
