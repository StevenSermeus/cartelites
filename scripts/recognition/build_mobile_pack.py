#!/usr/bin/env python3
"""Build a self-contained, checksum-verified native photo scanner pack.

Requires numpy, safetensors and Pillow (the existing recognition virtualenv supplies both).
No reference images are downloaded implicitly. Supply --references with locally
licensed reference copies named by their CardCorpus picture handle. Missing
copies produce an explicitly incomplete pack, or fail with --require-references.
Publish the resulting directory on HTTPS; the app installs manifest.json and
resolves all assets relative to it. Do not change files within a published release.
"""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import re
import shutil
import tempfile


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def dump(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(',', ':'), allow_nan=False))


def build(args):
    import numpy as np
    from safetensors.numpy import load_file
    from PIL import Image, ImageOps
    if args.output.exists():
        raise ValueError(f'Output already exists: {args.output}. Build a new immutable release.')
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{0,99}', args.id):
        raise ValueError('Invalid pack id')
    # Never use an altered supplier artifact or ONNX model without noticing.
    for line in (args.weights / 'SHA256SUMS').read_text().splitlines():
        expected, name = line.split(maxsplit=1)
        path = args.weights / name.lstrip('*')
        if not path.is_file() or digest(path) != expected:
            raise ValueError(f'Invalid supplier checksum: {path}')
    exported = json.loads((args.models / 'models-manifest.json').read_text())
    for model in exported['models']:
        path = args.models / model['file']
        if path.stat().st_size != model['bytes'] or digest(path) != model['sha256']:
            raise ValueError(f'Invalid ONNX checksum: {path}')
    release = json.loads((args.weights / 'index/release.json').read_text())
    parts = release.get('parts') or [{'path': '.'}]
    cards, handles, vectors, picker_rows, picker_vectors, groups, verifier = {}, [], [], [], [], {}, {}
    for part in parts:
        folder = (args.weights / 'index' / part['path']).resolve()
        if not folder.is_relative_to((args.weights / 'index').resolve()):
            raise ValueError('Index part outside index directory')
        hs = json.loads((folder / 'rows.json').read_text())
        vector = np.load(folder / 'embeddings.npy', mmap_mode='r', allow_pickle=False)
        if vector.ndim != 2 or vector.shape != (len(hs), 512):
            raise ValueError('Embedding/row shape mismatch')
        handles.extend(hs)
        vectors.append(vector)
        with gzip.open(folder / 'cards.jsonl.gz', 'rt') as stream:
            for line in stream:
                row = json.loads(line)
                row['print'] = row.get('print') or (f"{row['set']}/{row['card']}" if row.get('set') and row.get('card') else None)
                if 'catalog' not in row and 'family' in row:
                    row['catalog'] = row.pop('family')
                cards[row['handle']] = row
        for name, into in [('dupe-groups.json', groups), ('verifier-pictures.json', verifier)]:
            if (folder / name).exists():
                into.update(json.loads((folder / name).read_text()))
        if (folder / 'picker-embeddings.npy').exists():
            rows = json.loads((folder / 'picker-rows.json').read_text())
            vector = np.load(folder / 'picker-embeddings.npy', mmap_mode='r', allow_pickle=False)
            if vector.shape != (len(rows), 512):
                raise ValueError('Picker embedding/row shape mismatch')
            picker_rows.extend(rows)
            picker_vectors.append(vector)
    wanted = set(args.languages.split(',')) if args.languages else None
    eligible = {h: row for h, row in cards.items() if row.get('print') and (wanted is None or row.get('language') in wanted)}
    if not eligible:
        raise ValueError('No cards for requested languages')
    # Exactly mirror Scanner.__init__: a printless second view stands for the
    # first printed row in its *picture* group, in supplier metadata order.
    # Artwork groups are broader and must never manufacture extra candidates.
    first_print_by_group = {}
    for handle, row in cards.items():
        group = groups.get(handle)
        if group and row.get('print'):
            first_print_by_group.setdefault(group, handle)
    selected, rows = [], []
    for i, handle in enumerate(handles):
        row = cards[handle]
        stand_in = first_print_by_group.get(groups.get(handle)) if not row.get('print') else handle
        if stand_in in eligible:
            selected.append(i)
            rows.append({**eligible[stand_in], 'sourceHandle': handle} if stand_in != handle else row)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    staging = Path(tempfile.mkdtemp(prefix='.mobile-pack-', dir=args.output.parent))
    roles = {}
    def copied(source, relative, role):
        dest = staging / relative
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, dest)
        roles[relative] = role
    def written(relative, value, role):
        dump(staging / relative, value)
        roles[relative] = role
    try:
        models, inputs = {}, {}
        aliases = {'detector': 'detector', 'matcher': 'matcher', 'picker': 'picker', 'number-reader': 'numberReader', 'corner-reader': 'cornerReader', 'language-classifier': 'languageClassifier'}
        for prefix, alias in aliases.items():
            model = next(m for m in exported['models'] if m['file'].startswith(prefix))
            relative = f"models/{model['file']}"
            copied(args.models / model['file'], relative, 'model')
            models[alias] = relative
            inputs[alias] = model['inputs'][0]['name']
        written('heads.json', {key: value.tolist() for key, value in load_file(args.weights / 'models/heads.safetensors').items()}, 'config')
        for reader in ['number-reader', 'corner-reader']:
            copied(args.weights / f'models/{reader}.json', f'{reader}.json', 'config')
        copied(args.weights / 'pipeline.json', 'pipeline.json', 'config')
        rows_per_shard = 1024
        row_shards = []
        for start in range(0, len(rows), rows_per_shard):
            name = f'rows/{start // rows_per_shard:06d}.json'
            written(name, rows[start:start + rows_per_shard], 'catalogue')
            row_shards.append(name)
        languages = sorted({row['language'] for row in eligible.values()})
        language_ids = {language: i for i, language in enumerate(languages)}
        if len(languages) > 255:
            raise ValueError('Too many languages for compact row-language index')
        (staging / 'row-languages.u8').write_bytes(bytes(language_ids.get(row.get('language'), 255) for row in rows))
        roles['row-languages.u8'] = 'index'
        written('dupe-groups.json', groups, 'index')
        written('release.json', release, 'config')
        written('models-manifest.json', exported, 'config')
        # Chunk output to avoid allocating a second full fp32 gallery at build time.
        indices = set(selected)
        offset = 0
        with (staging / 'embeddings.f32').open('wb') as stream:
            for source in vectors:
                for start in range(0, len(source), 1024):
                    local = [i for i in range(start, min(start + 1024, len(source))) if offset + i in indices]
                    chunk = np.asarray(source[local], dtype='<f4')
                    if not np.isfinite(chunk).all():
                        raise ValueError('Non-finite embedding')
                    stream.write(chunk.tobytes())
                offset += len(source)
        roles['embeddings.f32'] = 'index'
        prints = {r['print'] for r in eligible.values()}
        pselected = [i for i, row in enumerate(picker_rows) if row['print'] in prints]
        written('picker-rows.json', [picker_rows[i] for i in pselected], 'catalogue')
        pindices, offset = set(pselected), 0
        with (staging / 'picker-embeddings.f32').open('wb') as stream:
            for source in picker_vectors:
                for start in range(0, len(source), 1024):
                    local = [i for i in range(start, min(start + 1024, len(source))) if offset + i in pindices]
                    chunk = np.asarray(source[local], dtype='<f4')
                    if not np.isfinite(chunk).all():
                        raise ValueError('Non-finite picker embedding')
                    stream.write(chunk.tobytes())
                offset += len(source)
        roles['picker-embeddings.f32'] = 'index'
        references, missing, seen = {}, [], {}
        for handle, row in eligible.items():
            picture = verifier.get(row['print']) or row.get('picture') or handle
            if picture not in seen:
                found = None
                if args.references:
                    for name in [f'{picture}{ext}' for ext in ['.jpg', '.jpeg', '.png', '.webp', '.avif', '']] + [f's1_960_{picture}.avif']:
                        candidate = args.references / name
                        if candidate.is_file():
                            found = candidate
                            break
                if found:
                    relative = f'references/{picture}.png'
                    (staging / 'references').mkdir(exist_ok=True)
                    # Decode AVIF/WebP at build time; all supported phone OS versions can decode PNG.
                    with Image.open(found) as image:
                        ImageOps.exif_transpose(image).convert('RGB').save(staging / relative, format='PNG')
                    roles[relative] = 'reference'
                    seen[picture] = relative
                else:
                    seen[picture] = None
            if seen[picture]:
                references[handle] = seen[picture]
                references[row['print']] = seen[picture]
            else:
                missing.append(row['print'])
        missing = sorted(set(missing))
        if args.require_references and missing:
            raise ValueError(f'{len(missing)} verifier references missing; cannot build a fully offline verified pack')
        written('references.json', references, 'config')
        written('missing-references.json', missing, 'config')
        for path in [args.weights / 'LICENSE.md', args.weights / 'NOTICE']:
            if path.exists():
                copied(path, f'licenses/{path.name}', 'license')
        for path in sorted((args.weights / 'LICENSES').rglob('*')):
            if path.is_file():
                copied(path, f'licenses/supplier/{path.relative_to(args.weights / "LICENSES")}', 'license')
        version = release.get('dataset', {}).get('date') or release.get('scanner')
        runtime = {'schemaVersion': 1, 'engineVersion': '1', 'indexVersion': '2', 'catalogueVersion': version,
                   'models': models, 'inputs': inputs, 'heads': 'heads.json', 'pipeline': 'pipeline.json',
                   'index': {'rowShards': row_shards, 'rowsPerShard': rows_per_shard, 'languageCodes': 'row-languages.u8',
                             'languages': languages, 'embeddings': 'embeddings.f32', 'dimensions': 512, 'count': len(rows)},
                   'pickerIndex': {'rows': 'picker-rows.json', 'embeddings': 'picker-embeddings.f32', 'dimensions': 512, 'count': len(pselected)},
                   'groups': 'dupe-groups.json',
                   'numberReader': 'number-reader.json', 'cornerReader': 'corner-reader.json',
                   'references': references, 'referencesComplete': not missing}
        written('runtime.json', runtime, 'config')
        assets = [{'path': path, 'bytes': (staging / path).stat().st_size, 'sha256': digest(staging / path), 'role': role} for path, role in sorted(roles.items())]
        manifest = {'schemaVersion': 1, 'id': args.id, 'engineVersion': '1', 'indexVersion': '2',
                    'catalogueVersion': version, 'languages': languages,
                    'referencesComplete': not missing, 'assets': assets}
        dump(staging / 'manifest.json', manifest)
        staging.rename(args.output)
        print(json.dumps({'manifest': str(args.output / 'manifest.json'), 'bytes': sum(a['bytes'] for a in assets),
                          'rows': len(rows), 'cards': len(eligible), 'pickerRows': len(pselected),
                          'missingReferences': len(missing), 'referencesComplete': not missing}, indent=2))
    finally:
        if staging.exists():
            shutil.rmtree(staging)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--weights', required=True, type=Path)
    parser.add_argument('--models', required=True, type=Path)
    parser.add_argument('--output', required=True, type=Path)
    parser.add_argument('--id', required=True)
    parser.add_argument('--languages', help='Optional comma-separated printed languages; omit to preserve all 16')
    parser.add_argument('--references', type=Path, help='Local directory of picture-handle image files')
    parser.add_argument('--require-references', action='store_true')
    build(parser.parse_args())


if __name__ == '__main__':
    main()
