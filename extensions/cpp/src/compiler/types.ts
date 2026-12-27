export type CompilerKind = 'c' | 'cpp';

export interface CppCompiler {
  id: string;
  kind: CompilerKind;
  path: string;
  name: string;
  version: string;
  source: string;
  displayName: string;
}

export interface CompilerCandidate {
  path: string;
  kind: CompilerKind;
  source: string;
}

export interface BuildResult {
  executablePath: string;
  command: string;
  compiler: CppCompiler;
}
