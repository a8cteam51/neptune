// Makes dist/Neptune-<version>-<arch>.zip for each kind of Mac.
// Signed ad hoc, which Apple silicon needs to run it at all, and not notarised: the README says how to open it.
import { packager } from '@electron/packager';
import { execFileSync } from 'node:child_process';
import { chmodSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const KEEP = /^\/(package\.json|out(\/.*)?|plugin(\/.*)?|node_modules|node_modules\/node-pty(\/(package\.json|LICENSE|lib(\/.*)?|prebuilds(\/darwin-.*)?))?)$/;

for (const arch of process.argv[2] ? [process.argv[2]] : ['arm64', 'x64']) {
  const [folder] = await packager({
    dir: root, out: join(root, 'dist'), overwrite: true, platform: 'darwin', arch, name: 'Neptune', appVersion: version,
    // A placeholder, drawn in icon.svg: the .icns is made from it with sips and iconutil.
    icon: join(root, 'assets/icon.icns'),
    appBundleId: 'com.a8cteam51.neptune', appCategoryType: 'public.app-category.developer-tools', prune: false, quiet: true, asar: false,
    // The window's own packages are already bundled into out/.
    ignore: (path) => path !== '' && !KEEP.test(path),
    extendInfo: { NSHumanReadableCopyright: 'Automattic Special Projects' },
  });
  const app = join(folder, 'Neptune.app');
  chmodSync(join(app, `Contents/Resources/app/node_modules/node-pty/prebuilds/darwin-${arch}/spawn-helper`), 0o755);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
  const zip = join(root, 'dist', `Neptune-${version}-${arch}.zip`);
  rmSync(zip, { force: true });
  execFileSync('ditto', ['-c', '-k', '--keepParent', app, zip]);
  console.log(zip);
}
