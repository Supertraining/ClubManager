# Arquitectura — Club Manager

Mapa de los módulos y de dónde viene cada cosa. Para las convenciones y comandos ver `AGENTS.md` en la raíz.

## Alcance de un club

Las apps leen el slug de `/clubes/:clubSlug` antes de cargar la ficha, los datos
y la navegación del club. Las rutas originales identifican a Ranelagh.
Express resuelve la misma identidad en `/clubs/:clubSlug`. En las operaciones
privadas, la cookie de sesión identifica a la persona y una lectura de la membresía activa
determina su rol. Los DAO filtran por el club resuelto y RLS aplica los permisos.

Las migraciones vinculan las entidades a `club_id` y requieren referencias
compuestas para reservas, canchas y categorías. Las fechas de turnos se
interpretan en la zona horaria del club. Postgres sigue impidiendo el
solapamiento para la misma cancha.

## Flujo de una request

```
Portal del socio o panel → /api en el propio origen → Express 4
  /auth → servicio de identidad → cuentas, verificación, sesiones y correo
  /clubs/:clubSlug → club publicado → sesión y membresía según la operación
      → controller → service → DAO → transacción PostgreSQL con actor y club → RLS
```

## server/ — Express

```
server/
├── index.js                     bootstrap
├── src/
│   ├── app.js                   clase Server (helmet, cors, json, /health, router, errorHandler)
│   ├── config/
│   │   ├── config.js            lee .env / .env.dev según NODE_ENV, expone port + credenciales
│   │   ├── postgres.js          pool runtime y contexto transaccional de actor y club
│   │   └── .env.example
│   ├── routes/                  rutas montadas desde app.js y dependencies/
│   │   ├── auth.js              identidad global
│   │   ├── users.js             /users
│   │   ├── courts.js            /courts
│   │   ├── activities.js        /activities
│   │   └── events.js            /events
│   ├── middlewares/
│   │   ├── dataValidator.js     schemas de express-validator
│   │   ├── isAuthenticated.js   exige sesión nativa vigente
│   │   ├── isAdmin.js           chequeo de rol
│   │   └── errorHandler.js
│   ├── modules/                 ← lógica por dominio, en capas
│   │   ├── users/          {controllers,DAO,services,helpers}
│   │   ├── courts/         {controllers,DAO,services}
│   │   ├── activities/     {controllers,DAO,services}
│   │   └── clubEvents/     {controllers,DAO,services}
│   ├── dependencies/            inyección de dependencias (index.js arma el grafo)
│   ├── core/dao/                clubQuery.js — consultas con contexto de club
│   ├── utils/                   customError.Utils.js, logger.js
│   └── log/                     error.log, warn.log
├── db/migrations/               historial SQL nativo ordenado
├── scripts/                     migración y alta privilegiada de Ranelagh
└── test/                        Mocha, Express, PostgreSQL y fixtures sintéticos
```

El controlador recibe la solicitud, el servicio aplica las reglas del dominio y el DAO ejecuta SQL parametrizado con el rol runtime. Las funciones y restricciones de PostgreSQL verifican los permisos y la integridad de cada escritura.

## client/ — app del socio

Rutas en `client/src/App.jsx`:

| Ruta | Página | Auth |
|---|---|---|
| `/` | `pages/home/Home` | pública |
| `/reserves` | `pages/reserves/Reserves` | delega en `CourtPage` |
| `/activities` | `pages/activities/Activities` | pública |
| `/login` | `pages/login/Login` | pública |
| `/register` | `pages/register/Register` | pública |
| `/account` | `pages/account/Account` | privada |
| `*` | `pages/notFound/NotFound` | — |

```
client/src/
├── styles/                 tokens.css (paleta real) · base.css · components.css
├── lib/apiClient.js        cliente HTTP del propio origen
├── hooks/
│   ├── useAxiosInstance.jsx  sesión por cookie y precondición de identidad
│   ├── useUserAPI.jsx · useCourtAPI.jsx · useReservesAPI.jsx
│   ├── useNotifications.jsx  react-toastify
│   └── useFetch.jsx
├── stores/                 zustand: User.Store.js, actions.js
└── components/
    ├── layout/             Navbar/ · Footer/
    ├── ui/                 Logo/ (+ el resto de primitivas)
    ├── home/               CourtCard.jsx · ActivityTeaserCard.jsx
    ├── booking/            CourtPage (parametrizada) · SlotGrid · DateStrip
    │                       TimeTabs · BookingPanel · BookingInstructions · NextSlotFab
    │                       helpers de horarios
    ├── activities/         ActivityCard.jsx
    └── spinner/
```

La grilla, los días, las franjas y la confirmación viven en `components/booking/`. El catálogo y los horarios de las canchas se crean desde el panel y se consultan por club.

## admin/ — panel del club

```
admin/src/
├── styles/                 tokens.css · base.css
├── lib/apiClient.js · session.js
├── hooks/                  mismo juego que client
├── stores/                 sesión de usuario y estado del panel
├── pages/                  home/ · auth/{login,failLogin}
└── components/
    ├── navigation/         menú lateral
    ├── main/               shell
    ├── user/               getAllUsers · user/{userData,userReserves,userActivities} · createUser
    ├── courts/             getAllCourts · CreateCourt · {football,paddle,squash,palotaPaleta}
    ├── activities/         getAllActivities · createActivity · updateActivities
    ├── events/             EventsTable · eventsForm
    └── oldReservesDeleted/ ← CÓDIGO MUERTO
```

**Asimetría conocida:** `admin` conserva el árbol anidado anterior al rediseño (`components/courts/pages/football/`, `components/activities/components/activityCard/`), mientras `client` ya está aplanado por feature. Lo nuevo en `admin` debería seguir el patrón de `client`. Ojo: `admin` está en **React 18** y no usa `react-bootstrap` (solo el CSS de `bootstrap`).

## Base de datos

PostgreSQL 18.7 conserva el esquema en `server/db/migrations/`. El migrador registra archivo, versión y checksum en `club_private.schema_migrations`. La migración deja vacías las tablas operativas. El operador crea después la ficha mediante `db:bootstrap:ranelagh`. La variante con `--admin-id` vincula al club una cuenta registrada y verificada.

| Relación | Garantía |
|---|---|
| `club_private.accounts` → `profiles`, sesiones y enlaces | Contraseña con scrypt, identificadores de sesión y enlaces almacenados como digest. La versión de credencial permite revocar sesiones. |
| `clubs` → `club_memberships` ← `profiles` | La membresía del club contiene el rol y el estado. Las políticas consultan el actor y el club de la transacción. |
| `club_memberships` → `reservations` ← `courts` | Las FK compuestas exigen el mismo club. La exclusión GiST impide reservas superpuestas para una cancha, con intervalo semiabierto. |
| `activities` → `activity_categories` | Cada categoría pertenece a una actividad del mismo club. |
| Contratación y cobertura | PostgreSQL valida la vigencia al escribir. Las operaciones de pago simulado requieren una base de ensayo y opt-in local en Express. |

Los SQL de `server/supabase/` y el ETL de `migracion/` documentan el sistema anterior. El arranque, el respaldo y la recuperación del sistema vigente están en el [runbook de PostgreSQL](superpowers/runbooks/clubmanager-postgresql-rollout.md).
