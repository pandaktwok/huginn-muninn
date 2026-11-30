/**
 * Huginn & Muninn: uma família, o mesmo desenho, a cor identifica cada parte.
 * Huginn é a administração; Muninn é o programa dos colaboradores.
 */
export type Brand = 'huginn' | 'muninn';

export const BRANDS: Record<Brand, { name: string; tagline: string }> = {
  huginn: { name: 'Huginn', tagline: 'Veja o todo. Decida com clareza.' },
  muninn: { name: 'Muninn', tagline: 'Registre no campo. Nada se perde.' },
};

export const brandOf = (role: string | undefined): Brand => (role === 'ADMIN' ? 'huginn' : 'muninn');

export const brandAsset = (brand: Brand, file: string) => `/brand/${brand}/${file}`;

/** Versão da logo para a moldura: o Huginn usa fundo claro; o Muninn, escuro. */
export const brandTone = (brand: Brand) => (brand === 'huginn' ? 'claro' : 'escuro');

/**
 * O que o passe do hub diz antes de a sessão abrir: o papel, para escolher a marca, e o nome com que
 * o hub se apresenta (o da instituição ou "Janus"). Só para a tela; quem confere o passe é o servidor.
 */
export function readPass(pass: string): { role?: string; casa?: string } {
  try {
    const bytes = Uint8Array.from(atob(pass.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return {};
  }
}

/** Aplica cores, ícone da aba e dados de instalação da marca. */
export function applyBrand(brand: Brand) {
  document.documentElement.dataset.brand = brand;
  const theme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (theme) theme.content = brand === 'huginn' ? '#E6E9F0' : '#020613';
  document.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="shortcut icon"]').forEach((link) => {
    link.href = brandAsset(brand, link.type === 'image/svg+xml' ? 'favicon.svg' : 'favicon.ico');
  });
  const apple = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
  if (apple) apple.href = brandAsset(brand, 'apple-touch-icon.png');
  const manifest = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (manifest) manifest.href = brand === 'huginn' ? '/manifest-huginn.json' : '/manifest.json';
}
