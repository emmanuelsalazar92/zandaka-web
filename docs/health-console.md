# ZA-126 · Salud de la aplicación

Abrir **Ajustes → Salud de la aplicación** o `/console`. La vista muestra por separado Web, API, SQLite, tipo de cambio y archivo de reportes. El color, el icono y el texto identifican cada estado. La señal de Web confirma la carga de esta pantalla en la sesión. La de Reportes corresponde a una muestra del archivo de la API.

Se consulta al entrar y al pulsar **Actualizar**. La consulta usa el proxy existente, tiene un plazo total de cuatro segundos y se cancela al salir. Después de dos minutos, cada observación pasa a **Por verificar** y conserva su hora como última lectura. La vigencia se mide por observación, incluida la cotización que entrega la caché de la API. Las horas se muestran en Costa Rica.

Con timeout, error de red o HTTP 5xx, la API muestra **Fallo** y los chequeos que requieren su respuesta actual quedan **Por verificar**. Cuando el entorno restringe la consulta o la mantiene desactivada, la consola muestra el motivo de acceso y descarta las observaciones previas de esa sesión. Los mensajes provienen de un catálogo local y la pantalla no refleja el cuerpo de errores.

## Activación y verificación

Se necesitan las imágenes de Web con ZA-126 y API con ZA-125. La protección de los datos se aplica en el entorno y en la ruta de diagnóstico del backend. Habilitarla solo para operadores según el [contrato y la guía operativa de ZA-125](https://github.com/emmanuelsalazar92/zandaka-api/blob/staging/docs/diagnostic-health.md). Ambos tickets usan el esquema existente. La comprobación de una caída total corresponde al monitor externo de ZA-127.

La consola solicita un token cuando la API restringe el acceso y el navegador está en un contexto seguro. En la LAN HTTP normal no se introduce el token. El monitor conserva su ruta anónima.

## Windows · ZA-157

Con el [túnel de operador de la API](https://github.com/emmanuelsalazar92/zandaka-api/blob/staging/docs/operator-console.md) autenticado, abrir [la consola local](http://127.0.0.1:3157/console). La primera vez, introducir el token personal, marcar **Guardar en el gestor de contraseñas de este navegador** y confirmar la consulta y el guardado. En visitas posteriores elegir **Usar acceso guardado** y aprobar la selección de `zandaka-operator`. Cada consulta vuelve a validar los permisos de la API.

Solo se solicita guardar tras verificar el informe. El gestor es opcional y requiere un navegador con PasswordCredential habilitado, una ventana principal en 127.0.0.1 y un perfil privado del operador. Si el navegador bloquea el gestor, queda el ingreso manual. No se escribe el token en cookies, localStorage ni sessionStorage. **Cerrar acceso de operador** descarta la lectura y la credencial en memoria. Para eliminar el acceso guardado, borrarlo también del gestor. Para revocar el permiso en todos los clientes, retirar el hash en la API y recrear el servicio.

`npm run build` y `npx playwright test e2e/health-console.spec.ts` verifican el flujo de Ajustes, teclado, foco, estados mixtos, timeout, respuesta tardía, recuperación, permisos, expiración y lectura a 390 px en claro y oscuro con axe. La prueba intercepta la API y usa datos sintéticos.
