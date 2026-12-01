-- OVERDRIVE: pruebas de RLS y RPC. Ejecutar completo; cualquier fallo lanza
-- una excepción con el nombre de la prueba. Todo corre dentro de transacciones
-- que se revierten, así que no deja datos.

-- anon_no_lee_lectura
begin;
set local role anon;
do $$ begin
  if (select count(*) from lectura) <> 0 then raise exception 'FALLO anon_no_lee_lectura'; end if;
  if (select count(*) from sesion) <> 0 then raise exception 'FALLO anon_no_lee_sesion'; end if;
end $$;
rollback;

-- anon_lee_configuracion
begin;
set local role anon;
do $$ begin
  if (select count(*) from configuracion) < 1 then raise exception 'FALLO anon_lee_configuracion'; end if;
end $$;
rollback;

-- anon_inserta_lectura
begin;
set local role anon;
insert into lectura (dispositivo_id, celular_presente, distancia_cm) values ('OVERDRIVE-SIM', true, 4.0);
rollback;

-- anon_no_inserta_comando
begin;
set local role anon;
do $$ begin
  begin
    insert into comando (dispositivo_id, tipo) values ('OVERDRIVE-SIM', 'iniciar');
    raise exception 'FALLO anon_no_inserta_comando';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

-- anon_no_actualiza_configuracion
begin;
set local role anon;
do $$ declare n int; begin
  update configuracion set luz_minima_pct = luz_minima_pct where dispositivo_id = 'OVERDRIVE-SIM';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALLO anon_no_actualiza_configuracion'; end if;
end $$;
rollback;

-- auth_inserta_comando
begin;
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}';
do $$ declare v uuid; begin
  insert into comando (dispositivo_id, tipo) values ('OVERDRIVE-SIM', 'iniciar') returning creado_por into v;
  if v is distinct from '00000000-0000-0000-0000-000000000001'::uuid then raise exception 'FALLO auth_inserta_comando'; end if;
end $$;
rollback;

-- auth_actualiza_configuracion
begin;
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}';
do $$ declare n int; begin
  update configuracion set luz_minima_pct = luz_minima_pct where dispositivo_id = 'OVERDRIVE-SIM';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FALLO auth_actualiza_configuracion'; end if;
end $$;
rollback;

-- auth_lee_vistas
begin;
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}';
do $$ begin
  if (select count(*) from v_resumen_sesiones) < 1 then raise exception 'FALLO auth_lee_vistas'; end if;
  if (select count(*) from estado_dispositivo) < 2 then raise exception 'FALLO auth_lee_estado'; end if;
end $$;
rollback;

-- anon_no_lee_vistas
begin;
set local role anon;
do $$ begin
  if (select count(*) from v_resumen_sesiones) <> 0 then raise exception 'FALLO anon_no_lee_vistas'; end if;
end $$;
rollback;

-- marcar_doble y marcar_a_pendiente
begin;
do $$ declare v_id bigint; begin
  insert into comando (dispositivo_id, tipo) values ('OVERDRIVE-SIM', 'sonar_buzzer') returning id into v_id;
  set local role anon;
  perform marcar_comando(v_id, 'ejecutado', 'ok');
  begin
    perform marcar_comando(v_id, 'ejecutado', 'otra vez');
    raise exception 'FALLO marcar_doble';
  exception when raise_exception then
    if sqlerrm like 'FALLO%' then raise; end if;
  end;
  begin
    perform marcar_comando(v_id, 'pendiente', null);
    raise exception 'FALLO marcar_a_pendiente';
  exception when raise_exception then
    if sqlerrm like 'FALLO%' then raise; end if;
  end;
end $$;
rollback;

-- reportar_estado_upsert
begin;
set local role anon;
select reportar_estado('OVERDRIVE-SIM', 'enfoque', null, 1500, true, 0::smallint);
select reportar_estado('OVERDRIVE-SIM', 'alerta', null, 1400, false, 1::smallint);
reset role;
do $$ begin
  if (select count(*) from estado_dispositivo where dispositivo_id = 'OVERDRIVE-SIM') <> 1 then raise exception 'FALLO reportar_estado_upsert filas'; end if;
  if (select fase from estado_dispositivo where dispositivo_id = 'OVERDRIVE-SIM') <> 'alerta' then raise exception 'FALLO reportar_estado_upsert fase'; end if;
  if (select now() - actualizado_en from estado_dispositivo where dispositivo_id = 'OVERDRIVE-SIM') > interval '5 seconds' then raise exception 'FALLO reportar_estado_upsert tiempo'; end if;
end $$;
rollback;


-- comandos_pendientes_caduca (migración 20261201180000)
begin;
do $$ declare v_viejo bigint; v_nuevo bigint; n int; begin
  insert into comando (dispositivo_id, tipo, creado_en) values ('OVERDRIVE-SIM', 'iniciar', now() - interval '10 minutes') returning id into v_viejo;
  insert into comando (dispositivo_id, tipo) values ('OVERDRIVE-SIM', 'sonar_buzzer') returning id into v_nuevo;
  set local role anon;
  select count(*) into n from comandos_pendientes('OVERDRIVE-SIM') c where c.id = v_nuevo;
  if n <> 1 then raise exception 'FALLO pendientes_devuelve_reciente'; end if;
  select count(*) into n from comandos_pendientes('OVERDRIVE-SIM') c where c.id = v_viejo;
  if n <> 0 then raise exception 'FALLO pendientes_omite_viejo'; end if;
  reset role;
  if (select estado from comando where id = v_viejo) <> 'rechazado' then raise exception 'FALLO pendientes_expira_viejo'; end if;
end $$;
rollback;

select 'ok: 13 pruebas RLS/RPC' as resultado;
