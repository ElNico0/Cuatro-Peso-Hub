# Cuatro Peso Vocalia

El modelo KUIELab A para voces se obtiene desde el [repositorio de modelos UVR](https://github.com/TRvlvr/model_repo/releases/tag/all_public_uvr_models) bajo demanda. Consulta el [proyecto KUIELab-MDX-Net](https://github.com/kuielab/mdx-net) y los [parámetros de UVR](https://github.com/TRvlvr/application_data/blob/main/mdx_model_data/model_data.json). No se distribuyen los pesos junto con el Hub.

Se usan los componentes de ONNX Runtime Web 1.22.0 de Microsoft, MIT. Archivos y licencia en la carpeta remova. El motor WASM se instala por separado para permitir la desinstalación independiente.

Portada de [Unsplash](https://images.unsplash.com/photo-1516280440614-37939bbacd81?w=1200&h=740&fit=crop&q=87). La codificación de MP3 usa el FFmpeg de Melodia.

## Modelos opcionales del modo multipista

- [HT-Demucs 6s](https://github.com/facebookresearch/demucs) de Meta, licencia MIT. [Conversión ONNX de StemSplit](https://huggingface.co/StemSplitio/htdemucs-6s-onnx). La descarga contiene pesos de precisión reducida. Se ejecuta localmente en CPU.
- [UVR MDX-Net Karaoke 2](https://github.com/TRvlvr/model_repo/releases/tag/all_public_uvr_models) de Ultimate Vocal Remover. Parámetros de procesamiento en el catálogo de UVR. Este complemento se aplica a la pista vocal para aproximar coros y voz principal.
- Las descargas se verifican antes del uso. Revisa las condiciones de cada proveedor para tu caso de uso. Los pesos no forman parte del ZIP de Windows ni del código fuente.

## Modo Profesional

- [MVSep Mega 53, BS-RoFormer](https://github.com/ZFTurbo/Music-Source-Separation-Training/releases/tag/v1.0.21) de ZFTurbo y MVSep. [Exportación ONNX](https://github.com/tucktuckg00se/intersect-stem-models/releases/tag/v0.2.0). Las categorías se superponen.
- [ONNX Runtime 1.24.2](https://github.com/microsoft/onnxruntime) de Microsoft y DirectML en Windows. [Paquetes nativos](https://github.com/tucktuckg00se/intersect-ort-providers/releases/tag/ort-1.24.2). El modelo y los binarios nativos son descargas opcionales desde sus proveedores. Se conservan sus licencias y avisos en el paquete descargado.
- [purego](https://github.com/ebitengine/purego), licencia Apache 2.0 en codigo/vendor/github.com/ebitengine/purego/LICENSE.

## Ultra y motores opcionales de Vocalia 3.0

- [BS-RoFormer SW de jarredou](https://huggingface.co/jarredou/BS-ROFO-SW-Fixed), [exportación adaptada para DirectML](https://github.com/tucktuckg00se/intersect-stem-models/releases/tag/v0.2.2). El archivo de pesos se descarga una sola vez por modelo.
- La implementación de inferencia en PyTorch se basa en la arquitectura de [Intersect Stem Models](https://github.com/tucktuckg00se/intersect-stem-models). Se incluyen sus avisos y los de los modelos en la carpeta de licencias.
- [Python embebido](https://www.python.org/downloads/release/python-31210/), [PyTorch](https://pytorch.org/), [CUDA](https://developer.nvidia.com/cuda-toolkit), [ROCm para Windows](https://rocm.docs.amd.com/projects/radeon-ryzen/en/docs-7.2.1/docs/install/installrad/windows/install-pytorch.html) y [Visual C++ x64](https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist) se descargan desde sus proveedores con sus respectivas condiciones. Las versiones y hashes están en motor_packages.go. Consulta las licencias de cada componente antes de redistribuirlo. El ZIP del Hub no contiene estas dependencias.
