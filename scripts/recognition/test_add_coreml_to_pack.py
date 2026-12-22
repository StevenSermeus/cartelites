import argparse
import contextlib
import io
import json
from pathlib import Path
import tempfile
import unittest

from add_coreml_to_pack import add, digest


class AddCoreMLToPackTests(unittest.TestCase):
    def fixture(self, root):
        pack, coreml = root / 'pack', root / 'coreml'
        (pack / 'models').mkdir(parents=True)
        (pack / 'models/matcher.onnx').write_bytes(b'matcher')
        (pack / 'models/detector.onnx').write_bytes(b'detector')
        (pack / 'embeddings.f32').write_bytes(b'\0' * 8)
        runtime = {'schemaVersion': 1, 'models': {'matcher': 'models/matcher.onnx', 'detector': 'models/detector.onnx'},
                   'inputs': {'matcher': 'x', 'detector': 'x'}}
        (pack / 'runtime.json').write_text(json.dumps(runtime))
        roles = {'models/matcher.onnx': 'model', 'models/detector.onnx': 'model', 'embeddings.f32': 'index', 'runtime.json': 'config'}
        (pack / 'manifest.json').write_text(json.dumps({'schemaVersion': 1, 'id': 'source', 'engineVersion': '1', 'assets': [
            {'path': p, 'bytes': (pack / p).stat().st_size, 'sha256': digest(pack / p), 'role': r} for p, r in sorted(roles.items())]}))
        models = {}
        for name, alias, shapes in [('matcher', 'matcher', [[1, 3, 224, 224]]),
                                    ('detector-1280x960', 'detector', [[1, 3, 1280, 960]]),
                                    ('detector-960x1280', 'detector', [[1, 3, 960, 1280]])]:
            folder = coreml / 'mlmodelc' / f'{name}.mlmodelc'
            (folder / 'weights').mkdir(parents=True)
            (folder / 'model.mil').write_text(name)
            (folder / 'weights/weight.bin').write_bytes(name.encode() * 3)
            models[name] = {'alias': alias, 'input': 'x', 'shapes': shapes, 'mlmodelc': f'mlmodelc/{name}.mlmodelc',
                            'sourceSha256': digest(pack / runtime['models'][alias]),
                            'compiledFiles': [{'path': str(p.relative_to(coreml)), 'bytes': p.stat().st_size}
                                              for p in sorted(folder.rglob('*')) if p.is_file()]}
        (coreml / 'models-coreml.json').write_text(json.dumps({'models': models}))
        return argparse.Namespace(pack=pack, coreml=coreml, output=root / 'derived', id='derived', link=False, verify=True)

    def test_adds_compiled_trees_and_optional_runtime_key_without_touching_the_source(self):
        with tempfile.TemporaryDirectory() as temp:
            args = self.fixture(Path(temp))
            before = (args.pack / 'manifest.json').read_text(), (args.pack / 'runtime.json').read_text()
            with contextlib.redirect_stdout(io.StringIO()):
                add(args)
            self.assertEqual(before, ((args.pack / 'manifest.json').read_text(), (args.pack / 'runtime.json').read_text()))
            runtime = json.loads((args.output / 'runtime.json').read_text())
            original = json.loads(before[1])
            self.assertEqual({k: v for k, v in runtime.items() if k != 'coremlModels'}, original)
            self.assertEqual(runtime['coremlModels'], {
                'matcher': {'1x3x224x224': 'coreml/matcher.mlmodelc'},
                'detector': {'1x3x1280x960': 'coreml/detector-1280x960.mlmodelc',
                             '1x3x960x1280': 'coreml/detector-960x1280.mlmodelc'}})
            manifest = json.loads((args.output / 'manifest.json').read_text())
            self.assertEqual(manifest['id'], 'derived')
            paths = [a['path'] for a in manifest['assets']]
            self.assertEqual(paths, sorted(paths))
            self.assertIn('coreml/matcher.mlmodelc/weights/weight.bin', paths)
            for asset in manifest['assets']:
                self.assertEqual(digest(args.output / asset['path']), asset['sha256'])
                self.assertEqual((args.output / asset['path']).stat().st_size, asset['bytes'])
                if asset['path'].startswith('coreml/'):
                    self.assertEqual(asset['role'], 'model')

    def test_refuses_models_converted_from_another_onnx_and_corrupt_sources(self):
        with tempfile.TemporaryDirectory() as temp:
            args = self.fixture(Path(temp))
            index = json.loads((args.coreml / 'models-coreml.json').read_text())
            index['models']['matcher']['sourceSha256'] = '0' * 64
            (args.coreml / 'models-coreml.json').write_text(json.dumps(index))
            with self.assertRaisesRegex(ValueError, 'not converted from'):
                add(args)
            self.assertFalse(args.output.exists())
            (args.pack / 'embeddings.f32').write_bytes(b'\1' * 8)
            with self.assertRaisesRegex(ValueError, 'Invalid source pack asset'):
                add(args)
            self.assertFalse(args.output.exists())


if __name__ == '__main__':
    unittest.main()
