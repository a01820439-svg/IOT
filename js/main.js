// Punto de entrada: registra eventos de la interfaz y carga los datos iniciales
import { initEvents } from './events.js';
import { loadDashboardData } from './data/supabase.js';

initEvents();
loadDashboardData();
