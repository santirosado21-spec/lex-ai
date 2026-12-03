import {createRoot} from 'react-dom/client';
import LawQuickLookup from '../../../src/LawQuickLookup';
import '../../../src/styles.css';
import '../../../src/tailwind.css';
import '../../../src/macos.css';
import '../../../src/design-system.css';
createRoot(document.getElementById('root')!).render(<main className="rp-shell macos-workspace" style={{maxWidth:900, margin:'24px auto', padding:16}}><LawQuickLookup/></main>);
