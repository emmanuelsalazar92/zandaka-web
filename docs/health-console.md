# Salud de la aplicación · ZA-157

Abrir **Ajustes → Salud de la aplicación** o `/console` en el mismo origen de Zandaka. Funciona por HTTP en la red local. Cualquier persona con acceso a la aplicación puede consultar los estados.

La fila Web confirma que cargó esta página. Al entrar o pulsar **Actualizar**, la Web consulta `GET /api/health/summary` sin credenciales para mostrar API, SQLite, tipo de cambio y archivo de reportes. La hora se presenta en Costa Rica. Cada lectura vence a los dos minutos desde su comprobación. Si la consulta supera cuatro segundos, los datos anteriores quedan identificados como históricos. No hay sondeo automático.

Desplegar también la API compatible. Una API anterior dará «Resumen no disponible». La consola nunca solicita acceso de operador. El monitor independiente sigue usando `/api/health`.

Para verificar localmente, ejecutar `npm run build` y `npx playwright test health-console.spec.ts`. Las pruebas simulan el resumen, fallos de conexión, lecturas vencidas y recuperación.
