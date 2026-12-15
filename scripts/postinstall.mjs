// node-pty's npm package ships the small program it starts terminals with, but not marked executable.
// Without this every terminal fails with "posix_spawnp failed".
import { chmodSync, existsSync } from 'node:fs';

for (const arch of ['arm64', 'x64']) {
  const helper = new URL(`../node_modules/node-pty/prebuilds/darwin-${arch}/spawn-helper`, import.meta.url);
  if (existsSync(helper)) chmodSync(helper, 0o755);
}
