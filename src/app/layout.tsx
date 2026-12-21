import './globals.css';
import '../app.css';

export const metadata = {
  title: 'MRCode',
  description:
    'MRCode — a fast, lightweight, fully hackable Visual Studio Code alternative built with Rust and Next.js.',
  keywords: ['code editor', 'IDE', 'VS Code alternative', 'Rust', 'Tauri', 'Monaco', 'hackable'],
};

export const viewport = {
  width: 'device-width',
  initialScale: 1.0,
};

const THEME_SCRIPT = `(function() {
  try {
    var theme = localStorage.getItem('mrcode-theme');
    if (theme === 'light') {
      document.documentElement.style.setProperty('--color-bg', '#ffffff');
      document.documentElement.style.setProperty('--color-text', '#1e1e1e');
      document.documentElement.style.setProperty('--color-text-secondary', '#616161');
      document.documentElement.style.setProperty('--color-border', '#cccccc');
    } else if (theme === 'highcontrast') {
      document.documentElement.style.setProperty('--color-bg', '#000000');
      document.documentElement.style.setProperty('--color-text', '#ffffff');
      document.documentElement.style.setProperty('--color-text-secondary', '#ffffff');
      document.documentElement.style.setProperty('--color-border', '#ffffff');
    }
  } catch (e) {}
  setTimeout(function() {
    var el = document.querySelector('.loading-screen');
    if (el) el.remove();
  }, 3000);
})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        {children}
        <div className="loading-screen" aria-label="Loading MRCode">
          <div className="loading-content">
            <div className="loading-logo-icon">
              <span className="loading-logo-text">DS</span>
            </div>
            <h1 className="loading-title">
              <span className="loading-title-ds">DS</span>
              <span className="loading-title-code">Code</span>
            </h1>
            <p className="loading-version">v0.3.0</p>
            <div className="loading-spinner">
              <div className="loading-spinner-ring"></div>
            </div>
          </div>
        </div>
      </body>
    </html>
  );
}
