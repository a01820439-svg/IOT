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

// Calcula racha de días consecutivos con al menos una sesión completada
export function computeStreakDays(sessions) {
  const completedDays = new Set();
  for (const s of sessions || []) {
    if ((s.estado || '').toLowerCase() === 'completada') {
      const refDate = s.inicio || s.fin || s.registrado_en;
      if (refDate) {
        const d = new Date(refDate);
        if (!Number.isNaN(d.getTime())) {
          completedDays.add(d.toISOString().slice(0, 10));
        }
      }
    }
  }
  if (!completedDays.size) return 0;

  const sorted = Array.from(completedDays).sort().reverse();
  let streak = 1;
  for (let i = 0; i < sorted.length - 1; i++) {
    const curr = new Date(`${sorted[i]}T00:00:00Z`);
    const prev = new Date(`${sorted[i + 1]}T00:00:00Z`);
    const diffDays = Math.round((curr - prev) / (1000 * 60 * 60 * 24));
    if (diffDays === 1) {
      streak += 1;
    } else {
      break;
    }
  }
  return streak;
}
