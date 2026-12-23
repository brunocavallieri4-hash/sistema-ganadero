# Publicar en internet

Para que cada empresa entre desde su computadora o celular. Hay dos caminos: Vercel, o un servicio con disco propio.

# En Vercel

Vercel no conserva los archivos que escribe el programa. Por eso los datos se guardan en el repositorio privado [sistema-ganadero-datos](https://github.com/brunocavallieri4-hash/sistema-ganadero-datos), en archivos `.md`. No hace falta ninguna otra base de datos.

**Costo:** el plan gratis de Vercel (Hobby) es solo para uso personal o no comercial. Para el trabajo de una empresa corresponde el plan Pro, que es pago.

## Pasos

1. En vercel.com, entrar con la cuenta de GitHub. **Add New → Project** y elegir el repositorio `sistema-ganadero`. No cambiar ninguna opción de armado.
2. Crear el permiso para guardar los datos. En GitHub: **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
   - **Expiration:** sin vencimiento, o una fecha que vayas a recordar. Si vence, la página deja de funcionar hasta cargar uno nuevo.
   - **Repository access:** **Only select repositories**, y marcar solo `sistema-ganadero-datos`.
   - **Permissions → Repository permissions → Contents:** **Read and write**.
3. En Vercel, en **Environment Variables**, cargar estas tres para Production:

| Variable | Valor |
|---|---|
| `GITHUB_DATOS_TOKEN` | El permiso del paso 2 |
| `CODIGO_ALTA` | Tu código maestro, de 12 caracteres o más. Sirve para crear tu empresa y para generar los códigos de tus clientes. No se comparte |
| `CRON_SECRET` | Otro texto secreto, de 16 letras y números o más. Protege la tarea diaria y las sesiones |

4. Publicar: **Deployments**, en la última, **Redeploy**.
5. Entrar por la dirección que termina en `.vercel.app` y crear tu empresa con el código maestro.

El sistema atiende en `rodeoagro.com.ar` y en la dirección vieja de Vercel (lista `PROPIOS` de `api/index.js`); las de prueba que arma Vercel se rechazan a propósito. Para sumar otro dominio: agregarlo en Vercel y en esa lista, o en la variable `DOMINIO` (sin `https://`), y volver a publicar.

## Pasar los datos de una computadora

La versión de la computadora ya sube sus datos a ese mismo repositorio. Para seguir desde la página, crear la cuenta **con el mismo nombre de empresa** y el código maestro: toma los datos que ya están. La contraseña es nueva.

Desde ese momento hay que usar solo la página. La versión de la computadora avisa y deja de subir.

## Sumar un cliente

1. En la pantalla de ingreso, tocar **Administrar clientes** (o abrir la dirección terminada en `/#/clientes`) y poner el código maestro.
2. Escribir el nombre del cliente y tocar **Generar código**.
3. Tocar **Copiar mensaje para enviar** y mandárselo. El enlace abre el alta con el código ya puesto; el cliente elige el nombre de su empresa y su contraseña.

Cada código sirve una sola vez y vence a los 7 días. Se muestra solo al generarlo: si se pierde, se anula y se genera otro. La lista muestra cuáles se usaron y qué empresa crearon. Para generar códigos, primero tiene que estar la empresa propia en la página.

**Suspender un cliente:** en la misma pantalla, en **Empresas**, tocar **Suspender**. Se cierran sus sesiones y no puede volver a entrar hasta tocar **Reactivar**. Sus datos no se borran. Un dispositivo que esté sin señal puede seguir usando su copia hasta volver a conectarse; lo que cargue espera ahí y se sube si se reactiva la cuenta.

Anular un código no borra una empresa ya creada. Si alguien conoce el código maestro, cambiar `CODIGO_ALTA` en Vercel y volver a publicar: las empresas siguen igual.

## Para tener en cuenta

- **Límites de GitHub:** cada guardado tarda entre uno y dos segundos, y GitHub admite unos 80 por minuto y 500 por hora, sumando todas las empresas. Lo que pase de ahí queda en el dispositivo y se sube después. Alcanza para pocas empresas; con muchos clientes cargando a la vez va a hacer falta una base de datos.
- **Historia:** cada guardado queda en la historia del repositorio. Sirve de copia de seguridad, pero también conserva lo que después se borra.
- **Privacidad:** el repositorio tiene los datos de todas las empresas y sus contraseñas cifradas. No compartirlo ni hacerlo público. Si pasa a ser público, la página deja de funcionar.
- **Copia afuera:** descargar ese repositorio. Para reconstruir todo en una computadora, `node restaurar.js carpeta-descargada`.
- **Precios:** se actualizan a partir de las 8, con un segundo intento a partir de las 14. En el plan gratis pueden salir hasta una hora después. Si una fuente rechaza a los servidores de Vercel, queda el último precio y se avisa en la lista.
- **Flete:** no se actualiza solo en la página. Se carga con `node administrar-nube.js flete`, o cada empresa pone el suyo en la calculadora.
- **Olvido de contraseña:** en la pantalla **Clientes**, botón **Contraseña nueva**. Cierra las sesiones abiertas de esa empresa.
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

# App de Android (APK)

La app abre la página a pantalla completa, con su ícono, usando Chrome del celular. Funciona sin señal igual que la página y toma sola los cambios del sistema: solo hace falta un APK nuevo para cambiar el nombre, el ícono o la dirección.

- **Requisitos del celular:** Android 7 o más nuevo, con Chrome.
- **Instalar:** pasar el archivo `Rodeo.apk` al celular, abrirlo y permitir la instalación de esa fuente cuando lo pida.
- **Vínculo:** `public/.well-known/assetlinks.json` le dice a Chrome que la app es de esta página. Si falta o cambia la llave, la app muestra una barra con la dirección arriba.
- **Llave de firma:** está solo en la computadora donde se armó, fuera de este repositorio. Sin ella no se puede actualizar la app instalada: hay que desinstalarla, y eso borra lo que no se subió. Guardar una copia afuera.
- **Versión nueva:** en la carpeta del armador, `node armar.mjs 2` (un número mayor cada vez).
- **Con dominio propio:** hay que armar un APK nuevo con esa dirección y publicar el mismo `assetlinks.json` en el dominio.
- **iPhone:** no hay APK. Se instala desde Safari con "Agregar a inicio".
