"""Offline export/import of private application state. Run via make backup/restore."""
from contextlib import closing
from io import BytesIO
from pathlib import Path
import os
import shutil
import stat
import sys
import tarfile
import tempfile

MAGIC = b'anden-private-state-v1\n'
HEADER = 'ANDEN-BACKUP'
MAX_FILES = 1024
MAX_BYTES = 8 * 1024**3

def pack(directory, stream):
    entries = sorted(directory.iterdir())
    if not entries:
        raise ValueError('No application state to back up')
    with tarfile.open(fileobj=stream, mode='w|gz') as archive:
        meta = tarfile.TarInfo(HEADER)
        meta.size = len(MAGIC)
        archive.addfile(meta, BytesIO(MAGIC))
        for path in entries:
            if not stat.S_ISREG(path.lstat().st_mode) or path.name == HEADER:
                raise ValueError('Unexpected state entry; archive not completed')
            archive.add(path, arcname=path.name, recursive=False)

def unpack(directory, stream):
    if any(directory.iterdir()):
        raise ValueError('Restore refused: use a new, empty state volume')
    with tempfile.TemporaryDirectory(dir=directory) as tmp:
        stage = Path(tmp)
        names = set()
        size = 0
        with tarfile.open(fileobj=stream, mode='r|gz') as archive:
            for info in archive:
                if not names:
                    if (info.name != HEADER or not info.isreg() or info.size != len(MAGIC)
                            or archive.extractfile(info).read() != MAGIC):
                        raise ValueError('Not an Andén state backup')
                else:
                    if (info.name in ('', '.', '..', HEADER) or '/' in info.name or '\\' in info.name
                            or info.name in names or not info.isreg() or info.issparse()
                            or len(names) >= MAX_FILES or size + info.size > MAX_BYTES):
                        raise ValueError('Invalid backup entry or size')
                    dest = stage / info.name
                    with dest.open('xb') as out, closing(archive.extractfile(info)) as src:
                        shutil.copyfileobj(src, out)
                    dest.chmod(0o600)
                    os.utime(dest, (info.mtime, info.mtime))
                    size += info.size
                names.add(info.name)
        if len(names) < 2:
            raise ValueError('Empty or incomplete backup')
        for p in stage.iterdir():
            p.replace(directory / p.name)

if __name__ == '__main__':
    os.umask(0o077)
    root = Path(os.environ['ANDEN_STATE'])
    if sys.argv[1:] == ['backup']:
        pack(root, sys.stdout.buffer)
    elif sys.argv[1:] == ['restore']:
        unpack(root, sys.stdin.buffer)
    else:
        sys.exit('Expected backup or restore')
