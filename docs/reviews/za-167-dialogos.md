# ZA-167 · Diálogos y navegación en ventanas pequeñas

Los botones de creación y detalle de Movimientos y de vinculación de Proyectos ocupan espacio al final del contenido desplazable. En un formulario largo hay que desplazarse hasta ellos. El pie puede crecer si los botones ocupan varias líneas. Los diálogos de confirmación también limitan su altura al espacio visible.

Al cerrar la navegación móvil con la X o Escape, el foco vuelve a «Abrir navegación». Al seguir un enlace, pasa al contenido de destino. En Reportes, «Actualizar archivo» afecta a toda la página. Las acciones de la versión seleccionada se agrupan bajo su mes y versión, que también forman parte del nombre accesible del menú.

## Comprobación local

1. Ejecutar `npm run build` y `npx playwright test movements-composer.spec.ts reports-marea.spec.ts navigation.spec.ts`. Las pruebas de ventana corta usan 588 × 485 y 294 × 242 píxeles CSS con datos sintéticos. Cubren un importe inválido, Tab y Mayús+Tab, corrección, guardado con Enter, rechazo del servidor y retorno del foco.
2. Para comprobar el zoom del navegador, partir de un área de 588 × 485 a escala 1 y aplicar 200 % en el navegador. En Edge 159.0.4402.55 se usó un perfil temporal con zoom predeterminado de Chromium al 200 % y escala de dispositivo 1, sin modificar el CSS. Resultado medido en ambos temas de 294 × 243 píxeles CSS y `devicePixelRatio` 2. El diálogo tuvo 260 px de ancho interior sin desbordamiento horizontal.
3. En Movimientos, elegir cuenta y sobre con el teclado, introducir cero y volver al importe con Mayús+Tab. Dentro del diálogo (y = 12–231), el importe ocupó y = 59–103 y su error y = 159–219. Al corregirlo y guardar se registró una única solicitud simulada y el foco volvió a «Nuevo movimiento». La X del menú devolvió el foco al disparador.

Contraste por luminancia relativa sRGB de los colores calculados en Edge en el formulario de Movimientos. Tamaños en píxeles CSS.

| Elemento                               | Tamaño y espaciado                    |  Claro | Oscuro |
| -------------------------------------- | ------------------------------------- | -----: | -----: |
| Descripción                            | 14 px, interlínea 22,75 px            | 6,13:1 | 8,91:1 |
| Error de importe                       | 14 px, interlínea 20 px               | 6,73:1 | 8,50:1 |
| Foco de importe inválido sobre tarjeta | Contorno sólido 2 px, separación 2 px | 5,84:1 | 7,26:1 |

Guidepup Virtual Screen Reader 0.33.0 recorrió el diálogo en claro y oscuro. Se comprobaron los nombres de descripción, cuenta, importe con moneda, guardar y cerrar, incluida la deshabilitación de Guardar con importe inválido. La prueba fue virtual. Quedan fuera de esta medición la locución de un lector del sistema y el teclado en un teléfono físico. Esta revisión no certifica conformidad WCAG.
