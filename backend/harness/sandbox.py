from __future__ import annotations

import asyncio
import json
import os
import shutil
import signal
import struct
import subprocess
import sys
import tempfile
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from functools import cache
from pathlib import Path

import psutil

Bridge = Callable[[dict], Awaitable[str]]

SANDBOX_EXEC = "/usr/bin/sandbox-exec"
BWRAP = "/usr/bin/bwrap"
# Paths inside the Linux jail: the session work dir and the read-only reference corpus.
LINUX_WORK, LINUX_REF = "/work", "/ref"
INTERRUPT_GRACE_S = 2.0
MEMORY_POLL_S = 0.25
MANY_CONCURRENCY = 8
ALLOWED_IMPORTS = (
    "json", "math", "statistics", "collections", "itertools", "functools", "datetime", "re", "csv", "io",
    "textwrap", "decimal", "heapq", "bisect", "signal",
)

# Runs inside the sandbox as `python -I -S -B -c`, because the jail cannot read the repository.
# Protocol, one JSON object per line on the real stdin/stdout:
#   parent -> {"op": "exec", "code"} | {"op": "result", "value"} | {"op": "results", "values"}
#   worker -> {"op": "get"|"call", ...} | {"op": "get_many", "uris"} | {"op": "done", "stdout", "error"}
WORKER = r'''
import builtins, contextlib, io, json, os, sys, traceback
_out, _in = sys.__stdout__, sys.__stdin__
_ALLOWED = set(json.loads(sys.argv[1]))
_real_import = builtins.__import__
def _guarded_import(name, globals=None, locals=None, fromlist=(), level=0):
    caller = sys._getframe(1).f_globals.get("__name__")
    if caller == "__eval__" and level == 0 and name.split(".")[0] not in _ALLOWED:
        raise ImportError(f"import of {name!r} is not allowed in eval")
    return _real_import(name, globals, locals, fromlist, level)
builtins.__import__ = _guarded_import
def _send(msg):
    _out.write(json.dumps(msg) + "\n"); _out.flush()
def _decode(value):
    try:
        return json.loads(value)
    except (TypeError, ValueError):
        return value
def _ask(msg):
    _send(msg)
    return json.loads(_in.readline())
class _Twin:
    def get(self, uri):
        return _decode(_ask({"op": "get", "uri": uri})["value"])
    def get_many(self, uris):
        return [_decode(v) for v in _ask({"op": "get_many", "uris": list(uris)})["values"]]
    def call(self, name, **args):
        return _decode(_ask({"op": "call", "name": name, "args": args})["value"])
def show(rows, cols=None, limit=20):
    rows = list(rows)[:limit]
    if rows and isinstance(rows[0], dict):
        cols = cols or list(rows[0])
        print("\t".join(cols))
        for row in rows:
            print("\t".join(str(row.get(c, "")) for c in cols))
    else:
        for row in rows:
            print("\t".join(map(str, row)) if isinstance(row, (list, tuple)) else row)
def save(name, text):
    os.makedirs("out", exist_ok=True)
    path = os.path.join("out", os.path.basename(name))
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(text)
    return path
scope = {"__name__": "__eval__", "twin": _Twin(), "show": show, "save": save}
for line in _in:
    msg = json.loads(line)
    buffer, error = io.StringIO(), None
    with contextlib.redirect_stdout(buffer), contextlib.redirect_stderr(buffer):
        try:
            exec(compile(msg["code"], "<eval>", "exec"), scope)
        except KeyboardInterrupt:
            error = "interrupted"
        except BaseException:
            error = traceback.format_exc(limit=3)
    _send({"op": "done", "stdout": buffer.getvalue(), "error": error})
'''


def _python_home() -> Path:
    return Path(os.path.realpath(sys.base_prefix))


def _inner_python() -> Path:
    if sys.platform == "darwin":
        # Homebrew's bin/python3.x is a launcher that spawns this binary; fork is denied in the jail.
        return _python_home() / "Resources" / "Python.app" / "Contents" / "MacOS" / "Python"
    # A venv's python is a symlink to the system interpreter under /usr, which the Linux jail mounts read-only.
    return Path(os.path.realpath(sys.executable))


def _backend() -> str | None:
    if sys.platform == "darwin" and os.path.exists(SANDBOX_EXEC) and _inner_python().exists():
        return "sandbox-exec"
    if sys.platform == "linux" and _bwrap_works():
        return "bwrap"
    return None


def sandbox_available() -> bool:
    return _backend() is not None


def eval_status() -> str:
    return "on" if sandbox_available() else "off"


def _profile(jail: Path, ref: Path | None) -> str:
    # Deny by default; reads under /Users (repository, ~/.omo keys, .scnu-auth-secret) are refused except
    # for the jail and the reference corpus; no network (twin data only arrives through the pipe), no fork.
    readable = f'(subpath "{jail}")' + (f' (subpath "{ref}")' if ref else "")
    return (
        "(version 1)(deny default)"
        f'(allow process-exec (subpath "{_python_home()}"))'
        "(allow file-read*)"
        '(deny file-read* (subpath "/Users") (subpath "/Volumes"))'
        f"(allow file-read* {readable})"
        f'(allow file-write* (subpath "{jail}"))(allow file-write* (literal "/dev/null"))'
        "(allow sysctl-read)(allow mach-lookup)"
        "(deny network*)(deny process-fork)"
    )


# --- Linux: bubblewrap namespaces + a seccomp filter -------------------------------------------------
# The jail sees /usr read-only, its work dir at /work and the reference corpus at /ref. /home and /root are
# empty mode-0 directories and /tmp is read-only, so the repository, ~/.omo and the env file read as
# PermissionError, as under the macOS profile. Every namespace is unshared (no network, own pids). The
# seccomp filter denies fork, vfork, process clones (threads stay allowed) and socket creation with EPERM;
# clone3 answers ENOSYS so glibc falls back to clone, where the flags can be checked.
_AUDIT_ARCH_X86_64 = 0xC000003E
_X32_SYSCALL_BIT = 0x40000000
_CLONE_THREAD = 0x00010000
_SYS = {"socket": 41, "socketpair": 53, "clone": 56, "fork": 57, "vfork": 58, "clone3": 435}
_RET_ALLOW, _RET_KILL, _RET_ERRNO = 0x7FFF0000, 0x80000000, 0x00050000
_EPERM, _ENOSYS = 1, 38


def _seccomp_filter() -> bytes:
    """Classic BPF program (struct sock_filter[]) for bwrap --seccomp, x86_64 only."""
    ld, jeq, jset, ret = 0x20, 0x15, 0x45, 0x06
    allow, eperm, enosys, kill = "allow", "eperm", "enosys", "kill"
    program: list[tuple] = [
        (ld, None, None, 4),                                   # seccomp_data.arch
        (jeq, None, kill, _AUDIT_ARCH_X86_64),
        (ld, None, None, 0),                                   # seccomp_data.nr
        (jset, kill, None, _X32_SYSCALL_BIT),
        *[(jeq, eperm, None, _SYS[name]) for name in ("fork", "vfork", "socket", "socketpair")],
        (jeq, enosys, None, _SYS["clone3"]),
        (jeq, None, allow, _SYS["clone"]),
        (ld, None, None, 16),                                  # clone flags: low word of args[0]
        (jset, allow, eperm, _CLONE_THREAD),
    ]
    labels = {allow: len(program), eperm: len(program) + 1, enosys: len(program) + 2, kill: len(program) + 3}
    program += [(ret, None, None, _RET_ALLOW), (ret, None, None, _RET_ERRNO | _EPERM),
                (ret, None, None, _RET_ERRNO | _ENOSYS), (ret, None, None, _RET_KILL)]
    out = bytearray()
    for index, (code, jt, jf, k) in enumerate(program):
        offset = lambda target: 0 if target is None else labels[target] - index - 1  # noqa: E731
        out += struct.pack("<HBBI", code, offset(jt), offset(jf), k)
    return bytes(out)


def _bwrap_args(work: Path, ref: Path | None, seccomp_fd: int) -> list[str]:
    args = [
        BWRAP, "--unshare-all", "--die-with-parent", "--new-session", "--cap-drop", "ALL",
        "--ro-bind", "/usr", "/usr", "--symlink", "usr/lib", "/lib", "--symlink", "usr/lib64", "/lib64",
        "--symlink", "usr/bin", "/bin", "--proc", "/proc", "--dev", "/dev",
        "--perms", "0000", "--dir", "/home", "--perms", "0000", "--dir", "/root", "--perms", "0555", "--dir", "/tmp",
        "--bind", str(work), LINUX_WORK,
    ]
    if ref:
        args += ["--ro-bind", str(ref), LINUX_REF]
    return args + ["--chdir", LINUX_WORK, "--clearenv", "--setenv", "PATH", "/usr/bin:/bin",
                   "--setenv", "LANG", "C.UTF-8", "--setenv", "HOME", LINUX_WORK, "--seccomp", str(seccomp_fd)]


def _seccomp_fd() -> int:
    fd = os.memfd_create("scnu-seccomp")
    os.write(fd, _seccomp_filter())
    os.lseek(fd, 0, os.SEEK_SET)
    return fd


@cache
def _bwrap_works() -> bool:
    # bwrap needs user namespaces; Ubuntu 24.04 allows them only with an AppArmor profile for /usr/bin/bwrap.
    if os.uname().machine != "x86_64" or not os.path.exists(BWRAP):
        return False
    fd = _seccomp_fd()
    try:
        with tempfile.TemporaryDirectory() as work:
            probe = subprocess.run(
                [*_bwrap_args(Path(work), None, fd), "--", str(_inner_python()), "-I", "-S", "-c", "pass"],
                pass_fds=(fd,), capture_output=True, timeout=10, check=False)
        return probe.returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False
    finally:
        os.close(fd)


@dataclass
class EvalResult:
    stdout: str
    error: str | None
    truncated: bool = False
    full_length: int = 0


class EvalKernel:
    def __init__(self, jail: Path, *, bridge: Bridge, ref_dir: Path | None = None, timeout_s: float = 20.0,
                 output_cap: int = 6000, max_calls: int = 100, cpu_s: int = 300, file_mb: int = 10,
                 memory_mb: int = 512) -> None:
        self._backend = _backend()
        if self._backend is None:
            raise RuntimeError("eval sandbox requires macOS sandbox-exec or Linux bubblewrap")
        jail.mkdir(parents=True, exist_ok=True)
        self.jail = Path(os.path.realpath(jail))
        self._ref = Path(os.path.realpath(ref_dir)) if ref_dir else None
        self._bridge = bridge
        self._timeout_s = timeout_s
        self._output_cap = output_cap
        self._max_calls = max_calls
        self._cpu_s = cpu_s
        self._file_bytes = file_mb * 1024 * 1024
        self._memory_bytes = memory_mb * 1024 * 1024
        self._process: asyncio.subprocess.Process | None = None
        self._lock = asyncio.Lock()
        self._calls = 0

    def _limits(self) -> None:
        # POSIX only; on Windows there is no sandbox backend, so the kernel never starts and this never runs.
        import resource

        resource.setrlimit(resource.RLIMIT_CPU, (self._cpu_s, self._cpu_s))
        resource.setrlimit(resource.RLIMIT_FSIZE, (self._file_bytes, self._file_bytes))
        resource.setrlimit(resource.RLIMIT_NOFILE, (64, 64))

    async def _start(self) -> asyncio.subprocess.Process:
        python = [str(_inner_python()), "-I", "-S", "-B", "-u", "-c", WORKER, json.dumps(ALLOWED_IMPORTS)]
        common = dict(cwd=self.jail, stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
                      stderr=asyncio.subprocess.DEVNULL, preexec_fn=self._limits, limit=8 * 1024 * 1024)
        if self._backend == "sandbox-exec":
            self._process = await asyncio.create_subprocess_exec(
                SANDBOX_EXEC, "-p", _profile(self.jail, self._ref), *python,
                env={"PATH": "/usr/bin:/bin", "LANG": "C.UTF-8", "HOME": str(self.jail)}, **common)
            return self._process
        fd = _seccomp_fd()
        try:
            self._process = await asyncio.create_subprocess_exec(
                *_bwrap_args(self.jail, self._ref, fd), "--", *python, env={}, pass_fds=(fd,), **common)
        finally:
            os.close(fd)
        return self._process

    def _interrupt(self, process: asyncio.subprocess.Process) -> None:
        # Under bwrap the pid we hold is bwrap's; SIGINT goes to the interpreter so the kernel keeps its state.
        if self._backend == "bwrap":
            try:
                for child in psutil.Process(process.pid).children(recursive=True):
                    if child.exe() == str(_inner_python()):
                        child.send_signal(signal.SIGINT)
                        return
            except psutil.Error:
                pass
        process.send_signal(signal.SIGINT)

    async def _ask_bridge(self, request: dict) -> str:
        if self._calls >= self._max_calls:
            return json.dumps({"error": f"call budget of {self._max_calls} per cell exceeded"})
        self._calls += 1
        try:
            return await self._bridge(request)
        except Exception as exc:
            return json.dumps({"error": f"{type(exc).__name__}: {exc}"}, ensure_ascii=False)

    async def _reply(self, process: asyncio.subprocess.Process, msg: dict) -> None:
        process.stdin.write((json.dumps(msg) + "\n").encode())
        await process.stdin.drain()

    async def _exchange(self, process: asyncio.subprocess.Process) -> dict:
        limit = asyncio.Semaphore(MANY_CONCURRENCY)

        async def one(uri: str) -> str:
            async with limit:
                return await self._ask_bridge({"kind": "get", "uri": uri})

        while True:
            line = await process.stdout.readline()
            if not line:
                raise RuntimeError("eval kernel exited")
            msg = json.loads(line)
            op = msg["op"]
            if op == "done":
                return msg
            if op == "get_many":
                values = await asyncio.gather(*(one(uri) for uri in msg["uris"]))
                await self._reply(process, {"op": "results", "values": list(values)})
            elif op == "get":
                await self._reply(process, {"op": "result", "value": await self._ask_bridge({"kind": "get", "uri": msg["uri"]})})
            else:
                value = await self._ask_bridge({"kind": "call", "name": msg["name"], "args": msg.get("args") or {}})
                await self._reply(process, {"op": "result", "value": value})

    async def _watch_memory(self, process: asyncio.subprocess.Process) -> None:
        try:
            proc = psutil.Process(process.pid)
            while process.returncode is None:
                if sum(p.memory_info().rss for p in [proc, *proc.children(recursive=True)]) > self._memory_bytes:
                    process.kill()
                    return
                await asyncio.sleep(MEMORY_POLL_S)
        except psutil.Error:
            return

    async def run(self, code: str, timeout_s: float | None = None) -> EvalResult:
        async with self._lock:
            process = self._process if self._process and self._process.returncode is None else await self._start()
            self._calls = 0
            await self._reply(process, {"op": "exec", "code": code})
            exchange = asyncio.ensure_future(self._exchange(process))
            watchdog = asyncio.ensure_future(self._watch_memory(process))
            limit = timeout_s or self._timeout_s
            try:
                msg = await asyncio.wait_for(asyncio.shield(exchange), limit)
            except asyncio.TimeoutError:
                self._interrupt(process)
                try:
                    msg = await asyncio.wait_for(exchange, INTERRUPT_GRACE_S)
                    msg["error"] = f"interrupted after {limit:g}s timeout; variables kept"
                except (asyncio.TimeoutError, RuntimeError):
                    await self._kill()
                    return EvalResult("", f"timed out after {limit:g}s; kernel restarted: state lost")
            except RuntimeError:
                await self._kill()
                return EvalResult("", "eval kernel exited (memory or CPU limit); kernel restarted: state lost")
            finally:
                watchdog.cancel()
        stdout = msg["stdout"]
        return EvalResult(stdout=stdout[: self._output_cap], error=msg["error"],
                          truncated=len(stdout) > self._output_cap, full_length=len(stdout))

    async def _kill(self) -> None:
        process, self._process = self._process, None
        if process and process.returncode is None:
            process.kill()
            await process.wait()

    async def close(self, *, remove_jail: bool = False) -> None:
        await self._kill()
        if remove_jail:
            shutil.rmtree(self.jail, ignore_errors=True)
