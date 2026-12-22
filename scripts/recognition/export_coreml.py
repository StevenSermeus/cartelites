#!/usr/bin/env python3
"""Convert the six CardCorpus ONNX networks to Core ML ML Programs (.mlpackage + .mlmodelc).

Route: ONNX -> (onnxslim static shapes for the transformers) -> onnx2torch -> torch.jit.trace
-> coremltools ML Program. coremltools no longer reads ONNX itself. onnx2torch lacks LSTM,
so the readers' bidirectional LSTMs are mapped to torch.nn.LSTM here (zero initial states,
as exported by the supplier). Every traced network is compared with ONNX Runtime CPU before
conversion; a mismatch aborts the export.

Requires macOS with Xcode (xcrun coremlcompiler) and, in a virtualenv:
  pip install coremltools torch==2.7.0 onnx onnx2torch onnxslim onnxruntime numpy
Input and output names are those of the ONNX models (pack runtime.json "inputs").
The compiled .mlmodelc trees are what the app loads; it never compiles on device.
"""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import time

ALIASES = {'detector': 'detector', 'matcher': 'matcher', 'picker': 'picker', 'number-reader': 'numberReader',
           'corner-reader': 'cornerReader', 'language-classifier': 'languageClassifier'}


def sha(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def number_batches(config):
    # Mirrors taggedNumberRegions() in recognitionEngine.ts: the quick pass (3 dy x 1 dx x 2 scales),
    # its complement, and the full 5 x 3 x 2 grid.
    slots = len(config['slots'])
    full, quick = slots * 5 * 3 * 2, slots * 3 * 1 * 2
    return sorted({quick, full - quick, full})


def corner_batches(config):
    # Mirrors taggedCornerRegions(): quick pass = middle dy x three middle dx, its complement, full grid.
    dys, dxs = len(config.get('dy', [0] * 3)), len(config.get('dx', [0] * 5))
    widths, slots = len(config.get('widths', [0] * 2)), len(config['slots'])
    full, quick = slots * dys * dxs * widths, slots * min(1, dys) * min(3, dxs) * widths
    return sorted({quick, full - quick, full})


def specs(pack):
    """Alias -> list of compiled variants. A variant with several shapes uses EnumeratedShapes."""
    number = json.loads((pack / 'number-reader.json').read_text())
    corner = json.loads((pack / 'corner-reader.json').read_text())
    return {
        # One static model per canvas: the enumerated-shape detector aborts the process (SIGTRAP)
        # on Core ML's CPU path (macOS 26 / coremltools 9), which .all may also select on a phone.
        'detector': [{'name': f'detector-{s[2]}x{s[3]}', 'shapes': [s], 'static': False}
                     for s in [[1, 3, 1280, 960], [1, 3, 960, 1280], [1, 3, 1280, 1280]]],
        'matcher': [{'name': 'matcher', 'shapes': [[1, 3, 224, 224]], 'static': True}],
        'picker': [{'name': 'picker', 'shapes': [[1, 3, 448, 320]], 'static': True}],
        'languageClassifier': [{'name': 'languageClassifier', 'shapes': [[1, 3, 336, 448]], 'static': True}],
        # Quick pass first: the default shape of an enumerated model is the one most cards need.
        'numberReader': [{'name': 'numberReader', 'static': False,
                          'shapes': [[b, 1, 48, 384] for b in number_batches(number)]}],
        'cornerReader': [{'name': 'cornerReader', 'static': False,
                          'shapes': [[b, 1, 48, 384] for b in corner_batches(corner)]}],
    }


def register_lstm():
    import torch
    from torch import nn
    from onnx2torch.node_converters.registry import add_converter
    from onnx2torch.utils.common import OnnxMapping, OperationConverterResult

    class OnnxLSTM(nn.Module):
        def __init__(self, lstm, hidden, directions):
            super().__init__()
            self.lstm, self.hidden, self.directions = lstm, hidden, directions

        def forward(self, x):
            y, (h, c) = self.lstm(x)
            steps, batch = x.shape[0], x.shape[1]
            # ONNX Y is [seq, directions, batch, hidden]; PyTorch concatenates directions on the last axis.
            y = y.reshape(steps, batch, self.directions, self.hidden).permute(0, 2, 1, 3)
            return y, h, c

    def convert(node, graph):
        a = node.attributes
        direction = a.get('direction', 'forward')
        direction = direction.decode() if isinstance(direction, bytes) else direction
        if a.get('layout', 0) != 0 or direction == 'reverse' or a.get('activations') or a.get('clip') or a.get('input_forget'):
            raise NotImplementedError(f'Unsupported LSTM attributes: {a}')
        inputs = list(node.input_values) + [''] * 8
        if inputs[4]:
            raise NotImplementedError('LSTM sequence_lens is not supported')
        tensor = lambda name: torch.from_numpy(graph.initializers[name].to_numpy().copy()).float()
        w, r = tensor(inputs[1]), tensor(inputs[2])
        b = tensor(inputs[3]) if inputs[3] else torch.zeros(w.shape[0], 2 * w.shape[1])
        directions, hidden = w.shape[0], a['hidden_size']
        lstm = nn.LSTM(w.shape[2], hidden, batch_first=False, bidirectional=directions == 2)
        order = lambda t: torch.cat([t[k * hidden:(k + 1) * hidden] for k in (0, 2, 3, 1)])  # ONNX iofc -> torch ifgo
        with torch.no_grad():
            for d in range(directions):
                suffix = '_l0' + ('_reverse' if d else '')
                getattr(lstm, 'weight_ih' + suffix).copy_(order(w[d]))
                getattr(lstm, 'weight_hh' + suffix).copy_(order(r[d]))
                getattr(lstm, 'bias_ih' + suffix).copy_(order(b[d, :4 * hidden]))
                getattr(lstm, 'bias_hh' + suffix).copy_(order(b[d, 4 * hidden:]))
        # Initial states (inputs 5 and 6) are zero tensors in the exported readers; checked against ORT below.
        return OperationConverterResult(torch_module=OnnxLSTM(lstm, hidden, directions),
                                        onnx_mapping=OnnxMapping(inputs=(inputs[0],), outputs=node.output_values))

    for version in (7, 14):
        try:
            add_converter(operation_type='LSTM', version=version)(convert)
        except ValueError:
            pass


def relative_reshapes(model, shape):
    """Replace shape-computed Reshapes that keep the first two axes by the constant [0, 0, -1].

    onnx2torch turns Shape outputs into trace constants, which would freeze the readers' batch
    size; ONNX "0" copies the input dimension and stays dynamic once traced.
    """
    import onnx
    from onnx import helper, numpy_helper
    import numpy as np
    constants = {i.name for i in model.graph.initializer}
    constants |= {o for n in model.graph.node if n.op_type == 'Constant' for o in n.output}
    candidates = [n for n in model.graph.node if n.op_type == 'Reshape' and n.input[1] not in constants]
    if not candidates:
        return model, 0
    probe = onnx.ModelProto()
    probe.CopyFrom(model)
    dims = probe.graph.input[0].type.tensor_type.shape.dim
    for dim, size in zip(dims, shape):
        dim.Clear()
        dim.dim_value = size
    known = {v.name: [d.dim_value for d in v.type.tensor_type.shape.dim]
             for v in onnx.shape_inference.infer_shapes(probe, data_prop=True).graph.value_info}
    patched = 0
    for node in candidates:
        source, target = known.get(node.input[0]), known.get(node.output[0])
        if not source or not target or 0 in source + target or len(target) != 3 or source[:2] != target[:2]:
            continue
        name = node.output[0] + '_relative_shape'
        model.graph.initializer.append(numpy_helper.from_array(np.array([0, 0, -1], np.int64), name))
        node.input[1] = name
        patched += 1
    return model, patched


def compare(a, b):
    import numpy as np
    a, b = np.asarray(a, np.float64).ravel(), np.asarray(b, np.float64).ravel()
    return {'cosine': float(np.dot(a, b) / max(1e-30, np.linalg.norm(a) * np.linalg.norm(b))),
            'maxAbsError': float(np.abs(a - b).max())}


def export(alias, source, spec, precision, out, log):
    import numpy as np
    import onnx
    import onnxruntime as ort
    import torch
    import coremltools as ct
    from onnx2torch import convert
    model = onnx.load(str(source))
    input_name = model.graph.input[0].name
    output_names = [o.name for o in model.graph.output]
    default = spec['shapes'][0]
    if spec['static']:
        import onnxslim
        model = onnxslim.slim(model, input_shapes=[f"{input_name}:{','.join(map(str, default))}"])
    elif len({s[0] for s in spec['shapes']}) > 1:
        model, patched = relative_reshapes(model, default)
        log(f'  {alias}: {patched} reshape(s) made batch-relative')
    torch_model = convert(model).eval()
    with torch.no_grad():
        traced = torch.jit.trace(torch_model, torch.from_numpy(np.zeros(default, np.float32)), strict=False)
    session = ort.InferenceSession(str(source), providers=['CPUExecutionProvider'])
    rng = np.random.default_rng(20261222)
    # The traced graph is what coremltools converts; check it at every enumerated shape.
    for shape in spec['shapes']:
        x = rng.uniform(0, 1, shape).astype(np.float32)
        with torch.no_grad():
            y = traced(torch.from_numpy(x))
        y = y if isinstance(y, (tuple, list)) else (y,)
        for name, mine, ref in zip(output_names, y, session.run(None, {input_name: x})):
            result = compare(mine.numpy(), ref)
            log(f'  traced torch vs ORT {alias} {shape} {name}: {result}')
            if tuple(mine.shape) != ref.shape or result['cosine'] < 0.99999:
                raise RuntimeError(f'onnx2torch parity failed for {alias} {name}: {result}')
    shape = ct.EnumeratedShapes(shapes=spec['shapes'], default=default) if len(spec['shapes']) > 1 else default
    started = time.time()
    mlmodel = ct.convert(
        traced, convert_to='mlprogram', minimum_deployment_target=ct.target.iOS17,
        inputs=[ct.TensorType(name=input_name, shape=shape, dtype=np.float32)],
        outputs=[ct.TensorType(name=name, dtype=np.float32) for name in output_names],
        compute_precision=ct.precision.FLOAT16 if precision == 'fp16' else ct.precision.FLOAT32,
        compute_units=ct.ComputeUnit.ALL)
    mlmodel.short_description = f'CardCorpus {alias} ({precision}) converted from {source.name}'
    package = out / 'mlpackage' / f"{spec['name']}.mlpackage"
    if package.exists():
        shutil.rmtree(package)
    package.parent.mkdir(parents=True, exist_ok=True)
    mlmodel.save(str(package))
    compiled_root = out / 'mlmodelc'
    compiled = compiled_root / f"{spec['name']}.mlmodelc"
    if compiled.exists():
        shutil.rmtree(compiled)
    compiled_root.mkdir(parents=True, exist_ok=True)
    subprocess.run(['xcrun', 'coremlcompiler', 'compile', str(package), str(compiled_root)], check=True,
                   stdout=subprocess.DEVNULL)
    files = sorted(p for p in compiled.rglob('*') if p.is_file())
    log(f"  {spec['name']}: converted in {time.time() - started:.1f}s, {sum(p.stat().st_size for p in files)} compiled bytes")
    return {'alias': alias, 'source': source.name, 'sourceSha256': sha(source), 'precision': precision,
            'input': input_name, 'shapes': spec['shapes'], 'outputs': output_names,
            'mlpackage': str(package.relative_to(out)), 'mlmodelc': str(compiled.relative_to(out)),
            'compiledFiles': [{'path': str(p.relative_to(out)), 'bytes': p.stat().st_size} for p in files]}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--pack', required=True, type=Path,
                        help='Folder with runtime.json, number-reader.json, corner-reader.json and the models/ it names')
    parser.add_argument('--output', required=True, type=Path)
    parser.add_argument('--only', help='Comma-separated aliases (default: all six)')
    # fp16 matcher embeddings collapse on the Neural Engine (cosine 0.54-0.89) and fp16 readers flip
    # 2-6% of greedy CTC strip reads; fp32 programs stay off the ANE and match ORT exactly.
    parser.add_argument('--fp32', default='matcher,numberReader,cornerReader',
                        help='Comma-separated aliases converted with float32 compute precision ("" for all fp16)')
    args = parser.parse_args()
    runtime = json.loads((args.pack / 'runtime.json').read_text())
    manifest_path = args.pack / 'models-manifest.json'
    checksums = {m['file']: m['sha256'] for m in json.loads(manifest_path.read_text())['models']} if manifest_path.exists() else {}
    wanted = args.only.split(',') if args.only else list(ALIASES.values())
    fp32 = set(filter(None, args.fp32.split(',')))
    unknown = (set(wanted) | fp32) - set(ALIASES.values())
    if unknown:
        parser.error(f'Unknown aliases: {sorted(unknown)}')
    args.output.mkdir(parents=True, exist_ok=True)
    log_file = (args.output / 'export.log').open('a')

    def log(message):
        print(message, flush=True)
        log_file.write(message + '\n')

    register_lstm()
    import coremltools as ct
    import torch
    import onnx2torch
    index_path = args.output / 'models-coreml.json'
    index = json.loads(index_path.read_text()) if index_path.exists() else {'models': {}}
    all_specs = specs(args.pack)
    for alias in wanted:
        source = args.pack / runtime['models'][alias]
        expected = checksums.get(source.name)
        if expected and sha(source) != expected:
            raise ValueError(f'ONNX checksum mismatch: {source}')
        if runtime.get('inputs', {}).get(alias) not in (None, 'x' if alias != 'languageClassifier' else 'image'):
            log(f'  note: runtime.json input for {alias} is {runtime["inputs"][alias]}')
        index['models'] = {k: v for k, v in index['models'].items() if v['alias'] != alias}
        for spec in all_specs[alias]:
            log(f'== {spec["name"]} ({"fp32" if alias in fp32 else "fp16"}) from {source.name}')
            index['models'][spec['name']] = export(alias, source, spec, 'fp32' if alias in fp32 else 'fp16', args.output, log)
    index.update({'schemaVersion': 1, 'coremltoolsVersion': ct.__version__, 'torchVersion': torch.__version__,
                  'onnx2torchVersion': getattr(onnx2torch, '__version__', 'unknown'), 'minimumDeploymentTarget': 'iOS17',
                  'xcode': subprocess.run(['xcodebuild', '-version'], capture_output=True, text=True).stdout.split('\n')[0],
                  'python': sys.version.split()[0]})
    index_path.write_text(json.dumps(index, indent=2))
    log(f'Wrote {index_path}')


if __name__ == '__main__':
    main()
