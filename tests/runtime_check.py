"""Check the built plugin and exercise its actual launcher in isolation."""
import concurrent.futures
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import tempfile
import time

import yaml

ROOT = Path(__file__).resolve().parents[1]
PLUGIN = "stash-tier-maker"


def install(folder):
    dist = ROOT / "dist" / PLUGIN
    expected = {
        "LICENSE", f"{PLUGIN}.yml", "ui/tier-maker.css", "ui/tier-maker.js",
        "backend/main.py", "backend/rank_snapshot.py", "backend/worker.py", "backend/launch.sh",
        *(f"backend/relay-{os_name}-{cpu}" for os_name in ("linux", "darwin")
          for cpu in ("arm64", "x86_64")),
    }
    built = {str(p.relative_to(dist)) for p in dist.rglob("*") if p.is_file()}
    assert built == expected, built ^ expected
    for name in expected:
        executable = name.startswith("backend/relay-") or name == "backend/launch.sh"
        assert (dist / name).stat().st_mode & 0o777 == (0o755 if executable else 0o644), name
    shutil.copytree(dist, folder)
    manifest = yaml.safe_load((folder / f"{PLUGIN}.yml").read_text())
    for kind in ("css", "javascript"):
        for asset in manifest["ui"][kind]:
            assert (folder / asset).is_file()
    return [part.replace("{pluginDir}", str(folder)) for part in manifest["exec"]]


def invoke(command, payload):
    result = subprocess.run(command, input=json.dumps(payload), text=True,
                            capture_output=True, timeout=18)
    if result.returncode:
        raise RuntimeError(result.stderr)
    return json.loads(result.stdout)["output"]


def wait_until(predicate):
    for _ in range(120):
        if predicate():
            return
        time.sleep(0.05)
    raise RuntimeError("Timed out waiting for the worker")


def check(folder):
    command = install(folder)
    sock = folder / ".ipc/worker.sock"
    # A short-lived Stash stand-in owns the real worker for the first request.
    args, key, expected = {"op": "revision", "kind": "scenes"}, "rev", 0
    result = subprocess.run([
        sys.executable, "-c", "import subprocess,sys; subprocess.run(sys.argv[1:],check=True)",
        *command,
    ], input=json.dumps({"args": args}), capture_output=True, text=True, timeout=20)
    assert result.returncode == 0, result.stderr
    payload = json.loads(result.stdout)["output"]
    assert payload.get(key) == expected, payload
    wait_until(lambda: not sock.exists())

    # Exercise crash handling and concurrency with a synthetic backend.
    worker = folder / "backend/worker.py"
    stub = folder / "backend/main.py"
    stub.write_text("""import os, time
def run(fragment):
    if fragment.get("crash"):
        os._exit(5)
    time.sleep(fragment.get("delay",0))
    return dict(pid=os.getpid(), data=fragment.get('data'))
""")
    with concurrent.futures.ThreadPoolExecutor(8) as pool:
        results=list(pool.map(lambda i:invoke(command,dict(data=i)),range(16)))
        assert [x['data'] for x in results]==list(range(16))
        assert len({x['pid'] for x in results})==1, 'overlapping launches'
        first=results[0]['pid']
        assert sock.stat().st_mode & 0o077 == 0
        assert (folder/'.ipc').stat().st_mode & 0o077 == 0
        large='🍀'*100000
        assert invoke(command,dict(data=large))['data']==large
        slow=pool.submit(invoke,command,dict(delay=.6))
        time.sleep(.08)
        assert invoke(command,{})['pid']==first
        assert not slow.done(), 'a long job blocked an unrelated request'
        slow.result()
    try:
        invoke(command,dict(crash=True))
        raise AssertionError('crash was not detected')
    except RuntimeError:
        pass
    second=invoke(command,{})['pid']
    assert second!=first
    stub.write_text(stub.read_text()+'\n# upgraded\n')
    third=invoke(command,{})['pid']
    assert third!=second
    os.kill(third,signal.SIGTERM)
    wait_until(lambda:not sock.exists())
    # This subprocess models Stash. Its exit should retire the worker it started.
    subprocess.run([os.sys.executable,'-c',
        'import subprocess,sys;subprocess.run(sys.argv[1:],input=b"{}",check=True,stdout=subprocess.PIPE)',
        *command], check=True, timeout=16)
    wait_until(lambda:not sock.exists())
    worker.write_text(worker.read_text().replace('IDLE_SECONDS = 600','IDLE_SECONDS = 0.1'))
    invoke(command,{})
    wait_until(lambda:not sock.exists())
    print(PLUGIN, "package and relay checks passed")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        check(Path(tmp) / ("long plugin path " * 8) / PLUGIN)
