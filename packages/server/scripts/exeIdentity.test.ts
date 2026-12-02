import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as ResEdit from 'resedit';
import { describe, expect, it } from 'vitest';
import { readIdentity, setIdentity } from './exeIdentity';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const TAPCUE_ICO = readFileSync(join(ROOT, 'docs', 'design', 'brand', 'tapcue.ico'));

/** An .ico with one 1×1 PNG image: the fixture's stand-in for Node's icon. */
function tinyIco(): Uint8Array {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  );
  const header = Buffer.alloc(22);
  header.writeUInt16LE(1, 2); // an icon file
  header.writeUInt16LE(1, 4); // one image
  header.writeUInt8(1, 6); // 1 × 1
  header.writeUInt8(1, 7);
  header.writeUInt16LE(1, 10); // planes
  header.writeUInt16LE(32, 12); // bits per pixel
  header.writeUInt32LE(png.length, 14);
  header.writeUInt32LE(22, 18);
  return Buffer.concat([header, png]);
}

const MANIFEST = {
  type: 24,
  id: 1,
  lang: 1033,
  codepage: 0,
  bin: new TextEncoder().encode('<assembly/>').buffer,
};

/**
 * A 64-bit executable with the resources node.exe has: an icon, version information with
 * "Node.js" names, and an application manifest, which must stay. The icon group and the version's
 * language differ from those Tapcue writes, so the test holds whichever ones Node uses: they are
 * removed, not just written over.
 */
function nodeLikeExe(): Uint8Array {
  const executable = ResEdit.NtExecutable.createEmpty(false, false);
  const resources = ResEdit.NtExecutableResource.from(executable);
  const images = ResEdit.Data.IconFile.from(tinyIco()).icons.map((item) => item.data);
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(resources.entries, 101, 1033, images);
  const info = ResEdit.Resource.VersionInfo.createEmpty();
  info.lang = 0; // language-neutral
  info.setFileVersion(22, 20, 0, 0, 1033);
  info.setStringValues(
    { lang: 1033, codepage: 1200 },
    {
      CompanyName: 'Node.js',
      FileDescription: 'Node.js JavaScript Runtime',
      ProductName: 'Node.js',
      OriginalFilename: 'node.exe',
    },
  );
  info.outputToResourceEntries(resources.entries);
  resources.entries.push(MANIFEST);
  resources.outputResource(executable);
  return new Uint8Array(executable.generate());
}

const entriesOf = (exe: Uint8Array) =>
  ResEdit.NtExecutableResource.from(ResEdit.NtExecutable.from(exe)).entries;

describe('setIdentity (issue #286)', () => {
  it('reads Node’s identity from the fixture, as from node.exe', () => {
    expect(readIdentity(nodeLikeExe())).toEqual({
      description: 'Node.js JavaScript Runtime',
      product: 'Node.js',
      version: '22.20.0.0',
      iconSizes: [1],
      counts: { iconGroups: 1, iconImages: 1, versions: 1 },
    });
  });

  it('gives the executable Tapcue’s name, version and icon', () => {
    const exe = setIdentity(nodeLikeExe(), '0.10.1', TAPCUE_ICO);
    expect(readIdentity(exe)).toEqual({
      description: 'Tapcue',
      product: 'Tapcue',
      version: '0.10.1.0',
      iconSizes: [16, 20, 24, 32, 40, 48, 64, 96, 128, 256],
      counts: { iconGroups: 1, iconImages: 10, versions: 1 },
    });
    const [info] = ResEdit.Resource.VersionInfo.fromEntries(entriesOf(exe));
    expect(info?.getStringValues({ lang: 1033, codepage: 1200 })).toEqual({
      FileDescription: 'Tapcue',
      ProductName: 'Tapcue',
      InternalName: 'Tapcue',
      OriginalFilename: 'Tapcue.exe',
      FileVersion: '0.10.1.0',
      ProductVersion: '0.10.1.0',
    });
    expect(info?.fixedInfo).toMatchObject({
      fileVersionMS: 0x0000000a, // 0.10
      fileVersionLS: 0x00010000, // 1.0
      fileOS: 0x40004,
      fileType: 1,
    });
  });

  it('leaves none of Node’s icons or version information behind', () => {
    const exe = setIdentity(nodeLikeExe(), '0.10.1', TAPCUE_ICO);
    // One icon group with Tapcue's ten images, Node's one gone; one version resource.
    expect(readIdentity(exe).counts).toEqual({ iconGroups: 1, iconImages: 10, versions: 1 });
    const entries = entriesOf(exe);
    const strings = new TextDecoder('utf-16le').decode(
      entries.find((entry) => entry.type === 16)?.bin,
    );
    expect(strings).not.toContain('Node');
  });

  it('keeps every other resource, such as the application manifest', () => {
    const entries = entriesOf(setIdentity(nodeLikeExe(), '0.10.1', TAPCUE_ICO));
    const manifest = entries.find((entry) => entry.type === 24);
    expect(new TextDecoder().decode(manifest?.bin)).toBe('<assembly/>');
  });

  it('refuses a file that is not an executable', () => {
    expect(() => setIdentity(new Uint8Array(64), '0.10.1', TAPCUE_ICO)).toThrow();
  });
});

describe('tapcue.ico', () => {
  it('has every size Windows asks for, from 16 to 256 pixels', () => {
    const icons = ResEdit.Data.IconFile.from(TAPCUE_ICO).icons;
    expect(icons.map((item) => item.width || 256)).toEqual([
      16, 20, 24, 32, 40, 48, 64, 96, 128, 256,
    ]);
  });

  it('stores the small sizes as 32-bit bitmaps and only 256 px as PNG', () => {
    // Explorer reads PNG at any size, but Task Manager showed no icon for PNG-only small sizes:
    // Windows' guidelines keep PNG for 256 px. A bitmap is an IconItem, a PNG a RawIconItem.
    const icons = ResEdit.Data.IconFile.from(TAPCUE_ICO).icons;
    const kinds = icons.map(({ data }) =>
      data instanceof ResEdit.Data.IconItem ? `bmp ${data.bitmapInfo.bitCount}` : 'png',
    );
    expect(kinds).toEqual([...Array<string>(9).fill('bmp 32'), 'png']);
  });
});
