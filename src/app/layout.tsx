import './fonts.css';
import './globals.css';
import './codicons.css';
import '../app.css';
import './mobile.css';

export const metadata = {
  title: 'MRCode',
  description:
    'MRCode — a fast, lightweight, fully hackable Visual Studio Code alternative built with Rust and Next.js.',
  keywords: ['code editor', 'IDE', 'VS Code alternative', 'Rust', 'Tauri', 'Monaco', 'hackable'],
};

export const viewport = {
  width: 'device-width',
  initialScale: 1.0,
  viewportFit: 'cover',
};

const THEME_SCRIPT = `(function() {
  try {
    var raw = localStorage.getItem('mrcode-settings');
    var settings = raw ? JSON.parse(raw) : null;
    var theme = settings && settings.theme ? settings.theme.colorTheme : 'dark';
    if (theme === 'light') {
      document.documentElement.style.setProperty('--color-bg', '#ffffff');
      document.documentElement.style.setProperty('--color-text', '#181c22');
      document.documentElement.style.setProperty('--color-text-secondary', '#667085');
      document.documentElement.style.setProperty('--color-border', '#e2e7ef');
    } else if (theme === 'high-contrast') {
      document.documentElement.style.setProperty('--color-bg', '#000000');
      document.documentElement.style.setProperty('--color-text', '#ffffff');
      document.documentElement.style.setProperty('--color-text-secondary', '#f0f0f0');
      document.documentElement.style.setProperty('--color-border', '#6fc3df');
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
              <svg
                className="loading-logo-mark"
                viewBox="0 0 72 72"
                fill="none"
                role="img"
                aria-label="MRCode logo"
              >
                <defs>
                  <linearGradient
                    id="mrcode-mark-gradient"
                    x1="12"
                    y1="8"
                    x2="60"
                    y2="64"
                    gradientUnits="userSpaceOnUse"
                  >
                    <stop stopColor="#8aa4ff" />
                    <stop offset="1" stopColor="#5673f5" />
                  </linearGradient>
                </defs>
                <rect x="4" y="4" width="64" height="64" rx="17" fill="url(#mrcode-mark-gradient)" />
                <rect
                  x="4.75"
                  y="4.75"
                  width="62.5"
                  height="62.5"
                  rx="16.25"
                  stroke="rgba(255, 255, 255, 0.18)"
                  strokeWidth="1.5"
                />
                <path
                  d="M20 43V25.5c0-1.9 2.3-2.8 3.6-1.4L36 37.7l12.4-13.6c1.3-1.4 3.6-.5 3.6 1.4V43"
                  stroke="#ffffff"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <rect x="40" y="48" width="12" height="5" rx="2.5" fill="#ffffff" opacity="0.92" />
              </svg>
            </div>
            <h1 className="loading-title">
              <span className="loading-title-mr">MR</span>
              <span className="loading-title-code">Code</span>
            </h1>
            <p className="loading-version">{`v${process.env.NEXT_PUBLIC_APP_VERSION}`}</p>
            <div className="loading-spinner">
              <div className="loading-spinner-ring"></div>
            </div>
          </div>
        </div>
      </body>
    </html>
  );
}
