import { setText, setHtml, setClass, toggleClass, els } from '../dom.js';
import { state } from '../state.js';
import { escapeHtml } from '../utils.js';

// Actualiza la apariencia del banner de conexión
export function updateConnectionBanner(connectedOk, customNote = '') {
  if (state.useDemo) {
    setClass(
      els.connBadge,
      'inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30'
    );
    setHtml(els.connBadge, '<span class="h-1.5 w-1.5 rounded-full bg-amber-400"></span>Modo Demo');
    setText(
      els.connText,
      customNote ||
        'Visualizando datos simulados de OVERDRIVE. Ingresa tu URL y Publishable Key para consultar tu base de datos.'
    );
    return;
  }

  if (connectedOk) {
    setClass(
      els.connBadge,
      'inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
    );
    setHtml(
      els.connBadge,
      '<span class="h-1.5 w-1.5 rounded-full bg-emerald-400"></span>Conectado a Supabase'
    );
    setText(els.connText, customNote || 'Sincronizado directamente con tus tablas en Supabase.');
  } else {
    setClass(
      els.connBadge,
      'inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/30'
    );
    setHtml(
      els.connBadge,
      '<span class="h-1.5 w-1.5 rounded-full bg-rose-400"></span>Revisar conexión'
    );
    setText(
      els.connText,
      customNote || 'No se pudieron leer datos reales. Revisa credenciales o políticas RLS (SELECT para anon).'
    );
  }
}

// Renderiza diagnósticos amigables si hay tablas/vistas faltantes o RLS restrictivo
export function renderDiagnostics(diagnostics) {
  if (!els.diagnosticBanner) return;

  if (!Array.isArray(diagnostics) || !diagnostics.length || state.useDemo) {
    toggleClass(els.diagnosticBanner, 'hidden', true);
    setHtml(els.diagnosticBanner, '');
    return;
  }

  const unique = [];
  const seen = new Set();
  for (const item of diagnostics) {
    const key = `${item.kind}:${item.label}:${item.message}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(item);
    }
  }

  const lines = unique.slice(0, 6).map((d) => {
    if (d.kind === 'rls') {
      return `<li><strong>${escapeHtml(d.label)}:</strong> Bloqueado por Row Level Security (RLS). Agrega una política <code class="text-amber-300">SELECT</code> para el rol <code class="text-amber-300">anon</code> (o inicia sesión).</li>`;
    }
    if (d.kind === 'missing') {
      return `<li><strong>${escapeHtml(d.label)}:</strong> Tabla o vista opcional no encontrada en el esquema público (${escapeHtml(d.message)}).</li>`;
    }
    return `<li><strong>${escapeHtml(d.label)}:</strong> ${escapeHtml(d.message)}</li>`;
  });

  toggleClass(els.diagnosticBanner, 'hidden', false);
  setHtml(
    els.diagnosticBanner,
    `
    <div class="font-semibold text-amber-300">Avisos de consulta en Supabase:</div>
    <ul class="list-disc pl-5 space-y-1">${lines.join('')}</ul>
  `
  );
}
