"""Create a standalone synthetic browser test bundle (no real data, no deployment)."""
from pathlib import Path
import hashlib
import sys
import zipfile

root = Path(__file__).resolve().parents[1]
target = Path(sys.argv[1]).resolve()
if target.suffix != ".zip" or target.exists():
    raise SystemExit("Choose an unused .zip output path")
sources = {
    "README_OWNER_TEST.md": root / "docs/OWNER_TEST_CHECKLIST.md",
    "launch-demo.cmd": root / "launch-demo.cmd",
    "launch-cloud-probe.cmd": root / "launch-cloud-probe.cmd",
    "scripts/serve-local-demo.mjs": root / "scripts/serve-local-demo.mjs",
}
for app in ("business-demo", "cloud-probe"):
    folder = root / "dist" / app
    if not (folder / "index.html").is_file():
        raise SystemExit(f"Build {app} first")
    for file in sorted(folder.rglob("*")):
        if file.is_symlink():
            raise SystemExit("Unexpected symlink")
        if file.is_file():
            if file.suffix not in {".html", ".js", ".mjs", ".css", ".png", ".webmanifest"}:
                raise SystemExit("Unexpected generated file")
            sources[file.relative_to(root).as_posix()] = file
manifest = []
with zipfile.ZipFile(target, "x", zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
    for name, file in sorted(sources.items()):
        data = file.read_bytes()
        manifest.append(hashlib.sha256(data).hexdigest() + "  " + name)
        archive.writestr(name, data)
    archive.writestr("SHA256SUMS.txt", "\n".join(manifest) + "\n")
with zipfile.ZipFile(target) as archive:
    if archive.testzip() is not None:
        raise SystemExit("ZIP CRC validation failed")
    for name, file in sources.items():
        if archive.read(name) != file.read_bytes():
            raise SystemExit("ZIP source mismatch")
print(f"Verified {len(sources)} files, {target.stat().st_size} bytes")
