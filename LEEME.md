# Sistema ganadero

Registro del rodeo por número de caravana: cuántos animales hay, dónde están y la ficha de cada uno.

## Usarlo

1. Doble clic en `Iniciar.cmd`. Se abre el navegador en http://localhost:4780.
2. Dejá abierta la ventana negra mientras lo uses. Para cerrar el sistema, cerrala.

Necesita [Node.js](https://nodejs.org) 24.2 o más nuevo. No necesita internet.

## Sin señal

- **Preparar cada dispositivo:** abrilo una vez con señal, entrá con la empresa y esperá unos segundos. Desde ahí se abre y se usa sin señal.
- **En el celular, instalalo.** Queda con su ícono y se abre a pantalla completa. No hace falta APK ni tienda.
  - **Android:** abrí la página en Chrome y tocá **Instalar** en el cartel de abajo.
  - **iPhone o iPad:** abrila en Safari, tocá **Compartir** y **Agregar a inicio**. Después abrí Rodeo desde el ícono y entrá ahí una vez, con señal: no comparte los datos con Safari. Si no se instala, Safari puede borrar los datos después de unos días sin usarlo.
- **Qué funciona:** buscar, cargar, editar, mover, pesar, tacto, sanidad, bajas, campos y la calculadora, con las mismas reglas de siempre. Para entrar, crear empresas y bajar el Excel hace falta señal.
- **Subida:** lo cargado queda en el dispositivo y se sube solo cuando vuelve la señal. Una franja amarilla muestra cuántas cargas faltan.
  - **Android y computadora (Chrome o Edge):** se sube aunque hayas cerrado Rodeo. Si el teléfono ahorra batería, puede tardar unos minutos.
  - **iPhone:** con Rodeo cerrado no se puede (Apple no lo permite). Se sube al volver a abrirlo con señal.
- **Si dos dispositivos cambian lo mismo:** al editar un animal se mandan solo los datos modificados. Si los dos cambiaron el mismo dato, queda el último que sube.
- **Si una carga ya no corresponde** (por ejemplo, otro vendió ese animal), queda en "Cargas por subir" con el motivo, para reintentar o descartar. Las demás suben igual.
- Cada carga conserva el día en que se hizo, según el reloj del dispositivo.
- **Cuidado:** hasta que suban, las cargas están solo en ese dispositivo. No borres los datos del navegador.
- Los datos de la empresa quedan guardados en el dispositivo, así que usá bloqueo de pantalla. "Salir" los borra, y no deja salir si falta subir algo.

## Cámara, audios y ayuda

- **Cámara:** el botón al lado de "Caravana" lee el número con la cámara. Muestra lo que leyó y pregunta si está bien antes de usarlo. La foto no se guarda.
- **Cargar hablando:** se graba, Rodeo escribe lo que entendió y arma la carga para revisar. Al guardar pregunta una vez más, con la caravana en grande. Con ruido o viento puede entender mal un número: mirá siempre la caravana.
- Las dos funcionan sin señal y nada sale del dispositivo. Antes hay que bajarlas una vez, desde "Ayuda": 28 MB la cámara y 46 MB la voz.
- Los audios sin guardar quedan solo en ese dispositivo, separados por empresa.
- **Ayuda:** un recorrido corto por la página que marca los botones reales. Sale la primera vez en cada dispositivo y perfil, y se repite desde "Ayuda".
- **Borrar:** antes de borrar se muestra qué se pierde. Si el animal se vendió o murió, va como baja, no como borrado.

Los componentes de terceros y sus licencias están en `public/ia/LICENCIAS.txt`.

## Empresas

- La primera vez, creá la cuenta con el nombre de la empresa y una contraseña. Para sumar otra: "Salir" y después "Crear cuenta para otra empresa".
- Cada empresa tiene su propio archivo de datos y ve solamente sus animales. Los tipos, colores y razas son iguales para todas.
- Cada empresa administra sus campos y potreros en "Campos". La primera que se crea ya trae Montes, Duraznito y Santa Lucía; las demás empiezan sin campos. Un potrero con animales no se puede quitar.
- Para que entren desde otras computadoras o celulares hay que publicarlo, por ejemplo en Vercel: ver `PUBLICAR.md`.
- Al cerrar el sistema hay que volver a entrar.
- ¿Olvidaste la contraseña? Doble clic en `Cambiar clave.cmd`.
- La contraseña protege la pantalla, no los archivos: quien use esta computadora puede abrir la carpeta `datos` o cambiar una contraseña.

## Usuarios

- **Administrador**: solo quien tiene el código maestro (`CODIGO_ALTA`, en Vercel). En "Administrar clientes" crea códigos de alta, suspende cuentas, da contraseñas nuevas y, con "Entrar", abre el campo de cualquier cliente con todo el acceso (arriba dice "Admin").
- Al entrar a una empresa, con su contraseña, se elige el perfil:
  - **General**: todo el campo.
  - **Simplificado**: pone su nombre, sin contraseña propia. Ve una versión corta: buscar animales, cargar, pesar, tacto, sanidad y problemas. No puede cambiar ni borrar nada, ni ver el stock, las bajas, los campos, los costos ni el historial; el sistema lo controla en cada pedido, también en lo cargado sin señal.
- Cada dispositivo recuerda el último perfil y nombre con que se entró.

## Historial

- Cada cambio queda anotado con quién lo hizo (General, Administrador o el nombre de quien entró con el perfil simplificado), qué hizo, sobre qué animales, qué día y a qué hora. Lo cargado sin señal figura con la hora en que se cargó, aunque se suba después.
- Se ve con el perfil general en "Historial", con filtros por persona y por día, y en la ficha de cada animal. Se guarda en GitHub con el resto de los datos (`registro.md`).

## Reproducción, recría y engorde

- El inicio muestra los tres sistemas. Es el mismo animal que los recorre: al pasarlo conserva su ficha, sus padres y sus pesajes, y en "Recorrido" queda la fecha de cada pase.
- **Pasar varios:** en la lista de un sistema, marcá los animales y elegí el destino. Si hay terneros, puede cambiar el tipo solo: machos a Novillito, hembras a Vaquillona. Para un macho que va a ser toro, destildalo.
- **Mover varios:** marcá los animales en la lista (el filtro de ubicación y "marcar todos" sirven para un potrero entero) y tocá "Mover de potrero". Si hay madres marcadas, ofrece llevar también a sus terneros al pie.
- **Modificar varios:** con los animales marcados, "Modificar datos" cambia tipo, raza, colores, padre, fechas u origen de todos juntos. Lo que queda vacío no se toca, y si uno no se puede cambiar, no cambia ninguno.
- **Destetar:** si el ternero usa la caravana de su madre, al pasarlo a Recría o Engorde el sistema pide la nueva, desde la ficha o al pasar varios. El vínculo con la madre se conserva y el cambio queda en el historial.
- **Pesar:** en Recría o Engorde, escribí la caravana, Enter, los kilos, Enter. Repetir el pesaje del mismo día lo corrige.
- **Meta:** los kilos para pasar a engorde o para vender. Con la meta y los pesajes, el sistema estima cuándo llega cada animal.
- La ganancia diaria sale de los dos últimos pesajes. Con uno solo, se usa el peso al nacer si está cargado. Es una estimación: supone que sigue ganando al mismo ritmo.

## Estado reproductivo

- **No se carga: se calcula** con lo último registrado. Vientres: Sin datos, Servida, Preñada, Vacía o Parida. Toros: Sin revisar, Apto o No apto.
- **Servicio:** en Reproducción, marcá los vientres y tocá "Registrar servicio". Las preñadas se saltean y se avisa.
- **Tacto:** botón Tacto. Caravana, Enter, meses de preñez (0 si está vacía), Enter. Sin meses, Enter la guarda como preñada.
- **Parto y pérdida de preñez:** desde la ficha. Una vaquillona puede tener cría y sigue como vaquillona hasta que se le cambie el tipo a mano. Con el parto aparece "Cargar la cría", con madre, padre y fecha ya puestos.
- Un ternero cargado con madre y fecha de nacimiento ya cuenta como parto, y el problema "Pérdida de preñez" como pérdida.
- **Parto probable:** 283 días desde la inseminación, o según los meses del tacto. Con toro a campo dice "Desde", porque se cuenta desde que entró el toro. Es una estimación.
- "Con cría al pie" dura hasta que el ternero pasa a Recría.

## Sanidad

- Vacuna, antiparasitario, baño o pour-on, con producto, dosis, fecha y próxima fecha.
- **Varios animales:** marcalos en cualquier lista y tocá "Registrar sanidad". **Uno solo:** desde su ficha.
- Con próxima fecha, el inicio avisa 30 días antes en "Sanidad por hacer". "Ver animales" muestra a cuáles les toca.
- El aviso se va al registrar la aplicación siguiente. Cada vacuna se sigue por separado; un antiparasitario, baño o pour-on reemplaza al anterior aunque cambie el producto.
- El Excel trae la hoja Sanidad con todo lo aplicado a los animales en stock.

## Calculadora de engorde

- En Engorde, botón "Calcular costos". Cargá animales, peso de compra y peso de venta: el resto ya viene completo y se puede cambiar.
- Sigue las fórmulas de la planilla Engorde_Simulador. Es una estimación: no incluye impuestos ni intereses.
- Lo que cambies queda guardado para tu empresa. Borrá el dato o tocá "Volver a" para usar otra vez el de referencia.
- El flete se cuenta una sola vez. Si pagás el de compra y el de venta, poné 2 en "Viajes a pagar".
- **Lista de precios:** muestra cada precio con su fuente y su fecha, y aparte los datos que no tienen fuente pública.
- **Actualización:** todos los días a partir de las 8, con el sistema abierto o con la tarea programada "Actualizar precios del engorde" de la app Claude. A mano: `node actualizar-precios.js`. Si una falla o publica un valor imposible, sigue con el último precio, avisa en la lista y reintenta a las tres horas.
- El flete (AATHA) lo busca la tarea programada, porque no tiene una página fija. El balanceado no se actualiza solo.

## Descargar el stock

En Stock, "Descargar stock completo" baja un Excel con tres hojas: el resumen por campo, potrero, color, raza y problemas, la lista de animales y las bajas. Incluye siempre todo el rodeo, aunque haya filtros puestos. Para un PDF con los filtros aplicados, usá "Imprimir" y elegí "Guardar como PDF".

## Cargar los animales

Conviene cargar primero las vacas y después los terneros, así se pueden vincular con la madre.

## Tus datos

- Las cuentas están en `datos/cuentas.db` y los animales de cada empresa en `datos/empresas/<número>/ganado.db`. Para llevar el sistema a otra computadora, copiá la carpeta completa con el sistema cerrado.
- Cada día de uso se guarda una copia en la carpeta `respaldos` de cada empresa (quedan las últimas 30). Están en la misma computadora.
- Para volver a una copia: cerrá el sistema y reemplazá el `ganado.db` de esa empresa por el respaldo, con ese mismo nombre.

## Datos en GitHub

- El código está en `sistema-ganadero` y los datos en otro repositorio, **privado**: [sistema-ganadero-datos](https://github.com/brunocavallieri4-hash/sistema-ganadero-datos). Ahí hay una carpeta por empresa, con un resumen y un archivo `.md` por tipo de dato.
- Con el sistema abierto, cada 5 minutos se sube lo que cambió, y también al iniciarlo. Al pie de la pantalla figura el último respaldo, o un aviso en rojo si falló.
- Si el repositorio de datos pasa a ser público, el sistema deja de subir y avisa.
- En la versión de esta computadora, los `.md` son una copia para leer y para recuperar. La página de internet los usa como base de datos: ahí no hay que editarlos a mano.
- Cuando la página toma los datos, esta computadora deja de subirlos y lo avisa al pie.
- **Recuperar todo:** descargar ese repositorio y ejecutar `node restaurar.js carpeta-descargada`. Pide una contraseña nueva por empresa y deja todo en una carpeta aparte.
- Si no hay internet, el sistema local funciona igual y la copia se sube cuando vuelve la conexión.

## Reglas

- El número y el color de la caravana, juntos, no se pueden repetir, tampoco con animales dados de baja. Se ignoran espacios y mayúsculas; los ceros adelante cuentan (`012` y `12` son distintas).
- Un ternero necesita sexo. La madre es opcional, pero tiene que estar cargada como vaca o vaquillona. También se puede cargar la madre de vaquillonas y novillitos.
- Al cambiar el tipo de un ternero, se conserva el vínculo con la madre.
- Un animal puede tener varios problemas a la vez, cada uno con su fecha. Los resueltos quedan en la historia.
- "Vaquillona para el año siguiente" se elige a mano.
- Al mover un animal se guarda solo la ubicación nueva, no el recorrido.
- Cada caravana tiene un color, además del número. El número se puede repetir si el color es distinto. Al buscar un número repetido se muestran todos para elegir.
- "Detalles" es un texto libre de hasta 1000 letras para cada animal. Se ve en la ficha y sale en el Excel.
- En "Tratamiento especial" se puede escribir el detalle.
- Al ternero, la vaquillona y el novillito se les pueden cargar el padre (un Toro ya cargado), la fecha de nacimiento y los kilos al nacer. Es todo opcional y se conserva cuando crece.
- "Dar de baja" pide el motivo: muerte o venta. En una venta, los kilos son obligatorios. El animal sale del stock y su ficha queda en "Bajas", desde donde se puede volver al stock.
- "Se cargó por error" borra la ficha sin dejar registro.

## Cambiar opciones

Los tipos, colores, colores de caravana, razas y problemas están al principio de `datos.js`. Se pueden agregar opciones; no quites ni renombres una que ya esté en uso. Después, reiniciá el sistema.

## Pruebas

`npm test`. No hace falta instalar nada.
