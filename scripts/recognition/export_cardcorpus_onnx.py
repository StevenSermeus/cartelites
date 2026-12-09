"""Export every public CardCorpus network. Never accept a PyTorch fallback.

Use the pinned supplier source and weights, with its research Python environment.
This produces model artifacts, not the native scanner's orchestration.
"""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import sys


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', required=True, type=Path)
    parser.add_argument('--weights', required=True, type=Path)
    parser.add_argument('--output', required=True, type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    # Validate upstream checksums before loading any weight.
    for line in (args.weights / 'SHA256SUMS').read_text().splitlines():
        expected, name = line.split(maxsplit=1)
        path = args.weights / name.lstrip('*')
        if not path.is_file() or sha(path) != expected:
            raise ValueError(f'Corrupt artifact: {name}')
    sys.path.insert(0, str(args.source))
    import torch
    import onnxruntime as ort
    from cardcorpus_scanner import Scanner
    torch.set_num_threads(4)
    torch.manual_seed(20261209)
    scanner = Scanner.load(args.weights, device='cpu', runtime='torch', mirror=None,
                           verifier=False, language_model=True, corner_reader=True)
    result = scanner.use_onnx(threads=4, folder=args.output)
    (args.output / 'export-status.json').write_text(json.dumps(result, indent=2))
    if len(result) != 5 or any(value != 'onnx' for value in result.values()):
        raise RuntimeError(f'Incomplete native export (PyTorch fallback forbidden): {result}')
    shutil.copyfile(args.weights / 'models/language-classifier.onnx', args.output / 'language-classifier.onnx')
    models = []
    for path in sorted(args.output.glob('*.onnx')):
        session = ort.InferenceSession(str(path), providers=['CPUExecutionProvider'])
        models.append({'file': path.name, 'sha256': sha(path), 'bytes': path.stat().st_size,
                       'inputs': [{'name': v.name, 'shape': v.shape, 'type': v.type} for v in session.get_inputs()],
                       'outputs': [{'name': v.name, 'shape': v.shape, 'type': v.type} for v in session.get_outputs()]})
    for name in ['pipeline.json', 'LICENSE.md']:
        shutil.copyfile(args.weights / name, args.output / name)
    manifest = {'schemaVersion': 1, 'sourceRevision': 'f5363cb51363078b3e58a568ddededacec24a820',
                'weightsRevision': '7023a525f30e7f5c09a7d0f74a0aeabc3a0167be',
                'sourceFiles': {str(p.relative_to(args.source)): sha(p) for p in sorted((args.source / 'cardcorpus_scanner').glob('*.py'))},
                'weightsChecksumManifest': sha(args.weights / 'SHA256SUMS'),
                'torchVersion': torch.__version__, 'onnxRuntimeVersion': ort.__version__,
                'models': models, 'runtime': result,
                'validation': 'Supplier exporter comparison on synthetic inputs; real photo and device parity still required.',
                'productionReady': False}
    (args.output / 'models-manifest.json').write_text(json.dumps(manifest, indent=2))
    print(json.dumps(manifest, indent=2), flush=True)


if __name__ == '__main__':
    main()
