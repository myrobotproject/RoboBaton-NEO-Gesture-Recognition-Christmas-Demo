"""Prepare local web dependencies with Python 3.10+."""
import argparse
import hashlib
import io
import platform
import struct
import sys
import tarfile
import urllib.request
import zipfile
from http.client import HTTPException
from pathlib import Path

ROOT = Path(__file__).resolve().parent
VENDOR = ROOT / "site" / "vendor"
THREE = "https://registry.npmjs.org/three/-/three-0.174.0.tgz"
VISION = "https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-0.10.22-rc.20250304.tgz"
MODEL = (
    "https://storage.googleapis.com/mediapipe-models/hand_landmarker/"
    "hand_landmarker/float16/1/hand_landmarker.task"
)
WIN_CPU = (
    "https://files.pythonhosted.org/packages/b3/e6/6dfe1e42762837831be891206f7a860acb5f6df56c0b911c03d58b6adcbf/"
    "mediapipe-1.5.0-py3-none-win_amd64.whl"
)
MIRRORS = {
    THREE: THREE.replace("registry.npmjs.org", "registry.npmmirror.com"),
    VISION: VISION.replace("registry.npmjs.org", "registry.npmmirror.com"),
    MODEL: "https://cdn.jsdelivr.net/npm/ptmaker-vision-models@1.1.0/hand_landmarker.task",
}
THREE_FILES = ("three.module.min.js", "three.core.min.js")
VISION_FILES = (
    "vision_bundle.mjs",
    "wasm/vision_wasm_internal.js",
    "wasm/vision_wasm_internal.wasm",
    "wasm/vision_wasm_nosimd_internal.js",
    "wasm/vision_wasm_nosimd_internal.wasm",
)


def missing_web_asset():
    for name in (*THREE_FILES, *VISION_FILES, "hand_landmarker.task"):
        path = VENDOR / name
        if not path.is_file() or not path.stat().st_size:
            return path.relative_to(ROOT)
    return None


def verified(url, digest, cache):
    filename = url.rsplit("/", 1)[-1]
    if cache is not None:
        data = (cache / filename).read_bytes()
        if hashlib.sha256(data).hexdigest() != digest:
            raise SystemExit(f"SHA-256 mismatch for {cache / filename}")
        return data

    # Both sources must match the exact same upstream file.
    sources = (url, MIRRORS[url]) if url in MIRRORS else (url,)
    for source in sources:
        print("Downloading" if source == url else "Trying mirror", source, flush=True)
        try:
            with urllib.request.urlopen(source, timeout=30) as response:
                data = response.read()
        except (OSError, HTTPException) as exc:
            detail = str(exc)
            if not detail.isascii():
                reason = getattr(exc, "reason", exc)
                code = getattr(reason, "winerror", None) or getattr(reason, "errno", None)
                detail = type(reason).__name__ + (f" {code}" if code else "")
            print(f"Could not download {filename} ({detail}).", file=sys.stderr)
            continue
        if hashlib.sha256(data).hexdigest() == digest:
            return data
        print(f"SHA-256 mismatch for {filename}. File rejected.", file=sys.stderr)
    raise SystemExit(f"Could not prepare {filename}. Retry or use --from-dir as described in README.md.")


def web_assets(cache):
    three = verified(THREE, "d8fb8a21fbad612ef248dae2c87d817d468fd57f062e5cf9f90570ae7a5778a6", cache)
    vision = verified(VISION, "22394f64b4ad92d1e97a586ea08002d73735a390b726af40beac9bb3b0cc6563", cache)
    model = verified(MODEL, "fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1", cache)
    (VENDOR / "wasm").mkdir(parents=True, exist_ok=True)
    # Read only named package members. Do not extract an entire upstream archive.
    with tarfile.open(fileobj=io.BytesIO(three), mode="r:gz") as archive:
        for name in THREE_FILES:
            (VENDOR / name).write_bytes(archive.extractfile("package/build/" + name).read())
    with tarfile.open(fileobj=io.BytesIO(vision), mode="r:gz") as archive:
        for name in VISION_FILES:
            (VENDOR / name).write_bytes(archive.extractfile("package/" + name).read())
    (VENDOR / "hand_landmarker.task").write_bytes(model)


def native_cpu(cache):
    if platform.system() != "Windows" or platform.machine().lower() not in ("amd64", "x86_64") or struct.calcsize("P") != 8:
        raise SystemExit("--cpu requires 64-bit Python on Windows x64. Omit it for browser inference.")
    data = verified(WIN_CPU, "7e259ee37ddbdfa3acf9f76f45d30ba366c78ac22c31093a0eeaaf05113eada7", cache)
    folder = ROOT / "cpu"
    folder.mkdir(exist_ok=True)
    with zipfile.ZipFile(io.BytesIO(data)) as wheel:
        for member in (
            "mediapipe/tasks/c/libmediapipe.dll",
            "mediapipe/tasks/python/core/base_options_c.py",
            "mediapipe/tasks/python/components/containers/landmark_c.py",
            "mediapipe-1.5.0.dist-info/licenses/LICENSE",
            "mediapipe-1.5.0.dist-info/licenses/NOTICE",
        ):
            (folder / Path(member).name).write_bytes(wheel.read(member))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cpu", action="store_true", help="Also prepare native CPU inference on Windows x64")
    parser.add_argument("--from-dir", type=Path, help="Read the original files by filename from a local directory")
    args = parser.parse_args()
    try:
        web_assets(args.from_dir)
        if args.cpu:
            native_cpu(args.from_dir)
    except OSError as exc:
        raise SystemExit(f"Could not prepare local files: {exc}") from exc
    print("Ready. Run python server.py")


if __name__ == "__main__":
    main()
