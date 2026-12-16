# Publicar en internet

Para que cada empresa entre desde su computadora o celular. Hace falta un servicio que ejecute el `Dockerfile`, dé HTTPS y tenga **disco persistente**: sin disco, los datos se pierden en cada actualización. Tiene que correr **una sola copia** del sistema.

## Pasos (ejemplo con Railway)

1. Crear la cuenta en railway.com y conectar el repositorio privado `sistema-ganadero`.
2. Agregar al servicio un volumen montado en `/datos`.
3. Generar el dominio público del servicio.
4. Cargar estas variables:

| Variable | Valor |
|---|---|
| `DOMINIO` | El dominio generado, sin `https://` ni barra final |
| `CODIGO_ALTA` | Un código secreto de 12 caracteres o más. Se pide para crear una empresa |
| `CARPETA_DATOS` | `/datos` |

5. Como control de estado, usar la dirección `/salud`.

El puerto lo define la plataforma con `PORT`. Si falta el código o la carpeta, el sistema no arranca y lo explica en el registro.

## Para tener en cuenta

- **Respaldo:** el respaldo automático en GitHub funciona solo en la versión local. En internet hay que activar las copias del disco en la plataforma, o agregar otro respaldo, antes de cargar datos reales. Las copias diarias internas están en el mismo disco.
- **Pasar los datos locales:** copiar el contenido de `datos` al volumen `/datos`, con el sistema detenido. Después, dejar de usar la versión local: no se sincronizan.
- **Olvido de contraseña:** en la consola del servicio, `node clave.js`.
- **Señal:** hace falta conexión para usarlo.
- Las sesiones duran 12 horas y se cierran al actualizar el sistema.
