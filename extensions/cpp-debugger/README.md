# MRCode C/C++ Debugger

Native C/C++ debugger for MRCode and VS Code backed by the Debug Adapter Protocol and GDB's
built-in DAP support.

## Prerequisites

- A C/C++ compiler such as `gcc`/`g++` or `clang`/`clang++` (provided by the C/C++ extension).
- GDB 14 or newer with DAP support, available as `gdb` on PATH or configured with
  `mrcode.cpp.debug.debuggerPath`.

## Debug configuration

```json
{
  "type": "cppdbg",
  "request": "launch",
  "name": "C/C++: Current File",
  "program": "${fileDirname}/${fileBasenameNoExtension}",
  "sourceFile": "${file}",
  "buildBeforeLaunch": true,
  "args": [],
  "cwd": "${workspaceFolder}",
  "stopAtEntry": false,
  "MIMode": "gdb"
}
```

Use `mrcode.cpp.debugFile` (F5/dialog) to build and debug the active C/C++ file. Breakpoints,
stepping, call stack, variables and Debug Console evaluation are supported through MRCode's
generic debug adapter client.
