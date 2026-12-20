# Presupuestos Marea — ZA-97

El módulo aprobado se implementa en `/budgets` y `/budgets/plans/:uuid`. Composición [Marea](atlantico-composition.md): neto protagonista en cobalto, filas abiertas por grupo y contexto turquesa para el día 1. Usa los tokens globales Atlántico en claro/oscuro, sin introducir una paleta propia. La implementación del 5 de noviembre de 2026 no despliega testing ni modifica ninguna base del usuario.

## Recorrido

### Estado del borrador (ZA-164)

«Nuevo» identifica un formulario intacto. Cualquier diferencia con el documento inicial o la última versión confirmada muestra «Cambios sin guardar». Durante el envío aparece «Guardando…». Un rechazo conserva la edición y muestra el error. Si se pierde la respuesta, «Guardado por confirmar» permite consultar el mismo identificador sin crear otro plan. «Borrador guardado» requiere una respuesta validada o una lectura del plan que confirme la revisión y el contenido pendientes. Al confirmar la primera escritura se abre la URL del plan y se libera el formulario nuevo. La copia de pestaña por sí sola nunca confirma el guardado.

### Flujo

1. **Crear presupuesto.** Elegir mes de uso y mes en que se recibió el ingreso. La entrada inicial es neto disponible; opcionalmente registrar salario bruto, CCSS/renta reales y dos quincenas. El comprobante debe cerrar en cero. No se aplican deducciones nuevamente al neto ni se calcula la renta con una cotización supuesta.
2. **Tipo de cambio.** Introducir compra/venta del banco, fuente, fecha y margen. Se explica USD → CRC y CRC → USD, mostrando las tasas ajustadas y el redondeo dirigido. No usa automáticamente una tasa API.
3. **Plan del mes.** Editar asignaciones de los grupos 50/30/20. Cada línea muestra reserva USD, importe de pago y sobre destino. El editor distingue fijo USD/CRC, porcentaje del neto y suscripción antes de impuesto; su desglose explica la conversión, el impuesto y los redondeos. Un porcentaje no se sube al dólar entero. Los grupos son referencias; no se obliga a gastarlos completos.
4. **Revisar sobres.** Elegir cuenta USD para el libre y un sobre con fondos existentes por cuenta de destino. Guardar, verificar fondos y preparar el plan. Desde el primer día del mes, confirmar fecha y asignaciones para redistribuir el dinero a sobres. Preparar no asigna; la confirmación final sí genera movimientos balanceados. La conversión y los traslados bancarios reales se registran por sus flujos correspondientes antes de asignar. El libre permanece USD.

La lista tiene paginación y muestra estado, neto y libre. **Presupuestos anteriores** abre `/budgets/legacy`; sus detalles `/budgets/:numericId`, reglas y datos se conservan. Copiar asignaciones propone las líneas del plan nuevo inmediatamente anterior y pide confirmación antes de reemplazar; no copia el ingreso ni las tasas. Se guarda después de revisar. No importa automáticamente el Excel ni convierte documentos legados.

## Guardado, conflictos y recuperación

Los IDs del plan, sus líneas y los intentos se generan con el helper criptográfico compartido basado en `crypto.getRandomValues`, disponible también en el origen HTTP de la LAN de testing. Las pruebas del módulo deshabilitan `crypto.randomUUID` para cubrir esa diferencia respecto de localhost y verifican crear, añadir líneas, guardar, asignar y recuperar el intento. La ausencia de aleatoriedad criptográfica bloquea la generación de IDs.

Los cambios del editor son locales hasta **Guardar borrador**. Un borrador incompleto puede guardarse; preparar exige resolver los datos y referencias. Después de preparar se puede volver a borrador; un plan asignado queda en consulta con recibo y enlaces a sus movimientos.

Cada pestaña conserva su borrador y el intento pendiente en `sessionStorage`, con ID estable y revisión base. No se guardan credenciales. Los importes y comprobantes introducidos sí quedan en el almacenamiento de esa pestaña: no usar una sesión compartida con personas no autorizadas. El servidor conserva el plan únicamente tras una escritura explícita. Si el almacenamiento local no está disponible, la UI informa y no envía una operación sin poder conservar el intento.

Una respuesta de escritura perdida o inválida muestra **Resultado por confirmar** y bloquea nuevas ediciones del intento. **Consultar resultado** recupera el documento/recibo original; **Reintentar mismo intento** conserva UUID, revisión, fecha y cuerpo. No emitir otra clave por una pérdida de red. Una respuesta 409 requiere actualizar y revisar; los borradores locales de otra revisión no sobreescriben el servidor silenciosamente. Los recibos se validan por plan, estado, revisión, UUID, fecha, líneas, moneda, destinos e importes antes de mostrar éxito.

La identidad mantiene el contrato actual `userId=1`; el módulo no incorpora login. El servidor es la autoridad de saldos, fechas, pertenencia y revisión. La previsualización no garantiza disponibilidad futura: al confirmar se vuelve a validar y el lote es atómico. No hay conversión bancaria, envío de dinero externo ni ejecución programada implícita.

## Guía de inicio de mes

**Revisar sobres** abre con una guía de solo lectura. Las estimaciones siguen el cálculo del borrador vigente y usan la tasa de compra presupuestaria, con margen y redondeo. Los USD a conservar equivalen al ingreso neto menos los USD estimados por convertir e incluyen tanto compromisos en USD como el libre. La distribución prevista a sobres con destino es parte de los compromisos. El colchón en CRC corresponde al contravalor estimado por encima de los compromisos en esa moneda.

Los orígenes y destinos provienen de las cuentas y sobres seleccionados en el plan. Se muestra un dato pendiente cuando falta una referencia o cuando el cálculo es inválido. Un recibo validado confirma cada asignación por ID de línea y de movimiento. La conversión bancaria, su tasa ejecutada y los pagos externos quedan por verificar. Visitar la guía no escribe datos ni modifica el flujo de verificación y asignación. Este cambio de presentación no requiere preparación de base de datos.

## Confirmar movimientos de inicio de mes

ZA-170 · La asignación a sobres usa el recibo validado del plan. Cada línea enlaza su transferencia y la hora de confirmación corresponde a `postedAt` en Costa Rica, independiente de la fecha contable. El pago externo requiere un gasto vinculado al paso `payment:<lineId>` de la revisión vigente, con una línea de débito de la cuenta, sobre y moneda del destino. «Sin gasto vinculado» indica ausencia de evidencia en ese paso. Un vínculo anterior sigue consultable y queda por revisar. La coincidencia de importes por sí sola nunca verifica un pago.

En **Revisar sobres**, elige **Vincular movimiento** para consultar la ficha por ID. Puedes buscar esos IDs en Movimientos. Para una conversión hecha en el banco, selecciona la salida en USD y la entrada en CRC. La revisión muestra cuentas, sobres, importes reales y diferencias frente a lo previsto. Al confirmar, la tasa ejecutada se calcula como CRC recibidos ÷ USD entregados. Para un pago externo, selecciona el gasto del sobre correspondiente.

Después de vincular la conversión, puedes revisar el traslado en CRC entre el sobre que recibió el abono y el sobre que abastece las asignaciones en otra cuenta. **Preparar transferencia** abre el compositor con origen, destino e importe previsto. Revisa el importe real antes de guardar. Si se pierde la respuesta, **Recuperar transferencia** reintenta los mismos datos e identifica el mismo movimiento. La acción **Asignar a sobres** conserva el flujo y el recibo de fondeo existente.

Guardar cambios del presupuesto o volver a borrador marca los vínculos de la revisión anterior **Por revisar**. Puedes revisar los movimientos existentes y confirmar sus vínculos en la nueva revisión. Cada comprobante abre la ficha exacta del movimiento. Cambiar de pestaña, abrir un borrador o cerrar la revisión sin confirmar solo hace lecturas.

ZA-120 requiere las imágenes compatibles de web y API y la preparación explícita de `budget_month_start`. La guía de solo lectura sigue disponible si el almacenamiento de vínculos aún no se preparó.

## Seguimiento por sobre · ZA-121

Abre **Seguimiento** en un presupuesto guardado para consultar el mes contable, con filas en CRC y USD por separado. **Planeado** usa la revisión guardada. **Asignado** usa el recibo de esa revisión e indica cuándo se registró, incluso si se hizo después de terminar el mes. **Gastado** suma los débitos de gasto del sobre durante el mes.

**Falta asignar** muestra la parte positiva del plan menos lo asignado. **Restante del plan** resta el gasto al plan y puede ser negativo. **Exceso sobre lo asignado** indica cuánto del gasto supera la asignación confirmada. Un sobre con gasto y sin plan aparece como **Sin plan**. Si el recibo de un plan aplicado no se puede verificar, se muestran los gastos y la asignación como **Por verificar**. Los ingresos, traslados y ajustes quedan fuera del gasto bruto. El registro de presupuestos aún no dispone de un vínculo explícito entre un gasto y su devolución.

**Ver gastos** lleva al período y al sobre exactos en Movimientos y admite sobres hoy inactivos. La ficha de un movimiento sigue mostrando todas sus líneas. Este cambio usa una lectura agregada y no requiere preparar tablas nuevas.

## Previsión y cargos de suscripciones · ZA-122

En **Suscripciones**, guarda una definición reutilizable y elige **Añadir al mes**. El editor muestra el precio con IVA, la venta presupuestaria en cobros USD a CRC, el redondeo al múltiplo de CRC 50 más cercano y la reserva USD a la tasa de compra. Al guardar el mes se conserva una copia de los parámetros. Los cambios al catálogo se aplican al volver a incorporar un servicio. Los borradores siguen usando la cotización que elijas explícitamente para el mes.

En **Vincular cargo**, consulta el ID del movimiento y selecciona la línea del gasto en la cuenta y moneda previstas. También puedes iniciar desde **Vincular a suscripción** en la ficha de un gasto importado y elegir su mes. La revisión muestra la diferencia entre el monto del cargo y la previsión. Confirmar guarda el vínculo a esa línea contable, con la fecha y el importe de la previsión. El mismo identificador de línea no puede confirmar otra previsión. Un cambio a la previsión guardada deja el vínculo **Por revisar**.

ZA-122 requiere preparar explícitamente `subscription_definition` y `subscription_charge` en testing. La edición manual de suscripciones de ZA-97 sigue disponible en **Plan del mes**.

## Reserva de ingresos · ZA-123

En **Ingreso**, abre **Rastrear reserva de ingresos**. Vincula una o varias quincenas por ID de movimiento y línea. Escribe cuánto del crédito irá al mes destino. Para anotar un traslado elige el movimiento USD a USD. Para una conversión elige la salida USD y la entrada CRC registradas y escribe qué parte de la reserva se convirtió. Registra los pasos en su orden contable.

**Aún reservado** muestra lo que queda del tramo en USD. **Libre para reservar** muestra qué parte del crédito quedó sin asignar entre meses. Marca **Ubicación por verificar** si falta evidencia de un traslado. La disponibilidad bancaria queda desconocida. Puedes corregir o quitar la anotación y guardar de nuevo. Este flujo no mueve dinero ni modifica el libro.

## Panel del listado

El listado en /budgets usa el mismo ancho, márgenes y superficie Marea de Conciliación. El panel reúne las acciones, el acceso histórico, los estados de carga y error, las filas y la paginación. La prueba visual compara ambas rutas en claro y oscuro a 390 y 1440 px.

## Precisión y accesibilidad

ZA-169 · Cada grupo muestra el libre o el exceso en positivo. Si restar los importes visibles cambia el resultado, se muestra la operación previa al redondeo. Con más de seis decimales se indica el orden del cálculo para evitar truncar una igualdad. Con USD 100,25 netos, el 30 % es 30,075 y se presenta como 30,08. Asignar 30,20 deja un libre interno de −0,125 y un exceso visible de USD 0,13. Si una diferencia distinta de cero redondea a cero, se muestra «menos de USD 0,01». Esto solo afecta a la presentación.

Los cálculos usan Decimal con 60 dígitos de precisión y cadenas de resultados. El formateo a dos decimales es el último paso de presentación. Los pagos a sobres se liquidan a centavos HALF_UP; el porcentaje conserva precisión intermedia y su explicación muestra el valor anterior. La reserva y el libre pueden tener más precisión que su etiqueta de pantalla. El [contrato API](https://github.com/emmanuelsalazar92/zandaka-api/blob/staging/docs/budget-plans.md) documenta las fórmulas y los límites.

El orden DOM sigue encabezado, neto, pestañas, contenido y resumen del día 1. Las pestañas admiten flechas, Home/End y selección con foco; los diálogos usan Radix, etiquetas asociadas, foco contenido y cancelación. El diseño refluye según ancho disponible y tamaño del texto, sin depender solo del viewport. Se verifican 360/390/1440 px, claro/oscuro y texto 100/200 %, con axe y geometría sin desbordamiento. Los controles principales conservan 44 px de altura mínima.

## Validación y entrega

- `tests/budget-plan.test.ts`: neto/comprobantes, origen USD, porcentajes, dos sentidos de cambio, IVA, redondeo y libre.
- `tests/budget-plan-api.test.ts`: contrato, errores seguros, intentos y recibos no confirmados.
- `e2e/budget-plan.spec.ts`: matriz de lectura/accesibilidad, creación, guardado, copia, preparación, confirmación, pérdida de respuesta y recuperación sin duplicación. Usa API simulada sintética; las pruebas HTTP reales y de atomicidad están en la API.

Requiere imágenes compatibles web/API y la tabla auxiliar **`budget_plan`** preparada explícitamente; `transfer_request` sigue siendo necesario para asignar. Si falta preparación se muestra un estado indisponible con reintento, sin simular éxito ni volver al fondeo anterior. **Ambas tablas quedaron preparadas/verificadas en la [entrega real del 5 de noviembre](deployments/2026-11-05-testing.md).** Para otro bloque seguir [la guía de despliegue API](https://github.com/emmanuelsalazar92/zandaka-api/blob/staging/docs/deploy-testing.md): la ampliación del worker y la aceptación Windows están completas; crear un plan nuevo con perfil `za90-za97` y verificar compatibilidad después del backup. La aceptación previa no había preparado DB ni desplegado. Publicar imágenes tampoco lo hace.

## Cierre mensual (ZA-124)

Desde **Seguimiento por sobre**, selecciona **Revisar cierre**. La revisión muestra el mes, el corte contable de Costa Rica, la hora de consulta y el saldo por moneda, con desglose por sobre. El saldo proviene del libro al corte para las cuentas activas incluidas. Los pendientes distinguen las conciliaciones abiertas de las que hacen falta y explican las diferencias en los sobres.

Los enlaces a Conciliación conservan cuenta, corte y ficha cuando corresponde. Los enlaces a Movimientos acotan los gastos al sobre, la cuenta y el período hasta el corte. Ambos ofrecen **Volver al cierre** para regresar al mismo presupuesto. **Por verificar** indica que falta evidencia. **Al día** se reserva para meses pasados con revisión completa y sin pendientes.

La consulta es de solo lectura y requiere versiones compatibles de web y API. ZA-124 usa el esquema existente.
