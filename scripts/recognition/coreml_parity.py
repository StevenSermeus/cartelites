#!/usr/bin/env python3
"""Core ML vs ONNX Runtime CPU parity and macOS timing for the six CardCorpus networks.

Inputs are built from real card images (pack reference scans) with the preprocessing of
CardCorpusPhotoGeometry.prepare: detector canvases from composed multi-card scenes (all three
canvas shapes), rectified crops for the matcher, picker and language classifier, and the
production reader strip grids. It compares the compiled .mlmodelc that ships, not the .mlpackage.
macOS timings indicate relative cost only; they are not iPhone latencies.

Run with the export virtualenv, outside any sandbox (Core ML writes ~/Library/Caches):
  python scripts/recognition/coreml_parity.py --pack output/coreml/src --coreml output/coreml \
      --references output/coreml/src/references --output output/coreml/parity.json
"""
import argparse
import json
from pathlib import Path
import statistics
import sys
import time

import numpy as np
from PIL import Image, ImageFilter

sys.path.insert(0, str(Path(__file__).resolve().parent))
from export_coreml import specs  # noqa: E402

MEAN, STD = [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]
UNITS = ['ALL', 'CPU_AND_NE', 'CPU_AND_GPU', 'CPU_ONLY']


def tensor(image, width, height, regions=((0, 0, 1, 1),), gray=False, center=False, aspect=False, mean=None, std=None):
    """PIL port of CardCorpusPhotoGeometry.prepare for non-detector tensors."""
    channels = 1 if gray else 3
    mean = mean or [0.0] * channels
    std = std or [1.0] * channels
    sw, sh = image.size
    out = np.zeros((len(regions), channels, height, width), np.float32)
    for b, (l, t, w, h) in enumerate(regions):
        left, top, rw, rh = l * sw, t * sh, w * sw, h * sh
        if center:
            side = min(rw, rh)
            left, top, rw, rh = left + (rw - side) / 2, top + (rh - side) / 2, side, side
        actual = min(width, max(16, round(height * rw / rh))) if aspect else width
        canvas = Image.new('RGB', (width, height), (128, 128, 128))
        canvas.paste(image.resize((actual, height), Image.BICUBIC, box=(left, top, left + rw, top + rh)), (0, 0))
        pixels = np.asarray(canvas, np.float64) / 255
        if gray:
            pixels = (0.299 * pixels[..., 0] + 0.587 * pixels[..., 1] + 0.114 * pixels[..., 2])[..., None]
        for c in range(channels):
            out[b, c] = (pixels[..., c] - mean[c]) / std[c]
    return out


def detector_tensor(photo):
    sw, sh = photo.size
    gain = 1280 / max(sw, sh)
    nw, nh = round(sw * gain), round(sh * gain)
    width = 960 if nw <= 960 else 1280
    height = 1280 if nw <= 960 else (960 if nh <= 960 else 1280)
    canvas = Image.new('RGB', (width, height), (114, 114, 114))
    canvas.paste(photo.resize((nw, nh), Image.BICUBIC), (0, 0))
    return (np.asarray(canvas, np.float32) / 255).transpose(2, 0, 1)[None].copy()


def scene(cards, size, seed):
    rng = np.random.default_rng(seed)
    w, h = size
    noise = rng.normal(0, 1, (h // 16, w // 16, 3))
    base = np.array([96, 78, 60]) + 18 * noise
    photo = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8)).resize((w, h), Image.BICUBIC).filter(ImageFilter.GaussianBlur(3))
    for i, card in enumerate(cards):
        ch = int(min(w, h) * rng.uniform(0.38, 0.46))
        piece = card.convert('RGBA').resize((int(ch * card.width / card.height), ch), Image.BICUBIC)
        piece = piece.rotate(float(rng.uniform(-25, 25)), expand=True, resample=Image.BICUBIC)
        x = int((i + 0.5) * w / len(cards) - piece.width / 2 + rng.uniform(-0.05, 0.05) * w)
        y = int(h / 2 - piece.height / 2 + rng.uniform(-0.12, 0.12) * h)
        photo.paste(piece, (x, y), piece)
    return photo


def regions(config, kind, quick=False):
    clamp = lambda cx, cy, w, h: [max(0, cx - w / 2), max(0, cy - h / 2),
                                  min(1, cx + w / 2) - max(0, cx - w / 2), min(1, cy + h / 2) - max(0, cy - h / 2)]
    result = []
    for s in config['slots']:
        if kind == 'number':
            for dy in ([-0.012, 0, 0.012] if quick else [-0.025, -0.012, 0, 0.012, 0.025]):
                for dx in ([0] if quick else [-0.04, 0, 0.04]):
                    for scale in [0.92, 1.12]:
                        result.append(clamp(s['cx'] + dx, s['cy'] + dy, s['w'] * 1.55 * scale, s['h'] * 2.1 * scale))
        else:
            for dy in config.get('dy', [-0.008, 0, 0.008]):
                for dx in config.get('dx', [-0.03, -0.015, 0, 0.015, 0.03]):
                    for width in config.get('widths', [0.11, 0.14]):
                        result.append(clamp(s['cx'] + dx, s['cy'] + dy, width, s['h'] * config.get('height', 1.5)))
    return result


def fixtures(pack, references):
    number = json.loads((pack / 'number-reader.json').read_text())
    corner = json.loads((pack / 'corner-reader.json').read_text())
    paths = sorted(references.glob('*.png'))
    cards = [Image.open(p).convert('RGB') for p in paths]
    if len(cards) < 5:
        raise ValueError('Need at least five reference card images')
    result = {name: [] for name in ['detector', 'matcher', 'picker', 'languageClassifier', 'numberReader', 'cornerReader']}
    for i, size in enumerate([(3024, 4032), (4032, 3024), (3000, 3000)]):
        result['detector'].append((f'scene-{size[0]}x{size[1]}', detector_tensor(scene(cards[i:i + 3], size, 20261222 + i))))
    for path, card in zip(paths[:3], cards[:3]):
        name = path.stem[:12]
        small, large = card.resize((384, 536), Image.BICUBIC), card.resize((960, 1340), Image.BICUBIC)
        result['matcher'].append((name, tensor(small, 224, 224, center=True, mean=MEAN, std=STD)))
        result['picker'].append((name, tensor(large, 320, 448, mean=[0.5] * 3, std=[0.5] * 3)))
        bands = [tensor(large, 448, h, regions=[r], mean=MEAN, std=STD) for r, h in
                 [([0, 0.02, 0.75, 0.09], 80), ([0, 0.88, 0.75, 0.11], 80), ([0.04, 0.58, 0.92, 0.26], 176)]]
        result['languageClassifier'].append((name, np.concatenate(bands, axis=2)))
        result['numberReader'].append((name + '-full', tensor(large, 384, 48, regions(number, 'number'), gray=True, aspect=True)))
        result['numberReader'].append((name + '-quick', tensor(large, 384, 48, regions(number, 'number', True), gray=True, aspect=True)))
        result['cornerReader'].append((name, tensor(large, 384, 48, regions(corner, 'corner'), gray=True, aspect=True)))
    return result, number['charset'], corner['charset']


def compare(a, b):
    a, b = np.asarray(a, np.float64).ravel(), np.asarray(b, np.float64).ravel()
    return {'cosine': float(np.dot(a, b) / max(1e-30, np.linalg.norm(a) * np.linalg.norm(b))),
            'maxAbsError': float(np.abs(a - b).max()),
            'maxRelativeToRange': float(np.abs(a - b).max() / max(1e-30, np.abs(b).max())),
            'finite': bool(np.isfinite(a).all())}


def ctc(logits, charset):
    texts = []
    for row in logits.argmax(-1):
        previous, text = -1, ''
        for c in row:
            if c and c != previous:
                text += charset[c - 1]
            previous = c
        texts.append(text)
    return texts


def peaks(heat, threshold=0.2):
    v = heat[0, 0]
    padded = np.pad(v, 1, constant_values=-np.inf)
    neighbourhood = np.max([padded[1 + dy:1 + dy + v.shape[0], 1 + dx:1 + dx + v.shape[1]]
                            for dy in (-1, 0, 1) for dx in (-1, 0, 1)], axis=0)
    score = 1 / (1 + np.exp(-v))
    return {(int(y), int(x)): float(score[y, x]) for y, x in zip(*np.nonzero((v >= neighbourhood) & (score > threshold)))}


def semantic(alias, mine, ref, charsets):
    if alias == 'languageClassifier':
        return {'argmaxEqual': bool(mine[0].argmax() == ref[0].argmax())}
    if alias in ('matcher', 'picker'):
        n = lambda v: v / np.linalg.norm(v, axis=-1, keepdims=True)
        return {'normalizedEmbeddingCosine': float((n(mine[0]) * n(ref[0])).sum(-1).min())}
    if alias in ('numberReader', 'cornerReader'):
        a, b = ctc(mine[0], charsets[alias]), ctc(ref[0], charsets[alias])
        return {'greedyCtcAgreement': sum(x == y for x, y in zip(a, b)) / len(b), 'strips': len(b),
                'nonEmptyReferenceReads': sum(bool(y) for y in b)}
    if alias == 'detector':
        a, b = peaks(mine[0]), peaks(ref[0])
        common = set(a) & set(b)
        return {'referencePeaks': len(b), 'coremlPeaks': len(a), 'commonPeaks': len(common),
                'maxPeakScoreDelta': max([abs(a[k] - b[k]) for k in common], default=0.0)}
    return {}


def timed(fn, warmup, repeats):
    for _ in range(warmup):
        fn()
    samples = []
    for _ in range(repeats):
        started = time.perf_counter()
        fn()
        samples.append((time.perf_counter() - started) * 1000)
    return {'medianMs': statistics.median(samples), 'minMs': min(samples), 'repeats': repeats}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--pack', required=True, type=Path)
    parser.add_argument('--coreml', required=True, type=Path, help='export_coreml.py output folder')
    parser.add_argument('--references', required=True, type=Path)
    parser.add_argument('--output', required=True, type=Path)
    parser.add_argument('--only')
    parser.add_argument('--units', default=','.join(UNITS))
    parser.add_argument('--repeats', type=int, default=10)
    parser.add_argument('--threads', type=int, default=4, help='ORT intra-op threads (the app uses min(4, cores))')
    parser.add_argument('--write-fixtures', type=Path,
                        help='Also write one input + ORT CPU outputs per model shape (native-tests manifest format)')
    args = parser.parse_args()
    import coremltools as ct
    import onnxruntime as ort
    runtime = json.loads((args.pack / 'runtime.json').read_text())
    index = json.loads((args.coreml / 'models-coreml.json').read_text())
    data, number_charset, corner_charset = fixtures(args.pack, args.references)
    charsets = {'numberReader': number_charset, 'cornerReader': corner_charset}
    variants = {}
    for meta in index['models'].values():
        variants.setdefault(meta['alias'], []).append(meta)
    wanted = args.only.split(',') if args.only else list(variants)
    report = json.loads(args.output.read_text()) if args.output.exists() else {}
    report.setdefault('models', {})
    report.update({'onnxRuntimeVersion': ort.__version__, 'coremltoolsVersion': ct.__version__, 'ortThreads': args.threads,
                   'inputs': 'Pack reference card scans: composed multi-card scenes (detector), rectified crops and production strip grids (others)',
                   'machine': ' '.join(__import__('platform').mac_ver()[:1] + (__import__('platform').machine(),))})
    for alias in wanted:
        metas = variants[alias]
        meta = metas[0]
        options = ort.SessionOptions()
        options.intra_op_num_threads = args.threads
        options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
        session = ort.InferenceSession(str(args.pack / runtime['models'][alias]), options, providers=['CPUExecutionProvider'])
        name = meta['input']
        entry = {'precision': meta['precision'], 'variants': {m['mlmodelc']: m['shapes'] for m in metas},
                 'fixtures': {}, 'timings': {}, 'load': {}}
        references = {fid: session.run(None, {name: x}) for fid, x in data[alias]}
        if args.write_fixtures:
            args.write_fixtures.mkdir(parents=True, exist_ok=True)
            listing = args.write_fixtures / 'manifest.json'
            written = [f for f in (json.loads(listing.read_text()) if listing.exists() else []) if f['alias'] != alias]
            seen = set()
            for fid, x in data[alias]:
                if x.shape in seen:
                    continue
                seen.add(x.shape)
                stem = f"{alias}-{'x'.join(map(str, x.shape))}"
                x.astype('<f4').tofile(args.write_fixtures / f'{stem}.input.f32')
                outputs = []
                for i, (o, value) in enumerate(zip(meta['outputs'], references[fid])):
                    value.astype('<f4').tofile(args.write_fixtures / f'{stem}.output-{i}.f32')
                    outputs.append({'name': o, 'file': f'{stem}.output-{i}.f32', 'shape': list(value.shape)})
                variant = next(m['mlmodelc'] for m in metas if list(x.shape) in m['shapes'])
                written.append({'alias': alias, 'fixture': fid, 'model': Path(runtime['models'][alias]).name,
                                'coremlModel': Path(variant).name, 'input': f'{stem}.input.f32', 'inputName': name,
                                'shape': list(x.shape), 'outputs': outputs})
            listing.write_text(json.dumps(written, indent=2))
        for fid, x in data[alias]:
            shape = 'x'.join(map(str, x.shape))
            if shape not in entry['timings']:
                entry['timings'][shape] = {'onnxruntimeCPU': timed(lambda: session.run(None, {name: x}), 2, args.repeats)}
        for unit in args.units.split(','):
            models = {}
            for m in metas:
                started = time.perf_counter()
                models[m['mlmodelc']] = ct.models.CompiledMLModel(str(args.coreml / m['mlmodelc']), compute_units=getattr(ct.ComputeUnit, unit))
                entry['load'].setdefault(m['mlmodelc'], {})[unit] = {'loadMs': (time.perf_counter() - started) * 1000}
            for fid, x in data[alias]:
                shape = 'x'.join(map(str, x.shape))
                variant = next(m['mlmodelc'] for m in metas if list(x.shape) in m['shapes'])
                model = models[variant]
                started = time.perf_counter()
                result = model.predict({name: x})
                entry['load'][variant][unit].setdefault('firstPredictMs', (time.perf_counter() - started) * 1000)
                mine = [np.asarray(result[o], np.float32) for o in meta['outputs']]
                ref = references[fid]
                outputs = {}
                for o, a, b in zip(meta['outputs'], mine, ref):
                    outputs[o] = {**compare(a, b), 'shapeEqual': list(a.shape) == list(b.shape)}
                entry['fixtures'].setdefault(fid, {'shape': list(x.shape)})[unit] = {'outputs': outputs, **semantic(alias, mine, ref, charsets)}
                timing = entry['timings'][shape]
                if unit not in timing:
                    timing[unit] = timed(lambda: model.predict({name: x}), 2, args.repeats)
            del models, model
        worst = min(o['cosine'] for f in entry['fixtures'].values() for u, r in f.items() if u != 'shape' for o in r['outputs'].values())
        entry['worstCosine'] = worst
        entry['parityOk'] = worst >= 0.999 and all(
            o['finite'] and o['shapeEqual'] for f in entry['fixtures'].values() for u, r in f.items() if u != 'shape' for o in r['outputs'].values())
        report['models'][alias] = entry
        print(json.dumps({alias: {'precision': entry['precision'], 'worstCosine': worst, 'parityOk': entry['parityOk'],
                                  'timings': {s: {k: round(v['medianMs'], 2) for k, v in t.items()} for s, t in entry['timings'].items()}}}), flush=True)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(report, indent=2))
    print(f'Wrote {args.output}')


if __name__ == '__main__':
    main()
