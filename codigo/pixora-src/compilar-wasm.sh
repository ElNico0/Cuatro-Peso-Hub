zig cc -target wasm32-freestanding -nostdlib -O3 -msimd128 -ffast-math -Wl,--no-entry -Wl,--export=upscale -Wl,--export=sharpen -Wl,--export=__heap_base -Wl,--strip-all pixels.c -o pixels.wasm
