# Cuatro Peso Enlace para Android 1.2.0

Usa Android 8 o posterior y Cuatro Peso Hub 1.0.10 para Windows. Cada archivo y la sesión completa admiten hasta 10 GiB. La cámara se usa para escanear el QR. No necesitas activar la proyección del teléfono para usar el segundo monitor.

### Instalación de esta compilación

Instala una sola edición de Enlace 1.2.0. **Solo vista** incluye archivos, el segundo monitor y la proyección del teléfono al PC. **Completa** añade el control opcional del teléfono desde el PC. Ambas comparten identificador de paquete. Las compilaciones entregadas usan una firma local de prueba diferente de la versión 1.1.2. Guarda tus archivos y desconecta la sesión antes de desinstalar la versión anterior. Si Play Protect bloquea el APK, mantén la protección activa y detén la instalación. Para publicar actualizaciones de Android con tu propia firma, conserva tu clave de forma privada desde la primera compilación.

### Segundo monitor de Windows

1. Empareja Enlace 1.2.0 con el Hub. Detén la transmisión del teléfono si está activa. En el Hub selecciona **Segundo monitor**.
2. Si Windows ya reconoce otra pantalla extendida, puedes usarla. Para crear una adicional sin conectar otro monitor físico, abre **Abrir proyecto oficial**. El botón lleva a las [publicaciones de Virtual Display Driver](https://github.com/VirtualDrivers/Virtual-Display-Driver/releases/latest). El controlador externo es opcional y requiere permisos de administrador. Elige Virtual Driver Control firmado para x64. En su panel instala el controlador y crea una pantalla virtual. Consulta [la guía del proyecto](https://github.com/VirtualDrivers/Virtual-Display-Driver#quick-start).
3. Pulsa **Win + P → Extender**. En **Configuración de pantalla** organiza la posición del monitor, por ejemplo a la derecha, y elige una resolución horizontal. Prueba con 1280 × 720 para empezar. El Hub excluye el monitor principal.
4. En el Hub, pulsa **Actualizar lista**, elige la pantalla, la calidad y **Compartir con Android**. Todo lo que aparezca en esa pantalla será visible para el teléfono vinculado. La invitación dura dos minutos.
5. En Android entra en **Pantalla → Ver escritorio extendido**. El visor gira a horizontal. Mueve una ventana con el ratón del PC o con **Win + Mayús + ←/→**. Para terminar, pulsa **Detener** en Windows o toca el teléfono y elige **Cerrar monitor**. Volver a compartir requiere una invitación nueva.

La transmisión usa la red local de la sesión y el mismo certificado que los archivos. La imagen incluye el cursor. El sonido, el teclado y el ratón se mantienen en Windows. El visor no requiere el permiso de Accesibilidad. Los perfiles limitan el lado largo a 960 px y 15 FPS, 1280 px y 24 FPS o 1920 px y 20 FPS. El rendimiento depende de la red y del equipo. La captura puede mostrar en negro videos protegidos y escritorios seguros.

El Hub no instala controladores ni cambia por sí solo la disposición de Windows. Cerrar la transmisión deja el monitor virtual configurado. Para retirarlo, cambia la cantidad de pantallas virtuales en Virtual Driver Control o desinstala el controlador desde su panel. Si cambias la resolución o la disposición, vuelve a seleccionar la pantalla en el Hub.

## Ediciones de Android 1.2.0

- **Completa** (código de versión 8). Incluye el control opcional mediante el servicio de Accesibilidad de Android. El servicio permanece inactivo para el control hasta que emparejas el PC y das permiso para la sesión.
- **Solo vista** (código de versión 7). Ofrece video y transferencias. Se compila sin el servicio de Accesibilidad, sin su configuración XML ni las llamadas para enviar gestos. Los botones de navegación de Windows permanecen ocultos.

Esta versión utiliza los iconos del sistema, vuelve a comprimir el DEX como en la v1.0 y utiliza AAPT para añadirlo al APK. Conserva el identificador cl.cuatropeso.enlace, el SDK mínimo 26 y el objetivo 35. El proceso de compilación verifica la firma para Android 13 (API 33), la alineación y la firma general. Estos controles no sustituyen las pruebas de instalación en cada teléfono.

Si aparece un aviso de seguridad, conserva las protecciones activas. Si el instalador solo dice que la app no se instaló, comprueba el espacio libre y el tamaño del archivo descargado. La causa exacta requiere el detalle del instalador.

## Pantalla y control

La pestaña Pantalla ofrece 60 FPS, 30 FPS y Compatible. Elige la calidad antes de iniciar. El codificador intenta primero aceleración por hardware, baja la resolución hasta 720 píxeles en el lado largo si hace falta y admite 30 FPS por software. El máximo inicial es de 1280 píxeles en el lado largo. Una imagen estática, el teléfono, la carga y la red afectan al contador. Compatible usa JPEG y solo vista.

En la edición completa, **Compartir pantalla** activa solo imagen. **Compartir con control** requiere un permiso adicional. Activa Enlace · Gestos del PC en Accesibilidad únicamente si confías en el PC. Regresa a Enlace, pulsa de nuevo Compartir con control y selecciona Autorizar esta vez. Confirma la pantalla completa en el diálogo del sistema. Si Android no ofrece ese permiso, sigue con solo imagen. Las ventanas protegidas pueden verse en negro. No compartas información sensible.

El servicio de gestos puede continuar habilitado en los ajustes. La autorización de control de Enlace caduca al detener la proyección y se solicita otra vez en cada sesión. Quitar control deja solo la imagen. Para desactivar el servicio desde Android, vuelve a Accesibilidad. El control incluye toque, pulsación larga, desplazamientos de un dedo y botones de navegación. No incluye escritura directa con teclado físico ni gestos multitáctiles.

## Compilar para tu propia distribución

Usa JDK 17, las plataformas Android SDK 33 y 35 y Build Tools 33.0.2. El empaquetador de recursos usa la plataforma 33 y javac usa la plataforma 35 para compilar las llamadas a funciones de los sistemas más nuevos. Se necesita JDK 17 porque esta versión de D8 no compila correctamente algunas clases generadas con JDK 21. El script para Linux o WSL usa Bash, curl y sha256sum. Define ANDROID_HOME y asegúrate de tener javac, keytool y jar en PATH. El script descarga ZXing de Maven Central, comprueba su hash y genera un APK firmado. La licencia de ZXing es Apache 2.0 y está en LICENSE-ZXing.txt.

Ejecuta estos comandos en la carpeta android. Solo la primera vez crea la clave y el archivo local con tu contraseña. Guárdalos fuera del repositorio y consérvalos en un lugar seguro.

```bash
umask 077
mkdir -p "$HOME/.cuatro-peso"
export KEYSTORE="$HOME/.cuatro-peso/enlace.p12"
export PASS_FILE="$HOME/.cuatro-peso/pass"
read -rsp "Contraseña para tu clave de firma " clave
printf '%s\n' "$clave" > "$PASS_FILE"
unset clave
keytool -genkeypair -alias enlace -storetype PKCS12 -keystore "$KEYSTORE" -storepass:file "$PASS_FILE" -keyalg RSA -keysize 3072 -validity 9000 -dname "CN=Cuatro Peso Enlace"
bash build.sh completa
bash build.sh solo-vista
```

En futuras compilaciones vuelve a definir KEYSTORE y PASS_FILE, actualiza los códigos de versión de AndroidManifest.xml y solo-vista/AndroidManifest.xml por encima de los publicados y vuelve a compilar las ediciones que distribuyas. Para actualizar una instalación anterior sobre la misma app debes usar su misma clave de firma. Si pasas del APK de prueba a tu propia firma, primero guarda los archivos deseados, desinstala la app de prueba e instala la tuya. La clave privada de prueba no se distribuye.

## Comprobación en dispositivos

1. Usa una red privada con los clientes visibles entre sí. En Windows elige la interfaz IPv4 de Wi-Fi o Ethernet de esa red. Genera un QR y acepta solo el código que ves en el teléfono.
2. Envía un archivo desde cada equipo, guarda ambos desde el destino y verifica el contenido. Comprueba que puedas repetir el proceso sin compartir pantalla.
3. Autoriza la transmisión y gira el teléfono. Prueba Ampliar en el Hub y Detener en la notificación. Al desconectar, comprueba que el QR anterior no se pueda usar de nuevo.
4. Prueba un video sin protección con movimiento y compara los contadores de 60 y 30 FPS. Comprueba que los botones de navegación estén ocultos en solo vista. Verifica el modo Compatible.
5. Solo en la edición completa, activa los gestos desde Android y autoriza una sesión con control. Prueba los bordes al girar la pantalla, clic, clic derecho, arrastre, rueda e Inicio. Quita el control y comprueba que siga el video, pero que los gestos no surtan efecto. Repite al apagar la pantalla o cerrar el Hub y comprueba que se detenga la proyección.
6. Si el QR caduca, vuelve a generarlo. Revisa la hora de ambos equipos. Si hay bloqueo de red, comprueba el perfil privado del firewall y el aislamiento de invitados del router.

El APK de prueba se distribuye por separado del ZIP de Windows. El flujo de GitHub Actions del Hub sigue publicando la versión de escritorio. Adjunta el APK que hayas elegido como recurso adicional si lo distribuyes por GitHub.
