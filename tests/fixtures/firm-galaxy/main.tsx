import {createRoot} from 'react-dom/client';
import FirmGalaxyView from '../../../src/FirmGalaxyView';
import '../../../src/styles.css';
import '../../../src/tailwind.css';
import '../../../src/macos.css';
import '../../../src/design-system.css';
createRoot(document.getElementById('root')!).render(<main className="rp-shell macos-workspace" style={{maxWidth:1300, margin:'24px auto', padding:16}}><FirmGalaxyView onOpenMatter={id=>{(window as never as {opened:string}).opened=id;}}/></main>);
