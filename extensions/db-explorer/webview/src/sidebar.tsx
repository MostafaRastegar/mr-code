import { createRoot } from 'react-dom/client';
import './sidebar.css';
import { SidebarApp } from './sidebar/SidebarApp';

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(<SidebarApp />);
}
