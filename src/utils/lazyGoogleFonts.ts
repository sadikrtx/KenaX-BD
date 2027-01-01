/**
 * Lazily injects secondary Google Font stylesheets only when the module that
 * needs them (Admin Portal or Softvally template) actually mounts, keeping the
 * default storefront critical path limited to Hind Siliguri + Plus Jakarta Sans.
 */
function injectStylesheetOnce(id: string, href: string): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(id)) return;
  const link = document.createElement('link');
  link.id = id;
  link.rel = 'stylesheet';
  link.href = href;
  link.media = 'print';
  link.onload = () => {
    link.media = 'all';
  };
  document.head.appendChild(link);
}

export function loadAdminScopedFonts(): void {
  injectStylesheetOnce(
    'kx-admin-noto-sans-bn-font',
    'https://fonts.googleapis.com/css2?family=Noto+Sans+Bengali:wght@400;500;600;700&display=swap'
  );
}

export function loadSoftvallyDisplayFonts(): void {
  injectStylesheetOnce(
    'kx-softvally-display-fonts',
    'https://fonts.googleapis.com/css2?family=Noto+Serif+Bengali:wght@600;700&family=Playfair+Display:ital,wght@1,600;1,700&display=swap'
  );
}
