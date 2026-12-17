import { render } from 'preact';
import '@/lib/ui/base.css';

function Options() {
  return (
    <main style={{ padding: '16px 24px' }}>
      <h1>Lee YouTube — opciones</h1>
      <p>Las opciones llegarán en próximas versiones.</p>
    </main>
  );
}

const root = document.getElementById('app');
if (root) render(<Options />, root);
