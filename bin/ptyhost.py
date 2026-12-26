#!/usr/bin/env python3
"""Runs a command in a pseudo-terminal for the panel's browser terminal.

stdin goes to the terminal, the terminal's output comes out on stdout, and fd 3 (when
PTY_CONTROL_FD=3) takes "<rows> <cols>" lines to resize it. Python's standard library does this without the native
build step a Node PTY module needs. Exits with the command's exit code.
"""
import errno
import fcntl
import os
import pty
import select
import signal
import struct
import sys
import termios


def set_size(fd, rows, cols):
    rows = max(2, min(rows, 500))
    cols = max(2, min(cols, 1000))
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))


def write_all(fd, data):
    while data:
        try:
            n = os.write(fd, data)
        except InterruptedError:
            continue
        data = data[n:]


def main():
    argv = sys.argv[1:]
    if not argv:
        sys.stderr.write("usage: ptyhost.py command [args...]\n")
        return 2
    rows = int(os.environ.pop("PTY_ROWS", "24") or 24)
    cols = int(os.environ.pop("PTY_COLS", "80") or 80)

    pid, master = pty.fork()
    if pid == 0:
        try:
            os.execvp(argv[0], argv)
        except OSError as e:
            os.write(2, f"{argv[0]}: {e.strerror}\r\n".encode())
        os._exit(127)

    set_size(master, rows, cols)

    def hang_up(*_):
        try:
            os.kill(pid, signal.SIGHUP)
        except ProcessLookupError:
            pass

    signal.signal(signal.SIGTERM, hang_up)
    signal.signal(signal.SIGHUP, hang_up)

    inputs = [0, master]
    # The panel passes the resize pipe as fd 3 and says so; never read an fd we merely inherited
    # (without it, fd 3 may well be the terminal itself).
    control = 3 if os.environ.pop("PTY_CONTROL_FD", "") == "3" else None
    if control is not None:
        inputs.append(control)
    pending = b""
    status = None

    while status is None:
        try:
            ready, _, _ = select.select(inputs, [], [], 0.25)
        except InterruptedError:
            continue
        if master in ready:
            try:
                data = os.read(master, 65536)
            except OSError as e:
                if e.errno != errno.EIO:
                    raise
                data = b""
            if not data:
                break
            write_all(1, data)
        if 0 in ready:
            data = os.read(0, 65536)
            if not data:
                hang_up()
                inputs.remove(0)
            else:
                write_all(master, data)
        if control is not None and control in ready:
            try:
                data = os.read(control, 4096)
            except OSError:
                data = b""
            if not data:
                inputs.remove(control)
                control = None
            else:
                pending += data
                *lines, pending = pending.split(b"\n")
                for line in lines:
                    parts = line.split()
                    if len(parts) == 2 and parts[0].isdigit() and parts[1].isdigit():
                        set_size(master, int(parts[0]), int(parts[1]))
        # Linux doesn't always wake select when the shell exits, so ask directly.
        done, raw = os.waitpid(pid, os.WNOHANG)
        if done:
            status = raw

    if status is not None:
        drain(master)
    else:
        _, status = os.waitpid(pid, 0)
    return os.waitstatus_to_exitcode(status)


def drain(fd):
    """Copies out whatever the shell printed just before it exited.

    The kernel hands pty output over asynchronously, so wait briefly for stragglers.
    """
    while True:
        ready, _, _ = select.select([fd], [], [], 0.2)
        if not ready:
            return
        try:
            data = os.read(fd, 65536)
        except OSError:
            return
        if not data:
            return
        write_all(1, data)


if __name__ == "__main__":
    sys.exit(main())
