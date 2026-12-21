# Cuatro Peso Hub

Biblioteca de escritorio para Windows 10 y 11 de 64 bits. Incluye Melodia, Pixora, Diálogos de Terraria, Subtoma, Remova y Vocalia en una sola ventana. Puedes mover pestañas, guardar favoritos y añadir accesos locales.

## Usar el Hub

1. Abre [la última versión](https://github.com/ElNico0/Cuatro-Peso-Hub/releases/latest) y descarga el ZIP de Windows con el número de versión más alto que tenga un índice correspondiente.
2. Extrae toda la carpeta en una ubicación con permisos de escritura.
3. Ejecuta **Cuatro Peso Hub.exe** desde la raíz. El motor ya está incluido. Windows puede mostrar varias entradas con ese nombre, además de los programas de conversión que se estén usando.

En **Ajustes → Actualizaciones**, pulsa **Buscar actualizaciones** o activa **Buscar al iniciar**. La comprobación automática es opcional. Cuando haya una versión nueva, descarga el paquete, guarda tus proyectos y confirma **Instalar y reiniciar**. Si cierras sin confirmar tendrás que volver a descargarlo.

La actualización comprueba el repositorio, el tamaño, el SHA-256 publicado por GitHub y el manifiesto del paquete. El programa no lleva firma digital de Windows. Quien controla las publicaciones de este repositorio controla las actualizaciones. Protege la rama principal, el acceso a la cuenta y los permisos de publicación.

A partir de la v1.0.2 el actualizador descarga un índice pequeño, compara cada archivo con la última versión y solicita solo los segmentos comprimidos que hacen falta. Funciona aunque te saltes versiones. El ZIP completo sigue disponible para las instalaciones nuevas. Si una red bloquea las descargas parciales, el Hub se detiene y te avisa antes de consumir el paquete completo.

Las actualizaciones no conservan respaldos. Los archivos que cambian se mueven temporalmente durante la instalación y se retiran al terminar. Los proyectos adicionales de `apps`, los modelos y el perfil se guardan por separado. Las versiones anteriores a 1.0.2 siguen usando su antiguo actualizador hasta la primera migración.

## Cuatro Peso Vocalia

### Ultra y aceleración local

En **Vocalia → Gestionar IA → Modelos** instala **Ultra · BS-RoFormer SW**. Descarga 756,3 MB de pesos y, si hace falta, 15,9 MB de ONNX Runtime compartidos con Profesional. En el estudio elige **Detallada** para usar un solapamiento del 50 %. Obtendrás seis pistas de bajo, batería, otros, voces, guitarra y piano. La separación varía según la mezcla.

En **Motores y dependencias** revisa las gráficas detectadas, su VRAM dedicada y la RAM total y libre. El menú de procesamiento se aplica a Ultra y Profesional. Con **Probar motor** se ejecuta un bloque sintético sin abrir una canción. Puede tardar varios minutos. Si falla, copia el mensaje del diagnóstico. Puedes mantener CPU o probar otro motor.

| Motor | Uso en Windows x64 |
|---|---|
| CPU | Disponible con el motor nativo. Puede tardar más que la canción. |
| DirectML | Incluido con el motor nativo. Usa el adaptador DXGI con mayor VRAM dedicada. Ultra usa una exportación adaptada para DirectML. |
| CUDA | Paquete opcional con PyTorch 2.9.1 y CUDA 12.8, aproximadamente 2,90 GB de descarga. Requiere una NVIDIA y un controlador compatibles. |
| ROCm | Paquete opcional para Windows 11 con PyTorch 2.9.1 y ROCm 7.2.1, aproximadamente 2,22 GB de descarga. Revisa la [matriz de AMD](https://rocm.docs.amd.com/projects/radeon-ryzen/en/docs-7.2.1/docs/compatibility/compatibilityrad/windows/windows_compatibility.html) y el controlador indicado para esa versión. El botón permanece desactivado para la RX 7600. |

**Automático** prioriza CUDA y después ROCm cuando ya se instalaron y validaron. Para Ultra puede usar DirectML con al menos 5 GiB de VRAM. Para Mega 53 exige antes una prueba manual satisfactoria de DirectML en esa sesión. Si falla la GPU durante la separación se reintenta en CPU y se muestra el diagnóstico. La elección manual mantiene el motor seleccionado y muestra el error si falla.

Los botones de instalación incluyen automáticamente las bibliotecas del motor elegido y prueban una operación en la GPU. Reserva espacio adicional para descomprimir los paquetes. El controlador de la gráfica se gestiona por separado. El asistente de Visual C++ x64 se ofrece cuando faltan DLL del sistema. Si lo marcas, Windows te pedirá completar la instalación. Puedes quitar CUDA y ROCm individualmente sin modificar Python del sistema ni los controladores. Visual C++ es compartido por otras aplicaciones y se administra desde Windows.

### Profesional · Mega 53

1. Instala **Profesional** para localizar instrumentos concretos. Su descarga de 1,42 GB comparte el motor de Ultra. Se recomiendan unos 9 GiB de RAM libre más la memoria de las pistas.
2. Elige manualmente entre 53 categorías o usa **Detectar instrumentos**. Se analizan hasta tres fragmentos de unos tres segundos y se sugieren las categorías con señal destacada. Un instrumento breve o suave puede pasar inadvertido. Los resultados son estimaciones. Revisa las sugerencias antes de separar.
3. Usa el buscador y las familias para elegir las pistas. **Rápida** procesa menos bloques. **Detallada** solapa la mitad de cada bloque. La primera carga puede superar un minuto y el proceso completo en CPU puede durar mucho más que la canción. Seleccionar menos pistas reduce el consumo de memoria del editor. En ONNX Runtime se calculan todas las salidas por bloque.
4. Pulsa **Separar pistas**. Las categorías pueden solaparse. Si eliges batería y bombo, por ejemplo, puedes terminar escuchando el bombo dos veces. Usa Solo para comparar y M para silenciar. Para reconstruir la mezcla original utiliza Multipista. Las 53 categorías incluyen voz principal, coros y voces en conjunto. No recuperan una pista independiente de cada cantante ni de cada instrumento idéntico.

### Modos ligeros

En **Gestionar IA** puedes instalar o desinstalar cada modelo. El motor de 11,2 MB se comparte entre los modelos ligeros. Se elimina al quitar el último. Remova y las canciones guardadas se conservan por separado. Una vez instalado el modelo, el procesamiento funciona sin conexión en tu equipo.

| Modelo opcional | Descarga sin motor | Qué separa |
| --- | ---: | --- |
| Multipista | 136,4 MB | Voces, batería, bajo, guitarra, piano y otros |
| Voz e instrumental | 29,7 MB | Dos pistas con el modelo clásico |
| Principal y coros | 52,8 MB | Divide las voces en dos grupos. Requiere uno de los modos anteriores |

1. Elige el modo y, si quieres, activa **Separar voz principal y coros**. Abre una canción en MP3, WAV, FLAC u OGG. Pulsa **Separar pistas**. Puedes cancelar el proceso o usar otra pestaña del Hub.
2. Pulsa **Solo** para escuchar una pista o **M** para silenciarla. También puedes ajustar su volumen y hacer clic en la onda para buscar un instante.
3. En **Melodía de**, selecciona una pista o el grupo de guitarra, piano y otros. **Extraer melodía** estima la línea predominante en el audio seleccionado. Pulsa **Solo** en Melodía para escucharla. Empieza silenciada para evitar duplicar sonidos en la mezcla. Una nueva extracción sustituye a la anterior.
4. En **Separar por tramos**, selecciona la pista original. Sitúa el reproductor donde empieza una intervención, pulsa **Inicio** y repite con **Fin** en el punto de salida. Elige crear una pista o una existente y pulsa **Mover tramo**. Puedes reunir fragmentos del mismo intérprete y deshacer los últimos ocho movimientos. Si cambias la fuente de la melodía, vuelve a extraerla para reflejar los cambios.
5. Elige WAV de 16 bits o MP3 de 320 kbps. **Guardar** y **Guardar pistas en ZIP** exportan las pistas a su volumen original. **Guardar mezcla** respeta los volúmenes, Solo y los silencios. Exporta antes de cerrar, cambiar de canción o volver al original.

El proceso en CPU puede tardar varias veces la duración de la canción. Los archivos mono o estéreo de hasta 512 MB se decodifican en memoria y las pistas completas consumen RAM adicional. La calidad depende de la mezcla. Los instrumentos fuera de las categorías del modelo quedan agrupados en Otros. Una pista puede estar casi en silencio si el instrumento no suena. No se identifican personas ni se aíslan de forma fiable voces simultáneas. La melodía es una estimación de audio que puede cambiar de instrumento.

## Remova

Abre **Remova** y elige **Ahora no**, **Lite** o **Completo**. La primera instalación requiere conexión. Lite descarga 15,8 MB y Completo 187,2 MB, incluido el motor compartido de 11,2 MB. El motor se descarga una sola vez. Cada archivo se valida con SHA-256 y se guarda en `%APPDATA%\Cuatro Peso Hub\Remova`.

Arrastra una foto, pégala o pulsa **Abrir imagen**. El recorte se calcula en el equipo y se puede retocar antes de guardar PNG o WebP. El fondo de vista previa no se exporta. La máscara se estima a 320 × 320 y se aplica a las dimensiones originales. La herramienta admite hasta 24 megapíxeles y 12 000 píxeles por lado. El pelo fino, los objetos translúcidos y las escenas con muchos sujetos pueden necesitar corrección.

Usa la rueda sobre la imagen o las teclas `+` y `-` para ampliar la vista hasta el 1600 %. Para moverte sin pintar, mantén pulsada la barra espaciadora y arrastra, arrastra con el botón central o activa **Mover**. Pulsa `0` o **Ajustar** para regresar a la vista inicial. El zoom no modifica la resolución de salida.

En **Gestionar IA** puedes instalar el otro modelo y desinstalar cualquiera de los dos. Quitar el último también retira el motor de IA. Las imágenes exportadas quedan intactas.

## Publicar una actualización

```powershell
git add .
git commit -m "Describe aquí el cambio"
git push origin main
```

Un push a `main` activa [Publicar Cuatro Peso Hub](https://github.com/ElNico0/Cuatro-Peso-Hub/actions/workflows/publicar.yml). Copia el contenido del proyecto, incluida la carpeta `.github`, en tu clon local. Mantén tu instalación de Windows fuera del repositorio. El flujo prueba el código en Windows y Linux, descarga y comprueba las dependencias, compila, empaqueta, comprueba la extracción y publica en Releases. Usa el token temporal de GitHub Actions. No requiere tokens en el Hub.

### Un solo Release para las actualizaciones

La primera ejecución crea automáticamente la etiqueta y el Release de arranque `v1.0.5` definidos en `publicacion.json`. Los Hub anteriores necesitan ese paso para migrar. Si ya hay versiones posteriores disponibles, después de instalar la base vuelve a buscar actualizaciones.

En los siguientes pushes basta con cambiar el código. Actions asigna el siguiente número disponible, compila y sube al mismo Release el ZIP de Windows y después su índice, por ejemplo `Hub-indice-v1.0.6.json`. El actualizador busca la pareja válida con la versión más alta. Los archivos originales de arranque, incluido `Hub-indice.json`, se conservan. No sustituyas un ZIP por otro de una compilación distinta.

El código actual está en main. Los enlaces de código fuente creados por GitHub en el Release base corresponden al commit de la etiqueta inicial. Los archivos de versiones sucesivas se acumulan en el Release. Si se activa la inmutabilidad, si se alcanzan 950 archivos o si se desactiva `reutilizarRelease`, el flujo publica una nueva etiqueta automáticamente. El actualizador consulta únicamente publicaciones públicas estables. Para comenzar otro canal elige en `etiquetaBase` un número mayor que todos los publicados.

Si falla el paso de publicación revisa Actions y el permiso de escritura de contenidos del repositorio. Evita crear la etiqueta a mano durante una compilación. No subas `dist`, el ejecutable ni los pesos de la IA al repositorio.

## Compilar en un equipo de desarrollo

Usa Go 1.26, Node.js 24, Python 3.11 o posterior y curl. En la raíz del proyecto ejecuta lo siguiente.

```powershell
npm ci --prefix build --ignore-scripts
python build/package.py
```

El ZIP se crea en `dist`. El empaquetador valida los hashes de Electron, FFmpeg, Deno y yt-dlp. Los archivos descargados se reutilizan desde `.cache`. Puedes configurar `HUB_REPO` y `HUB_VERSION` antes de compilar. La compilación de GitHub emplea el repositorio del flujo. Para trabajar en el código consulta [la guía técnica](codigo/README.md).

## Licencias

El [código original del Hub](LICENSE) se distribuye bajo MIT. Los componentes externos, fuentes, fotografías y marcas conservan sus propias condiciones. Antes de redistribuir, revisa [las licencias de la interfaz](codigo/licencias), [las de Melodia](apps/melodia/licencias), las de Pixora y las de los archivos integrados. Usa únicamente medios que tengas autorización para descargar y compartir.
