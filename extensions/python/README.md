# MRCode Python

Native Python extension for MRCode and VS Code.

## Features

- Completion, hover, definition, references, document symbols, rename, signature help and code actions via the bundled open-source BasedPyright language server.
- Type diagnostics with quick fixes.
- Interpreter discovery and selection (venv, conda, pyenv, poetry, pipenv, uv and PATH), `venv` creation and package installation.
- Run files and selections in the terminal, Python REPL, Ruff linting/organize imports when Ruff is available, and pytest/unittest runs.
- All settings use the `mrcode.python.*` namespace.

## Settings

See the Python settings page. Common keys include `mrcode.python.defaultInterpreterPath`,
`mrcode.python.languageServer`, `mrcode.python.analysis.typeCheckingMode` and
`mrcode.python.analysis.extraPaths`.

## Migration from Microsoft Python

Disable or uninstall the Microsoft Python extension pack to avoid duplicate providers.
Existing `python.defaultInterpreterPath` and `python.analysis.typeCheckingMode` values are read
as fallbacks when the corresponding `mrcode.python.*` setting is not set.
