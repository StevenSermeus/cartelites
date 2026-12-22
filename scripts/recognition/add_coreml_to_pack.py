#!/usr/bin/env python3
"""Derive a new scanner pack that also carries compiled Core ML models (opt-in, iOS only).

Reads a built pack (manifest.json + assets) and the output of export_coreml.py, then writes a NEW
pack directory: every existing asset unchanged, the compiled .mlmodelc trees listed file by file
under coreml/ (role "model"), and runtime.json extended with one optional key:

  "coremlModels": {"matcher": {"1x3x224x224": "coreml/matcher.mlmodelc"},
                   "detector": {"1x3x1280x960": "coreml/detector-1280x960.mlmodelc", ...}, ...}

Each network maps input shapes (joined with "x") to a compiled model directory; any other shape,
platform or app version keeps using "models"/"inputs", which are not modified. Core ML input and
output names equal the ONNX ones. The source pack is never modified and nothing is published.
Only the standard library is required.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import tempfile

TOKEN = re.compile(r'^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$')


def digest(path):
    value = hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1 << 20), b''):
            value.update(chunk)
    return value.hexdigest()


def dump(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(',', ':'), allow_nan=False))


def add(args):
    if args.output.exists():
        raise ValueError(f'Output already exists: {args.output}. Build a new immutable release.')
    if not TOKEN.fullmatch(args.id):
        raise ValueError('Invalid pack id')
    manifest = json.loads((args.pack / 'manifest.json').read_text())
    if args.id == manifest['id']:
        raise ValueError('The derived pack needs a new id')
    assets = {a['path']: a for a in manifest['assets']}
    for asset in manifest['assets']:
        path = args.pack / asset['path']
        # An overlay only needs the files it rewrites; unchanged assets keep their manifest entries.
        if getattr(args, 'overlay', False) and asset['path'] != 'runtime.json':
            continue
        if not path.is_file() or path.stat().st_size != asset['bytes'] or (args.verify and digest(path) != asset['sha256']):
            raise ValueError(f'Invalid source pack asset: {asset["path"]}')
    runtime = json.loads((args.pack / 'runtime.json').read_text())
    if 'coremlModels' in runtime or any(p.startswith('coreml/') for p in assets):
        raise ValueError('Source pack already contains Core ML models')
    exported = json.loads((args.coreml / 'models-coreml.json').read_text())['models']
    coreml, files = {}, {}
    for name, model in sorted(exported.items()):
        alias = model['alias']
        onnx = runtime['models'].get(alias)
        if not onnx or assets.get(onnx, {}).get('sha256') != model['sourceSha256']:
            raise ValueError(f'{name} was not converted from this pack\'s {alias} ONNX model')
        expected_input = runtime.get('inputs', {}).get(alias, 'image' if alias == 'languageClassifier' else 'x')
        if model['input'] != expected_input:
            raise ValueError(f'{name} input {model["input"]} differs from runtime input {expected_input}')
        source = args.coreml / model['mlmodelc']
        target = f'coreml/{source.name}'
        listed = {f['path']: f['bytes'] for f in model['compiledFiles']}
        found = {str(p.relative_to(args.coreml)): p.stat().st_size for p in source.rglob('*') if p.is_file()}
        if not found or found != listed:
            raise ValueError(f'{name}: compiled files differ from models-coreml.json; re-run export_coreml.py')
        for relative in found:
            path = f'{target}/{Path(relative).relative_to(model["mlmodelc"])}'
            if not all(TOKEN.fullmatch(part) for part in path.split('/')) or path in assets:
                raise ValueError(f'Unsupported pack path: {path}')
            files[path] = args.coreml / relative
        for shape in model['shapes']:
            key = 'x'.join(map(str, shape))
            if key in coreml.setdefault(alias, {}):
                raise ValueError(f'Duplicate Core ML shape {alias} {key}')
            coreml[alias][key] = target
    args.output.parent.mkdir(parents=True, exist_ok=True)
    staging = Path(tempfile.mkdtemp(prefix='.coreml-pack-', dir=args.output.parent))
    try:
        for path in assets:
            if path in ('runtime.json', 'manifest.json') or getattr(args, 'overlay', False):
                continue
            dest = staging / path
            dest.parent.mkdir(parents=True, exist_ok=True)
            if args.link:
                os.link(args.pack / path, dest)
            else:
                shutil.copyfile(args.pack / path, dest)
        new = dict(assets)
        for path, source in files.items():
            dest = staging / path
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, dest)
            # Android clients skip iOS-only assets; older apps ignore the field and download them.
            new[path] = {'path': path, 'bytes': dest.stat().st_size, 'sha256': digest(dest), 'role': 'model',
                         'platform': 'ios'}
        dump(staging / 'runtime.json', {**runtime, 'coremlModels': coreml})
        new['runtime.json'] = {**assets['runtime.json'], 'bytes': (staging / 'runtime.json').stat().st_size,
                               'sha256': digest(staging / 'runtime.json')}
        result = {**manifest, 'id': args.id, 'assets': [new[p] for p in sorted(new)]}
        dump(staging / 'manifest.json', result)
        staging.rename(args.output)
        added = sum(new[p]['bytes'] for p in files)
        print(json.dumps({'manifest': str(args.output / 'manifest.json'), 'assets': len(result['assets']),
                          'coremlFiles': len(files), 'coremlBytes': added,
                          'bytes': sum(a['bytes'] for a in result['assets']), 'coremlModels': coreml}, indent=2))
    finally:
        if staging.exists():
            shutil.rmtree(staging)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--pack', required=True, type=Path, help='Built source pack (left untouched)')
    parser.add_argument('--coreml', required=True, type=Path, help='export_coreml.py output folder')
    parser.add_argument('--output', required=True, type=Path)
    parser.add_argument('--id', required=True, help='New pack id')
    parser.add_argument('--link', action='store_true', help='Hard-link unchanged assets instead of copying them')
    parser.add_argument('--overlay', action='store_true',
                        help='Write only manifest, runtime.json and Core ML files; --pack needs manifest.json and runtime.json')
    parser.add_argument('--no-verify', dest='verify', action='store_false', help='Check source sizes only, not SHA-256')
    add(parser.parse_args())


if __name__ == '__main__':
    main()
