"""Vocalia. PyTorch implementation for the two fixed, hash-checked ONNX exports.
No model code, pickle or network access. One stereo window per request.
"""
import hashlib
import mmap
import sys
import os
from pathlib import Path

# Keep library logs away from the binary channel.
if __name__ == '__main__':
    output = sys.stdout.buffer
    sys.stdout = sys.stderr
    if sys.platform == 'win32' and sys.argv[1] == 'rocm':
        packages = Path(sys.executable).parent / 'Lib' / 'site-packages'
        sdk_dirs = [packages / name / 'bin' for name in
                    ('_rocm_sdk_core', '_rocm_sdk_libraries_custom')]
        dll_handles = [os.add_dll_directory(str(p)) for p in sdk_dirs if p.is_dir()]

import torch
from torch.nn import functional as F

N = 131072


def varint(buf, off):
    value = shift = 0
    while shift < 64:
        b = buf[off]
        off += 1
        value |= (b & 127) << shift
        if b < 128:
            return value, off
        shift += 7
    raise ValueError('Invalid ONNX integer')


def fields(buf):
    pos = 0
    while pos < len(buf):
        tag, pos = varint(buf, pos)
        wire = tag & 7
        if wire == 0:
            v, pos = varint(buf, pos)
        else:
            if wire == 2:
                size, pos = varint(buf, pos)
            else:
                size = {1: 8, 5: 4}[wire]
            v = buf[pos:pos + size]
            pos += size
        yield tag >> 3, v


def weights(path, sha, device, stems):
    # Only ModelProto.graph.initializer is read. The two exports use ordered
    # MatMul constants and named biases with a fixed 62-band layout.
    params, matrices = {}, []
    with open(path, 'rb') as f:
        if hashlib.file_digest(f, 'sha256').hexdigest() != sha:
            raise ValueError('Reinstala el modelo. SHA-256 incorrecto.')
        mapped = mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_COPY)
    graph = next(v for k, v in fields(memoryview(mapped)) if k == 7)
    for key, tensor in fields(graph):
        if key != 5:
            continue
        desc = dict(fields(tensor))
        name = bytes(desc[8]).decode().removesuffix('__fp16')
        if not name.startswith(('model.', 'onnx::MatMul_')):
            continue
        shape = [d for k, d in fields(tensor) if k == 1]
        dtype = {1: torch.float32, 10: torch.float16}[desc[2]]
        value = torch.frombuffer(desc[9], dtype=dtype).view(*shape).to(device, torch.float32)
        if name.startswith('model.'):
            params[name[6:]] = value
        else:
            matrices.append(value)
    if len(matrices) != 62 + 24*5 + stems*124:
        raise ValueError('Pesos incompatibles')
    return params, matrices


def norm(x, gamma):
    return F.normalize(x, dim=-1) * (x.size(-1) ** .5) * gamma


def rotate(x, freq):
    phase = torch.arange(x.shape[-2], device=x.device)[:, None] * freq
    a, b = x[..., ::2], x[..., 1::2]
    c, s = phase.cos(), phase.sin()
    return torch.stack((a*c-b*s, b*c+a*s), -1).flatten(-2)


def separate(audio, params, matrices, stems, selected):
    device = audio.device
    w = iter(matrices)
    window = torch.hann_window(2048, device=device)
    spec = torch.stft(audio, 2048, 512, window=window, return_complex=True)
    flat = torch.view_as_real(spec.permute(2, 1, 0)).flatten(1)
    features = []
    pos = 0
    for i in range(62):
        k = f'band_split.to_features.{i}.'
        m = next(w)
        part = flat[:, pos:pos+m.shape[0]]
        features.append(norm(part, params[k+'0.gamma']) @ m + params[k+'1.bias'])
        pos += m.shape[0]
    x = torch.stack(features, 1)
    freq = params['layers.0.0.layers.0.0.rotary_embed.freqs']
    for layer in range(24):
        x = x.transpose(0, 1)
        k = f'layers.{layer//2}.{layer%2}.layers.0.'
        z = norm(x, params[k+'0.norm.gamma'])
        q, key, v = (z @ next(w)).view(*z.shape[:2], 3, 8, 64).permute(2, 0, 3, 1, 4)
        a = F.scaled_dot_product_attention(rotate(q, freq), rotate(key, freq), v)
        gate = (z @ next(w) + params[k+'0.to_gates.bias']).sigmoid()
        x = x + (a.transpose(1, 2) * gate.unsqueeze(-1)).flatten(-2) @ next(w)
        z = norm(x, params[k+'1.net.0.gamma'])
        z = F.gelu(z @ next(w) + params[k+'1.net.1.bias'])
        x = x + (z @ next(w) + params[k+'1.net.4.bias'])
    x = norm(x, params['final_norm.gamma'])
    powers = torch.zeros(stems, device=device)
    outputs = []
    scan = not any(selected)
    for i in range(stems):
        if not scan and not selected[i]:
            continue
        masks = []
        for j in range(62):
            k = f'mask_estimators.{i}.to_freqs.{j}.0.'
            p = 182 + 124*i + 2*j
            z = (x[:, j] @ matrices[p] + params[k+'0.bias']).tanh()
            masks.append(F.glu(z @ matrices[p+1] + params[k+'2.bias'], -1))
        mask = torch.cat(masks, 1).reshape(len(x), 1025, 2, 2)
        masked = spec * torch.view_as_complex(mask).permute(2, 1, 0)
        masked[:, 0] = 0
        out = torch.istft(masked, 2048, 512, window=window, length=N)
        powers[i] = out.square().mean().sqrt()
        if selected[i]:
            outputs.append(out)
    if not bool((powers < 100).all()):
        raise RuntimeError('Salida de GPU no válida')
    return powers, outputs


def gpu(mode):
    if mode not in ('cuda', 'rocm') or bool(torch.version.hip) != (mode == 'rocm'):
        raise RuntimeError('Paquete incompatible')
    if not torch.cuda.is_available():
        raise RuntimeError('GPU no disponible. Comprueba el controlador de video.')
    # PyTorch exposes Radeon HIP through the torch.cuda namespace too.
    devices = list(range(torch.cuda.device_count()))
    if mode == 'rocm':
        devices = [i for i in devices if torch.cuda.get_device_properties(i).gcnArchName.split(':')[0]
                   in ('gfx1100', 'gfx1101', 'gfx1200', 'gfx1201')]
    if not devices:
        raise RuntimeError('GPU incompatible')
    i = max(devices, key=lambda n: torch.cuda.get_device_properties(n).total_memory)
    dev = torch.device('cuda', i)
    torch.cuda.set_device(i)
    test = torch.eye(16, device=dev)
    if not torch.equal(test @ test, test):
        raise RuntimeError('Falló la prueba de GPU')
    return dev


@torch.inference_mode()
def main():
    device = gpu(sys.argv[1])
    if len(sys.argv) == 2:
        return
    path, sha, count = sys.argv[2:]
    count = int(count)
    params, matrices = weights(path, sha, device, count)
    while True:
        selection = sys.stdin.buffer.read(count)
        if not selection:
            break
        data = bytearray(sys.stdin.buffer.read(8*N))
        audio = torch.frombuffer(data, dtype=torch.float32).view(2, N).to(device)
        rms, tracks = separate(audio, params, matrices, count, selection)
        for value in [rms, *tracks]:
            output.write(value.cpu().numpy().tobytes())
        output.flush()


if __name__ == '__main__':
    main()
