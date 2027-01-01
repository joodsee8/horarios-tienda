# Horarios de la semana

Página para armar horarios semanales de tienda: gerencia y empleados con cuentas por número de tienda + número de empleado, peticiones de días libres/vacaciones, restricciones de parciales, turnos T1/T2/T3 u horario libre, 46 h (completos) y, por parcial y semana, 24 h, más de 24 h para rellenar huecos o 46 h como completo, publicar/borrador, copiar semana anterior, descargar imagen y copiar texto.

Stack: Node + Express + MongoDB (driver oficial). Sin Supabase.

## Estructura

- `server.js` — API y servidor del frontend
- `lib/logic.js` — validación de restricciones y horas
- `lib/propuestas.js` — motor de propuestas de horario y reglas fijas
- `lib/iconos.js` — iconos PNG en base64; el servidor los sirve sin archivos binarios en el repo
- `public/` — frontend (`index.html`, `app.js`, `styles.css`, `config.js`); `public/vercel.json` reescribe los iconos PNG a Render
- `tools/harness.cjs` — pruebas de la lógica
- `render.yaml` — servicio de Render
- `vercel.json` — frontend en Vercel

## Variables de entorno

Ver `.env.example`:

- `MONGODB_URI` — cadena de conexión de MongoDB Atlas
- `MONGODB_DB` — nombre de la base, por ejemplo `horarios_tienda`
- `JWT_SECRET` — secreto largo y aleatorio para firmar sesiones
- `SETUP_CODE` — código para crear la gerencia de una tienda nueva y activar la marca Dev de una cuenta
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

## Gerencia de una tienda

1. Abre la página y toca **Nueva tienda**.
2. Escribe el `SETUP_CODE` que pusiste en Render, número de tienda, número de empleado, nombre y si esa tienda lleva **Caja** activada o sin Caja.
3. La página muestra una contraseña temporal una sola vez. Guárdala.
4. Entra con tienda + número de empleado + contraseña temporal. Te pide cambiarla al primer ingreso.
5. Ya dentro, en **Equipo** crea las cuentas del equipo de esa tienda. Cada cuenta sale con su contraseña temporal para entregar; también la cambian al primer ingreso.

El setup solo crea gerencia en una tienda que todavía no tiene gerencia; no toca las demás tiendas. La tienda actual lleva Caja activada por defecto. Si una tienda queda sin Caja, ni su gerencia ni su equipo ven Caja en ningún lado y el servidor rechaza esos endpoints para esa tienda. Para cambiar el ajuste de otra tienda, desde una gerencia con Caja: **Más → Caja → Otra tienda**, con el `SETUP_CODE`.

## Uso rápido

- **En el teléfono:** navegación fija abajo con el pulgar (Inicio, Horario, Peticiones, Equipo, Más en gerencia; Inicio, Horario, Pedir día y Restricciones en empleados parciales), botones tocables, escala compacta y safe-area de iPhone. El horario abre **Por día**: selector Lun–Dom deslizable, tarjeta en el color de cada persona con su total semanal y turno grande que rota T1→T2→T3→Descanso al tocarlo, botón Libre para entrada/salida y barra de pincel fija sobre la navegación para pintar deslizando; **Semana completa** muestra el mapa tipo Excel con scroll horizontal. Las propuestas se comparan deslizando tarjetas con el resumen primero (completos 46 h, parciales 24+, cobertura y huecos), una miniatura editable de la semana completa en el color de cada persona con solo el turno en cada celda —tocar una celda abre rotar, T1/T2/T3, descanso, horario libre o quitar, con horas, chips, cobertura y avisos recalculados al instante— y botón «Usar esta propuesta» grande; el detalle por persona va plegado debajo. El empleado ve primero su próximo turno y pide día con atajos Hoy/Mañana/Este sábado/Este domingo. En escritorio sigue el mapa tipo Excel completo.

- **Gerencia → Dashboard:** festivos de México, fechas importantes anotadas en **Fechas**, peticiones por aprobar/rechazar y peticiones de los próximos 7 días. Rechazar borra la petición.
- **Gerencia → Horario:** mapa tipo Excel con fecha y día arriba, cumpleaños, toda la fila en el color de cada persona (nombre, factor 1 / 0.5, celdas t1/t2/t3, vacaciones y horario libre tipo 6-10am en ese color), DESCANSO negro con texto blanco; al pie, PLANTILLA AUTORIZADA y la fila de Cobertura con t1/t2/t3 y personas entre 12:00 y 20:00 por día. Clic en una celda rota T1→T2→T3→Descanso (salta lo que la restricción no permite); con el pincel se arrastra para pintar varias celdas; el botón ⋯ abre entrada/salida libre. Copiar fila y copiar día pegan en otra persona/día y Deshacer regresa el cambio anterior. Completos: 46 h exactas, con aviso fuerte si faltan o sobran; parciales contra su mínimo de 24 h (arriba de 24 no es alerta). Publica cuando esté listo, copia la semana anterior, descarga la imagen con los mismos colores o copia el texto.
- **Proponer horario:** primero pregunta cuántas horas hará cada parcial esa semana —**24**, **más de 24** (sin campo de horas: puede pasarse de 24 para rellenar huecos) o **46** (se trata como completo, 46 exactas)—; la elección se guarda por semana, se puede cambiar antes de generar y al regenerar no se pregunta de nuevo. Después genera tres propuestas (Equilibrada, Menos horas extra de parciales, Más cobertura) y cada una muestra la miniatura de la semana (filas en el color de cada persona, celdas solo con t1/t2/t3, DESCANSO en negro, horario libre corto o vacaciones), huecos y avisos de reglas que no se pudieron cumplir, con horas y descansos por persona y cobertura 12–20 y de noche en el detalle plegado. Usar una la aplica como borrador editable, nunca se publica sola. Las propuestas respetan restricciones vigentes de parciales y peticiones aprobadas o pendientes, dejan a cada completo en 46 h exactas priorizando turnos T (5 T = 40 h y solo 6 h libres, salvo la fija de noche) y a los parciales según su meta de la semana: 24 h o más nunca menos, más de 24 se usa antes que un parcial en 24 para rellenar huecos sin avisar como extra, y 46 exactas como completo (si sus restricciones o peticiones lo hacen imposible, la propuesta avisa cuántas horas permiten y no las viola), al menos un descanso por persona y cobertura mínima de una persona todo el día, con objetivo de dos personas cuyo turno se traslape con 12:00–20:00 todos los días (tres martes y viernes) y una de noche, dos si ese día hay evento en Fechas. Para 12–20 se contempla primero el T2 y se prioriza sobre las horas libres: dos en T2 cumplen, y uno en T2 más cualquier turno que se traslape —T1 o libre tipo 17–22, 14–18, 10–18, 14–21— también cumple; no hace falta un turno exacto de 12 a 20 ni dos personas simultáneas todo el intervalo. El resumen de cada propuesta muestra cuántos días cumplen y el conteo con sus t2 por día. La prioridad al proponer es estricta: primero restricciones vigentes de parciales, luego permisos/peticiones, luego gente en todas las horas sin huecos, y al final T2; los cortes de caja van debajo de no dejar huecos. Martes, viernes, sábado y domingo van mínimo 2 en T2 sí o sí dentro de lo que permitan restricciones y permisos; si ni así se puede, la propuesta avisa sin violarlas.
- **Reglas para todos:** nadie encadena turnos sin descansar —T3 un día y T1 al siguiente es imposible (16 h seguidas), T3 y luego T2 sí se puede, pero T3, T2 y T1 en días seguidos no, porque solo quedan 8 h de descanso entre cada uno; con horario libre cuenta igual por sus horas reales de entrada y salida, también cruzando el borde de la semana: el generador y la captura cargan los turnos guardados del sábado y domingo anteriores (y lunes/martes siguientes), así que si alguien está en T3 el domingo anterior no le toca T1 el lunes, y T3 domingo → T2 lunes → T1 martes tampoco; si la semana anterior no tiene horario guardado, no se inventa ninguno—. Nadie sale de turno entre 23:01 y 5:59 por el transporte; salir 22:00 (T2), 23:00 o 6:00 (T3) sí vale, y las entradas no se restringen por esto. Aplica en propuestas, captura manual, pincel, horario libre, copiar fila/día, copiar semana anterior, aplicar propuesta y deshacer: el turno que viola no se guarda y se avisa el motivo; si una propuesta no puede cumplir cobertura sin violarlas, reporta el faltante.
- **Corte de cajas:** a las 6:20, 14:20 y 22:20 debe haber al menos 2 personas en turno, para que quien hace el corte no se quede solo con la gente en lo que cierra y abre. Quien sale a la hora del cambio cuenta como presente en el corte, porque en la práctica se queda en lo que cierra y abre: salir 6:00 cuenta para el 6:20, salir 14:00 para el 14:20 y salir 22:00 para el 22:20, sin poner salidas 22:30 en el horario. El T3 que entra un día y sale al siguiente a las 7:00 u 8:00 cubre el corte de las 6:20 junto con el T1 de las 6:00, pero si el T1 se mueve a las 7:00 queda una sola persona y avisa. Las propuestas muestran chip «Cortes: n/21» y la vista por día el conteo «Cortes: 6:20 n/2 · 14:20 n/2 · 22:20 n/2», sin repetir cada corte en texto. Los avisos van cortos y agrupados, una línea por tema: lo que ya dice un chip (cortes, 12–20, horas, huecos) no se repite en párrafo.
- **Reglas fijas** (en Horario, se guardan por tienda): persona fija de noche —Erika por defecto—, entrada 22:00, salida 7:00 u 8:00, dos descansos por semana, quiénes cubren sus descansos (Julieta, Sandra, Rebeca) y quiénes cubren solo el sábado (José y Carlos, si su restricción lo permite). Si un nombre no existe en el equipo, la propuesta lo avisa sin inventar personas.
- **Empleado:** ve su horario publicado como siempre y con **Ver horario completo** ve, solo lectura, el mapa publicado de todo el equipo en colores por persona con DESCANSO negro y nombre fijo al deslizar en el teléfono; pide días libres/vacaciones y ve quién más ya pidió esas fechas.
- **Parciales → Restricciones:** ellos mismos marcan por día qué turnos pueden laborar (Ninguno/Todos/T1/T2/T3) y si tienen restricción por hora (todo el día, solo esos turnos o solo ciertas horas desde–hasta), y eligen desde qué fecha entran en vigor; antes de esa fecha no aplican y desde ahí aplican hasta que el parcial las quite con «Quitar mis restricciones». Las casillas Ninguno/Todos son excluyentes con T1/T2/T3 y el servidor normaliza lo guardado, así que marcar T1/T2 nunca queda anulado por un «Todos» anterior. En el generador a gerencia solo le salen opciones dentro de esa restricción vigente y el servidor rechaza lo que quede fuera en captura manual, pincel, horario libre, copiar fila/día, copiar la semana anterior, aplicar una propuesta y deshacer; si la cobertura no se puede cumplir sin violar una restricción, la propuesta reporta el faltante. Si un parcial no las registra, se marca «sin registrar».

- **Fuera de la operación:** las cuentas de gerencia no cuentan en el horario —ni propuestas, mapa, horario por día, cobertura, cortes, 12–20, horas 46/24, plantilla, imagen, copiar texto, metas de parciales ni conciliación como empleado— en ninguna tienda; la gerente sigue administrando todo y en Caja elige encargado y aprueba abonos. Si ya tenía turnos guardados se ignoran en los conteos y el servidor rechaza asignarle turno. Rosalba tampoco cuenta en nada —propuestas, mapa, horario por día, totales 46/24, cobertura, plantilla autorizada, imagen, dashboard ni peticiones— como si no existiera, aunque tenga cuenta y aunque las reglas fijas la mencionen. Su cuenta y sus datos no se borran; en Equipo su ficha dice «Fuera de la operación» y con «Meter a la operación» vuelve a contar si algún día hace falta (y «Sacar de la operación» hace lo mismo con cualquier otra cuenta).

- **Caja / desviaciones:** misma sesión y cuentas de horarios, sin login aparte. En **Caja** cada quien registra lo suyo —faltante o sobrante con No. Zeta, cantidad que se deja en faltante o extra que deja en sobrante a otro compañero o a sí mismo, y abonos— y ve su deuda activa, faltantes, sobrantes, abonos e incidencias de ±$19 del mes. El formulario de cada fecha solo lista a quienes están en turno ese día según el horario publicado (incluye el T3 de la noche anterior que sale esa mañana; Rosalba y gerencia no cuentan). La gerente elige en su usuario al encargado de conciliación de cada mes; solo ese encargado, y solo en su mes, puede registrar desviaciones a compañeros en turno y ver la conciliación completa. Fuera de su mes vuelve a solo lo suyo. La gerente ve y edita todo, cambia el encargado y aprueba o rechaza abonos; los abonos que registra un empleado quedan pendientes hasta que gerencia los aprueba. Todo se guarda en Mongo en las colecciones `desviaciones` y `conciliaciones` de la misma base.

## Modo Dev

Una cuenta de empleado puede llevar marca `dev` sin dejar de contar como empleado en el horario. Se activa una sola vez desde **Inicio → Dev** (o **Más → Dev**) con el `SETUP_CODE`; también la puede dar o quitar gerencia o una cuenta Dev desde **Equipo**. Nadie se la puede poner sin el código o sin que gerencia/Dev se la dé.

Con la marca aparece el interruptor **Empleado / Dev** arriba. En **Empleado** la cuenta ve y hace solo lo de empleado. En **Dev** tiene controles separados con permisos de gerencia o más: panel **Dev** con todas las tiendas, entrar a otra tienda sin mezclar datos, activar/desactivar Caja por tienda, y en la tienda activa cuentas, horarios, peticiones, fechas, encargado de conciliación y desviaciones. El servidor valida marca y modo en cada endpoint; pedir modo Dev sin marca no da ningún permiso.
