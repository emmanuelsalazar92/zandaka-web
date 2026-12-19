# Reportes Marea — ZA-104

Archivo mensual con versiones históricas, resumen accesible fuera del visor y comparación de dos versiones del mismo mes. La selección no genera, sustituye ni recalcula snapshots. Los totales originales CRC/USD y el consolidado conservan moneda; comparar no suma monedas ni presupone el mismo alcance temporal. Las referencias de reglas CCSS/renta proceden del snapshot, sin resolverlas contra reglas vigentes. Se identifica mes de referencia, versión, captura en Costa Rica, estado e identificador. El mes no acredita cierre contable y no se inventan fechas de corte/cotización ausentes del contrato.

## Compatibilidad de lectura histórica — corrección del 22 de noviembre de 2026

Se diagnosticó en testing un archivo HTTP 200 que la web no podía abrir: algunos snapshots guardados conservan totales/conversiones con más de dos decimales. El mapper aplicaba `assertMoney`, pensado para validar importes nuevos, y rechazaba el archivo completo con un error técnico en inglés. Esa validación de escritura no corresponde a una captura histórica inmutable.

La lectura de lista/detalle ahora admite la escala histórica, manteniendo el número original, sin redondearlo, recalcularlo, sobrescribirlo ni sanear la DB. Continúan las comprobaciones de estructura, finitud, moneda y rango seguro de unidades menores; datos ausentes, inválidos o fuera de rango no se convierten en cero. La presentación usa el formateador de moneda existente. La lectura fallida muestra un mensaje público en español, sin excepciones técnicas. Los movimientos nuevos mantienen su validación estricta: `lib/money.ts` y el backend no cambian.

El fallo de Vercel Analytics es independiente del archivo de reportes. El layout solo monta `<Analytics />` cuando `VERCEL=1`; en Docker/local sin esa variable no solicita `/_vercel/insights/script.js`. No se agrega una ruta ficticia, no se oculta el 404 ni se habilita otro proveedor de telemetría. La ruta Insights requiere la integración de la plataforma, según [configuración de Vercel Analytics](https://vercel.com/docs/analytics/quickstart) y su [variable de entorno de sistema](https://vercel.com/docs/environment-variables/system-environment-variables#vercel). No establecer `VERCEL=1` en Docker para intentar activar esta integración.

Regresión: importes CRC/USD y consolidado con precisión heredada se conservan en memoria; lista y detalle leen la misma captura; se rechazan importes ausentes/ilegibles o inseguros; el navegador abre archivo/HTML/PDF con una fixture histórica fraccional y no solicita Analytics fuera de Vercel. Las pruebas son sintéticas; el diagnóstico real fue únicamente GET, sin guardar importes del usuario en fixtures. Cambio solo web; sin DB, endpoints nuevos, push o deploy por esta corrección.

El historial usa filas abiertas y selección contextual turquesa. El saldo histórico es el protagonista cobalto. El ancho disponible, incluyendo texto ampliado, decide entre lista lateral y selector de versiones. El resumen sigue disponible ante fallo del documento. Perfil y cotizaciones se consultan separadamente del archivo: su fallo deshabilita generación, sin ocultar el historial.

El documento HTML se solicita con cancelación, límite de 15 segundos y validación de HTTP/content-type. Se conserva el doctype y se añade CSP restrictiva dentro del head; iframe con sandbox vacío, sin referer, scripts, formularios ni recursos externos. El HTML sigue escapando datos en la API. Carga y error aparecen como estados explícitos con reintento, apertura independiente y descarga del PDF. El iframe no determina la disponibilidad de las cifras esenciales.

La descarga conserva el endpoint PDF y su disposición attachment. No se modifica el generador, la plantilla Letter, sus márgenes ni el contenido de los snapshots. La corrección de márgenes ZA-110 permanece en la API; esta web no reemplaza esa entrega. La evidencia previa de PDF con ambas monedas, glifo ₡, encabezados y numeración del primer bloque se conserva; ZA-110 comprobó geometría de impresión idéntica. Esta ronda no atribuye una captura oscura a un defecto del servidor ni simula validación de lectores de PDF externos.

Se prepararon dos composiciones carta con exactamente la misma fixture en operaciones/ZA-104: A-marea-letter.html conserva el saldo protagonista; B-editorial-letter.html compara un saldo secundario y mayor énfasis del detalle. Son referencias sintéticas para crítica visual, sin cambiar el diseño aprobado o la plantilla productiva. La elección de Marea de ZA-111 sigue vigente; la crítica del propietario sobre estas variantes no se da por realizada.

Verificación: pruebas sintéticas de versiones, comparación, caída del documento, caída de metadatos, aislamiento de scripts y geometría/axe de los controles y el resumen externo en 390/1440 px, claro/oscuro, texto 100/200 %. El documento con sandbox se excluye de axe porque prohíbe su ejecución; esa exclusión no acredita accesibilidad automática de su contenido. Los endpoints de consulta se interceptan y se prohíben escrituras. Formato, lint, tipos, unitarias y build complementan las pruebas de navegador. Evidencia fuera de repositorios en operaciones/ZA-104.

Cambio solo web, staging, commit local sin push ni deploy. Sin nuevas tablas, migraciones, variables ni contratos de API. Una futura entrega debe incluir los requisitos acumulados del bloque, incluida la API con ZA-110 para sus márgenes. Consultar docs/staging.md y la guía de despliegue de la API; este trabajo no acredita una entrega nueva.

## Selección de documentos — ZA-154

En escritorio y móvil, **Mes del reporte** agrupa los meses disponibles por año, del más reciente al más antiguo. Al abrir el archivo o cambiar de mes se muestra la versión más reciente de ese mes. **Versión a consultar** aparece cuando hay varias. La fecha de captura se muestra en hora de Costa Rica y el visor dispone del ancho antes ocupado por el historial. Los saldos guardados se consultan en **Trazabilidad y notas**.

Actualizar el archivo conserva la selección cuando sigue disponible. Si la versión desaparece, elige la última del mismo mes o la última del archivo y anuncia el cambio. Ante un error de actualización se conserva la selección previa.

La prueba de ZA-154 usa 24 meses sintéticos y cubre orden, teclado, foco, cambios de documento, actualización, error y archivo vacío. Se conservan el contrato de lectura del archivo y los endpoints de vista previa y descarga. Este cambio solo requiere Web.

## Consulta del documento — ZA-155

**Abrir PDF** abre la versión seleccionada en otra pestaña y **Descargar PDF** descarga esa misma versión. Ambos enlaces están junto a los selectores. **Abrir versión HTML** ofrece una alternativa independiente junto a la vista previa. La barra y el principio del documento se ven en el primer pantallazo de escritorio.

La vista previa carga el HTML del snapshot seleccionado con las protecciones del visor existente. El PDF se solicita solo por acción del usuario. La selección, la vista previa y sus reintentos son lecturas. Ante un error del visor, se mantienen las acciones y se puede reintentar el HTML. Trazabilidad, archivado y comparación están después del documento.

La prueba sintética cubre enlaces por versión, descarga, respuesta anterior tardía, error con recuperación y geometría a 390 × 900 y 1440 × 900. El cambio solo requiere Web y reutiliza los endpoints existentes.

## Acciones secundarias — ZA-156

**Más acciones de reportes** reúne Actualizar archivo, Trazabilidad y notas y Archivar. **Comparar versiones** se ofrece cuando hay otra versión disponible del mismo mes. Cerrar la comparación conserva el documento seleccionado y devuelve el foco al menú. Archivar sigue requiriendo confirmación y el documento anterior deja de estar disponible en el listado principal.

**Generar reporte** permanece en el encabezado. La primera lectura prioriza el documento con sus acciones de apertura, descarga y acceso a la versión HTML. La fecha indica cuándo se capturaron los saldos. La información del snapshot y las reglas conservadas está en Trazabilidad y notas.

Validar localmente con los escenarios de `e2e/reports-marea.spec.ts` y la recuperación de generación en `e2e/operation-feedback.spec.ts`. La prueba de archivo consulta por GET y los escenarios de generación y archivado interceptan las escrituras con datos sintéticos. El despliegue solo requiere la nueva imagen de Web y usa los contratos actuales. Añadir los resultados y las capturas al PR del bloque.

Verificación local de ZA-156. Pasaron 39 pruebas de navegador y las cuatro pruebas de contrato PDF/HTML de API. Se renderizó la plantilla actual con datos sintéticos, tamaño carta de 612 × 792 puntos, y se revisaron los márgenes de ambas páginas. La evidencia reproducible queda en `operaciones/ZA-156` del workspace.

## ZA-162 · Evidencia por versión

La API resuelve la cotización automática para el fin de mes o, si es anterior, el día actual de Costa Rica. El detalle, la vista HTML y el PDF presentan la misma evidencia guardada. Una cotización ya almacenada identifica el registro de Zandaka y su fecha efectiva. Una consulta nueva al proveedor conserva la fecha que este devolvió, aunque difiera del día pedido. La entrada manual admite un valor sin fecha.

El corte es el día de captura de los saldos en Costa Rica. Las referencias de CCSS y renta incluyen identificador, inicio de vigencia y marca de actualización cuando se proporcionan al generar. La consulta de saldos por sí sola no calcula nómina. «No aplica» identifica reglas ausentes en versiones nuevas y «Sin registro» señala evidencia histórica desconocida. Se respetan las referencias históricas disponibles.

Desplegar primero la API y su tabla auxiliar según la sección ZA-162 de la guía de testing del backend.
