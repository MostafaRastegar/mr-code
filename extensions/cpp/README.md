# MRCode C/C++

Native C/C++ extension for MRCode and VS Code.

## Features

- Completion, hover, definition, declaration, implementation, references, document symbols,
  rename, signature help, code actions and workspace symbols via bundled open-source clangd
  (Apache 2.0 with LLVM exceptions).
- Diagnostics and formatting/range formatting through clangd and clang-format styles.
- Compiler discovery and selection for GCC and Clang toolchains, building and running C/C++ files.
- Settings use the `mrcode.cpp.*` namespace.

## Settings

Common keys include `mrcode.cpp.languageServer`, `mrcode.cpp.clangdPath`,
`mrcode.cpp.compilerPath`, `mrcode.cpp.includePath`, `mrcode.cpp.defines`,
`mrcode.cpp.cppStandard` and `mrcode.cpp.buildDirectory`.

## Prerequisites

The extension bundles clangd for language support. A C/C++ compiler such as `gcc`/`g++` or
`clang`/`clang++` must be installed to build and run programs; for debugging install GDB 14 or newer
with DAP support (or set `mrcode.cpp.debug.debuggerPath` in the C/C++ Debugger extension).
