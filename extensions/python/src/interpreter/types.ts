export type EnvironmentType =
  | 'venv'
  | 'conda'
  | 'pyenv'
  | 'poetry'
  | 'pipenv'
  | 'uv'
  | 'system'
  | 'unknown';

export interface PythonInterpreter {
  id: string;
  path: string;
  version: string;
  prefix: string;
  basePrefix: string;
  environmentType: EnvironmentType;
  source: string;
  displayName: string;
}

export interface InterpreterCandidate {
  path: string;
  source: string;
  environmentType?: EnvironmentType;
}
