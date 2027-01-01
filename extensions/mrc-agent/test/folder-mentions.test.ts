import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFileAttachment,
  extractSearchEntry,
  fileNameFromPath,
  pathToFileUri,
} from '../webview/src/components/agent/helpers';

test('builds folder attachments from the folder path without expanding contents', () => {
  assert.deepEqual(buildFileAttachment('extensions/mrc-agent/', '/workspace'), {
    uri: 'file:///workspace/extensions/mrc-agent/',
    name: 'mrc-agent',
    directory: true,
  });
  assert.deepEqual(
    buildFileAttachment('/workspace/src', '/workspace', { directory: true }),
    {
      uri: 'file:///workspace/src/',
      name: 'src',
      directory: true,
    }
  );
});

test('keeps existing file attachment paths working', () => {
  assert.deepEqual(buildFileAttachment('src/app.ts', '/workspace'), {
    uri: 'file:///workspace/src/app.ts',
    name: 'app.ts',
  });
  assert.deepEqual(buildFileAttachment('/workspace/a.ts', null), {
    uri: 'file:///workspace/a.ts',
    name: 'a.ts',
  });
  assert.deepEqual(buildFileAttachment('C:\\repo\\src\\main.rs', null), {
    uri: 'file:///C:/repo/src/main.rs',
    name: 'main.rs',
  });
});

test('parses file and folder search results into mention entries', () => {
  assert.deepEqual(extractSearchEntry({ path: 'extensions/mrc-agent/', type: 'directory' }), {
    path: 'extensions/mrc-agent/',
    directory: true,
  });
  assert.deepEqual(extractSearchEntry({ path: 'src/app.ts', type: 'file' }), {
    path: 'src/app.ts',
    directory: false,
  });
  assert.deepEqual(extractSearchEntry('src', true), { path: 'src/', directory: true });
  assert.equal(extractSearchEntry({}, true), null);
});

test('path helpers handle folder paths with trailing slashes', () => {
  assert.equal(fileNameFromPath('extensions/mrc-agent/'), 'mrc-agent');
  assert.equal(pathToFileUri('/workspace/extensions/mrc-agent/'), 'file:///workspace/extensions/mrc-agent/');
});
