# Validación de v0.3.0

- TypeScript: comprobación sin errores.
- Vitest: **280 pruebas aprobadas**, en 28 archivos (263 de regresión y 17 nuevas).
- Vite: compilación de producción exitosa; advertencias no bloqueantes de tamaño del bundle y directiva de una dependencia.
- Las pruebas temporales comprueban, entre otras funciones, carga RC, respuesta RL, funcionamiento astable del 555, alternancia de dos 555, rectificación de onda completa, transistor BC547, control LED con TIP41C, disparo y bloqueo DIAC/TRIAC, dimmer ajustable, enclavamiento SCR, relé y seguidor LM358.
- Chromium: comprobación del destellador completo en escritorio (1366 × 768) y móvil emulado (390 × 844, 320 × 640). El reloj avanzó, los dos 555 fueron visibles con sus pines, se observaron estados ALTO/BAJO, y el osciloscopio mostró muestras. No se registraron errores JavaScript ni desbordamiento del documento.
- En Chromium de escritorio se verificó además el filtro por LM555; la carga y ejecución del ejemplo AC con TRIAC y del ejemplo con TIP41C; la confirmación de reemplazo de circuito y el avance del reloj, sin errores JavaScript.
- Las pruebas se realizaron en simulación de navegador y de software, no con un celular físico ni con hardware electrónico. Modelos educativos aproximados.

---

# Validación de v0.2.0

- TypeScript: comprobación sin errores.
- Suite Vitest: 263 pruebas aprobadas (244 previas, 19 nuevas).
- Compilación de producción Vite: exitosa. Advertencias no bloqueantes del empaquetador sobre tamaño del bundle y una directiva de la dependencia react-compiler-runtime.
- Chromium con emulación táctil: 390 × 844, 320 × 640 y 667 × 375 (horizontal). Escritorio 1366 × 768.
- Prueba manual automatizada en navegador: añadir componentes tocando la biblioteca, pellizcar con dos dedos (solo el viewport del diagrama cambió de escala), ajustar vista, arrastrar nodo hacia la papelera y soltar para eliminar. No se observaron errores JavaScript en esas interacciones. También se probó el botón Piezas, la carga del ejemplo LED con GND, las mediciones DC, el encendido del LED y la eliminación de un componente conectado junto a sus dos cables.
- Las mediciones y la referencia GND se comprueban también mediante pruebas unitarias: referencia de 0 V, retorno por dos tierras, cortocircuito, conducción directa e inversa, ruptura Zener y variación de sensores.
- La verificación móvil se ejecutó en Chromium emulado; no en un dispositivo físico iOS/Android.
