"""Rotate a tested private Android build on mounted Drive. Dry run by default."""
import argparse
import fcntl
import hashlib
import json
import re
import shutil
import subprocess
from pathlib import Path
from tempfile import mkdtemp

DRIVE = Path('/mnt/g/My Drive')
APPS = {
    'com.cleartexteditions.ethiopiancanon': 'Ethiopian Bible',
    'com.cleartexteditions.aquinas': 'Learn Thomas Aquinas',
    'com.libraryofages.app': 'Library of Ages',
}


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def inspect(path):
    if path.is_symlink() or not path.is_file():
        raise ValueError(f'Expected a regular file: {path}')
    def output(*args):
        return subprocess.check_output([*args, str(path)], text=True)
    info = output('aapt', 'dump', 'badging')
    match = re.search(r"^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'", info, re.M)
    certs = re.findall(r'^Signer #\d+ certificate SHA-256 digest: ([a-f0-9]{64})$',
                       output('apksigner', 'verify', '--print-certs'), re.M)
    if not match or len(certs) != 1:
        raise ValueError(f'Cannot establish unique signed identity for {path}')
    package, code, version = match.groups()
    return dict(package=package, code=int(code), version=version, signer=certs[0],
                bytes=path.stat().st_size, sha256=digest(path))


def candidates(folder, package):
    return {f: meta for f in folder.iterdir() if f.suffix.lower() == '.apk'
            and (meta := inspect(f))['package'] in (package, package + '.preview')}


def rotate(apk, tested, apply=False, root=DRIVE):
    folder, archive = root / 'App test builds', root / 'App test build archive'
    if not folder.is_dir() or folder.is_symlink() or archive.is_symlink():
        raise ValueError('Check the Drive mount and folders')
    new = inspect(apk)
    package = new['package']
    if package not in APPS or tested != new['sha256']:
        raise ValueError('Expected an approved main package and the exact tested SHA-256')
    old = candidates(folder, package)
    matching = [m for m in old.values() if m['package'] == package]
    if not matching or any(m['signer'] != new['signer'] or m['code'] >= new['code'] for m in matching):
        raise ValueError('No compatible main baseline, changed signer or non-increasing version')
    dest = folder / f"{APPS[package]} - Android {new['code']}.apk"
    if dest.exists():
        raise FileExistsError(dest)
    plan = dict(candidate=new, destination=str(dest), archive={p.name: m for p, m in old.items()})
    if not apply:
        return plan
    archive.mkdir(exist_ok=True)
    batch = Path(mkdtemp(prefix=f"{package}-{new['code']}-", dir=archive))
    stage = batch / 'candidate.partial'
    shutil.copyfile(apk, stage)
    if digest(stage) != tested or candidates(folder, package) != old or dest.exists():
        raise ValueError('Candidate or install folder changed during staging')
    moved = []
    installed = False
    try:
        for path, meta in old.items():
            saved = batch / path.name
            path.rename(saved)
            moved.append((path, saved))
            if digest(saved) != meta['sha256']:
                raise ValueError('Archive verification failed')
        stage.rename(dest)
        installed = True
        if candidates(folder, package) != {dest: new}:
            raise ValueError('Drive verification failed')
    except Exception:
        if installed and dest.exists() and digest(dest) == tested:
            dest.rename(stage)
        for path, saved in reversed(moved):
            if not path.exists():
                saved.rename(path)
        raise
    return {**plan, 'archived_in': str(batch)}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('apk', type=Path)
    parser.add_argument('--tested-sha256', required=True)
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    with open('/tmp/cte-private-apk.lock', 'a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        print(json.dumps(rotate(args.apk, args.tested_sha256, args.apply), indent=2))
