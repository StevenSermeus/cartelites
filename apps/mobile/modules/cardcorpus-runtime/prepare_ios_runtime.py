#!/usr/bin/env python3
"""Prepare pinned official ORT iOS artifacts for CocoaPods (Python stdlib only)."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import tempfile
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parent
VERSION = '1.32.0'
NUGET = f'https://api.nuget.org/v3-flatcontainer/microsoft.ml.onnxruntime/{VERSION}/microsoft.ml.onnxruntime.{VERSION}.nupkg'
FRAMEWORK_SHA = '339162cb352a4220321548b8387bc753e1b845633106c8c9cb9791ef2668b65e'


def digest(path):
    with path.open('rb') as stream:
        h = hashlib.sha256()
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            h.update(chunk)
        return h.hexdigest()


def download(url, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    with urllib.request.urlopen(url, timeout=120) as response, target.open('wb') as out:
        shutil.copyfileobj(response, out)


def prepare(package=None):
    specs = ROOT / 'ios-runtime-specs'
    manifest_path = specs / 'vendor-sha256.json'
    expected = json.loads(manifest_path.read_text())
    vendor = ROOT / 'vendor'
    stamp = vendor / '.installed-sha256.json'
    if stamp.exists():
        installed = json.loads(stamp.read_text())
        if installed.get('manifest') == digest(manifest_path) and all(
            (vendor / name).is_file() and digest(vendor / name) == sha
            for name, sha in installed['files'].items()
        ):
            print('Verified ONNX Runtime iOS cache')
            return
    with tempfile.TemporaryDirectory(prefix='.ort-ios-', dir=ROOT) as temp:
        stage = Path(temp) / 'vendor'
        stage.mkdir()
        archive = Path(package) if package else Path(temp) / 'runtime.nupkg'
        if not package:
            print('Downloading official Microsoft ONNX Runtime iOS dependency', flush=True)
            download(NUGET, archive)
        with zipfile.ZipFile(archive) as nuget:
            for member, target in [
                ('runtimes/ios/native/onnxruntime.xcframework.zip', 'onnxruntime.xcframework.zip'),
                ('LICENSE', 'LICENSE'), ('ThirdPartyNotices.txt', 'ThirdPartyNotices.txt')
            ]:
                (stage / target).write_bytes(nuget.read(member))
        if digest(stage / 'onnxruntime.xcframework.zip') != FRAMEWORK_SHA:
            raise RuntimeError('Official framework SHA-256 mismatch')
        for name, sha in expected.items():
            relative = Path(name).relative_to('vendor')
            target = stage / relative
            if relative.as_posix().startswith('objc/') and not name.endswith('.podspec.json'):
                source = relative.relative_to('objc').as_posix()
                download(f'https://raw.githubusercontent.com/microsoft/onnxruntime/v{VERSION}/{source}', target)
            elif name.endswith('.podspec.json'):
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(specs / relative, target)
            if not target.is_file() or digest(target) != sha:
                raise RuntimeError(f'Pinned dependency hash mismatch: {name}')
        with zipfile.ZipFile(stage / 'onnxruntime.xcframework.zip') as framework:
            for member in framework.infolist():
                target = (stage / member.filename).resolve()
                if not target.is_relative_to(stage.resolve()):
                    raise RuntimeError('Unsafe framework archive path')
            framework.extractall(stage)
        shutil.copytree(stage / 'onnxruntime.xcframework/ios-arm64_x86_64-simulator/onnxruntime.framework/Headers', stage / 'Headers')
        installed = {'manifest': digest(manifest_path), 'files': {
            p.relative_to(stage).as_posix(): digest(p) for p in stage.rglob('*') if p.is_file()
        }}
        (stage / '.installed-sha256.json').write_text(json.dumps(installed, indent=2) + '\n')
        # Never replace a working cache until the full replacement has verified.
        previous = ROOT / 'vendor.previous'
        if previous.exists():
            shutil.rmtree(previous)
        if vendor.exists():
            vendor.rename(previous)
        try:
            stage.rename(vendor)
        except BaseException:
            if previous.exists():
                previous.rename(vendor)
            raise
        if previous.exists():
            shutil.rmtree(previous)
    print('Prepared verified ONNX Runtime iOS dependencies')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--nuget', type=Path, help='Use an already downloaded official NuGet package')
    args = parser.parse_args()
    prepare(args.nuget)
