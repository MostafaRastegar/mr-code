import { workspaceGlobToRegExp } from '../extensions/manager';

describe('workspaceGlobToRegExp', () => {
  it('matches nested files with **/', () => {
    const regex = workspaceGlobToRegExp('**/Cargo.toml');
    expect(regex.test('Cargo.toml')).toBe(true);
    expect(regex.test('crates/app/Cargo.toml')).toBe(true);
    expect(regex.test('crates/app/Cargo.toml.bak')).toBe(false);
  });

  it('matches single-segment wildcards', () => {
    const regex = workspaceGlobToRegExp('src/*.ts');
    expect(regex.test('src/index.ts')).toBe(true);
    expect(regex.test('src/nested/index.ts')).toBe(false);
  });

  it('matches everything with **/*', () => {
    const regex = workspaceGlobToRegExp('**/*');
    expect(regex.test('package.json')).toBe(true);
    expect(regex.test('src/app/main.ts')).toBe(true);
  });
});
