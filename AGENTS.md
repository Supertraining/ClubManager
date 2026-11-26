# AGENTS.md — Club Manager

Contrato operativo del repo. Leer antes de tocar código. Si algo de acá contradice al código, **el código gana**: actualizá este archivo en el mismo PR.

## Qué es

Monolito de tres partes de autogestión para clubes, con registro de socios, actividades y reservas. Cada club tiene una URL, una ficha y un padrón propios. El **Club Ranelagh** (Ranelagh, Gran Buenos Aires) conserva sus enlaces originales como primer club.

Datos reales del club (no inventar nada nuevo): Av. Dr. A. Sabin 1751, B1886 GBA. WhatsApp +54 9 11 3838-6877. Instagram `@ranelagh.club`. Facebook perfil 100064211970969.

## Mapa del repo

| Ruta | Qué es | Stack |
|---|---|---|
| `client/` | App del socio (reservas, actividades, cuenta) | React **19**, Vite 4, zustand 5, React Router 6, sesión por cookie |
| `admin/` | Panel de administración del club | React **18**, Vite 4, zustand 5, React Router 6, sesión por cookie |
| `server/` | API REST, sesiones por cookie y PostgreSQL | Node, Express 4, express-validator, winston, nodemailer |
| `migracion/` | Archivo histórico de la migración MongoDB → Supabase | SQL (PL/pgSQL), Node |
| `docs/` | Specs de diseño y decisiones | Markdown |
| `_trash_2026-08-08_*/` | Basura archivada (Mongo, supabase untracked) | **No tocar, no referenciar** |

Ojo: `client` está en React 19 y `admin` en React 18. No unificar sin acordarlo explícitamente — no es un salto menor, cambia hooks, refs y el compilador de React.

## Comandos

```bash
# server (puerto 8080)
cd server && npm run dev          # NODE_ENV=dev + node --watch
cd server && npm start            # sin watch
cd server && npm test             # Mocha, Express y PostgreSQL sintético con TEST_DATABASE_URL y TEST_DATABASE_MIGRATION_URL

# client (puerto 5173)
cd client && npm run dev
cd client && npm run lint
cd client && npm run build        # vite build --mode production

# admin (puerto 5174)
cd admin && npm run dev
cd admin && npm run lint
```

`npm run dev` del server usa sintaxis `set VAR=val &&` de **Windows cmd**. En bash/Linux hay que setear las vars a mano.

## Configuración

- Los portales llaman a `/api` en su propio origen. Vite quita ese prefijo y reenvía a `127.0.0.1:8080`. Producción requiere un proxy equivalente. `VITE_ADMIN_URL` es opcional en el cliente para enlazar al panel después de la contratación.
- `server/src/config/.env.dev` (dev) o `.env` (prod) — se cargan con `process.loadEnvFile()` según `NODE_ENV` si el archivo existe. El servidor también acepta las variables de su proceso. Ejemplos en `server/src/config/.env.example`.
- **Nunca commitear `.env` / `.env.dev` / `.env.production`.**

## Autenticación

Express requiere `DATABASE_URL` con el rol `clubmanager_runtime` y valida el esquema antes de escuchar. `/auth` administra la sesión nativa en PostgreSQL. `IsAuthenticated.requireSession` identifica al usuario global por cookie y deja en `req.user` su ID y correo verificado. Los permisos de club se resuelven por separado.

La API nativa exige el origen exacto del cliente o del panel para cada escritura. En desarrollo lee `CLIENT_DEV_URL` y `ADMIN_DEV_URL`. En producción lee las variantes `*_PROD_URL`, que requieren HTTPS. El correo de confirmación abre el cliente. La recuperación iniciada desde el panel abre ese panel y conserva el club de la solicitud. La cookie `clubmanager_session` es host-only, HttpOnly y SameSite=Lax. Para desarrollo, cada frontend debe llamar a la API con su mismo hostname.

El login y el registro históricos bajo `/users` y `/clubs/:clubSlug/users` aceptan también los campos de los formularios antiguos. El registro requiere verificación de correo. El login entrega la cookie y `{ user: { id, email } }`. El alta de membresía es explícita en el club seleccionado. Cada solicitud privada verifica la sesión y la membresía activa del club. La autorización de la base usa el actor y el club de la transacción. Los portales restauran la sesión con `GET /auth/session` y consultan la membresía en `/clubs/:clubSlug/users/me`. Un 403 conserva la identidad global. El cliente recibe enlaces en `/confirmar-correo` y `/restablecer-clave`. El parámetro opcional `returnTo` admite `/login`, `/clubes/:clubSlug/login` o `/contratar`. El reset revoca en PostgreSQL las sesiones del titular del enlace y conserva la cookie del navegador. La recuperación solicitada desde el origen configurado del panel abre `/clubes/:clubSlug/restablecer-clave` o su alias raíz en ese origen. Las apps envían `X-Expected-User-Id` en las operaciones privadas. Si la cuenta de la vista difiere de la cookie verificada, el servidor devuelve 412 y la app recarga la sesión. Los consumidores históricos pueden omitir el encabezado.

## Data model

La simulación de contratación requiere una base sintética de loopback cuyo nombre termine en `_test`. La migración 007 concede operaciones simuladas al rol runtime únicamente para esos nombres. El servidor además exige modo dev/test y opt-in local.

El esquema nativo, las políticas RLS y las operaciones de club están versionados en `server/db/migrations/`. El comando `npm run db:migrate` se ejecuta desde `server/` con el rol propietario. Las migraciones dejan vacías las tablas operativas.

Desde `server/`, `npm run db:bootstrap:ranelagh` crea solo la ficha pública. El operador designa al primer administrador con `npm run db:bootstrap:ranelagh -- --admin-id <uuid>` después de comprobar a quién pertenece la cuenta verificada. Ambas operaciones usan `DATABASE_MIGRATION_URL` en una terminal privilegiada. El catálogo y los horarios se cargan desde el panel. [Arranque local y procedimiento de recuperación](docs/superpowers/runbooks/clubmanager-postgresql-rollout.md)

Lo importante:

- **`reservations` tiene un `EXCLUDE USING gist` sobre `court_id` + `tstzrange(start_time, end_time)`**. El double-booking es estructuralmente imposible a nivel Postgres. No reimplementar esa chequea en JS: es la garantía central del sistema.
- `courts.name` es un identificador de URL único dentro de cada club. El deporte se guarda en `courts.sport`. Las canchas pueden repetir deporte y tener sus propios horarios.
- `events` y `activity_categories` guardan campos legacy en `jsonb` a propósito, para no forzar migraciones.
- Revisar las políticas RLS y las funciones de privilegio elevado al cambiar tablas o flujos.

## API

`server/src/dependencies/index.js` resuelve el club en `/clubs/:clubSlug` y monta los routers del club. Los aliases raíz se vinculan únicamente a Ranelagh. Las apps usan `/clubes/:clubSlug` y sus bases de URL correspondientes.

| Mount | Endpoints |
|---|---|
| `/users` | `POST /register`, `POST /login`, `GET /getAll`, `GET /user/:id`, `DELETE /eliminar/:id`, `PUT /update`, `PUT /update/:id`, `PUT /reserves/delete`, `PUT /reserves/:username` |
| `/courts` | `GET /`, `GET /:name`, `POST /createCourt`, `DELETE /delete/:id`, `PUT /reserve`, `PUT /reserve/delete`, `PUT /reserve/deleteByUsername`, `PUT /reserve/clean`, `PUT /reserve/userUpdate` |
| `/activities` | ver `routes/activities.js` |
| `/events` | ver `routes/events.js` |
| `/health` | `{ ok: true, ts }` |

Convenciones del server:

- Orden fijo: `validate.<tipo>` → `IsAuthenticated.requireSession` → controller. El `router.use(IsAuthenticated.requireSession)` se aplica a todo lo que sigue en el archivo, así que un endpoint público tiene que declararse **antes** de esa línea.
- En rutas administrativas, usar `IsAdmin.requireAdmin` después de validar la sesión y antes del controller. Las operaciones nativas vuelven a validar el alcance del actor en PostgreSQL.
- Las rutas no cuelgan de `/api`; son `/users`, `/courts`, etc. directo.
- Los middlewares viven en `src/middlewares/`, no en `src/routes/middlewares/` (el router dinámico los excluye por nombre).

## Sistema de diseño

**`client/src/styles/tokens.css` es la fuente de verdad de la paleta.** `DESIGN.md` y el spec de `docs/` son registros de decisión; si se contradicen con `tokens.css`, gana `tokens.css`.

Paleta vigente (enfoque "Ranelagh Vivo", spec aprobado 2026-08-08):

| Token | Hex | Rol |
|---|---|---|
| `--c-bg` | `#FAF5EC` | crema cálido, fondo principal |
| `--c-brand` | `#0F4F3F` | verde club |
| `--c-accent` | `#C26A4A` | terracota, acento |
| `--c-mustard` | `#C9A24A` | **solo** badges (permanente, staff) |
| `--c-ink` | `#1A1F1B` | texto |
| `--c-line` | `#E4D8BF` | bordes |

Prefijo de tokens: `--c-*` (no `--color-*`). Tipografías: **Outfit** display, **Inter** body/UI, cuerpo mínimo 16px, inputs 16px (evita zoom en iOS).

Prohibiciones vinculantes: sin glassmorphism decorativo, sin gradientes sobre texto, sin `border-left` de color (excepción: toasts), sin sombras azules, sin texto gris puro `#888`, sin inventar fotos (solo las reales de `src/assets/`), sin `prefers-reduced-motion` ignorado.

## Convenciones

**Cliente (client y admin)**

- CSS co-localizado: `Foo.jsx` + `Foo.css` en la misma carpeta. Nada de `.css` central salvo `styles/`.
- `components/` agrupa por feature (`components/booking/`, `components/activities/`), `pages/` por ruta.
- Un componente parametrizable antes que N casi idénticos — así se colapsaron 4 páginas de cancha en `CourtPage`.
- Estado remoto en `hooks/use*API.jsx` (axios). Estado global en `stores/` (zustand). Las instancias HTTP de `lib/apiClient.js` adjuntan la cookie. La identidad visible se conserva en memoria.
- Forms con `react-hook-form`; feedback con `react-toastify` (`ToastContainer` ya está en `App.jsx`).
- Mobile-first siempre. Touch target ≥ 44×44px. Todo icono interactivo lleva `aria-label`.

**Server**

- `controllers/` → `services/` → `DAO/`. El DAO usa consultas parametrizadas de PostgreSQL; el service tiene la lógica; el controller solo valida y responde.
- Errores con `utils/customError.Utils.js`, log con `utils/logger.js` (winston). No `console.log` en código nuevo.
- El arranque exige una conexión válida de `clubmanager_runtime` en `DATABASE_URL`. El servidor nunca usa la credencial del migrador.

**Contenido**

Todo el copy de cara al usuario es **español rioplatense en voseo** ("reservá", "sumate", "anotate"). Errores específicos con solución, nunca genéricos. No fabricar testimonios, estadísticas, precios ni datos de contacto.

**Commits** — conventional commits con scope de parte: `feat(client):`, `fix(admin):`, `feat(server):`, `chore:`. Los mensajes de body van en inglés, en imperativo y explicando el porqué.

## Gotchas conocidos

- **`npm run lint` es la puerta de calidad en `client` y `admin`, y hoy está verde** (0 errores, 0 warnings, con `--max-warnings 0`). Si lo rompés, arreglalo en el mismo PR.
- **No silencies `react-hooks/exhaustive-deps` con un disable.** Si un hook devuelve funciones nuevas en cada render, memoizalo (ver `admin/src/components/activities/hooks/useActivityAPI.jsx`) y recién ahí agregá la dependencia: con el hook sin memoizar, agregar la dep que falta causa un loop infinito de fetch.
- **SQL histórico duplicado**. Los scripts de `migracion/01_database/` y `server/supabase/` pertenecen al sistema anterior. Agregá los cambios del sistema nativo como archivos nuevos en `server/db/migrations/` para preservar los checksums aplicados.
- **`admin` no fue reestructurado** como `client`: conserva el árbol anidado viejo (`components/courts/pages/football/`, `components/activities/components/activityCard/`). Cualquier component nuevo en admin debería seguir el patrón de `client`, no el legado.
- **`admin/src/components/oldReservesDeleted/`** es código muerto. No reanimar sin saber por qué se borró.
- `client/package.json` declara `@types/react` 18 con React 19. Los tipos no matchean; si aparecen errores de tipos, es por ahí.
- `client` usa `babel-plugin-react-compiler` con `target: '19'`. Un componente que no compila puede fallar solo en runtime: probar en dev, no asumir.
- **El stack de `client` es React 19, pero varias libs se declaraban para React 18.** Ya se resolvieron (`react-toastify` 11, `react-hook-form` 7.89, y se sacaron `react-bootstrap` / `react-intersection-observer` / `million` por no usarse). Si `npm install` tira `ERESOLVE`, el problema casi siempre es un peer de React 18 colgado. No lo esquives con `--legacy-peer-deps`: subí la dependencia o borrala si no se usa.
- **Un toast es una superficie de riesgo en `client`.** Con `react-toastify` 9 + React 19, un `ToastContainer` vacío se renderizaba bien y el crash solo aparecía al dibujar el primer toast, en páginas que parecían sanas. Si algo se rompe "solo en una pantalla", sospechá de qué se dispara después del montaje.
- **`router.use(requireSession)` responde 401 a rutas inexistentes.** No lo uses para probar si un endpoint existe: el middleware corre antes de que Express resuelva. Para eso, inspeccioná el stack (`dependencies/<file>.js` devuelve el router ya montado).
- El alta nativa inserta cuenta, perfil y enlace de confirmación en la misma transacción. El login requiere un correo verificado.
- `PRODUCT.md` y `DESIGN.md` tienen secciones desactualizadas (stack, paleta). El spec de `docs/superpowers/specs/2026-08-08-ranelagh-vivo-redesign.md` es el documento de diseño aprobado.
