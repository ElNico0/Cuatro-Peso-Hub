# Cuatro Peso Hub

Biblioteca de escritorio para Windows 10 y 11 de 64 bits. Incluye Melodia, Pixora, Diálogos de Terraria y Subtoma en una sola ventana. Puedes mover pestañas, guardar favoritos y añadir accesos locales.

## Usar el Hub

1. Abre [la última versión](https://github.com/ElNico0/Cuatro-Peso-Hub/releases/latest) y descarga el ZIP cuyo nombre termina en `Windows-x64.zip`.
2. Extrae toda la carpeta en una ubicación con permisos de escritura.
3. Ejecuta **Cuatro Peso Hub.exe** desde la raíz. El motor ya está incluido. Windows puede mostrar varias entradas con ese nombre, además de los programas de conversión que se estén usando.

En **Ajustes → Actualizaciones**, pulsa **Buscar actualizaciones** o activa **Buscar al iniciar**. La comprobación automática es opcional. Cuando haya una versión nueva, descarga el paquete, guarda tus proyectos y confirma **Instalar y reiniciar**. Si cierras sin confirmar tendrás que volver a descargarlo.

La actualización comprueba el repositorio, el tamaño, el SHA-256 publicado por GitHub y el manifiesto del paquete. El programa no lleva firma digital de Windows. Quien controla las publicaciones de este repositorio controla las actualizaciones. Protege la rama principal, el acceso a la cuenta y los permisos de publicación.

Cada instalación conserva los archivos anteriores en una carpeta `Respaldo-v…` dentro del Hub. Si necesitas recuperar esa versión, cierra el Hub y abre el ejecutable de la copia. Los proyectos extra de `apps` permanecen en su ubicación original. El perfil y el guion de Subtoma se guardan en `%APPDATA%\Cuatro Peso Hub`. Cada respaldo ocupa espacio y se puede retirar después de comprobar la nueva versión.

## Primera publicación

El repositorio previsto es [ElNico0/Cuatro-Peso-Hub](https://github.com/ElNico0/Cuatro-Peso-Hub). Para que el Hub consulte las versiones sin credenciales, el repositorio debe ser público. GitHub Actions debe estar habilitado y permitir que el flujo de publicación escriba contenido. Si tienes un repositorio remoto vacío, ejecuta estos comandos desde la raíz del código, donde están este archivo y la carpeta `.github`.

```powershell
git init
git add .
git status --short
git commit -m "Cuatro Peso Hub v1.0"
git branch -M main
git remote add origin https://github.com/ElNico0/Cuatro-Peso-Hub.git
git push -u origin main
```

Si el remoto tiene archivos, clónalo primero y copia el contenido completo del proyecto en ese clon, incluida la carpeta `.github`. Revisa los cambios y usa los comandos de la sección siguiente. Mantén el clon separado de tu instalación.

## Publicar una actualización

```powershell
git add .
git commit -m "Describe aquí el cambio"
git push origin main
```

Un push a `main` activa [Publicar Cuatro Peso Hub](https://github.com/ElNico0/Cuatro-Peso-Hub/actions/workflows/publicar.yml). El flujo prueba el código en Windows y Linux, descarga y comprueba las dependencias, compila, empaqueta, comprueba la extracción y publica en Releases. Usa el token temporal de GitHub Actions. No requiere tokens en el Hub.

La versión de partida es **v1.0** (1.0.0). El flujo asigna `v1.0.N`, donde N es el número de ejecución de ese flujo. La primera ejecución genera v1.0.1. La numeración puede saltar si falla una ejecución. Varios commits en un mismo push generan una sola versión. Si ya existe una etiqueta, el flujo evita sobrescribirla. Para iniciar otra ejecución desde GitHub usa **Actions → Publicar Cuatro Peso Hub → Run workflow** sobre main.

Si no aparece una nueva versión, revisa la ejecución en Actions y confirma que Releases contiene el ZIP para Windows. Los ZIP automáticos del código fuente no son paquetes instalables. Las publicaciones privadas y las versiones preliminares no están habilitadas para el actualizador.

## Compilar en un equipo de desarrollo

Usa Go 1.26, Node.js 24, Python 3.11 o posterior y curl. En la raíz del proyecto ejecuta lo siguiente.

```powershell
npm ci --prefix build --ignore-scripts
python build/package.py
```

El ZIP se crea en `dist`. El empaquetador valida los hashes de Electron, FFmpeg, Deno y yt-dlp. Los archivos descargados se reutilizan desde `.cache`. Puedes configurar `HUB_REPO` y `HUB_VERSION` antes de compilar. La compilación de GitHub emplea el repositorio del flujo. Para trabajar en el código consulta [la guía técnica](codigo/README.md).

## Licencias

El [código original del Hub](LICENSE) se distribuye bajo MIT. Los componentes externos, fuentes, fotografías y marcas conservan sus propias condiciones. Antes de redistribuir, revisa [las licencias de la interfaz](codigo/licencias), [las de Melodia](apps/melodia/licencias), las de Pixora y las de los archivos integrados. Usa únicamente medios que tengas autorización para descargar y compartir.
