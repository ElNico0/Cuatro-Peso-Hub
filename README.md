# Cuatro Peso Hub

Biblioteca de escritorio para Windows 10 y 11 de 64 bits. Incluye Melodia, Pixora, Diálogos de Terraria, Subtoma, Remova y Vocalia en una sola ventana. Puedes mover pestañas, guardar favoritos y añadir accesos locales.

## Usar el Hub

1. Abre [la última versión](https://github.com/ElNico0/Cuatro-Peso-Hub/releases/latest) y descarga el ZIP cuyo nombre termina en `Windows-x64.zip`.
2. Extrae toda la carpeta en una ubicación con permisos de escritura.
3. Ejecuta **Cuatro Peso Hub.exe** desde la raíz. El motor ya está incluido. Windows puede mostrar varias entradas con ese nombre, además de los programas de conversión que se estén usando.

En **Ajustes → Actualizaciones**, pulsa **Buscar actualizaciones** o activa **Buscar al iniciar**. La comprobación automática es opcional. Cuando haya una versión nueva, descarga el paquete, guarda tus proyectos y confirma **Instalar y reiniciar**. Si cierras sin confirmar tendrás que volver a descargarlo.

La actualización comprueba el repositorio, el tamaño, el SHA-256 publicado por GitHub y el manifiesto del paquete. El programa no lleva firma digital de Windows. Quien controla las publicaciones de este repositorio controla las actualizaciones. Protege la rama principal, el acceso a la cuenta y los permisos de publicación.

A partir de la v1.0.2 el actualizador descarga un índice pequeño, compara cada archivo con la última versión y solicita solo los segmentos comprimidos que hacen falta. Funciona aunque te saltes versiones. El ZIP completo sigue disponible para las instalaciones nuevas. Si una red bloquea las descargas parciales, el Hub se detiene y te avisa antes de consumir el paquete completo.

Las actualizaciones no conservan respaldos. Los archivos que cambian se mueven temporalmente durante la instalación y se retiran al terminar. Los proyectos adicionales de `apps`, los modelos y el perfil se guardan por separado. Las versiones anteriores a 1.0.2 siguen usando su antiguo actualizador hasta la primera migración.

## Cuatro Peso Vocalia

Al abrir Vocalia puedes elegir **Ahora no** o descargar la IA opcional de 40,9 MB. La instalación incluye el modelo KUIELab MDX-Net y su motor. Después funciona sin conexión. El audio se procesa en tu equipo. Desde **Gestionar IA → Desinstalar** puedes quitar ambos archivos sin afectar a Remova ni a las canciones exportadas.

1. Arrastra una canción en MP3, WAV, FLAC u OGG o pulsa **Elegir audio**.
2. Pulsa **Separar pistas**. Deja abierta la pestaña mientras usas el resto del Hub. Según el procesador, la separación puede tardar más que la duración de la canción. Puedes cancelar el proceso.
3. Pulsa **Solo** en Voz o Instrumental para escuchar una pista. Pulsa de nuevo para escuchar ambas. Ajusta los volúmenes a tu gusto.
4. Elige WAV de 16 bits o MP3 de 320 kbps. **Guardar** exporta una pista a su volumen original. **Guardar mezcla** respeta el volumen y el modo Solo.

Se admite audio mono o estéreo de hasta 512 MB. La memoria necesaria depende de su duración. En canciones con coros, reverberación o voces superpuestas pueden quedar restos de sonido en ambas pistas.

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

La versión de partida es **v1.0** (1.0.0). El flujo asigna `v1.0.N`, donde N es el número de ejecución de ese flujo. La primera ejecución genera v1.0.1. La numeración puede saltar si falla una ejecución. Varios commits en un mismo push generan una sola versión. Si ya existe una etiqueta, el flujo evita sobrescribirla. Para iniciar otra ejecución desde GitHub usa **Actions → Publicar Cuatro Peso Hub → Run workflow** sobre main.

Si no aparece una nueva versión, revisa la ejecución en Actions y confirma que Releases contiene el ZIP para Windows y `Hub-indice.json`. El índice se genera junto al ZIP. No modifiques el ZIP después de publicarlo. Los ZIP automáticos del código fuente no son paquetes instalables. Las publicaciones privadas y las versiones preliminares no están habilitadas para el actualizador.

## Compilar en un equipo de desarrollo

Usa Go 1.26, Node.js 24, Python 3.11 o posterior y curl. En la raíz del proyecto ejecuta lo siguiente.

```powershell
npm ci --prefix build --ignore-scripts
python build/package.py
```

El ZIP se crea en `dist`. El empaquetador valida los hashes de Electron, FFmpeg, Deno y yt-dlp. Los archivos descargados se reutilizan desde `.cache`. Puedes configurar `HUB_REPO` y `HUB_VERSION` antes de compilar. La compilación de GitHub emplea el repositorio del flujo. Para trabajar en el código consulta [la guía técnica](codigo/README.md).

## Licencias

El [código original del Hub](LICENSE) se distribuye bajo MIT. Los componentes externos, fuentes, fotografías y marcas conservan sus propias condiciones. Antes de redistribuir, revisa [las licencias de la interfaz](codigo/licencias), [las de Melodia](apps/melodia/licencias), las de Pixora y las de los archivos integrados. Usa únicamente medios que tengas autorización para descargar y compartir.
