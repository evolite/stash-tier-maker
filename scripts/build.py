"""Build the installable plugin folder in dist/. The Release workflow zips it."""
from pathlib import Path
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
PLUGIN = "stash-tier-maker"
OUTPUT = ROOT / "dist" / PLUGIN
RUNTIME = ROOT / "runtime"
TARGETS = {
    "linux-x86_64": "x86_64-linux-musl",
    "linux-arm64": "aarch64-linux-musl",
    "darwin-x86_64": "x86_64-macos.13.0",
    "darwin-arm64": "aarch64-macos.13.0",
}
# Do not glob the checkout. Only the files listed here go into the package.
FILES = {
    "LICENSE": "LICENSE",
    f"{PLUGIN}.yml": f"{PLUGIN}.yml",
    "backend/main.py": "backend/main.py",
    "backend/rank_snapshot.py": "backend/rank_snapshot.py",
    "backend/worker.py": "runtime/worker.py",
    "backend/launch.sh": "runtime/launch.sh",
}


def compile_relay(platform, output):
    extra = ["-static"] if platform.startswith("linux-") else []
    subprocess.run([
        sys.executable, "-m", "ziglang", "cc", "-target", TARGETS[platform],
        *extra, "-Os", "-s", "-Wall", "-Wextra", "-Werror", f'-DPLUGIN_ID="{PLUGIN}"',
        str(RUNTIME / "bridge.c"), "-o", str(output),
    ], check=True)


def main():
    subprocess.run(["node", "node_modules/typescript/bin/tsc"], cwd=ROOT, check=True)
    # dist/ is generated. A database here means someone installed from it: keep it.
    if (OUTPUT / "data").exists():
        sys.exit(f"{OUTPUT} holds live data. Move it before building.")
    shutil.rmtree(OUTPUT, ignore_errors=True)
    subprocess.run(["node", "scripts/build-ui.mjs"], cwd=ROOT, check=True)
    (OUTPUT / "backend").mkdir()
    for name, source in FILES.items():
        shutil.copyfile(ROOT / source, OUTPUT / name)
    for platform in TARGETS:
        compile_relay(platform, OUTPUT / "backend" / f"relay-{platform}")
    for path in OUTPUT.rglob("*"):
        if path.is_file():
            executable = path.name == "launch.sh" or path.name.startswith("relay-")
            path.chmod(0o755 if executable else 0o644)
    print(OUTPUT)


if __name__ == "__main__":
    main()
