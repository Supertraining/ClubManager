# ClubManager con PostgreSQL 18.7

La instalación empieza con el esquema vacío. El operador habilita la ficha de Ranelagh, identifica a la persona que administrará el club y carga el catálogo. Los socios vuelven a registrarse y a confirmar su correo. La validación local usó exclusivamente datos sintéticos.

## Preparar dos entornos locales

Ejecutá desde la raíz en PowerShell con Docker Compose y Node `v26.13.0`. Los nombres de proyecto separan los volúmenes. Los valores `local-*-only` corresponden al Compose de desarrollo. El montaje persistente está en `/var/lib/postgresql`.

```powershell
node --version
npm.cmd ci --prefix server
npm.cmd ci --prefix client
npm.cmd ci --prefix admin

$env:CLUBMANAGER_POSTGRES_DB = 'clubmanager_demo_test'
$env:CLUBMANAGER_POSTGRES_PORT = '55488'
docker compose -p clubmanager-demo up -d --wait postgres

$env:CLUBMANAGER_POSTGRES_DB = 'clubmanager_test'
$env:CLUBMANAGER_POSTGRES_PORT = '55487'
docker compose -p clubmanager-pg187 up -d --wait postgres
```

En una terminal operativa, migrá ambas bases y corré las pruebas. El primer comando sobre una base nueva aplica 001–007. La repetición informa `No pending migrations.`. La suite requiere una base de pruebas vacía. Ejecutá el bootstrap manual únicamente en la demo.

```powershell
cd server
$env:TEST_DATABASE_URL = 'postgresql://clubmanager_runtime:local-runtime-only@127.0.0.1:55487/clubmanager_test'
$env:TEST_DATABASE_MIGRATION_URL = 'postgresql://clubmanager_migrator:local-migrator-only@127.0.0.1:55487/clubmanager_test'
$env:DATABASE_MIGRATION_URL = $env:TEST_DATABASE_MIGRATION_URL
npm.cmd run db:migrate
npm.cmd test
$env:DATABASE_MIGRATION_URL = 'postgresql://clubmanager_migrator:local-migrator-only@127.0.0.1:55488/clubmanager_demo_test'
npm.cmd run db:migrate
npm.cmd run db:bootstrap:ranelagh
```

El último comando imprime el UUID del club. La ficha publicada conserva las URLs históricas y los contactos versionados en `AGENTS.md`. El modo de inscripción inicial es abierto y permite que un socio con correo verificado se inscriba. Una repetición respeta la ficha actual, incluso si se cambió el modo de inscripción o se retiró la publicación. El operador designa a la primera persona administradora.

## Probar la demo desde los dos portales

Abrí una terminal nueva en `server/` para el proceso Express. Para un servidor convencional con correo configurado se ejecuta `npm start`. El siguiente arranque de ensayo usa la misma API y entrega los enlaces exclusivamente en un directorio temporal local. Usá cuentas sintéticas. La terminal imprime la ruta del directorio y los archivos contienen enlaces de un solo uso. Borrá ese directorio al terminar el ensayo.

```powershell
$env:NODE_ENV = 'test'
$env:DATABASE_URL = 'postgresql://clubmanager_runtime:local-runtime-only@127.0.0.1:55488/clubmanager_demo_test'
$env:CLIENT_DEV_URL = 'http://localhost:5173'
$env:ADMIN_DEV_URL = 'http://127.0.0.1:5174'
@'
import { mkdtemp, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from './src/app.js';
import router from './src/dependencies/index.js';
import { verifyConfiguredPostgres } from './src/config/postgres.js';
const db = new URL(process.env.DATABASE_URL);
if (db.host + db.pathname !== '127.0.0.1:55488/clubmanager_demo_test') throw new Error('Revisá la base de demo.');
await verifyConfiguredPostgres();
const outbox = await mkdtemp(join(tmpdir(), 'clubmanager-demo-'));
const mailer = { async sendMail(message) {
  await writeFile(join(outbox, randomUUID() + '.txt'), message.to + '\n' + message.text, { mode: 0o600 });
} };
const auth = { clientOrigin: process.env.CLIENT_DEV_URL, adminOrigin: process.env.ADMIN_DEV_URL, mailer };
createApp({ router, auth }).listen(8080, '127.0.0.1', () => process.stdout.write(outbox + '\n'));
'@ | node --input-type=module -
```

1. Desde la raíz, en otras dos terminales ejecutá `npm.cmd run dev --prefix client` y `npm.cmd run dev --prefix admin`. Abrí el socio en `http://localhost:5173/clubes/ranelagh` y el panel en `http://127.0.0.1:5174/clubes/ranelagh/login`. Los distintos hostnames aíslan las cookies. En cada origen, `/api` se reenvía a `127.0.0.1:8080` conservando el método, el cuerpo, el Host y el Origin. Vite usa `changeOrigin: false` y `xfwd: false`.
2. Inscribí a la persona administradora desde el portal, abrí su mensaje y confirmá con el botón. Hacé login. Para identificar su UUID, abrí `/api/auth/session` en ese mismo origen con su sesión iniciada y comprobá el correo y el `user.id`. En un destino real, confirmá con el responsable del club cuál es la persona designada.
3. En la terminal operativa que apunta a la demo, ejecutá el comando con ese UUID. Devuelve el UUID del **club**. Volvé a ingresar en el panel con la cuenta designada.

   ```powershell
   $adminId = Read-Host 'UUID de la cuenta verificada que administra Ranelagh'
   npm.cmd run db:bootstrap:ranelagh -- --admin-id $adminId
   ```

4. La asignación inicial admite una cuenta verificada con perfil. Una membresía activa de socio conserva sus datos al recibir el rol de administrador. Una membresía suspendida o un administrador distinto, incluso suspendido, hacen fallar la operación. Las altas administrativas posteriores requieren el procedimiento de gestión acordado con el club.
5. Cargá una cancha con sus propios horarios desde el panel. Con otra cuenta verificada, sumate al club desde el portal, reservá y cancelá el turno. Comprobá `/api/clubs/ranelagh/courts` y `/api/courts` desde el portal. Antes de cargar canchas ambas listas están vacías. Las actividades admiten el mismo control con `/api/clubs/ranelagh/activities/getAll` y `/api/activities/getAll`.
6. Pedí un reenvío de confirmación y una recuperación desde cada origen. La confirmación abre `/confirmar-correo` en el cliente. La recuperación del socio abre `/restablecer-clave` en el cliente. En el panel abre `/clubes/:slug/restablecer-clave` o `/restablecer-clave` si se inició desde el alias raíz. Abrí los enlaces en un navegador limpio y comprobá que vuelvan al mismo club o a contratación. Si restablecés la contraseña de una cuenta mientras tenés abierta otra, verificá que esta última siga con sesión. El token se recibe en el fragmento del enlace y se consume al confirmar la acción. Los flujos del cliente también requieren acceso directo a `/reenviar-confirmacion` y `/recuperar-clave`.

La simulación de contratación solo se habilita para un ensayo expresamente elegido con `BILLING_LOCAL_SIMULATION=1`, modo dev/test y conexión directa a una base local terminada en `_test`. La migración 007 limita sus permisos según el nombre de la base. El simulador exige Host, peer y Origin locales y rechaza cabeceras de reenvío. Los pagos reales y el alta comercial quedan pendientes.

## Ensayar respaldo y recuperación

En el Compose de demo, con datos sintéticos, tomá un dump y restauralo en **otra base vacía**. Ejecutá desde la raíz. Elegí un nombre nuevo si ya existe una restauración anterior. Los nombres de roles deben existir en el clúster de destino y los permisos de base se preparan antes de restaurar. Un dump de una base omite los logins del clúster. [Respaldo lógico de PostgreSQL](https://www.postgresql.org/docs/18/backup-dump.html)

```powershell
$env:CLUBMANAGER_POSTGRES_DB = 'clubmanager_demo_test'
$env:CLUBMANAGER_POSTGRES_PORT = '55488'
docker compose -p clubmanager-demo exec -T postgres pg_dump -Fc -U clubmanager_migrator -d clubmanager_demo_test -f /tmp/clubmanager-demo.dump
docker compose -p clubmanager-demo exec -T postgres createdb -U postgres -T template0 -O clubmanager_migrator clubmanager_restore_test
docker compose -p clubmanager-demo exec -T postgres psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres -c "REVOKE ALL ON DATABASE clubmanager_restore_test FROM PUBLIC; GRANT CONNECT ON DATABASE clubmanager_restore_test TO clubmanager_runtime"
docker compose -p clubmanager-demo exec -T postgres pg_restore --exit-on-error --single-transaction -U clubmanager_migrator -d clubmanager_restore_test /tmp/clubmanager-demo.dump
```

Comprobá la restauración antes de confiar en el respaldo. En la terminal operativa, usá la conexión del migrador a `clubmanager_restore_test` y ejecutá `npm run db:migrate` desde `server/` para verificar el historial y los checksums. Compará las filas del origen y el destino, incluidos cuentas, membresías, catálogo, horarios, reservas e historial. Arrancá una instancia de la misma revisión con `DATABASE_URL` de runtime apuntando al destino y un puerto libre. Verificá salud, login y membresía. En la prueba local se compararon las 17 tablas y se volvió a iniciar sesión como administrador. Para un respaldo real, guardá una copia cifrada fuera del servicio con acceso restringido y acordá retención, frecuencia y tiempo de recuperación. El archivo en `/tmp` sirve solo para este ensayo.

## Propuesta para Railway

Antes de aprovisionar, documentá el servicio, ambiente, valor y responsable de cada variable o ajuste externo y obtené su aprobación. Requieren decisiones propias la publicación, el corte de tráfico, la importación de datos y la baja del origen.

Con acceso controlado para los participantes del ensayo, migrá la base y creá la ficha. Registrá a la persona designada, verificá su correo y asignale la primera membresía administrativa con su UUID. Desde el panel cargá el catálogo inicial y los horarios. Comprobá registro, acceso, reserva y cancelación con las cuentas de ensayo. Habilitá el tráfico público después de completar esas comprobaciones y obtener la aprobación del corte.

| Control antes de recibir escrituras | Comprobación en el destino aprobado |
|---|---|
| Versión y extensiones | Verificá `node --version` en la imagen y `SHOW server_version;` en la base. El destino acordado es PostgreSQL 18.7. Consultá `SELECT extname, extversion FROM pg_extension ORDER BY extname;` después de migrar. Se esperan `citext`, `btree_gist` y PL/pgSQL. |
| Volumen y red | Identificá el volumen persistente del servicio elegido, la base **sin** sufijo `_test`, el DNS privado y el puerto. Confirmá la conexión desde la API y el proceso de migración del mismo ambiente. La simulación debe quedar deshabilitada. [Red privada de Railway](https://docs.railway.com/networking/private-networking) |
| TLS | Acordá el nombre que figura en el certificado, la CA y el modo de verificación exigido para el enlace a PostgreSQL. Probá la conexión desde ambos servicios con el cliente real y consultá `SELECT ssl, version FROM pg_stat_ssl WHERE pid=pg_backend_pid();`. El DNS privado y el cifrado de transporte entre servicios por sí solos no prueban la validación del certificado de la base. |
| Roles | Un DBA provisiona dos logins dedicados sin superusuario, BYPASSRLS, CREATEROLE, CREATEDB ni membresía entre ellos. `clubmanager_migrator` es dueño de la base y puede crear las extensiones requeridas. Revocar privilegios públicos de base y conceder CONNECT a `clubmanager_runtime`. Este último usa solo los grants de las migraciones. Acordar por separado el secreto de cada servicio y entorno. |
| Capacidad | `SHOW max_connections;` y `SELECT count(*) FROM pg_stat_activity;`. Cada proceso Express abre hasta 10 conexiones. Contabilizá todos los procesos, incluidas las réplicas simultáneas de ambas revisiones durante el cambio, el migrador, copias y conexiones reservadas de PostgreSQL y del operador. Dejá margen acordado y comprobalo bajo carga. |
| Pre-deploy | Ejecutá `npm run db:migrate` desde `server/` como paso previo que debe terminar con código 0. Usá un job o servicio operativo dedicado, con conexión directa o en modo sesión y credencial de propietario exclusiva. Condicioná la promoción de Express a ese resultado. El pre-deploy de Railway comparte variables del servicio que lo define, por lo que la separación de credenciales requiere diseñar ese alcance. Express recibe solo `DATABASE_URL` de runtime. [Comando previo de Railway](https://docs.railway.com/deployments/pre-deploy-command) |
| Disponibilidad | Iniciá Express con `npm start`, `NODE_ENV=prod` y el puerto del servicio. Antes de escuchar valida el rol y el acceso a las consultas de contexto, clubes y contratación. El pre-deploy verifica el historial completo. Configurá el healthcheck de despliegue en `/health` y exigí además una lectura válida de `/clubs/ranelagh` después del bootstrap antes de enrutar. `/health` devuelve la vida del proceso y puede seguir en 200 tras perder la base. Acordá monitoreo posterior con lectura de datos. [Healthchecks de Railway](https://docs.railway.com/deployments/healthchecks) |
| Proxy en ambos dominios HTTPS | Procesá `/api/*` antes del fallback SPA, retirá el prefijo y reenviá método, cuerpo, `Origin`, `Cookie` y `X-Expected-User-Id`. Devolvé `Set-Cookie` íntegro al mismo host. El resto de las rutas, incluidas las de correo de ambos portales, debe servir el HTML de su aplicación. Probá cookies host-only, HttpOnly, Secure y SameSite=Lax y sesiones simultáneas de socio y administrador. Revisá que cada origen coincida exactamente con `CLIENT_PROD_URL` o `ADMIN_PROD_URL`. |
| Identidad del cliente y cuotas | Express usa `req.ip` y actualmente conserva la confianza en proxy desactivada. Tanto el proxy del portal como el ingreso público pueden modificar la IP observada. Antes del corte comprobá la cadena desde dos clientes independientes, el saneamiento de cabeceras externas y la imposibilidad de acceder por un salto alternativo. Acordá los proxies confiables según la topología verificada y validá cuotas por IP y correo. El contador de autenticación limita a 100 por IP y 10 por correo, por acción en 15 minutos. [Express detrás de un proxy](https://expressjs.com/en/guide/behind-proxies/) |
| Correo | Acordá el remitente, el acceso SMTP saliente del servicio y los valores de `SERVICE`, `GMAILPORT`, `GMAILUSER` y `GMAILPASS` que utiliza Nodemailer. Probá entrega en un buzón controlado y el regreso al origen correcto en los tres tipos de enlace. Un 202 confirma la recepción de la solicitud y puede coexistir con un fallo de entrega. |
| Consumidores | Inventariá con los propietarios y registros de acceso los consumidores de `/users/{login,register}` y sus variantes por club. Requieren Origin autorizado en escrituras. El alta devuelve 202 y exige confirmar y sumarse al club. El login devuelve una cookie y `{user:{id,email}}`. Confirmá que cada integración maneje esos cambios antes del corte. |
| Operación | Confirmá respaldo restaurable, administrador designado, ficha visible, alta de catálogo y horarios, registro, acceso al panel, reserva y cancelación, aislamiento de clubes y rechazo de turnos superpuestos. Conservá los resultados del ensayo en el destino y las aprobaciones para admitir escrituras. |

## Si falla una entrega

Para repetir la falla controlada del migrador en el entorno de pruebas, ejecutá desde `server/` con ambas `TEST_DATABASE_*` de la primera sección:

```powershell
npm.cmd test -- --grep "keeps the schema and ledger unchanged when a migration statement fails"
```

El test usa una copia temporal de las migraciones y comprueba que una sentencia fallida revierte el objeto de prueba y su entrada en el historial.

Antes de publicar, detené la promoción si falla el migrador o la comprobación de disponibilidad. El runner revierte el archivo que falla junto con su entrada en el historial. Los archivos previos ya confirmados se conservan. Corregí el archivo pendiente, verificá el estado y volvé a aplicar. Ante una discrepancia de checksum, recuperá el archivo original aplicado y prepará un cambio incremental. La rama y la base locales permiten ensayar este proceso sin intervenir en el origen.

Después de admitir escrituras, registrá la última transacción y acotá las escrituras según el incidente. Conservá el PostgreSQL nuevo. Volvé a una versión de la aplicación compatible con su esquema o restaurá un respaldo comprobado en otra base, cuantificá la pérdida de escrituras posterior a ese respaldo y acordá la recuperación antes de redirigir. La vuelta al origen anterior podría separar los padrones y perder operaciones posteriores al corte.
