import { useEffect, useState } from 'react';
import type { BrowserPicture, BuildState, FixState } from '@shared/types';
import { BuildScreen } from './BuildScreen';
import { StartScreen } from './StartScreen';

/** What went wrong, without the words Electron puts in front of it. */
export const reason = (error: unknown) => String(error instanceof Error ? error.message : error).replace(/^Error invoking remote method '[^']*': (Error: )?/, '');

export function App() {
  const [build, setBuild] = useState<BuildState | null | undefined>(undefined);
  const [fix, setFix] = useState<FixState | null>(null);
  const [picture, setPicture] = useState<BrowserPicture | null>(null);

  useEffect(() => {
    const stop = [window.app.on('build', setBuild), window.app.on('fix', setFix), window.app.on('picture', setPicture)];
    void window.app.current().then((now) => { setBuild(now.build); setFix(now.fix); setPicture(now.picture); });
    // A folder dropped outside the drop area must not replace the page.
    const ignore = (event: DragEvent) => event.preventDefault();
    window.addEventListener('dragover', ignore);
    window.addEventListener('drop', ignore);
    return () => { stop.forEach((off) => off()); window.removeEventListener('dragover', ignore); window.removeEventListener('drop', ignore); };
  }, []);

  if (build === undefined) return null;
  return build ? <BuildScreen state={build} picture={picture} /> : <StartScreen fix={fix} />;
}
