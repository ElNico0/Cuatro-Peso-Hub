# Cuatro Peso Hub

Aplicación de escritorio para Windows x64. Go integra los módulos, el catálogo y el perfil. Electron 45.8.2 presenta una interfaz con HTML, CSS y JavaScript locales. La librería de aplicaciones funciona sin cuentas y sin servidor central.

## Compilar en Windows

Instala Go 1.26 o posterior para x64. Cierra el Hub y ejecuta `compilar.bat` en esta carpeta. El script ejecuta las pruebas y genera o reemplaza el ejecutable junto a las carpetas `apps` y `motor`. Las dependencias de Go están en `vendor`. No se necesita Node ni un compilador de C para el Hub.

Desde una terminal en esta carpeta puedes compilar para Windows con estos comandos de PowerShell.

```powershell
go test -buildvcs=false -mod=vendor ./...
$env:GOOS="windows"
$env:GOARCH="amd64"
$env:CGO_ENABLED="0"
go build -mod=vendor -buildvcs=false -trimpath -ldflags="-H=windowsgui -s -w" -o "../Cuatro Peso Hub.exe" .
```

Para probar la interfaz en Linux, genera el binario con `go build -buildvcs=false -mod=vendor -o ../hub-dev .` y ejecuta `../hub-dev`. Abre la dirección que aparece en la terminal y detén el servidor con Ctrl+C. Este modo usa xdg-open, admite pegar rutas y sirve para desarrollar la interfaz. Melodia y el selector nativo requieren Windows.

## Motor portátil

La distribución de Windows incluye el motor completo. El ZIP de fuentes incluye el código que controla la ventana en `motor/resources/app` y omite los binarios de Electron y de las herramientas multimedia. Para modificar el programa con el mínimo de pasos usa el código incluido en el paquete para Windows.

Para crear el paquete completo usa el proyecto de GitHub y ejecuta `npm ci --prefix build --ignore-scripts` y `python build/package.py` desde la raíz del proyecto. La distribución de Windows ya trae el motor dentro de `motor/Cuatro Peso Hub.exe`. Abre el ejecutable de la raíz. La copia de la carpeta motor necesita la sesión creada por el iniciador.

El script compilar.bat permite probar cambios de Go en una copia local del paquete de Windows. Para distribuir una versión con los recursos y metadatos de ambos ejecutables usa el empaquetador del repositorio. El Hub y el motor llevan la misma identidad visual y Windows puede mostrar varias instancias.

## Actualizaciones

En Ajustes puedes buscar versiones y activar la comprobación al inicio. La consulta utiliza la API pública de GitHub. Cada descarga exige una versión estable más reciente y el ZIP de Windows x64 de ese repositorio, con el tamaño y el SHA-256 que publica GitHub. El instalador comprueba el manifiesto y las rutas. La integridad depende de la cuenta, los permisos del repositorio y GitHub. El binario se distribuye sin firma de Windows.

El empaquetador añade a Releases `Hub-indice.json`. Cada entrada guarda la ruta, el tamaño, la posición en el ZIP, la longitud comprimida y el SHA-256 del archivo final. El cliente compara los archivos locales y solicita intervalos HTTP con respuesta 206. Cada intervalo se descomprime por separado. Un servidor que envía todo el archivo queda rechazado. Al actualizar Electron, revisa también el identificador de su recurso de Windows. Se mantiene el de la compilación 1.0.1 mientras el motor permanezca idéntico.

El auxiliar de Windows aplica los archivos verificados al cerrar la ventana. Mueve temporalmente las piezas sustituidas para poder revertir un error de instalación. Al terminar no conserva copias de la versión anterior. Solo se retiran archivos obsoletos presentes en el inventario de la instalación anterior cuyo contenido siga intacto. Mantén tus modificaciones en un clon de Git separado.

Remova se encuentra en `codigo/remova` para mantener la compatibilidad con el instalador 1.0.1. Su interfaz y el código de ONNX Runtime Web se integran al compilar. Los modelos y el binario WASM se descargan bajo demanda con las rutas, tamaños y SHA-256 de `ai.go`. Consulta las licencias y la atribución en `remova/AVISOS.md`.

El iniciador Go conserva el servidor local mientras la ventana está abierta. El motor recibe una dirección local de un solo uso por el entorno del proceso hijo. Se deshabilita la integración de Node en las vistas y se limita la navegación al origen de esta sesión. Las descargas de medios públicos siguen a cargo del módulo Go. El perfil del Hub se conserva en la misma carpeta que en la versión 2.0.

## Accesos externos opcionales sin recompilar

Elige **Desarrollo → Crear proyecto** para generar el ejemplo. También puedes crear una carpeta en `apps` con un nombre único de hasta 64 caracteres. Empieza con una letra ASCII o número y usa letras ASCII, números, guiones o guiones bajos. Mantén el identificador estable para preservar los favoritos. El título que se muestra al usuario sí admite espacios y tildes.

Para una aplicación llamada «Mis notas» puedes usar una carpeta `apps/mis-notas` y este archivo `app.json` codificado en UTF-8.

```json
{
  "name": "Mis notas",
  "entry": "index.html",
  "description": "Anota ideas y tareas.",
  "category": "Productividad",
  "version": "1.0.0",
  "icon": "notebook-pen"
}
```

- Se requieren `name` y `entry`. La ruta de inicio debe apuntar a un archivo local .exe, .html o .htm dentro del paquete. Para un programa de escritorio puedes usar `bin/MisNotas.exe`. Conserva sus dependencias en la misma estructura. El Hub no interpreta líneas de comandos.
- Los campos de texto admiten texto plano. La versión identifica cada edición del paquete. El Hub muestra los cambios al volver a leer el catálogo.
- Puedes usar los iconos audio-lines, layers, message-square-text, app-window, music, image, video, wrench, gamepad-2, code-xml, brush, box, puzzle, type y notebook-pen.
- Opcionalmente añade `cover.webp` para la tarjeta y `banner.webp` para la portada, con proporciones aproximadas de 2.25 a 1 y 3 a 1. También se admiten .jpg y .png de hasta 12 MiB por archivo. Reserva la izquierda del banner para el texto. El carrusel usa hasta ocho programas con imagen.
- Pulsa **Actualizar biblioteca** o reinicia el Hub. Si falta el archivo o el manifiesto está dañado, la aplicación queda fuera del catálogo y se muestra un aviso.

No incluyas contraseñas ni rutas privadas en los proyectos compartidos. Cada aplicación es independiente y puede acceder a los recursos que le permita el sistema operativo. Revisa los programas externos antes de abrirlos.

## Dónde cambiar el código

| Archivo | Función |
| --- | --- |
| ui/index.html, ui/hub.css, ui/hub.js | Interfaz, colores, animaciones y navegación |
| ui/icons.svg y ui/logo.webp | Iconos y foto original |
| logo_windows_amd64.syso | Icono de Windows compilado a partir de ui/logo.ico |
| catalog.go | Lectura de manifiestos, acciones y persistencia |
| main.go | Recursos embebidos y API de sesión en la interfaz local |
| platform_windows.go | Ventana, selector de archivos y apertura de aplicaciones |
| plantilla/index.html | Base que se copia al crear un proyecto |
| catalog_test.go | Pruebas del catálogo, perfil y aislamiento de solicitudes |

Vuelve a compilar al modificar el código del Hub o la plantilla incorporada. Los cambios en paquetes de apps se detectan sin recompilar. La plantilla solo se aplica a proyectos nuevos.


## Vocalia

Ultra y Profesional utilizan pro.js y el proceso auxiliar integrado de pro.go y pro_ort.go. El motor nativo usa la API C v23 de ONNX Runtime. Recibe 131072 muestras estéreo por bloque a 44100 Hz. Devuelve las energías de 6 o 53 categorías y solo las formas de onda solicitadas. La interfaz funde un 12,5 % o un 50 % de cada bloque. Para la prueba de desarrollo en Linux x64 se usa el motor de CPU de Linux. La compilación Windows incluye detección DXGI y ejecución DirectML opcional.


Los entornos CUDA y ROCm se instalan en el perfil y se activan después de una prueba de GPU. `motors.go` extrae los paquetes verificados de `motor_packages.go` en una carpeta temporal. `accelerator.py` usa los pesos ONNX de los dos modelos y el mismo protocolo binario que la API C. Las matrices de cada exportación siguen un orden específico. Al cambiar el modelo comprueba el número de bandas, el orden de matrices y la salida de audio frente a la API C. Al cambiar las bibliotecas cambia también el sufijo versionado de motorDir. Para las pruebas finales usa una máquina Windows por proveedor con sus controladores, prueba la instalación, Probar motor, separación, cancelación, prueba sin conexión y desinstalación.

La interfaz está en `vocalia/`. `demucs.js` recibe bloques estéreo de 343 980 muestras a 44,1 kHz y funde 44 100 muestras entre predicciones sucesivas de HT-Demucs 6s. El ajuste de reconstrucción se suma a Otros para que las pistas a volumen unitario recuperen la entrada. En `worker.js`, KUIELab A separa voces en el modo clásico. El complemento UVR Karaoke 2 procesa la pista vocal de cualquiera de los dos modos y estima los coros. La diferencia da la voz principal.

`melody.js` estima una frecuencia fundamental predominante y filtra sus armónicos en ventanas estéreo de 4096 muestras. El resultado es una pista de audio adicional. Los tramos se desplazan sin cambiar el tiempo de la canción. `archive.js` crea un ZIP local con nombres UTF-8. El WAV se genera en la interfaz y `melodia/vocalia.go` convierte PCM estéreo a MP3 mediante FFmpeg. Para probar MP3 en Linux usa un ejecutable ffmpeg en apps/melodia/bin.

Los dos gestores en `ai.go` usan carpetas independientes dentro del perfil. La interfaz de Vocalia reutiliza los scripts de ONNX Runtime de Remova, pero instala su propia copia de WASM bajo demanda. Consulta `vocalia/AVISOS.md` para ver las fuentes del modelo y de la portada.

## Herramientas integradas

La distribución de fuentes omite los binarios auxiliares de terceros. Para convertir audio o video copia la carpeta apps/melodia/bin completa del ZIP de Windows en la misma ubicación. También puedes editar el código directamente en la distribución de Windows. Las pruebas de Go y la compilación del Hub funcionan sin estos binarios.

- main.go e internal.go controlan la sesión local. Una entrada de un solo uso establece la cookie de sesión. Las vistas internas requieren una solicitud de marco. El modo de desarrollo para Linux imprime esa entrada una sola vez en la terminal.
- melodia/ es un paquete de Go importado directamente por el Hub. Su interfaz está en melodia/ui. Se compila junto al Hub, sin ejecutable ni servidor independiente.
- modules/*.inc contienen los documentos HTML, CSS y JavaScript integrados mediante go:embed. Ábrelos en el editor como HTML. Edita esos archivos directamente y vuelve a ejecutar compilar.bat. La sección de desarrollo del Hub crea accesos externos, no módulos integrados.
- pixora-src incluye los archivos auxiliares del motor, sus dependencias y su código C. Si modificas pixels.c recompila con Zig según compilar-wasm.sh y sustituye la cadena Base64 del motor anterior en modules/pixora.inc por la del nuevo pixels.wasm.
- ui/hub.js gestiona las pestañas y la biblioteca. ui/hub.css contiene los temas y animaciones. Las portadas y los nombres se leen desde apps. Conserva los identificadores melodia, pixora, dialogos y subtoma.
- Para añadir un módulo incorporado incluye su identificador en builtin, agrega su archivo modules/identificador.inc y crea apps/identificador/app.json con entry igual a hub:identificador. Incorpora solo módulos de confianza porque comparten el origen de la ventana. Recompila y adapta TestSession.
- Ejecuta go test -buildvcs=false -mod=vendor ./... desde codigo. El test de sesión verifica que la entrada no se reutiliza y que las herramientas rechazan navegación directa.

## Licencias

El código original de Cuatro Peso Hub y de su integración se ofrece bajo MIT. Consulta LICENSE. Las fotografías, logo del usuario, fuentes, marcas, modelos y componentes externos conservan los derechos de sus titulares. Revisa licencias, vendor, pixora-src y apps/melodia/licencias antes de redistribuir. El Hub no está afiliado a Steam, Discord ni Terraria.

## Bot y Cinema

bot.go usa la instalación local o solicita el inicio al servicio de grupo. La dirección se busca en grupo-auto.json, grupo.json y codigo/cuatro-bot/grupo.json, en ese orden. El gestor gestion.cjs ofrece tres rutas de grupo para consultar el estado, encender el bot y activar Cinema. El inicio es idempotente dentro de una instancia del gestor. El servicio local ejecuta el index.js existente y resuelve su módulo de Cinema en memoria para esa sesión. Conserva los ficheros privados en el equipo servidor. No hace falta ejecutar el antiguo actualizador de Cinema.

grupo.go crea un ZIP con el inventario de release.json después de comprobar los hashes de los archivos. El único archivo adicional es grupo.json, con el origen del servicio. El código privado y los datos de los usuarios no forman parte del inventario. Ejecuta node build/bot-grupo.cjs desde la raíz para comprobar el inicio simultáneo y el acceso de un miembro del canal sin usar Discord real.

El panel llama al gestor por una API local en 127.0.0.1, puerto 3818, con clave efímera en el PC del grupo. monitor.cjs coordina preferencias, eventos y conversiones. controles.cjs conecta los comandos y la cola en memoria. cinema/preparar.cjs comparte la codificación de los CMD y el selector nativo. Para comprobar estas funciones ejecuta node build/panel.cjs desde el directorio raíz.

## Enlace

La interfaz de enlace/ se abre dentro del Hub. enlace.go inicia una escucha TLS efímera solo en la IPv4 privada elegida, separada del servidor local del Hub. El QR usa go-qrcode (licencia en vendor/github.com/skip2/go-qrcode/LICENSE) e incluye la dirección, el secreto de invitación y la huella SHA-256 del certificado temporal. El modo Compatible conserva el último JPEG en memoria. El protocolo 2 en video.go negocia una conexión TLS bidireccional con la sesión confirmada. Live.java usa MediaCodec con entrada Surface y un solo VirtualDisplay por autorización. El visor usa WebCodecs con VP8 o H.264 Annex B y dibuja los fotogramas en un canvas. Al saturarse la cola de cuatro paquetes se solicita un fotograma clave. La app intenta ajustar la tasa de bits cuando se bloquean los envíos.

Las acciones se aceptan desde el visor local, con origen comprobado, sesión y transmisión vigentes, permiso explícito, límites de valores y una imagen reciente. Touch.java vuelve a comprobar la autorización, el tamaño de pantalla y el bloqueo antes de cada gesto. El servicio de Accesibilidad no solicita el contenido de ventanas ni las teclas. No hay comandos de consola ni acceso a ADB. Los tests de video_test.go cubren el rechazo de solicitudes fuera del visor, inválidas, antiguas o sin permiso.

El Hub reserva hasta 10 GiB por sesión compartidos entre ambos equipos, con un máximo de 100 archivos de hasta 10 GiB cada uno. Los envíos en curso cuentan para ambos límites. Eliminar un archivo de la sesión libera su espacio. Las pruebas de enlace_limits_test.go comprueban los límites, los envíos simultáneos y las transferencias interrumpidas.

Cada archivo usa un identificador aleatorio independiente del nombre. El código móvil se distribuye en la carpeta android del ZIP de fuentes.

## Segundo monitor con spacedesk

El panel en enlace/spacedesk.js usa rutas POST locales protegidas por la sesión del Hub y la comprobación del origen. No se registran en el servidor TLS del teléfono. El QR abre Google Play y no contiene secretos de Enlace. El visor oficial se comunica con el controlador directamente. Ni el MSI ni el visor se redistribuyen.

spacedesk_windows.go identifica el producto MSI por UpgradeCode, nombre y editor. Comprueba por separado el servicio, la consola y las pantallas secundarias. La instalación verifica el tamaño y SHA-256 fijados en spacedesk.go y la firma con WinVerifyTrust. El asistente de Windows se abre de forma visible. Para cambiar de versión, confirma los identificadores y la firma del MSI oficial, actualiza la URL, el nombre, tamaño, versión y hash y ejecuta las pruebas con HUB_TEST_SPACEDESK_MSI apuntando a la copia local del paquete. Las pruebas no ejecutan el instalador. El panel ofrece el sitio oficial si el paquete deja de estar disponible.

## Segundo monitor con el visor de Enlace

monitor_windows.go obtiene las pantallas extendidas con EnumDisplayMonitors y GetMonitorInfoW. La captura GDI se limita al rectángulo de la pantalla secundaria autorizada. Si cambia su geometría, se termina la transmisión. Este modo no instala controladores.
El PC autoriza una única conexión durante dos minutos. Cada imagen viaja por la sesión TLS en un mensaje de cuatro bytes de longitud en orden de red seguido del JPEG, de hasta 4 MiB. Al cerrar el visor, cambiar de sesión o detener el envío, la autorización deja de ser válida. El servidor comprueba la sesión y el token del teléfono, además del identificador de la invitación. Las pruebas utilizan una fuente de imágenes simulada.
