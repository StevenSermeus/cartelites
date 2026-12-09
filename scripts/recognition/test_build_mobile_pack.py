import argparse
import contextlib
import gzip
import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest

import numpy as np
from PIL import Image
from safetensors.numpy import save_file

from build_mobile_pack import build, digest


class MobilePackBuilderTests(unittest.TestCase):
    def fixture(self, root):
        weights, models = root / 'weights', root / 'models'
        (weights / 'models').mkdir(parents=True)
        (weights / 'index').mkdir()
        models.mkdir()
        cards = [
            {'handle': 'en1', 'kind': 'card', 'set': 'english/base', 'card': '1', 'language': 'en', 'artwork_group': 'a1'},
            {'handle': 'fr1', 'kind': 'card', 'set': 'french/base', 'card': '1', 'language': 'fr', 'artwork_group': 'a1'},
            {'handle': 'fr2', 'kind': 'card', 'set': 'french/base', 'card': '2', 'language': 'fr', 'artwork_group': 'a1'},
            {'handle': 'view-1', 'kind': 'view', 'artwork_group': 'a1'},
            {'handle': 'view-2', 'kind': 'view', 'artwork_group': 'a1'},
        ]
        with gzip.open(weights / 'index/cards.jsonl.gz', 'wt') as stream:
            stream.write('\n'.join(json.dumps(row) for row in cards))
        (weights / 'index/rows.json').write_text(json.dumps(['view-1', 'en1', 'fr1', 'fr2', 'view-2']))
        np.save(weights / 'index/embeddings.npy', np.stack([np.full(512, n, dtype=np.float16) for n in [3, 1, 2, 4, 5]]))
        (weights / 'index/dupe-groups.json').write_text(json.dumps({'en1': 'p1', 'view-2': 'p1', 'fr1': 'p2', 'fr2': 'p2', 'view-1': 'p2'}))
        (weights / 'index/release.json').write_text(json.dumps({'dataset': {'date': 'test'}}))
        (weights / 'pipeline.json').write_text('{}')
        for reader in ['number-reader', 'corner-reader']:
            (weights / f'models/{reader}.json').write_text('{}')
        save_file({'orient_hidden': np.zeros((2, 2), dtype=np.float32)}, weights / 'models/heads.safetensors')
        manifest = []
        for name in ['detector', 'matcher', 'picker', 'number-reader', 'corner-reader', 'language-classifier']:
            file = models / f'{name}.onnx'
            file.write_bytes(name.encode())
            manifest.append({'file': file.name, 'bytes': file.stat().st_size, 'sha256': digest(file), 'inputs': [{'name': 'x'}]})
        (models / 'models-manifest.json').write_text(json.dumps({'models': manifest}))
        (weights / 'SHA256SUMS').write_text('\n'.join(f'{digest(path)}  {path.relative_to(weights)}' for path in sorted(weights.rglob('*')) if path.is_file()))
        references = root / 'references'
        references.mkdir()
        Image.new('RGB', (12, 16), 'red').save(references / 'fr1.png')
        Image.new('RGB', (12, 16), 'blue').save(references / 'fr2.png')
        return argparse.Namespace(weights=weights, models=models, output=root / 'pack', id='test', languages='fr', references=references, require_references=False)

    def test_subset_uses_first_picture_group_print_before_language_mask_and_keeps_vector_order(self):
        with tempfile.TemporaryDirectory() as temp:
            args = self.fixture(Path(temp))
            with contextlib.redirect_stdout(io.StringIO()):
                build(args)
            runtime = json.loads((args.output / 'runtime.json').read_text())
            rows = [row for shard in runtime['index']['rowShards'] for row in json.loads((args.output / shard).read_text())]
            self.assertNotIn('rows', runtime['index'])
            self.assertFalse((args.output / 'rows.json').exists())
            codes = (args.output / runtime['index']['languageCodes']).read_bytes()
            self.assertEqual(len(codes), len(rows))
            self.assertEqual([runtime['index']['languages'][code] for code in codes], [row['language'] for row in rows])
            self.assertEqual(runtime['indexVersion'], '2')
            self.assertEqual([r['handle'] for r in rows], ['fr1', 'fr1', 'fr2'])
            self.assertEqual(rows[0]['sourceHandle'], 'view-1')
            self.assertEqual(rows[0]['print'], 'french/base/1')
            self.assertNotIn('artworkGroups', runtime)
            self.assertTrue(all(r['language'] == 'fr' for r in rows))
            vectors = np.fromfile(args.output / runtime['index']['embeddings'], dtype='<f4').reshape(-1, 512)
            self.assertEqual(vectors[:, 0].tolist(), [3, 2, 4])
            self.assertEqual(runtime['references']['french/base/1'], 'references/fr1.png')
            manifest = json.loads((args.output / 'manifest.json').read_text())
            self.assertTrue(manifest['referencesComplete'])
            for asset in manifest['assets']:
                self.assertEqual(digest(args.output / asset['path']), asset['sha256'])

    def test_multiple_metadata_shards_share_exact_vector_and_language_offsets(self):
        with tempfile.TemporaryDirectory() as temp:
            args = self.fixture(Path(temp))
            args.languages = None
            args.references = None
            count = 1027
            cards = [{'handle': f'card-{i}', 'kind': 'card', 'set': 'test/set', 'card': str(i),
                      'language': 'en' if i % 2 else 'fr'} for i in range(count)]
            with gzip.open(args.weights / 'index/cards.jsonl.gz', 'wt') as stream:
                stream.write('\n'.join(json.dumps(row) for row in cards))
            (args.weights / 'index/rows.json').write_text(json.dumps([row['handle'] for row in cards]))
            np.save(args.weights / 'index/embeddings.npy', np.repeat(np.arange(count, dtype=np.float16)[:, None], 512, axis=1))
            (args.weights / 'SHA256SUMS').write_text('\n'.join(
                f'{digest(path)}  {path.relative_to(args.weights)}' for path in sorted(args.weights.rglob('*'))
                if path.is_file() and path.name != 'SHA256SUMS'))
            with contextlib.redirect_stdout(io.StringIO()):
                build(args)
            runtime = json.loads((args.output / 'runtime.json').read_text())
            index = runtime['index']
            self.assertEqual(index['rowsPerShard'], 1024)
            self.assertEqual(index['count'], count)
            shards = [json.loads((args.output / name).read_text()) for name in index['rowShards']]
            self.assertEqual([len(shard) for shard in shards], [1024, 3])
            rows = [row for shard in shards for row in shard]
            codes = (args.output / index['languageCodes']).read_bytes()
            vectors = np.fromfile(args.output / index['embeddings'], dtype='<f4').reshape(-1, 512)
            for i, row in enumerate(rows):
                self.assertEqual(row['handle'], cards[i]['handle'])
                self.assertEqual(index['languages'][codes[i]], row['language'])
                self.assertEqual(float(vectors[i, 0]), i)

    def test_corrupt_inputs_and_missing_required_references_never_publish(self):
        with tempfile.TemporaryDirectory() as temp:
            args = self.fixture(Path(temp))
            args.languages = None
            args.require_references = True
            with self.assertRaisesRegex(ValueError, 'references missing'):
                build(args)
            self.assertFalse(args.output.exists())
            (args.models / 'detector.onnx').write_bytes(b'changed')
            with self.assertRaisesRegex(ValueError, 'ONNX checksum'):
                build(args)
            self.assertFalse(args.output.exists())


if __name__ == '__main__':
    unittest.main()
