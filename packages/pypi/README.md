# mrcode

[![PyPI](https://img.shields.io/pypi/v/mrcode.svg)](https://pypi.org/project/mrcode/)
[![CI](https://github.com/dmware-net/mrcode/actions/workflows/ci.yml/badge.svg)](https://github.com/dmware-net/mrcode/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

Install [MRCode](https://github.com/dmware-net/mrcode) — a fast, hackable Visual Studio Code alternative built with Rust and Tauri — directly from PyPI.

## Install

```bash
pip install mrcode
```

Requires Python 3.9 or later.

## Usage

After installation, launch MRCode from your terminal:

```bash
mrcode
```

The package lazily downloads the correct platform-native binary on first run:

- **macOS** (Apple Silicon / Intel): `.app` bundle
- **Linux** (x86_64 / aarch64): `.AppImage`
- **Windows** (x86_64): portable binary

## How it works

1. `pip install mrcode` installs a lightweight Python wrapper.
2. On first `mrcode` invocation, the wrapper queries GitHub Releases for the latest version.
3. It downloads the platform-specific asset and extracts it into a local cache directory.
4. Subsequent launches use the cached binary.

## Requirements

- Python 3.9+
- macOS 11+, Linux (glibc 2.31+), or Windows 10+

## Uninstall

```bash
pip uninstall mrcode
```

## License

MIT
