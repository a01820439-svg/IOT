-- OVERDRIVE: comandos del dashboard al dispositivo, estado en vivo,
-- RLS con login para el dashboard y publicación Realtime.
-- anon = el ESP32 (llave publicable); authenticated = el dashboard con sesión.

-- ---------- Tipos ----------
create type tipo_comando as enum ('iniciar', 'detener', 'sonar_buzzer', 'mensaje_lcd', 'led', 'recargar_config');
create type estado_comando as enum ('pendiente', 'ejecutado', 'rechazado');
create type fase_dispositivo as enum ('inactivo', 'enfoque', 'descanso', 'alerta');

-- ---------- Tablas ----------
create table comando (
  id             bigint generated always as identity primary key,
  dispositivo_id text not null references dispositivo(id),
  tipo           tipo_comando not null,
  parametros     jsonb not null default '{}'::jsonb,
  estado         estado_comando not null default 'pendiente',
  creado_por     uuid default auth.uid(),
  creado_en      timestamptz not null default now(),
  ejecutado_en   timestamptz,
  resultado      text
);
create index comando_pendientes_idx on comando (dispositivo_id, estado);

create table estado_dispositivo (
  dispositivo_id     text primary key references dispositivo(id),
  fase               fase_dispositivo not null default 'inactivo',
  sesion_id          bigint references sesion(id),
  segundos_restantes integer not null default 0 check (segundos_restantes >= 0),
  celular_presente   boolean not null default false,
  levantamientos     smallint not null default 0 check (levantamientos >= 0),
  actualizado_en     timestamptz not null default now()
);
insert into estado_dispositivo (dispositivo_id) select id from dispositivo;

alter table comando enable row level security;
alter table estado_dispositivo enable row level security;

-- ---------- RPC del dispositivo ----------
create or replace function reportar_estado(
  p_dispositivo text, p_fase fase_dispositivo, p_sesion bigint,
  p_segundos integer, p_presente boolean, p_levantamientos smallint)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into estado_dispositivo as e
    (dispositivo_id, fase, sesion_id, segundos_restantes, celular_presente, levantamientos, actualizado_en)
  values (p_dispositivo, p_fase, p_sesion, greatest(p_segundos, 0), p_presente, greatest(p_levantamientos, 0), now())
  on conflict (dispositivo_id) do update set
    fase = excluded.fase, sesion_id = excluded.sesion_id,
    segundos_restantes = excluded.segundos_restantes, celular_presente = excluded.celular_presente,
    levantamientos = excluded.levantamientos, actualizado_en = now();
end $$;

create or replace function marcar_comando(p_id bigint, p_estado estado_comando, p_resultado text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_estado = 'pendiente' then raise exception 'Estado final inválido'; end if;
  update comando set estado = p_estado, resultado = p_resultado, ejecutado_en = now()
   where id = p_id and estado = 'pendiente';
  if not found then raise exception 'Comando % no existe o ya fue procesado', p_id; end if;
end $$;

revoke all on function reportar_estado(text, fase_dispositivo, bigint, integer, boolean, smallint) from public;
revoke all on function marcar_comando(bigint, estado_comando, text) from public;
grant execute on function reportar_estado(text, fase_dispositivo, bigint, integer, boolean, smallint) to anon, authenticated;
grant execute on function marcar_comando(bigint, estado_comando, text) to anon, authenticated;

-- ---------- Políticas nuevas ----------
create policy "esp32 y dashboard leen comandos" on comando for select to anon, authenticated using (true);
create policy "dashboard crea comandos" on comando for insert to authenticated with check (true);
create policy "dashboard lee estado" on estado_dispositivo for select to authenticated using (true);

-- ---------- El dashboard ahora requiere login ----------
drop policy if exists "dashboard lee dispositivo" on dispositivo;
drop policy if exists "dashboard lee sesion" on sesion;
drop policy if exists "dashboard lee lectura" on lectura;
drop policy if exists "dashboard lee eventos" on evento_actuador;
drop policy if exists "dashboard lee configuracion" on configuracion;

create policy "dashboard lee dispositivo" on dispositivo for select to authenticated using (true);
create policy "dashboard lee sesion" on sesion for select to authenticated using (true);
create policy "dashboard lee lectura" on lectura for select to authenticated using (true);
create policy "dashboard lee eventos" on evento_actuador for select to authenticated using (true);
create policy "dashboard lee configuracion" on configuracion for select to authenticated using (true);

-- Las vistas respetan el RLS de quien consulta.
alter view v_enfoque_diario set (security_invoker = on);
alter view v_resumen_sesiones set (security_invoker = on);
alter view v_racha set (security_invoker = on);
alter view v_ambiente_sesion set (security_invoker = on);
alter view v_enfoque_por_hora set (security_invoker = on);
alter view v_estado_dispositivo set (security_invoker = on);

-- ---------- Realtime ----------
alter table comando replica identity full;
alter table configuracion replica identity full;
alter publication supabase_realtime add table lectura, sesion, evento_actuador, estado_dispositivo, comando, configuracion;
