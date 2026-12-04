# Despliegue de Arca

Arquitectura sugerida (todo con plan gratuito): **Neon** (PostgreSQL) + **Render** (backend FastAPI) + **Vercel** (frontend, PWA).
Nada de esto guarda secretos en el repositorio: todos los valores se escriben en el panel de cada servicio.
En la lista de abajo los valores son **marcadores**, nunca valores reales.

Orden recomendado: 1) base de datos, 2) backend, 3) frontend, 4) volver al backend a poner la URL del frontend en `CORS_ORIGENES`.

---

## 1. Base de datos (Neon)

1. Crea un proyecto y una base (por ejemplo `arca`).
2. Copia la cadena de conexion que da Neon. Debe terminar en `?sslmode=require` (Neon exige SSL):
   `postgresql://USUARIO:CLAVE@HOST.neon.tech/arca?sslmode=require`
3. No hace falta crear tablas: el backend las crea con `alembic upgrade head` en cada arranque.

## 2. Backend (Render, "Web Service")

| Ajuste | Valor |
|---|---|
| Directorio raiz | `backend_arca` |
| Entorno | Python 3 |
| Build command | `pip install -r requirements.txt` |
| **Comando de arranque** | `alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port $PORT` |
| Health check path | `/api/salud` |

### Variables de entorno del backend

| Variable | Obligatoria | Que es |
|---|---|---|
| `ENTORNO` | si | `produccion`. Activa las protecciones: la app **no arranca** con un `JWT_SECRET` debil, el seed se niega a correr, `/docs`, `/redoc` y `/openapi.json` desaparecen y el CORS usa solo `CORS_ORIGENES`. |
| `DATABASE_URL` | si | Cadena de conexion de Neon, con `?sslmode=require`. Se aceptan `postgresql://...` y `postgres://...`. |
| `JWT_SECRET` | si | Secreto aleatorio de **32 caracteres o mas**. Generalo con `python -c "import secrets; print(secrets.token_urlsafe(48))"`. Si lo cambias, todas las sesiones se cierran. |
| `CORS_ORIGENES` | si | URL(s) del frontend separadas por comas, sin barra final: `https://TU-APP.vercel.app` (puedes agregar el dominio propio: `https://a.com,https://b.com`). |
| `REGISTRO_ABIERTO` | no | `false` por defecto en produccion: `/auth/registro` responde 403, **salvo** que no exista ningun usuario (asi se crea el primer admin y despues se cierra sola). Pon `true` solo si quieres registro libre. |
| `JWT_EXPIRA_MINUTOS` | no | Duracion de la sesion; por defecto `1440` (24 h). |
| `FORWARDED_ALLOW_IPS` | recomendada | `*`. Detras del proxy de Render hace que uvicorn lea la IP real del cliente (el limite de intentos de login es por IP y correo). |
| `PYTHON_VERSION` | si Render lo pide | Version de Python (por ejemplo `3.11.9`). |

`TEST_DATABASE_URL` es **solo para pruebas locales**: no se configura en produccion.

### Primer uso: crear el primer admin

Con `REGISTRO_ABIERTO` sin definir (cerrado) y la base vacia, abre la app y registrate: esa cuenta queda como **admin** y desde ese
momento el registro se cierra solo. Los demas miembros los crea el admin desde Familia > Agregar miembro (clave temporal).
Claves de **8 caracteres o mas**. Tras 5 intentos de login fallidos (misma IP y correo) en 10 minutos la app responde 429.

### Arranque en frio

En el plan gratuito de Render el servicio se duerme tras unos 15 minutos sin uso y tarda hasta ~1 minuto en despertar. La app lo
tolera: espera hasta 90 s la primera respuesta, muestra "Despertando el servidor..." y los cambios sin conexion se reintentan solos.

## 3. Frontend (Vercel)

| Ajuste | Valor |
|---|---|
| Directorio raiz | `web_arca` |
| Framework | Vite |
| Build command | `npm run build` |
| Directorio de salida | `dist` |

### Variables de entorno del frontend (se leen **al compilar**)

| Variable | Obligatoria | Que es |
|---|---|---|
| `VITE_API_URL` | si | URL del backend, sin barra final: `https://TU-API.onrender.com`. Si falta, la app compilada muestra un aviso de configuracion en lugar de intentar adivinar una URL. |

`vercel.json` ya incluye: reescritura de las rutas de la SPA (recargar `/apoyos` funciona), `sw.js` y `manifest.webmanifest`
sin cache largo y los archivos con hash (`/assets/*`) con cache de un ano.
Al publicar una version nueva los usuarios ven el aviso **"Hay una version nueva, actualizar"**.

## 4. Respaldo de la base

Neon conserva un historial corto de restauracion, pero **haz tu propio respaldo** con `pg_dump` (viene con PostgreSQL; usa la misma
version mayor que el servidor o una mas nueva). La cadena debe ser la de Neon **sin** `+psycopg2` (`postgresql://...?sslmode=require`).

```bash
# Respaldo (formato comprimido; guarda tambien el trigger que protege el historial)
pg_dump "postgresql://USUARIO:CLAVE@HOST.neon.tech/arca?sslmode=require" \
  --format=custom --no-owner --file="arca-$(date +%F).dump"

# Comprobar que el archivo es legible
pg_restore --list "arca-AAAA-MM-DD.dump" | head
```

En PowerShell: `pg_dump "<cadena>" --format=custom --no-owner --file="arca-$(Get-Date -Format yyyy-MM-dd).dump"`.

**Restaurar en una base NUEVA y vacia** (por ejemplo otro proyecto de Neon). Nunca restaures encima de la base en uso:

```bash
pg_restore --no-owner --dbname "postgresql://USUARIO:CLAVE@HOST-NUEVO.neon.tech/arca?sslmode=require" "arca-AAAA-MM-DD.dump"
```

Despues apunta `DATABASE_URL` del backend a la base nueva. Recomendado: un respaldo semanal, guardado **fuera** de tu computadora
principal y fuera del repositorio (los respaldos contienen todos los datos y los hashes de clave).

## 4c. Respaldo manual de la base real (Supabase)

Procedimiento vigente para la base de producción. Las cadenas de conexión **nunca** se escriben en este archivo ni en el repo.

1. **Carpeta:** `C:\respaldos` (fuera del proyecto).
2. **Frecuencia:** semanal, y antes de cada migración sobre Supabase.
3. **Respaldo:** `pg_dump -F c` contra el **Session pooler** (puerto 5432), con la cadena puesta solo en la variable de entorno de esa terminal:
   ```powershell
   $env:DATABASE_URL = "<cadena del Session pooler, sin +psycopg2>"
   pg_dump -F c --no-owner --file="C:\respaldos\arca-$(Get-Date -Format yyyy-MM-dd).dump" $env:DATABASE_URL
   pg_restore --list "C:\respaldos\arca-AAAA-MM-DD.dump" | Select-Object -First 10
   Remove-Item Env:DATABASE_URL
   ```
4. **Versión de `pg_dump`:** si falla con "server version mismatch", usar un `pg_dump` de versión **17 o superior** (debe ser igual o más nueva que la del servidor).
5. **Copia fuera de la PC:** subir el `.dump` a Drive o a un USB. Contiene todos los datos y los hashes de clave: tratarlo como confidencial.
6. **Probar la restauración** de vez en cuando en `arca_test` (local), nunca encima de Supabase:
   `pg_restore --no-owner --clean --if-exists --dbname <cadena-local-de-arca_test> "C:\respaldos\arca-AAAA-MM-DD.dump"`
7. **No subir dumps a GitHub.** `*.dump` ya está en `.gitignore`; igualmente, mantener los respaldos fuera del repositorio.

## 4b. Bitacora (Fase 15)
- La migracion `0005` (parte de `alembic upgrade head`, que ya corre al arrancar) crea la tabla `bitacora` y su trigger de solo agregar. Nada que configurar.
- La **IP** que se anota es la del socket que resuelve uvicorn: en Render hay que tener `FORWARDED_ALLOW_IPS=*` (ver la tabla de variables); sin ella todos los accesos aparecerian con la IP del proxy. La app no lee `X-Forwarded-For` por su cuenta.
- La bitacora y el historial **solo crecen** (el trigger impide borrar o editar) y entran en el respaldo (seccion 4). No hay purga automatica: si algun dia hace falta, se decide con el respaldo en la mano y hay que desactivar el trigger a proposito.
- Los registros de bitacora no incluyen claves, hashes ni tokens; si un respaldo se comparte, contiene correos, IP y navegadores de los usuarios (datos personales): tratarlo como confidencial.

## 5. Lista de comprobacion antes de abrir a la familia

- [ ] `ENTORNO=produccion`, `JWT_SECRET` de 32+ caracteres generado al azar, `CORS_ORIGENES` con la URL real del frontend.
- [ ] `https://TU-API.onrender.com/api/salud` responde `{"estado":"ok"}` y `/docs` da 404.
- [ ] La app abre en `https://TU-APP.vercel.app`, se crea el primer admin y `Registro` queda cerrado.
- [ ] Un respaldo hecho y comprobado con `pg_restore --list`.
- [ ] Ningun `.env` en el repositorio (`.gitignore` ya excluye `.env`, `.venv` y `node_modules`).
- [ ] Con `FORWARDED_ALLOW_IPS=*` puesta: entrar una vez y comprobar en Familia > Bitacora que la IP del acceso es la tuya y no la del proxy.

## 6. Despliegue real en Render + Supabase

Lo que está en producción hoy. Las secciones 1 a 3 describen la arquitectura sugerida original (Neon + Vercel); donde difieran, manda esta sección. **Aquí solo hay nombres de variables, nunca valores.**

### Arquitectura
- **Backend:** Web Service `arca-backend` en Render (FastAPI).
- **Frontend:** Static Site `arca-web` en Render (React + Vite, PWA).
- **Base de datos:** Supabase, por el **Session pooler** (puerto 5432, `sslmode=require`).
- **Código:** repositorio privado en GitHub, rama `main`.

### Servicios y URLs
| Servicio | URL |
|---|---|
| Backend | `https://arca-backend-djl0.onrender.com` (salud: `/api/salud`) |
| Frontend | `https://arca-web-zn5s.onrender.com` |

### Variables del backend (solo nombres)
`DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRA_MINUTOS`, `CORS_ORIGENES`, `ENTORNO=produccion`, `PYTHON_VERSION`, `FORWARDED_ALLOW_IPS` (**verificar que esté puesta** con valor `*`).
- `DATABASE_URL` y `JWT_SECRET` se cargan **a mano en el dashboard** de Render (no por MCP ni por archivo).
- Frontend: `VITE_API_URL` (se lee al compilar).

### Comandos de build y arranque
El MCP de Render no admite `rootDir`, así que los comandos entran a la carpeta:
| Servicio | Build | Start / publicación |
|---|---|---|
| Backend | `cd backend_arca && pip install -r requirements.txt` | `cd backend_arca && uvicorn app.main:app --host 0.0.0.0 --port $PORT` (**sin** `alembic`: las migraciones se corren desde la PC, ver "Migraciones a Supabase") |
| Frontend | `cd web_arca && npm ci && npm run build` | directorio de publicación: `web_arca/dist` |

### Regla de rewrite (SPA)
`/*` → `/index.html` (acción *Rewrite*), configurada **a mano en el dashboard de `arca-web`**. Sin ella, recargar `/apoyos` u otra ruta da 404.

### Cómo desplegar un cambio
El **auto-deploy está apagado**. Cada cambio requiere: 1) commit y `push` a `main`; 2) deploy manual del servicio afectado (dashboard de Render o MCP). Si se cambia una variable de entorno, también hay que redesplegar.

### Migraciones a Supabase
Se corren **desde la PC**, con `DATABASE_URL` puesta solo en esa terminal, **nunca en el `.env`**:
```powershell
$env:DATABASE_URL = "<cadena del Session pooler>"
cd backend_arca
.venv\Scripts\alembic.exe upgrade head
.venv\Scripts\alembic.exe current
Remove-Item Env:DATABASE_URL
```
Haz un respaldo antes (sección 4c). El head del repo es **0010** (fuente de pago). Antes de migrar, mira con `alembic current` en qué versión está Supabase (0007 si nunca se aplicó Cuentas, 0008 si sí, 0009 si ya tiene la hora): `upgrade head` aplica en orden todo lo que falte.

### Despliegue del módulo Cuentas
Orden obligatorio (la migración va **antes** de desplegar el código nuevo):
1. **Respaldo** `pg_dump` de Supabase (sección 4c).
2. **Merge** de `modulo-cuentas` a `main` y `push`.
3. **Migrar Supabase** desde la PC, con `DATABASE_URL` puesta solo en esa terminal (como en "Migraciones a Supabase"): `alembic upgrade head`. `alembic current` debe decir **0008 (head)**.
4. **Deploy manual** del backend y del frontend en Render (el auto-deploy está apagado).
5. **Probar en producción:** login, registrar un gasto y crear una cuenta.

**Rollback:** `alembic downgrade -1` (probado en `arca_test`). El downgrade borra solo las filas de `compartidos` cuya entidad es `cuenta`; el `historial` se conserva y queda oculto por el filtro cerrado de entidades desconocidas.

**Aviso:** la 0008 crea tablas nuevas y **no modifica las existentes**.

### Despliegue de la hora (0009)
Agrega `cuenta_movimientos.hora time NULL`. **No rellena nada**: los movimientos existentes quedan sin hora. Necesita la 0008.
1. **Respaldo** de Supabase (sección 4c).
2. **Push** a `main` del código con la hora.
3. **Migrar Supabase** desde la PC (como en "Migraciones a Supabase"): `alembic upgrade head`; `alembic current` debe decir **0009 (head)**. La migración va **antes** del código nuevo: el backend nuevo lee la columna `hora`. El backend viejo con la 0009 ya aplicada sigue funcionando (no conoce la columna y es nullable).
4. **Deploy manual** del backend y luego del frontend en Render.
5. **Probar en producción:** registrar un movimiento de cuenta con fecha de hoy (debe salir "Hoy HH:MM" con la hora de La Paz) y cambiarle la hora.

**Rollback:** `alembic downgrade 0008` (probado subir/bajar/subir en `arca_test`). Borra la columna y con ella las horas guardadas; el historial conserva las fotos con hora.

### Despliegue de la fuente de pago (0010)
Agrega columnas **opcionales**: `movimientos.cuenta_id`, `apoyos.cuenta_id` (NULL = Efectivo) y en `cuenta_movimientos` `origen_tipo`, `origen_id`, `estado` (default `confirmado`), `confirmado_por`, `confirmado_en`, `motivo_rechazo`, `hora_registrada`, con sus CHECK y dos índices parciales. **No rellena nada**: todo lo existente queda en Efectivo y todo movimiento de cuenta existente queda confirmado (los saldos no cambian). Necesita la 0009. No toca `historial`, `bitacora` ni sus triggers.
1. **Respaldo** de Supabase (sección 4c).
2. **Push** a `main` del código con la fuente de pago.
3. **Migrar Supabase** desde la PC (como en "Migraciones a Supabase"): `alembic upgrade head`; `alembic current` debe decir **0010 (head)**. La migración va **antes** del código nuevo: el backend nuevo lee las columnas nuevas. El backend viejo con la 0010 ya aplicada sigue funcionando (no las conoce; son opcionales o con default).
4. **Deploy manual** del backend y luego del frontend en Render.
5. **Probar en producción con dos usuarios:** un gasto en efectivo (como siempre); uno con una cuenta propia (debe restar del saldo de la cuenta y mostrar "Confirmado"); uno con la cuenta de otra persona (queda "Pendiente de confirmar", no resta), que el dueño lo confirme desde Familia › Cuentas › "Por confirmar"; y uno que el dueño rechace (el gasto vuelve a Efectivo y su autor ve el aviso).

**Rollback:** `alembic downgrade 0009` (probado subir/bajar/subir en `arca_test`). Antes de borrar las columnas **anula** los movimientos de cuenta pendientes o rechazados (motivo "Sin confirmar al quitar la fuente de pago") para que los saldos no cambien; los vinculados confirmados quedan como depósitos/retiros normales y los gastos vuelven a no tener fuente (todo se ve como Efectivo). El historial conserva las fotos.

### Regla de oro de las pruebas
El `.env` local **siempre apunta a localhost**. Nunca correr `pytest` con la URL de Supabase: las pruebas hacen `TRUNCATE ... CASCADE` y borrarían los datos reales.

### Comportamiento en producción
- `/docs`, `/redoc` y `/openapi.json` apagados.
- CORS: solo el origen del frontend.
- Registro cerrado: solo se crea el primer usuario (con la base vacía). Después, el admin invita desde Familia con una **clave temporal**; "restablecer clave" también genera una clave temporal.

### Plan gratuito
El backend se duerme a los 15 minutos sin uso; la primera carga después tarda 30-50 s (la app muestra "Despertando el servidor...").

### PWA
Se instala desde Chrome ("Instalar"). Las actualizaciones aparecen como aviso y se aplican al cerrar y reabrir la app; **no hace falta reinstalar**.
