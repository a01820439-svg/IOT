// Escapa texto para prevenir inyección HTML en plantillas dinámicas
export function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// Formatea segundos a "Xh YYm"
export function formatDurationFromSeconds(totalSeconds) {
  const secs = Math.max(0, Number(totalSeconds) || 0);
  const hours = Math.floor(secs / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  if (hours > 0) return `${hours}h ${String(mins).padStart(2, '0')}m`;
  return `${mins}m ${String(secs % 60).padStart(2, '0')}s`;
}

// Formatea fecha/hora amigable en español
export function formatDateTime(isoStr) {
  if (!isoStr) return '—';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return String(isoStr);
  return d.toLocaleString('es-MX', {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatTimeOnly(isoStr) {
  if (!isoStr) return '—';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return String(isoStr);
  return d.toLocaleTimeString('es-MX', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

// Segundos → "mm:ss" (los minutos no se limitan a 59: 3000 s → "50:00")
export function formatReloj(segundos) {
  const s = Math.max(0, Math.floor(Number(segundos) || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

// Date → "HH:MM" en hora local, formato 24 h
export function formatHora(date) {
  return date.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false });
}

// Fecha local "YYYY-MM-DD" (para comparar con v_enfoque_diario.dia y agrupar por día)
export function diaLocal(fecha = new Date()) {
  const d = fecha instanceof Date ? fecha : new Date(fecha);
  return d.toLocaleDateString('en-CA');
}

// "hoy 10:59", "ayer 17:05" o "28 nov 09:30"
export function formatCuando(isoStr, ahora = new Date()) {
  if (!isoStr) return '—';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '—';
  const hora = formatHora(d);
  const hoy = diaLocal(ahora);
  const ayer = diaLocal(new Date(ahora.getTime() - 86_400_000));
  const dia = diaLocal(d);
  if (dia === hoy) return `hoy ${hora}`;
  if (dia === ayer) return `ayer ${hora}`;
  return `${d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }).replace('.', '')} ${hora}`;
}
