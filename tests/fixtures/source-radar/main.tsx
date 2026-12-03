import {createRoot} from 'react-dom/client';
import SourceRadarView from '../../../src/SourceRadarView';
import '../../../src/styles.css';
import '../../../src/tailwind.css';
import '../../../src/macos.css';
import '../../../src/design-system.css';
createRoot(document.getElementById('root')!).render(<main className="rp-shell macos-workspace" style={{maxWidth:900, margin:'24px auto', padding:16}}><SourceRadarView/></main>);
