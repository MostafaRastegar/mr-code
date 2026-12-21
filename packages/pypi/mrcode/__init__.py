"""MRCode binary wrapper — downloads and launches the native MRCode application."""

import sys
from .install import ensure_binary, get_binary_path


def main():
    """Entry point for the `mrcode` CLI command."""
    binary = ensure_binary()
    import subprocess
    subprocess.run([binary] + sys.argv[1:])
