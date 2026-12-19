"""Resolve world storage and commit folder uploads on the instance filesystem."""
import re
import shutil
import tempfile
from pathlib import Path
from uuid import uuid4

from fastapi import HTTPException


def world_root(instance: Path) -> Path:
    name = "world"
    config = instance / "server.properties"
    if config.is_file():
        for line in config.read_text(encoding="utf-8-sig").splitlines():
            match = re.match(r"^\s*level-name\s*[:=]\s*(.*)$", line)
            if match:
                name = match[1].strip() or "world"
    if (name.startswith(".") or any(c in name for c in "/\\:\0")
            or name.lower() in {"plugins", "mods", "logs", "config", "libraries", "versions", "cache"}):
        raise HTTPException(409, "지원하지 않는 월드 폴더 이름입니다.")
    root = instance / name
    if root.is_symlink() or (name != "world" and root.is_dir() and any(root.iterdir()) and not (root / "level.dat").is_file()):
        raise HTTPException(409, "월드 폴더와 level.dat를 확인하세요.")
    return root


def backup_sources(instance):
    root = world_root(instance)
    if not root.is_dir():
        raise HTTPException(404, "아직 생성된 월드 폴더가 없습니다.")
    sources = [root]
    for suffix in ("_nether", "_the_end"):
        dimension = instance / (root.name + suffix)
        if dimension.is_symlink():
            raise HTTPException(409, "연결된 차원 폴더는 백업할 수 없습니다.")
        if dimension.is_dir():
            sources.append(dimension)
    return sources


def stage_upload(root, files):
    # Preserve the original merge semantics, but never write into the live world.
    planned = {}
    folder = None
    for upload in files:
        parts = (upload.filename or "").replace("\\", "/").split("/")
        if (len(parts) < 2 or any(p in ("", ".", "..") or ":" in p or "\0" in p for p in parts)
                or folder not in (None, parts[0])):
            raise HTTPException(422, "올바른 월드 폴더 경로가 아닙니다.")
        folder = parts[0]
        relative = Path(*parts[1:])
        if relative in planned:
            raise HTTPException(422, "중복된 월드 파일입니다.")
        planned[relative] = upload
    if not planned:
        raise HTTPException(422, "월드 파일을 선택하세요.")
    backup = root.parent / (".world-backup-" + uuid4().hex)
    with tempfile.TemporaryDirectory(dir=root.parent, prefix=".world-stage-") as temp:
        staged = Path(temp) / root.name
        def check_entries(directory, names):
            if any((Path(directory) / name).is_symlink() for name in names):
                raise HTTPException(409, "심볼릭 링크를 포함하는 월드는 변경할 수 없습니다.")
            return []
        shutil.copytree(root, staged, symlinks=True, ignore=check_entries)
        for relative, upload in planned.items():
            target = staged / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open("wb") as output:
                shutil.copyfileobj(upload.file, output, 1024 * 1024)
        if root.name != "world" and not (staged / "level.dat").is_file():
            raise HTTPException(422, "level.dat 파일을 포함한 월드 폴더를 선택하세요.")
        root.rename(backup)
        try:
            staged.rename(root)
        except BaseException:
            backup.rename(root)
            raise
    return {"uploaded": [p.as_posix() for p in planned], "backup": backup.name}
