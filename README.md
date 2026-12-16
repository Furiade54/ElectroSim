# ElectroSim

Simulador de circuitos electrónicos en el navegador. El desarrollo sigue un plan incremental: primero una interfaz funcional y, sobre ella, el editor y el motor de simulación.

Estado actual: **v0.3.0 — simulación temporal, circuitos integrados y potencia**.

## Novedades de v0.3.0

- **36 componentes** (19 de v0.2 y 17 nuevos): NE555/LM555, fuente AC, generador de pulsos, DIAC DB3, TRIAC, SCR, BC547, TIP41C, BC557, TIP42C, MOSFET de canal N y P, bombilla, módulo LED 12 V, puente rectificador, LM358 (un canal) y relé SPDT.
- Búsqueda por referencias y filtro por categoría en la biblioteca. El 555 muestra los ocho terminales numerados.
- **AUTO** mantiene el motor DC clásico/de estado estacionario para los circuitos anteriores y activa el motor temporal al detectar componentes que lo necesitan. Pulsa AUTO para cambiar a **TIEMPO** y estudiar transitorios incluso en circuitos RC/RL sin integrar nuevos componentes. El modo se selecciona antes de iniciar PLAY.
- El motor temporal calcula las tensiones nodales, corrientes y estados con integración paso a paso y modelos de dispositivos. Incluye carga/descarga de capacitores, inductores, señal AC y pulsos, enclavamiento de tiristores y comparadores internos del 555. El reloj indica segundos simulados, no necesariamente segundos de tiempo real.
- Propiedades: parámetros editables según el dispositivo (Hz, tensión RMS, ganancia, umbrales, corriente de disparo/mantenimiento, potencia nominal, etc.), mediciones instantáneas, tensiones de cada terminal y gráfica de tensión en función del tiempo. El osciloscopio del 555 grafica OUT respecto de GND. Para interpretar un dispositivo de múltiples pines, revisa también las tensiones por terminal.
- Se conservan el zoom táctil del lienzo, papelera al arrastrar, GND global, guardar/abrir y edición JSON. Antes de actualizar, exporta tus circuitos importantes; usa el mismo origen para mantener acceso a los datos locales.

### Circuitos de ejemplo integrados

Pulsa **Ejemplos** (icono de libro sobre el lienzo), selecciona un circuito y luego PLAY. En móvil, puedes ocultar **Piezas** para ampliar el lienzo y acercarte con dos dedos. Selecciona un componente y abre **Propiedades**.

| Ejemplo incluido | Qué permite observar |
| --- | --- |
| Destellador con dos 555 | Oscilación temporizada por RC; los módulos LED rojo y azul se alternan. |
| Regulador de luz TRIAC | Modelo de dimmer con DIAC, TRIAC, capacitor y potenciómetro; utiliza una fuente **virtual** de 48 V RMS. |
| Control LED con TIP41C | Etapa de control con BC547 y TIP41C (Darlington), ajustable con el potenciómetro. |
| LED con tierra, regulador Zener y divisor LDR | Los tres ejemplos anteriores se conservan. |

Los seis archivos JSON están también en `ejemplos/`. Los tres circuitos nuevos son demostraciones funcionales inspiradas en las configuraciones solicitadas, no copias exactas ni planos de montaje de las fotografías.

### Alcance del motor temporal

Modelo **educativo**, no SPICE: usa aproximaciones de las curvas I–V y conmutación, fuentes con resistencia interna y pasos adaptados a la frecuencia de entrada; el catálogo admite frecuencias entre 0,01 y 1000 Hz y hasta 120 componentes por circuito en modo temporal. Las señales muy rápidas, redes rígidas o topologías complejas pueden producir errores de convergencia o resultados aproximados. La resolución y ritmo dependen del dispositivo. No se simulan daños, envejecimiento, temperatura de unión, parásitos físicos, regulación completa de fuentes, todos los límites de operación ni modelos específicos de fabricante. LM358 representa **un solo canal**, con salida idealizada limitada por su alimentación. Los nombres de transistores identifican modelos representativos, no garantizan todas las curvas ni el patillaje de encapsulados de cada fabricante. La bombilla usa un equivalente resistivo y brillo estimado. El modo DC anterior mantiene las restricciones históricas descritas más abajo.

No uses ElectroSim para certificar o construir equipos de red eléctrica ni sistemas críticos. La demostración AC es virtual y no pretende guiar conexiones a la red doméstica. Verifica las hojas de datos y diseños reales por separado.

Referencias técnicas del modelo: [TI NE555](https://www.ti.com/lit/ds/symlink/ne555.pdf) y [ST DB3](https://www.st.com/resource/en/datasheet/db3.pdf).

## Historial de v0.2.0 — edición móvil y biblioteca DC ampliada

- 19 elementos en total: 10 originales conservados y 9 nuevos (GND, diodo de silicio, Schottky, Zener, LDR, NTC, PTC, inductor y capacitor electrolítico).
- GND es una referencia global de 0 V: puedes conectar la batería a una tierra y la carga a otra; ambas pertenecen al mismo nodo. La tierra no aporta energía.
- Pellizca con dos dedos sobre el lienzo para ampliar o reducir el circuito sin modificar el tamaño de la interfaz. También están disponibles +, − y Ajustar vista.
- Arrastra un componente ya colocado hacia la papelera roja que aparece abajo a la derecha y suéltalo dentro para eliminarlo junto con los cables conectados. Alternativamente, toca el componente o un cable y usa **Eliminar selección**.
- En móvil, **Piezas** oculta o muestra la biblioteca para ganar espacio; desplaza verticalmente el catálogo para encontrar elementos o inicia un arrastre horizontal. Toca un elemento para insertarlo en una posición libre.
- Toca los terminales de origen y destino (o arrastra un cable) para conectarlos. Las terminales permanecen en el sistema de coordenadas del circuito.
- Los sensores LDR, NTC y PTC permiten variar la iluminación o temperatura desde Propiedades. El valor del componente en el lienzo representa la resistencia nominal (50% de luz o 25 °C respectivamente). Propiedades muestra la resistencia efectiva y, cuando hay una solución nodal válida, tensión, corriente y potencia.
- Se conserva IndexedDB, la importación/exportación JSON y los componentes originales; el almacenamiento no se migra ni se borra intencionalmente. Para conservar los guardados, abre el mismo origen (protocolo, host y puerto) y navegador o exporta primero tus proyectos.

### Puesta en marcha (Windows o macOS/Linux)

Requiere Node.js 22.12+ o 24 LTS y npm. Comprueba primero que estás en la carpeta del proyecto, donde está `package.json`.

```bash
npm ci
npm run dev
```

Abre `http://localhost:52566` en el PC. Para el celular, con ambos equipos en la misma red Wi-Fi, ejecuta `ipconfig` en Windows y abre `http://IP-DE-TU-PC:52566` en el navegador del teléfono. Si no conecta, comprueba el firewall de Windows y permite el servidor únicamente en redes privadas. No necesitas publicar el puerto en Internet.

La carpeta `dist` contiene una compilación lista para alojar en un servidor web estático (no se debe abrir directamente como archivo HTML). Con dependencias instaladas, puedes acceder a esa versión mediante `npm run preview`. En Windows también se incluye `Iniciar_ElectroSim.bat`.

### Probar ejemplos

En v0.2.0 se incluyeron tres circuitos JSON (ahora hay seis): LED con tierra, regulador Zener y divisor LDR. Copia el contenido en la pestaña **JSON**, pulsa **Aplicar cambios**, usa Ajustar vista y pulsa PLAY. Selecciona un componente y abre Propiedades para consultar sus mediciones.

### Alcance del modelo eléctrico

Simulación DC de estado estacionario, no equivalente a SPICE ni a diseño certificado. Los diodos nuevos tienen una caída directa fija aproximada (0,7 V, 0,3 V y 0,7 V; ruptura Zener 5,1 V). El solver calcula nodos y ramas y verifica Ohm, Kirchhoff y balance de potencia. Conexiones ideales redundantes o redes de diodos con terminales flotantes pueden no tener una solución única. La LDR y los termistores usan curvas educativas simplificadas (NTC B=3950 K, PTC lineal). La bobina se representa por la resistencia DC de su devanado; los capacitores se consideran abiertos tras cargarse, sin transitorios. No se modelan frecuencia, temperatura interna, saturación magnética ni daños físicos. La advertencia de polaridad del electrolítico no simula su destrucción. Para NPN se mantiene el motor clásico y sus restricciones: no admite combinaciones con el catálogo nodal nuevo, salvo GND en los circuitos clásicos admitidos. El análisis ampliado detiene la simulación si se supera el límite de corriente de la fuente en lugar de modelar su regulación.

Los apartados siguientes documentan el diseño y comportamiento de la versión original; los cambios de v0.3.0 y v0.2.0 anteriores prevalecen.

## Stack

| Capa | Tecnología |
| --- | --- |
| Frontend | React |
| Lenguaje | TypeScript |
| Bundler | Vite |
| Estilos | Tailwind CSS |
| Lienzo | React Flow (`@xyflow/react`) |
| Estado | Zustand |
| Iconos | Lucide |
| Pruebas | Vitest |

## Scripts

```bash
npm install       # instalar dependencias
npm run dev       # servidor de desarrollo
npm run build     # typecheck + build de producción
npm run preview   # servidor del build
npm run typecheck # comprobación de tipos
npm run test      # pruebas unitarias
```

## Acceso desde otros dispositivos

El servidor de desarrollo escucha en toda la red local (`host: true`) en el puerto **52566**. Desde un móvil u otro equipo en la misma red, abre `http://<IP-del-PC>:52566`. `npm run preview` usa el mismo puerto 52566.

## Guardar simulaciones

El botón **Guardados** de la barra superior abre el gestor de simulaciones. Allí puedes guardar el circuito actual con un nombre, abrir una simulación guardada o eliminarla. Los datos se almacenan en **IndexedDB** (base `electrosim`, almacén `simulations`) y el circuito (componentes y cables) se serializa como **JSON**; todo queda en el navegador, sin enviar nada a un servidor.

## PWA

La app se puede instalar y usar sin conexión. Incluye un **manifest** (`public/manifest.webmanifest`) con iconos normales y maskable, metadatos para iOS y un **service worker** (`public/sw.js`) que cachea el shell y los recursos estáticos. El service worker se registra automáticamente **solo en la build de producción**.

- Para probarla o instalarla: `npm run build`, luego `npm run preview` y abre `http://localhost:52566`; usa la opción **Instalar aplicación** del navegador.
- El service worker necesita un contexto seguro: funciona en `localhost` o por **HTTPS**. Abierta por `http://<IP-de-la-red>:52566` (LAN sin TLS) no se registra, aunque la app sigue funcionando con normalidad.

## Interfaz

- **Barra superior:** nombre del proyecto, indicador de estado, gestor de **simulaciones guardadas** y botones PLAY / STOP.
- **Panel izquierdo:** biblioteca con buscador por nombre y batería (9 V por defecto), fuente de poder (12 V y 1 A por defecto), resistencia (1 kΩ por defecto), potenciómetro (10 kΩ por defecto), capacitor (100 µF por defecto), zumbador (1 kΩ interno por defecto), LED, transistor NPN, interruptor y vaso de agua (sensor de nivel, 100 % por defecto).
- **Área central:** lienzo con cuadrícula, controles de zoom y estado vacío.
- **Panel derecho:** propiedades del componente seleccionado.
- **Panel inferior:** dos pestañas: **Consola** con los mensajes de simulación y **Conexiones** con la lista de cables activos y los terminales que unen.

En **móvil** la biblioteca aparece como un **riel compacto a la izquierda** y el lienzo al lado, visibles simultáneamente. Arrastra un componente desde el riel al lienzo (con vista previa flotante y resaltado del área de destino) o tócalo para añadirlo. Las solapas inferiores **Propiedades** y **Consola** se abren sobre el lienzo, y **Lienzo** las cierra. Toca el valor de un componente para editarlo. Elimina desde Propiedades, con el botón de selección o arrastrando el componente a la papelera.

PLAY analiza el circuito, valida las conexiones y enciende el LED si el circuito es correcto. STOP detiene la simulación y apaga el LED.

### Editor

- Arrastrar componentes desde la biblioteca y soltarlos sobre el lienzo.
- Mover componentes (arrastrar sobre el lienzo).
- Seleccionar componentes y consultar sus propiedades.
- Eliminar el componente seleccionado con `Supr` o `Retroceso`.
- Conectar terminales arrastrando de un pin a otro; los cables se dibujan como conexiones ortogonales.
- Se permiten varios cables por terminal y puentes entre los dos pines de un mismo componente.
- Eliminar cables seleccionándolos y pulsando `Supr` o `Retroceso`.
- Seleccionar un cable muestra sus extremos en Propiedades y permite cambiar su color.
- **Cruces de cables (Wire Jump):** cuando dos cables se cruzan sin conexión eléctrica, uno dibuja un pequeño arco semicircular sobre el otro, que conserva su trayectoria recta. Si los dos cables comparten el mismo nodo eléctrico, en el cruce se muestra un punto de unión. Los arcos y puntos se recalculan automáticamente al mover componentes o cambiar cables, mantienen el color, grosor y animación de corriente del cable, escalan con el zoom y son solo visuales: no crean conexiones eléctricas ni modifican los identificadores de componentes o cables.
- Doble clic sobre una resistencia para editar su valor; se admiten formatos como `1000`, `1k`, `4,7k` o `220Ω`. El valor por defecto es 1 kΩ.
- La resistencia dibuja sus **bandas de color** según el valor y la tolerancia elegida. En Propiedades se puede seleccionar la tolerancia entre ±1 %, ±2 %, ±5 % y ±10 %.
- Doble clic sobre la batería para editar su voltaje; se admiten formatos como `9`, `4,5`, `12V`. El valor por defecto es 9 V.
- La fuente de poder permite ajustar el voltaje y el límite de corriente con doble clic sobre cada valor; se admiten formatos como `12V` o `500mA`. Por defecto entrega 12 V con un límite de 1 A.
- El transistor NPN tiene tres terminales: base (`B`), colector (`C`) y emisor (`E`). Puede orientarse con **Espejo** y **Rotar 90°** como el resto de componentes.
- El interruptor es un control **ON/OFF** visual y empieza abierto (OFF). Al cambiarlo se comporta como un cable (ON) o interrumpe el paso de corriente (OFF). Si la simulación está en marcha, el cambio se aplica **en vivo**, sin necesidad de volver a pulsar PLAY.
- El vaso de agua es un **sensor de nivel** con **cuatro electrodos** a distintas profundidades (superficie al 50 % y fondo al 78 %). En Propiedades tiene dos sliders: **Nivel de agua** (0–100 %, 100 % por defecto) y **Umbral de detección** (0–100 %, 50 % por defecto), además del indicador **Estado del sensor** (Nivel / Superficie / Fondo / Normal o Alarma). Un electrodo solo conduce si está sumergido, y el sensor no conduce si el nivel queda por debajo del umbral. La resistencia depende de la profundidad de los electrodos usados y del nivel; la resistencia base (10 kΩ por defecto) se ajusta con doble clic y representa la salinidad del agua. En el lienzo se dibujan nivel, umbral y electrodos sumergidos.
- El potenciómetro es una **resistencia variable** de tres terminales: extremos (`1` y `2`) y cursor (`W`). Arrastra el control deslizante sobre el componente (o usa el de Propiedades) para mover el cursor. Conecta el cursor y un extremo para usarlo como reóstato; conecta ambos extremos para usar la resistencia total. La resistencia total (10 kΩ por defecto) se ajusta con doble clic.
- El capacitor tiene dos terminales. Doble clic sobre su valor para ajustar la capacitancia; se admiten formatos como `100uF`, `0,1mF`, `10nF` o `1F` (sin sufijo se asume µF). Por defecto es de 100 µF.
- El zumbador tiene dos terminales y una resistencia interna ajustable (1 kΩ por defecto) con doble clic. Suena si la corriente está entre 1 mA y 30 mA: puede conectarse solo entre el positivo y el negativo de la fuente, en serie con un LED o controlado por un transistor NPN como carga de colector. En el lienzo muestra **Zumbando** mientras la simulación está activa.
- Con el componente seleccionado, los controles **Espejo** y **Rotar 90°** de Propiedades cambian el lado de los pines (izquierda/derecha o arriba/abajo).
- Con un LED seleccionado, la paleta **Color del LED** permite elegir entre rojo, verde, ámbar, azul y blanco. Cada color tiene su propia tensión directa (Vf), que se usa en la simulación.

### Terminales

| Componente | Pin izquierdo | Pin derecho |
| --- | --- | --- |
| Batería | `+` Positivo | `−` Negativo |
| Fuente de poder | `+` Positivo | `−` Negativo |
| Resistencia | `1` Terminal 1 | `2` Terminal 2 |
| LED | `A` Ánodo | `K` Cátodo |
| Interruptor | `1` Terminal 1 | `2` Terminal 2 |
| Vaso de agua | `Si` Superficie izq. · `Fi` Fondo izq. | `Sd` Superficie der. · `Fd` Fondo der. |
| Potenciómetro | `1` Extremo 1 | `2` Extremo 2 |
| Capacitor | `1` Terminal 1 | `2` Terminal 2 |
| Zumbador | `1` Terminal 1 | `2` Terminal 2 |

El transistor NPN usa tres pines: `B` Base (izquierda), `C` Colector (arriba) y `E` Emisor (abajo).

El potenciómetro usa además el pin `W` Cursor (abajo). Se simula con dos de sus tres terminales conectados: el cursor con un extremo (reóstato) o ambos extremos (resistencia total).

Los pines se muestran como puntos en los laterales de cada componente y el panel de propiedades indica si están conectados o libres.

### Simulación

El motor DC simplificado ([dc-simulator.ts](src/simulation/analog/dc-simulator.ts)) une los pines conectados por cables en nodos eléctricos y comprueba la topología resultante:

- Que exista una fuente de alimentación y una carga: un LED, un zumbador o un elemento resistivo (resistencia, potenciómetro o vaso de agua) como carga principal. Con un LED en serie se admite un elemento resistivo; con un transistor NPN se admiten hasta dos (base y colector) y el transistor puede controlar un LED o un zumbador.
- El vaso de agua conduce solo si tiene dos electrodos conectados y sumergidos y el nivel alcanza el umbral configurado; su resistencia varía con la profundidad de los electrodos y el nivel.
- Que el circuito esté cerrado; si hay un interruptor abierto, la consola lo indica y no circula corriente, pero la simulación **sigue activa** para que puedas cerrarlo y ver el efecto al instante.
- Que no haya un **capacitor en serie**: en corriente continua se carga y después se comporta como un circuito abierto, por lo que el LED permanece apagado y la consola lo explica. Un capacitor conectado en paralelo no afecta al circuito en serie.
- Que no haya un cortocircuito directo entre el positivo y el negativo de la fuente.
- Que el LED no esté puenteado por un cable y que la resistencia no esté puenteada.
- Que el LED esté polarizado correctamente: corriente de ánodo (A) a cátodo (K). Si está invertido, la consola indica cómo corregirlo (intercambiar los cables del LED) y en el lienzo aparece el botón **Corregir polaridad**, que intercambia el ánodo y el cátodo y vuelve a simular.
- Que el LED tenga una resistencia limitadora en serie, salvo que se conecte directamente a una fuente cuya tensión no supere la del LED o cuya limitación de corriente esté por debajo del máximo del LED; en esos casos no se advierte de daño.
- Que la corriente no supere el máximo del LED (20 mA); si se excede, avisa de que el LED podría dañarse e indica la resistencia mínima necesaria.
- Que la resistencia no supere su potencia máxima (0,25 W); si se excede, avisa de que podría sobrecalentarse e indica cómo reducir la corriente.
- Que la corriente demandada no supere el límite configurado en la fuente de poder; si lo supera, la fuente entra en limitación, el LED se enciende con menos intensidad y la consola lo advierte.

Si todo es correcto calcula `I = (V − Vf) / R`, donde Vf es la tensión directa del color del LED y R el valor actual de la resistencia, muestra el resultado en el lienzo y enciende el LED con su color. Los cables del camino recorrido se animan con guiones que se desplazan en el sentido real de la corriente. En caso contrario deja el LED apagado y explica el problema en la consola. Cualquier cambio estructural en el circuito apaga el LED y exige volver a pulsar PLAY.

Con un **transistor NPN** el motor simula un interruptor: exige que la base se polarice a través de una resistencia desde el positivo y que el emisor se conecte al negativo. Si conduce, el colector-emisor se comporta como un interruptor cerrado y el LED se alimenta a través de una resistencia de colector, calculando `I = (V − Vf − Vce) / Rc` con `Vce ≈ 0,2 V`. También comprueba la corriente máxima del LED y la potencia disipada en las resistencias de base y colector.

- **Divisor de base:** si hay una resistencia de la base al negativo (además de la de base al positivo), se calcula `Vbase = V × Rdown / (Rup + Rdown)`. Si no supera `Vbe ≈ 0,7 V`, el transistor queda en corte. Es el comportamiento del típico **circuito de alarma**: con el cable intacto el LED está apagado y, al cortar la conexión de esa resistencia al negativo, la base sube por `Rup` y el LED se enciende.
- **LED sin resistencia de colector:** se admite el LED conectado directamente entre el positivo y el colector. En ese caso la corriente queda limitada por la ganancia del transistor, `Ic ≈ β · Ib` con `β = 100`; si supera los 20 mA del LED se advierte de corriente excesiva y se sugiere añadir `Rc` o aumentar la resistencia de base.

En el **vaso de agua** solo se conectan dos electrodos a la vez. La resistencia efectiva se calcula a partir de su profundidad: `R = Rbase × (0,5 / profundidad media)`, de modo que los electrodos más profundos ofrecen menos resistencia. La consola indica la profundidad usada y la resistencia estimada.

En el **potenciómetro** el cursor reparte la resistencia total: entre el extremo 1 y el cursor `R = Rtotal × p`, y entre el cursor y el extremo 2 `R = Rtotal × (1 − p)`, donde `p` es la posición del cursor (0–100 %). Si se conectan sus tres terminales, la consola indica que en esta versión se simula como reóstato y pide dejar un extremo libre.

El **zumbador** se simula como una carga resistiva. Conectado entre el positivo y el negativo de la fuente calcula `I = V / Rinterna`; en serie con el LED usa la misma corriente del circuito. Suena si `1 mA ≤ I ≤ 30 mA`; fuera de ese rango avisa de corriente insuficiente o excesiva. También puede sustituir al elemento resistivo en el circuito en serie con el LED.

## Separación de capas

- **Topología eléctrica:** [electrical-nodes.ts](src/circuit/model/electrical-nodes.ts) agrupa los terminales en nodos eléctricos usando únicamente `componente:pin` de origen y destino. El ID del cable nunca interviene en la conectividad; solo identifica la conexión (y sirve de referencia para la animación de corriente).
- **Identidad de conexiones:** [edge-id.ts](src/circuit/connections/edge-id.ts) genera y normaliza los IDs de los cables a partir de sus terminales reales de forma determinista, conservando el orden de los cables.
- **Validación de topología:** [topology.ts](src/circuit/validation/topology.ts) expone `validateTopology({ nodes, edges })`, un motor independiente del editor visual que detecta cables inválidos o duplicados, terminales flotantes, ausencia de fuente, cortocircuitos y circuitos abiertos.
- **Análisis eléctrico:** [electrical-analysis.ts](src/simulation/analog/electrical-analysis.ts) concentra el comportamiento eléctrico (polarización, conducción, tensiones, corrientes y estados de los componentes). `analyzeElectricalCircuit({ nodes, edges })` devuelve `ElectricalAnalysis`, que añade la validación de topología, el estado individual de cada componente y la solución matemática. [dc-simulator.ts](src/simulation/analog/dc-simulator.ts) se mantiene como fachada compatible con `simulateCircuit`.
- **Resolución matemática:** [circuit-solver.ts](src/simulation/analog/circuit-solver.ts) resuelve circuitos de corriente continua mediante análisis nodal modificado (matrices con pivoteo parcial), incluyendo resistencias en serie/paralelo, divisores de tensión, fuentes múltiples, ramas y LEDs modelados como diodos ideales con iteración de estados. Verifica la ley de Ohm, KCL, KVL, consistencia entre nodos/componentes/ramas y el balance de potencia dentro de `solution.checks`. Clasifica el resultado con `solution.status` (`unique`, `inconsistent`, `indeterminate`, `ill-conditioned`, `no-reference`, `non-convergent`, `unsupported`, `invalid`) y solo devuelve componentes y tensiones cuando la solución es única y supera todas las comprobaciones.
- **Diagnósticos coherentes:** [diagnostics.ts](src/simulation/diagnostics.ts) integra los diagnósticos de las tres capas con etiquetas `Topología:` y `Solucionador:` en la consola, distinguiendo advertencias de errores. El validador estructural informa de la integridad de las conexiones; el solucionador es la autoridad sobre valores matemáticos; y los mensajes clásicos de simulación se conservan al final. Un componente desconectado genera advertencias (sin invalidar el resultado), una fuente incompatible invalida la solución y los componentes no soportados se identifican explícitamente sin contradecir el motor clásico.
- **Representación visual:** [wire-routing.ts](src/circuit/wire-routing.ts) y [WireEdge.tsx](src/components/edges/WireEdge.tsx) calculan los cruces y dibujan arcos y puntos de unión sin influir en la topología.

### Limitaciones del solucionador nodal

- Modela corriente continua estacionaria con resistencias, zumbador, potenciómetro, vaso de agua en estado conductor y fuentes de tensión ideales. No incluye fuentes de corriente ni dependientes, inductores, régimen alterno, transitorios ni análisis de pequeña señal.
- El **capacitor** se trata como circuito abierto en DC (se informa con el diagnóstico `model-limitation`). El **transistor NPN** no tiene modelo lineal: el solucionador devuelve `status: 'unsupported'` en lugar de aproximarlo.
- Los **LEDs** son diodos ideales con tensión directa `Vf` fija, sin resistencia directa, fuga inversa ni ruptura. Su estado se resuelve por iteración con tolerancia configurable, límite de iteraciones y detección de ciclos; si no converge, devuelve `non-convergent` sin resultados eléctricos.
- La referencia es el negativo de la primera fuente. Los nodos o islas sin camino conductor hasta esa referencia se reportan como `floating-node` con estado `indeterminate`.
- Las fuentes ideales en paralelo con igual tensión producen un sistema redundante (`singular-matrix`, `indeterminate`); con tensiones distintas producen un sistema incompatible (`incompatible-sources`, `inconsistent`).
- Se rechazan matrices mal condicionadas por encima de `maxConditionNumber`, valores de resistencia no positivos y cualquier solución que no supere las tolerancias de las leyes físicas. Las opciones (`lawTolerance`, `pivotTolerance`, `consistencyTolerance`, `maxConditionNumber`, `maxIterations`, `convergenceTolerance`) son configurables por llamada.
- En el potenciómetro, un tramo con resistencia cero (cursor en un extremo) se limita a 1 nΩ como salvaguarda numérica y se avisa con `model-limitation`.
- El editor sigue usando `simulateCircuit` (motor clásico); el solucionador nodal se expone en `analyzeElectricalCircuit(...).solution` y puede invocarse directamente.

## Estructura

```
src/
├── app/                # composición y layout de la aplicación
├── components/
│   ├── editor/         # lienzo de trabajo
│   ├── library/        # biblioteca de componentes
│   ├── properties/     # panel de propiedades
│   └── simulation/     # consola de simulación
├── circuit/            # catálogo de componentes, pines y propiedades eléctricas
├── simulation/         # motor DC simplificado y tipos de simulación
├── store/              # estado global (Zustand)
├── styles/             # estilos globales y tema oscuro
├── types/              # tipos compartidos
└── main.tsx
tests/                  # pruebas unitarias
```

## Próximo sprint

Sprint 5: consolidar la interfaz, ampliar los diagnósticos y completar las pruebas.
