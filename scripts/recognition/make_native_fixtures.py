"""Deterministic tensor fixtures for native runtime parity (not photo accuracy)."""
import argparse
import json
from pathlib import Path
import numpy as np
import onnxruntime as ort

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--models', type=Path, required=True)
parser.add_argument('--output', type=Path, required=True)
parser.add_argument('--source', type=Path)
parser.add_argument('--weights', type=Path)
parser.add_argument('--photo', type=Path)
args = parser.parse_args()
photo_inputs = {}
photo_models = {}
if args.photo:
    if not args.source or not args.weights:
        parser.error('--photo requires --source and --weights')
    import sys
    sys.path.insert(0, str(args.source))
    import torch
    from PIL import Image, ImageOps
    from cardcorpus_scanner import Scanner
    from cardcorpus_scanner.detector import fit_canvas
    torch.set_num_threads(4)
    scanner = Scanner.load(args.weights, device='cpu', runtime='torch', verifier=False, mirror=None)
    image = ImageOps.exif_transpose(Image.open(args.photo)).convert('RGB')
    found = scanner.detect(image)
    if not found: raise ValueError('No card in fixture photo')
    crop = scanner.hires(image, found[0][0])
    args.output.mkdir(parents=True, exist_ok=True)
    image.save(args.output / 'source.png')
    raw_quads = scanner.detector(np.asarray(image))
    (args.output / 'detector-quads.json').write_text(json.dumps([
        {'score': score, 'points': points} for score, points in raw_quads
    ]))
    canvas, _ = fit_canvas(np.asarray(image))
    photo_inputs = {
        'detector': np.asarray(canvas, np.float32).transpose(2, 0, 1)[None] / 255,
        'matcher': scanner.preprocess(crop)[None].numpy(),
        'picker': scanner.pick_tf(crop)[None].numpy(),
        'number-reader': torch.stack(scanner.reader.strips(crop)[:3]).numpy(),
        'corner-reader': torch.stack(scanner.corner_reader.strips(crop)[:3]).numpy(),
        'language-classifier': scanner.language_classifier.input(crop),
    }
    photo_models = {'detector': scanner.detector.model, 'matcher': scanner.matcher, 'picker': scanner.picker,
                    'number-reader': scanner.reader.model, 'corner-reader': scanner.corner_reader.reader.model}

args.output.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(20261209)
fixtures = []
for model in sorted(args.models.glob('*.onnx')):
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    session = ort.InferenceSession(str(model), options, providers=['CPUExecutionProvider'])
    spec = session.get_inputs()[0]
    shape = [value if isinstance(value, int) else {'batch': 1, 'height': 1280, 'width': 960}.get(value, 1) for value in spec.shape]
    kind = next((key for key in photo_inputs if model.stem.startswith(key)), None)
    x = photo_inputs[kind].astype('<f4') if kind else rng.uniform(-1, 1, shape).astype('<f4')
    shape = list(x.shape)
    name = model.stem
    x.tofile(args.output / f'{name}.input.f32')
    outputs = []
    computed = session.run(None, {spec.name: x})
    if kind in photo_models:
        with torch.no_grad(): reference = photo_models[kind](torch.from_numpy(x))
        reference = reference if isinstance(reference, tuple) else (reference,)
        for expected, actual in zip(reference, computed):
            a = expected.numpy().reshape(-1).astype(np.float64)
            b = actual.reshape(-1).astype(np.float64)
            cosine = np.dot(a, b) / max(1e-30, np.linalg.norm(a) * np.linalg.norm(b))
            if cosine < 0.9999: raise ValueError(f'Photo parity failed: {kind}: {cosine}')
    for i, (meta, data) in enumerate(zip(session.get_outputs(), computed)):
        filename = f'{name}.output-{i}.f32'
        data.astype('<f4').tofile(args.output / filename)
        outputs.append({'name': meta.name, 'file': filename, 'shape': list(data.shape)})
    fixtures.append({'inputOrigin': 'reference-photo-preprocessing' if kind else 'synthetic', 'model': model.name, 'input': f'{name}.input.f32', 'inputName': spec.name, 'shape': shape, 'outputs': outputs})
(args.output / 'manifest.json').write_text(json.dumps(fixtures, indent=2))
print(f'Generated {len(fixtures)} deterministic fixtures')
