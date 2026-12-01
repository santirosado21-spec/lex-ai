import {createRoot} from 'react-dom/client';
import ApprovalInboxView from '../../../src/ApprovalInboxView';
import '../../../src/styles.css';
import '../../../src/tailwind.css';
import '../../../src/macos.css';
import '../../../src/design-system.css';
const matter = {id:'asunto-ficticio', title:'Asunto ficticio', client:'Cliente ficticio', jurisdiction:'MX-FED'} as never;
createRoot(document.getElementById('root')!).render(<main className="rp-shell" style={{maxWidth:900, margin:'24px auto', padding:16}}><ApprovalInboxView matter={matter}/></main>);
