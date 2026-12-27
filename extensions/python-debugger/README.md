# MRCode Python Debugger

Native Python debugger for MRCode and VS Code backed by the Debug Adapter Protocol and
bundled open-source debugpy (MIT).

## Debug configuration

```json
{
  "type": "python",
  "request": "launch",
  "name": "Python: Current File",
  "program": "${file}",
  "justMyCode": true
}
```

Use `mrcode.python.debugFile` (F5/dialog) to debug the active Python file. Breakpoints,
stepping, call stack, variables and Debug Console evaluation are supported through MRCode's
generic debug adapter client.
