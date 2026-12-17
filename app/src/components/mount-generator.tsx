import { createRoot } from 'react-dom/client';
import Generator from './Generator';

const el = document.getElementById('generator-root');
if (el) createRoot(el).render(<Generator />);
