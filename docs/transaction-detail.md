# Ficha completa de movimientos — ZA-88

Cada fila o tarjeta de Movimientos abre una ficha mediante toque, clic, Enter o Espacio. El botón cubre la tarjeta y tiene el nombre accesible «Ver detalle del movimiento N». La ficha consulta `GET /api/transactions/:id?userId=...` al abrir; no reutiliza el desglose abreviado del listado como si fuera completo. No hay precarga por tarjeta ni descarga de todo el historial.

## Lectura y significado financiero

El resumen Marea utiliza el protagonista cobalto y los neutros compartidos, incluido el oscuro carbón. El resto se organiza en secciones y filas con divisores, sin envolver cada dato en una tarjeta. Descripción, cuentas, instituciones y sobres se leen completos; se conservan saltos de línea y se parten referencias sin espacios.

Se muestran identificador, tipo, fecha contable, fecha de registro disponible, descripción y todas las líneas. La API incluye sobres inactivos y enlaces históricos sin resolver; no hereda el filtro de sobres activos del listado. Los nombres son los actuales del catálogo, no una reconstrucción de sus nombres históricos. El importe y el signo vienen del registro y no se normalizan según el tipo al leer.

La fecha contable no se convierte desde UTC. El timestamp SQLite de registro se interpreta como UTC y se presenta en `America/Costa_Rica` mediante el helper existente. Su ausencia se indica como «No disponible»; no se inventa a partir de la fecha del movimiento.

Una transferencia presenta salidas y entradas por separado, además de sus líneas ordenadas; no se calcula un gasto neto cero ni se escoge la línea mayor como importe de todo el traslado. Los totales se agrupan por moneda con `sumMoney`, sin tasas ni conversión. Si falta la moneda o el total no puede representarse con seguridad, se invita a consultar cada línea. Un importe sin moneda conserva su cifra con «Moneda no disponible»; no se supone CRC. Las líneas repetidas conservan identidad por ID. Los datos faltantes y los registros sin líneas no se convierten en ceros ficticios.

## Accesibilidad y conservación del historial

El diálogo tiene título y descripción accesibles. El foco inicial va al título; Radix mantiene el foco dentro y Escape cierra. La X y «Volver al historial» ofrecen cierre explícito. Al cerrar se devuelve el foco al botón de la tarjeta con `preventScroll`.

Abrir, reintentar o cerrar no altera filtros, página, tamaño de página, lista ni su posición; tampoco solicita un refresco del historial. El diálogo tiene desplazamiento propio y pie de cierre accesible. Mantiene las áreas de interacción del sistema y admite texto al 200 % sin desbordamiento horizontal. La posición de lectura interna comienza de nuevo al abrir otra ficha.

## Carga, errores y correcciones

Cada apertura realiza una petición de solo lectura y `no-store`. Cerrar cancela la petición; se ignoran resultados de instancias desmontadas. Hay timeout de 15 segundos, carga visible y reintento explícito, sin bucles. 403 y 404 se explican sin ofrecer acciones de corrección ni repetir automáticamente la petición. Los errores de conexión/servidor o una respuesta incoherente permiten volver a cargar.

Zod verifica ID/usuario de la solicitud, IDs de línea únicos e importes numéricos finitos. Una respuesta incompleta o de otro movimiento se trata como error; no aparece una ficha parcial presentada como éxito. No se muestran mensajes internos del servidor. React presenta descripciones y nombres como texto, sin HTML.

### Correcciones auditadas (ZA-168)

Desde Movimientos, la ficha ofrece «Correcciones» cuando la API habilita el flujo para el propietario. Las consultas desde Proyectos y las vistas previas de contrapartes son de solo lectura. El parámetro `userId` no autentica. El acceso a los recibos y a la corrección requiere una clave personal independiente del diagnóstico. La Web solo la acepta en un contexto seguro del navegador (localhost o HTTPS), la mantiene en memoria mientras el diálogo está abierto y la envía en Authorization. No usar una URL HTTP de la LAN para introducir claves.

1. Abrir la ficha y consultar el historial con la clave. Si existe un recibo previo, expandir «Historial» para consultar actor, fecha, motivo y cambio por línea.
2. Revisar descripción e importe positivo sin signo (punto decimal). Escribir un motivo y elegir «Revisar impacto». El servidor determina el signo, los dos extremos de un traslado y los bloqueos por vínculos o conciliaciones.
3. Verificar el antes, después y diferencia de cada sobre. «Volver» permite modificar la propuesta sin escribir. «Confirmar corrección» registra la revisión y actualiza la ficha y el listado.
4. Si se pierde la respuesta, «Reintentar la misma solicitud» conserva el identificador. Tras cerrar o recargar, consultar el historial antes de iniciar otra corrección. Una revisión obsoleta se rechaza.

La prueba de navegador `e2e/transaction-detail.spec.ts` simula pérdida de respuesta tras guardar y comprueba la identidad de ambos envíos, la confirmación y la lectura del recibo. El bloque requiere preparar la API según `docs/deploy-testing.md` de zandaka-api. Mantener deshabilitada la función si la Web instalada solo admite el contrato original.

## Pruebas y entrega

`tests/transaction-detail.test.ts` cubre validación, signos, multiplicidad, suma decimal, monedas separadas y metadatos faltantes. `e2e/transaction-detail.spec.ts` usa datos sintéticos en el servidor local aislado: descripción/nombres largos, dos extremos de transferencia, 360/390/1440 px, ambos temas y texto 100/200 %, axe AA, geometría, teclado, retorno de foco, filtros/página/scroll y errores o respuestas atrasadas. La API verifica con DB sintética que GET no cambia filas, esquema ni valores históricos.

Ejecutar los checks de [staging](staging.md) de ambos repositorios. Las pruebas automáticas no equivalen a una sesión física con lector de pantalla ni a zoom nativo. Evidencia del workspace en `auditoria-uiux-2026-11-04/ZA-88`.

**Despliegue por bloque:** promover una pareja compatible web/API que incluya ZA-88. Con una API anterior, la ficha presenta «no disponible»; el historial sigue funcionando. No hay cambios de esquema, saneamientos ni recálculos. Si el bloque incluye ZA-90, sigue vigente la preparación explícita de `transfer_request`, según la guía de despliegue de la API. Esta implementación no despliega testing ni abre bases del usuario.
