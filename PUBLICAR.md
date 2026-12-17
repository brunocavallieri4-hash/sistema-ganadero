# Publicar en internet

Para que cada empresa entre desde su computadora o celular. Hay dos caminos: Vercel, o un servicio con disco propio.

# En Vercel

Vercel no conserva los archivos que escribe el programa. Por eso los datos van a una base Postgres (Neon), que se agrega desde el mismo panel. La versión de esta computadora sigue igual y no usa esa base.

**Costo:** el plan gratis de Vercel (Hobby) es solo para uso personal o no comercial. Para el trabajo de una empresa corresponde el plan Pro, que es pago. Neon tiene un plan gratis aparte, con límites.

## Pasos

1. En vercel.com, entrar con la cuenta de GitHub. **Add New → Project** y elegir el repositorio `sistema-ganadero`. No cambiar ninguna opción de armado.
2. En **Environment Variables**, cargar estas dos antes de publicar:

| Variable | Valor |
|---|---|
| `CODIGO_ALTA` | Tu código maestro, de 12 caracteres o más. Sirve para crear tu empresa y para generar los códigos de tus clientes. No se comparte |
| `CRON_SECRET` | Otro texto secreto, de 16 letras y números o más. Protege la tarea diaria |

3. Tocar **Deploy**. Todavía va a decir que falta `DATABASE_URL`: es lo esperado.
4. En el proyecto, **Storage → Create Database → Neon**. Elegir la región **São Paulo** y conectarla al proyecto. Eso carga `DATABASE_URL` sola.
5. En **Deployments**, en la última, **Redeploy**.
6. Entrar por la dirección que termina en `.vercel.app`.

Con un dominio propio, agregar también la variable `DOMINIO` (sin `https://`) y volver a publicar. El sistema atiende en una sola dirección; las de prueba que arma Vercel se rechazan a propósito.

## Guardar los datos en el repositorio privado

Una vez por día, la versión publicada copia los datos en `.md` a `sistema-ganadero-datos`. Necesita un permiso que crea el dueño de la cuenta:

1. En GitHub: **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. En **Repository access**, elegir **Only select repositories** y marcar solo `sistema-ganadero-datos`.
3. En **Permissions → Repository permissions**, poner **Contents** en **Read and write**.
4. Cargarlo en Vercel como `GITHUB_DATOS_TOKEN` y volver a publicar. Al vencer, hay que renovarlo.

## Pasar los datos de esta computadora

**Antes de crear ninguna empresa en la dirección nueva**, porque nunca se pisan datos que ya estén en la nube:

1. Cerrar el sistema.
2. En la carpeta del sistema, crear un archivo `.env.local` con una línea: `DATABASE_URL=` seguida de la dirección que muestra Neon. Es secreta: no se sube a GitHub y no hay que compartirla.
3. Ejecutar `npm install` (una sola vez) y después `node administrar-nube.js subir`.

Desde ese momento hay que usar solo la dirección de internet: las dos versiones no se sincronizan. Los precios de la calculadora no se pasan; se consultan de nuevo en la primera tarea diaria.

## Sumar un cliente

1. En la pantalla de ingreso, tocar **Administrar clientes** (o abrir la dirección terminada en `/#/clientes`) y poner el código maestro.
2. Escribir el nombre del cliente y tocar **Generar código**.
3. Tocar **Copiar mensaje para enviar** y mandárselo. El enlace abre el alta con el código ya puesto; el cliente elige el nombre de su empresa y su contraseña.

Cada código sirve una sola vez y vence a los 7 días. Se muestra solo al generarlo: si se pierde, se anula y se genera otro. La lista muestra cuáles se usaron y qué empresa crearon. Para generar códigos, primero tiene que estar la empresa propia en la página.

**Suspender un cliente:** en la misma pantalla, en **Empresas**, tocar **Suspender**. Se cierran sus sesiones y no puede volver a entrar hasta tocar **Reactivar**. Sus datos no se borran. Un dispositivo que esté sin señal puede seguir usando su copia hasta volver a conectarse; lo que cargue espera ahí y se sube si se reactiva la cuenta.

Anular un código no borra una empresa ya creada. Si alguien conoce el código maestro, cambiar `CODIGO_ALTA` en Vercel y volver a publicar: las empresas siguen igual.

## Para tener en cuenta

- **Copias:** todos los días se guarda una copia de cada empresa (quedan 30), en la misma base. Para tener una afuera: `node administrar-nube.js bajar`. La copia en `.md` del repositorio de datos también queda afuera.
- **Precios:** se actualizan a partir de las 8, con un segundo intento a partir de las 14. En el plan gratis pueden salir hasta una hora después. Si una fuente rechaza a los servidores de Vercel, queda el último precio y se avisa en la lista.
- **Flete:** no se actualiza solo en la nube. Se carga con `node administrar-nube.js flete`.
- **Olvido de contraseña:** `node administrar-nube.js clave`. Cierra las sesiones abiertas de esa empresa.
- **Actualizaciones:** cada cambio del sistema que llega a GitHub se publica solo.
- **Señal:** funciona sin conexión después de abrirlo una vez en cada dispositivo. Ver "Sin señal" en `LEEME.md`. La sesión dura 30 días.

# En un servicio con disco propio

Hace falta uno que ejecute el `Dockerfile`, dé HTTPS y tenga **disco persistente**: sin disco, los datos se pierden en cada actualización. Tiene que correr **una sola copia** del sistema.

## Pasos (ejemplo con Railway)

1. Crear la cuenta en railway.com y conectar el repositorio privado `sistema-ganadero`.
2. Agregar al servicio un volumen montado en `/datos`.
3. Generar el dominio público del servicio.
4. Cargar estas variables:

| Variable | Valor |
|---|---|
| `DOMINIO` | El dominio generado, sin `https://` ni barra final |
| `CODIGO_ALTA` | Tu código maestro, de 12 caracteres o más. Sirve para crear tu empresa y para generar los códigos de tus clientes. No se comparte |
| `CARPETA_DATOS` | `/datos` |

5. Como control de estado, usar la dirección `/salud`.

El puerto lo define la plataforma con `PORT`. Si falta el código o la carpeta, el sistema no arranca y lo explica en el registro.

## Para tener en cuenta

- **Respaldo:** el respaldo automático en GitHub funciona solo en la versión local. En internet hay que activar las copias del disco en la plataforma, o agregar otro respaldo, antes de cargar datos reales. Las copias diarias internas están en el mismo disco.
- **Pasar los datos locales:** copiar el contenido de `datos` al volumen `/datos`, con el sistema detenido. Después, dejar de usar la versión local: no se sincronizan.
- **Olvido de contraseña:** en la consola del servicio, `node clave.js`.
- **Señal:** funciona sin conexión después de abrirlo una vez. Ver "Sin señal" en `LEEME.md`.
- Las sesiones duran 12 horas y se cierran al actualizar el sistema.
