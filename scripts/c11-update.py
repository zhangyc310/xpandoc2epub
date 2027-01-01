#!/usr/bin/env python3
"""Run from xpandoc root. Only import locally trusted release bundles."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

BASE = "5088792ee1f6bcc6c9b277892c5f47daaa771dd6"
ROOT = Path.cwd()
UP = ROOT / "upstream-3.13"
BUILD = ROOT / "tmp" / "c11-rebuild"
FILES = ("pandoc.wasm", "pandoc-opt.wasm", "pandoc-unopt.wasm",
         "source-build-manifest.json", "manifest.json")


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def git(repo, *args):
    return subprocess.check_output(["git", "-C", repo, *args]).decode().rstrip("\n")


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def digest(path):
    with path.open("rb") as f:
        h = hashlib.sha256()
        for chunk in iter(lambda: f.read(2**20), b""):
            h.update(chunk)
        return h.hexdigest()


def repos():
    for repo in (ROOT, UP):
        require((repo / ".git").exists() and Path(git(repo, "rev-parse", "--show-toplevel")).resolve() == repo,
                f"Expected Git checkout at {repo}")
    return [(ROOT, "xpandoc-C11.bundle", BASE),
            (UP, "pandoc-C11.bundle", read(ROOT / "build-lock.json")["pandoc"]["commit"])]


def export_bundles(folder):
    folder.mkdir(parents=True, exist_ok=True)
    require(git(UP, "rev-parse", "HEAD") == read(ROOT / "dist/manifest.json")["patchedCommit"],
            "Pandoc HEAD differs from dist manifest")
    lines = []
    for repo, name, base in repos():
        path = folder / name
        require(not git(repo, "status", "--porcelain", "--untracked-files=no"),
                f"Commit tracked edits in {repo} before exporting")
        git(repo, "merge-base", "--is-ancestor", base, "HEAD")
        git(repo, "bundle", "create", path, base + "..HEAD")
        git(repo, "bundle", "verify", path)
        lines.append(digest(path) + "  " + name)
    if args.with_wasm:
        verify(ROOT / "dist")
        for name in ("pandoc.wasm", "pandoc-unopt.wasm"):
            shutil.copy2(ROOT / "dist" / name, folder / name)
            lines.append(digest(folder / name) + "  " + name)
    dest = folder / "c11-update.py"
    if dest.resolve() != Path(__file__).resolve():
        shutil.copy2(__file__, dest)
    lines.append(digest(dest) + "  " + dest.name)
    (folder / "SHA256SUMS").write_text("\n".join(lines) + "\n", encoding="utf-8")


def plan(repo, path, base):
    git(repo, "bundle", "verify", path)
    git(repo, "fetch", "--no-tags", path, "HEAD")
    old = git(repo, "rev-parse", "HEAD")
    new = git(repo, "rev-parse", "FETCH_HEAD")
    git(repo, "merge-base", "--is-ancestor", base, old)
    git(repo, "merge-base", "--is-ancestor", old, new)
    require(not git(repo, "diff", "--cached", "--name-only"), f"Staged changes in {repo}")
    identical = []
    # An existing working copy can already contain the delivered files. Stage only
    # exact incoming blobs before ff, leaving unrelated, unstaged edits alone.
    paths = git(repo, "diff", "--name-only", "-z", old, new).split("\0")
    for name in filter(None, paths):
        file = repo / name
        tracked = git(repo, "ls-files", "--", name)
        if tracked and not git(repo, "diff", "--name-only", "--", name):
            continue
        if not tracked and not os.path.lexists(file):
            continue
        entry = git(repo, "ls-tree", new, "--", name)
        require(file.is_file() and not file.is_symlink() and entry and
                entry.split()[2] == git(repo, "hash-object", "--no-filters", "--", name) and
                entry.split()[0] == ("100755" if file.stat().st_mode & 0o100 else "100644"),
                f"Conflicting local change, stopped: {file}")
        identical.append(name)
    return repo, old, new, identical


def import_bundles(folder):
    sums = {n: h for h, n in (s.split() for s in (folder / "SHA256SUMS").read_text().splitlines())}
    plans = []
    for repo, name, base in repos():
        path = folder / name
        require(digest(path) == sums[name], f"Checksum mismatch: {path}")
        plans.append(plan(repo, path, base))
    manifest = json.loads(git(ROOT, "show", plans[0][2] + ":dist/manifest.json"))
    require(manifest["patchedCommit"] == plans[1][2], "Mismatched xpandoc and Pandoc bundles")
    for repo, old, new, identical in plans:
        if old == new:
            print("Already current", repo, new)
            continue
        if identical:
            git(repo, "restore", "--staged", "--source=" + new, "--", *identical)
        try:
            print(git(repo, "merge", "--ff-only", new))
        finally:
            if identical and git(repo, "rev-parse", "HEAD") == old:
                git(repo, "restore", "--staged", "--source=" + old, "--", *identical)


def verify(folder):
    m = read(folder / "manifest.json")
    src = read(folder / "source-build-manifest.json")
    require(m["patchedCommit"] == src["checkoutHead"] == git(UP, "rev-parse", "HEAD") and
            not m["sourceWorkingTree"], "Unexpected Pandoc checkout")
    require(not git(UP, "status", "--porcelain"), "Dirty Pandoc checkout")
    # Only artifact digests can vary for a local rebuild. Never accept changes
    # to the source, build inputs, checkout, dependency lock or toolchain.
    require(src["artifacts"] == {"pandoc.wasm": m["sha256"],
            "pandoc-unopt.wasm": m["unoptimizedSha256"]}, "Manifest disagreement")
    for name in FILES[-2:]:
        release = subprocess.check_output(["git", "show", "HEAD:dist/" + name])
        if digest(folder / name) != hashlib.sha256(release).hexdigest():
            require(args.local_build and args.action not in ("prebuilt", "export"),
                    f"{name} differs from the release. Inspect {folder} before using --local-build")
            expected = json.loads(release)
            actual = read(folder / name)
            for key in ("artifacts",) if name.startswith("source") else ("sha256", "unoptimizedSha256"):
                del expected[key], actual[key]
            require(expected == actual, f"Build inputs differ from release: {name}")
            print("LOCAL BUILD, different artifact hashes", name, digest(folder / name))
    for name in FILES[:3]:
        expected = m["unoptimizedSha256" if name == "pandoc-unopt.wasm" else "sha256"]
        require(digest(folder / name) == expected, f"Engine hash mismatch: {name}")
    for name, expected in src["patches"].items():
        require(digest(ROOT / name) == expected, f"Changed patch: {name}")
    print("Verified", folder, m["sha256"])


def build():
    require(git(UP, "rev-parse", "HEAD") == read(ROOT / "dist/manifest.json")["patchedCommit"]
            and not git(UP, "status", "--porcelain"), "Import matching Pandoc sources first")
    subprocess.run(["node", "scripts/build.mjs", "--output-dir=" + str(BUILD)], check=True)
    verify(BUILD)


def prebuilt(folder):
    # Release manifests are taken from the imported Git commit, never from the ZIP.
    BUILD.parent.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=BUILD.parent) as tmp:
        stage = Path(tmp)
        for name in FILES[-2:]:
            (stage / name).write_bytes(subprocess.check_output(["git", "show", "HEAD:dist/" + name]))
        for name in FILES[:3]:
            shutil.copy2(folder / ("pandoc.wasm" if name == "pandoc-opt.wasm" else name), stage / name)
        install(stage)


def install(source):
    verify(source)
    dist = ROOT / "dist"
    backup = Path(tempfile.mkdtemp(prefix="c11-backup-", dir=BUILD.parent))
    print("Local backup", backup, flush=True)
    for name in FILES:
        if (dist / name).exists():
            shutil.copy2(dist / name, backup / name)
    try:
        with tempfile.TemporaryDirectory(dir=dist) as staging:
            for name in FILES:
                tmp = Path(staging) / name
                shutil.copy2(source / name, tmp)
                os.replace(tmp, dist / name)
        verify(dist)
        subprocess.run(["node", "tests/epub-notes.mjs"], check=True)
    except BaseException:
        for name in FILES:
            if (backup / name).exists():
                shutil.copy2(backup / name, dist / name)
            elif (dist / name).exists():
                (dist / name).unlink()
        raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["export", "import", "build", "install", "verify", "update", "prebuilt"])
    parser.add_argument("folder", nargs="?", type=Path, default=Path(__file__).resolve().parent)
    parser.add_argument("--local-build", action="store_true", help="allow local WASM hashes with identical build inputs")
    parser.add_argument("--with-wasm", action="store_true", help="include release binaries in export")
    args = parser.parse_args()
    try:
        repos()
        if args.action == "export":
            require(args.folder.resolve() != Path(__file__).resolve().parent, "Specify a separate output folder")
            export_bundles(args.folder.resolve())
        if args.action in ("import", "update", "prebuilt"):
            import_bundles(args.folder.resolve())
        if args.action in ("build", "update"):
            build()
        if args.action in ("install", "update"):
            install(BUILD)
        if args.action == "prebuilt":
            prebuilt(args.folder.resolve())
        if args.action == "verify":
            verify(ROOT / "dist")
    except (OSError, subprocess.CalledProcessError, ValueError, KeyError) as exc:
        sys.exit(str(exc))
