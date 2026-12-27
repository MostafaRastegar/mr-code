import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

interface ConfigurationSchema {
  properties?: Record<string, Record<string, unknown>>;
}

interface ExtensionManifest {
  name?: string;
  contributes?: {
    configuration?: ConfigurationSchema | ConfigurationSchema[];
  };
}

describe('extension settings manifests', () => {
  it('documents every contributed setting with type, default and description', () => {
    const root = join(process.cwd(), 'extensions');
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const manifestPath = join(root, entry.name, 'package.json');
      if (!existsSync(manifestPath)) continue;
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as ExtensionManifest;
      const configuration = manifest.contributes?.configuration;
      if (!configuration) continue;
      const schemas = Array.isArray(configuration) ? configuration : [configuration];
      for (const schema of schemas) {
        for (const [key, property] of Object.entries(schema.properties ?? {})) {
          const label = `${manifest.name ?? entry.name}: ${key}`;
          const description =
            typeof property.description === 'string'
              ? property.description
              : typeof property.markdownDescription === 'string'
                ? property.markdownDescription
                : '';
          expect(description.trim().length, `${label} needs a description`).toBeGreaterThan(0);
          expect(
            property.type !== undefined || property.enum !== undefined,
            `${label} needs a type or enum`
          ).toBe(true);
          expect(
            Object.prototype.hasOwnProperty.call(property, 'default'),
            `${label} needs a default value`
          ).toBe(true);
        }
      }
    }
  });
});
