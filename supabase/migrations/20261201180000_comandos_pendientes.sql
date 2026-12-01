-- Catch-up de comandos con caducidad: el dispositivo no tiene reloj, así que el
-- servidor descarta los comandos pendientes de más de 2 minutos (p. ej. clics
-- hechos mientras la base estaba apagada) y devuelve solo los recientes.
create or replace function comandos_pendientes(p_dispositivo text)
returns setof comando language plpgsql security definer set search_path = public as $$
begin
  update comando
     set estado = 'rechazado', resultado = 'expirado: el dispositivo no lo recibió a tiempo', ejecutado_en = now()
   where dispositivo_id = p_dispositivo and estado = 'pendiente' and creado_en < now() - interval '2 minutes';
  return query
    select * from comando
     where dispositivo_id = p_dispositivo and estado = 'pendiente'
     order by id;
end $$;

revoke all on function comandos_pendientes(text) from public;
grant execute on function comandos_pendientes(text) to anon, authenticated;
