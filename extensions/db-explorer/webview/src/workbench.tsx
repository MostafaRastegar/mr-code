import { createRoot } from 'react-dom/client';
import './workbench.css';
import { WorkbenchApp } from './workbench/WorkbenchApp';

const container = document.getElementById('root');
const profileId = container?.dataset.profileId || '';
if (container && profileId) {
  createRoot(container).render(<WorkbenchApp profileId={profileId} />);
}
