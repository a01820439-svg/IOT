# OVERDRIVE — Arquitectura y flujo de datos

## Arquitectura

```mermaid
flowchart LR
    subgraph Base["Base OVERDRIVE (ESP32 Dev Module)"]
        direction TB
        US["HC-SR04<br/>celular en la base"]
        DHT["DHT11<br/>temperatura / humedad"]
        LDR["LDR<br/>luz ambiente"]
        MAQ["Máquina de estados<br/>inactivo · enfoque · alerta · descanso"]
        RED["Red<br/>cola REST + WebSocket"]
        LCD["LCD 16x2 I2C<br/>timer"]
        BZ["Buzzer pasivo<br/>alertas"]
        RING["Anillo 8 LED RGB<br/>progreso / estado"]
        US --> MAQ
        DHT --> RED
        LDR --> RED
        MAQ --> LCD
        MAQ --> BZ
        MAQ --> RING
        MAQ <--> RED
    end

    subgraph Supabase["Supabase (nube)"]
        direction TB
        REST["API REST / RPC"]
        PG[("PostgreSQL<br/>tablas + vistas + RLS")]
        RT["Realtime<br/>postgres_changes"]
        AUTH["Auth<br/>login del dashboard"]
        REST --> PG
        PG --> RT
    end

    subgraph Web["Dashboard web"]
        API["overdrive-api.js"]
        UI["UI: timer, gráficas,<br/>controles"]
        UI <--> API
    end

    RED -- "HTTPS: lecturas, eventos,<br/>sesiones, estado" --> REST
    RT -- "WSS: comandos y<br/>cambios de configuración" --> RED
    API -- "HTTPS: login, consultas,<br/>comandos, configuración" --> REST
    API -. login .-> AUTH
    RT -- "WSS: estado, lecturas,<br/>sesiones, comandos en vivo" --> API
```

## Secuencia: el dashboard inicia una sesión

```mermaid
sequenceDiagram
    autonumber
    actor U as Estudiante (dashboard)
    participant W as Dashboard
    participant S as Supabase
    participant E as ESP32

    U->>W: Clic en "Iniciar"
    W->>S: INSERT comando (iniciar) — authenticated
    S-->>E: Realtime postgres_changes (INSERT comando)
    E->>E: Máquina: inactivo → enfoque
    E->>S: RPC iniciar_sesion → id de sesión
    E->>S: RPC marcar_comando (ejecutado)
    E->>S: RPC reportar_estado (enfoque, 1500 s)
    S-->>W: Realtime UPDATE comando + estado_dispositivo
    W->>W: Timer = actualizado_en + segundos_restantes
    loop cada intervalo_lectura_s
        E->>S: INSERT lectura (sesion_id)
        S-->>W: Realtime INSERT lectura → gráficas
    end
    Note over E: El estudiante levanta el celular
    E->>E: enfoque → alerta (timer en pausa, buzzer, anillo rojo)
    E->>S: RPC reportar_estado (alerta) + INSERT evento_actuador
    S-->>W: Realtime → timer "en pausa"
    Note over E: Termina el bloque
    E->>S: RPC finalizar_sesion (completada, segundos, levantamientos)
    E->>E: enfoque → descanso (melodía, anillo verde)
```

## Resiliencia

- **Sin WebSocket:** el ESP32 consulta por REST los comandos `pendiente` cada 5 s, así que los comandos nunca se pierden porque viven en la tabla.
- **Sin red:** las escrituras esperan en una cola ordenada y se reintentan cada 2 s. El timer local sigue funcionando.
- **Dispositivo apagado:** si el último reporte tiene más de 90 s, el dashboard muestra "dispositivo sin conexión".
