# Horarios de la semana

Página para armar horarios semanales de tienda: gerencia y empleados con cuentas por número de tienda + número de empleado, peticiones de días libres/vacaciones, restricciones de parciales, turnos T1/T2/T3 u horario libre, topes de 46 h (completos) y 24 h (parciales), publicar/borrador, copiar semana anterior, descargar imagen y copiar texto.

Stack: Node + Express + MongoDB (driver oficial). Sin Supabase.

## Estructura

- `server.js` — API y servidor del frontend
- `lib/logic.js` — validación de restricciones y horas
- `public/` — frontend (`index.html`, `app.js`, `styles.css`, `config.js`)
- `tools/harness.cjs` — pruebas de la lógica
- `render.yaml` — servicio de Render
- `vercel.json` — frontend en Vercel

## Variables de entorno

Ver `.env.example`:

- `MONGODB_URI` — cadena de conexión de MongoDB Atlas
- `MONGODB_DB` — nombre de la base, por ejemplo `horarios_tienda`
- `JWT_SECRET` — secreto largo y aleatorio para firmar sesiones
- `SETUP_CODE` — código que solo se usa una vez para crear la primera cuenta de gerencia
- `PORT` — lo pone Render; en local, `3000`
- `CORS_ORIGIN` — URL del frontend en Vercel, por ejemplo `https://horarios-tienda.vercel.app`

Nunca subas `.env` ni la URI real al repo. Ya está en `.gitignore`.

## Correr en local

```bash
npm install
cp .env.example .env
```

Edita `.env` con tus valores y arranca:

```bash
npm start
```

Abre `http://localhost:3000`. Sin `MONGODB_URI` el servidor arranca igual y `GET /api/health` responde `{"ok":true,"mongo":false,...}` sin caerse.

Pruebas de lógica:

```bash
npm test
npm run check
```

## Subir a GitHub

Crea un repo nuevo vacío en GitHub (sin README) y desde esta carpeta:

```bash
git init
git add .
git commit -m "Horarios de la semana con MongoDB"
git branch -M main
git remote add origin https://github.com/TU-USUARIO/horarios-tienda.git
git push -u origin main
```

## Render (API + frontend todo en uno)

1. En Render: **New → Web Service** y conecta el repo.
2. Root Directory: vacío (raíz del repo).
3. Build Command: `npm install`
4. Start Command: `npm start`
5. Environment: agrega `MONGODB_URI`, `MONGODB_DB`, `JWT_SECRET`, `SETUP_CODE` y `CORS_ORIGIN` (esta última cuando tengas la URL de Vercel; si solo usas Render, puede quedar vacía).
6. Deploy. La API queda en `https://TU-SERVICIO.onrender.com` y esa misma URL sirve la página completa.

En MongoDB Atlas revisa **Network Access**: Render necesita poder conectarse (en plan free normalmente se permite `0.0.0.0/0`).

## Vercel (frontend)

1. En `public/config.js` pon la URL de Render:

```js
window.API_BASE = 'https://TU-SERVICIO.onrender.com';
```

2. Commit y push de ese cambio.
3. En Vercel: **Add New → Project**, importa el repo.
4. Root Directory: `public`. Framework Preset: **Other**. Sin build command.
5. Deploy y copia la URL final.
6. En Render pon `CORS_ORIGIN=https://TU-PROYECTO.vercel.app` y redeploya la API.

Si no quieres Vercel, la URL de Render ya trae todo funcionando.

## Primera cuenta de gerencia

1. Abre la página y toca **Crear primera cuenta de gerencia**.
2. Escribe el `SETUP_CODE` que pusiste en Render, número de tienda, número de empleado y nombre.
3. La página muestra una contraseña temporal una sola vez. Guárdala.
4. Entra con tienda + número de empleado + contraseña temporal. Te pide cambiarla al primer ingreso.
5. Ya dentro, en **Equipo** crea las cuentas del equipo: nombre, número de empleado, rol y jornada (completo 46 h o parcial 24 h). Cada cuenta sale con su contraseña temporal para entregar; también la cambian al primer ingreso.

El setup solo funciona si todavía no existe ninguna cuenta de gerencia. Después de crearla, el `SETUP_CODE` ya no sirve para crear otra; puedes cambiarlo o quitarlo de Render.

## Uso rápido

- **Gerencia → Dashboard:** festivos de México, fechas importantes anotadas en **Fechas**, peticiones por aprobar/rechazar y peticiones de los próximos 7 días. Rechazar borra la petición.
- **Gerencia → Horario:** toca una celda y elige Descanso, T1 6–14, T2 14–22, T3 22–6 o entrada/salida libre. Tope visual de 5 turnos T; totales en vivo contra 46/24 h con alertas. Publica cuando esté listo, copia la semana anterior, descarga la imagen o copia el texto.
- **Empleado:** ve su horario publicado, pide días libres/vacaciones y ve quién más ya pidió esas fechas.
- **Parciales → Restricciones:** ellos mismos marcan por día qué turnos pueden laborar (Ninguno/Todos/T1/T2/T3) y si tienen restricción por hora (todo el día, solo esos turnos o solo ciertas horas desde–hasta). En el generador a gerencia solo le salen opciones dentro de esa restricción y el servidor rechaza lo que quede fuera, también al copiar la semana anterior. Si un parcial no las registra, se marca «sin registrar».
