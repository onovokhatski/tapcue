// Tapcue's own name, version and icon in Tapcue.exe (issue #286). The app is a copy of node.exe, so
// without this Task Manager, Explorer and the taskbar show "Node.js JavaScript Runtime" with
// Node's icon, and an app that runs in the background with no window (#230) cannot be told apart.
// The resources are rewritten with resedit, a JavaScript library, so no Windows-only tool is needed.
import * as ResEdit from 'resedit';

/** Resource types (winuser.h): an icon image, a group of them, and the version information. */
const RT_ICON = 3;
const RT_GROUP_ICON = 14;
const RT_VERSION = 16;

/** US English, the language Node's own resources use, with the Unicode code page. */
const LANGUAGE = { lang: 1033, codepage: 1200 };

/** What Windows shows for the executable. */
export interface Identity {
  description: string;
  product: string;
  version: string;
  /** The first icon group's image sizes in pixels, largest last. */
  iconSizes: number[];
  /** How many icon groups, icon images and version resources the file holds: Tapcue's only. */
  counts: { iconGroups: number; iconImages: number; versions: number };
}

/**
 * The executable with its icons and version information replaced by Tapcue's: every icon and
 * version resource Node had is removed, so no trace of "Node.js" is left for Windows to pick.
 * `icon` is an .ico file; `version` is "major.minor.patch".
 */
export function setIdentity(exe: Uint8Array, version: string, icon: Uint8Array): Uint8Array {
  // node.exe is signed; its signature would not match the changed file anyway, so it is dropped.
  const executable = ResEdit.NtExecutable.from(exe, { ignoreCert: true });
  const resources = ResEdit.NtExecutableResource.from(executable);
  resources.entries = resources.entries.filter(
    (entry) => ![RT_ICON, RT_GROUP_ICON, RT_VERSION].includes(Number(entry.type)),
  );

  const images = ResEdit.Data.IconFile.from(icon).icons.map((item) => item.data);
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
    resources.entries,
    1,
    LANGUAGE.lang,
    images,
  );

  const [major = 0, minor = 0, patch = 0] = version.split('.').map(Number);
  const info = ResEdit.Resource.VersionInfo.createEmpty();
  info.lang = LANGUAGE.lang;
  info.fixedInfo.fileOS = 0x40004; // VOS_NT_WINDOWS32
  info.fixedInfo.fileType = 1; // VFT_APP
  info.setFileVersion(major, minor, patch, 0, LANGUAGE.lang);
  info.setProductVersion(major, minor, patch, 0, LANGUAGE.lang);
  info.setStringValues(LANGUAGE, {
    FileDescription: 'Tapcue',
    ProductName: 'Tapcue',
    InternalName: 'Tapcue',
    OriginalFilename: 'Tapcue.exe',
  });
  info.outputToResourceEntries(resources.entries);

  resources.outputResource(executable);
  return new Uint8Array(executable.generate());
}

/** What Windows will show for the executable: its description, product, version and icon. */
export function readIdentity(exe: Uint8Array): Identity {
  const executable = ResEdit.NtExecutable.from(exe, { ignoreCert: true });
  const { entries } = ResEdit.NtExecutableResource.from(executable);
  const [info] = ResEdit.Resource.VersionInfo.fromEntries(entries);
  const strings = info ? info.getStringValues(LANGUAGE) : {};
  const [group] = ResEdit.Resource.IconGroupEntry.fromEntries(entries);
  const count = (type: number) => entries.filter((entry) => Number(entry.type) === type).length;
  return {
    description: strings['FileDescription'] ?? '',
    product: strings['ProductName'] ?? '',
    version: strings['FileVersion'] ?? '',
    // An .ico stores 256 as 0.
    iconSizes: (group?.icons ?? []).map((item) => item.width || 256).sort((a, b) => a - b),
    counts: {
      iconGroups: count(RT_GROUP_ICON),
      iconImages: count(RT_ICON),
      versions: count(RT_VERSION),
    },
  };
}
