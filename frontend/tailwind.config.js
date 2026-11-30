/** @type {import('tailwindcss').Config} */
// Cores da marca por variável CSS (src/app/globals.css): mudam entre Huginn e Muninn.
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;
const marca = Object.fromEntries([50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map((n) => [n, v(`marca-${n}`)]));
// Neutros da família (Noite e Cinza)
const gray = {
  50: '#F6F7F9', 100: '#EDEFF3', 200: '#DCE0E8', 300: '#C5CBD6', 400: '#8C94A5', 500: '#5B6475',
  600: '#454E61', 700: '#2F384D', 800: '#1B2943', 900: '#0B1426', 950: '#020613',
};

module.exports = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        gray,
        // as cores decorativas passam a ser tons da marca; verde, vermelho e âmbar continuam dizendo estado
        indigo: marca, purple: marca, violet: marca, blue: marca, sky: marca, cyan: marca,
        noite: { DEFAULT: '#020613', 800: '#0B1426', 600: '#1B2943' },
        pena: '#FDF9F1',
        chrome: Object.fromEntries(
          ['text', 'soft', 'line', 'hover', 'active', 'accent', 'ok']
            .map((n) => [n, `var(--chrome-${n})`])
            .concat([['DEFAULT', 'var(--chrome-bg)']]),
        ),
        marca: { ...marca, DEFAULT: v('marca-300'), escuro: v('marca-600') },
        bgLight: '#FDF9F1',
        bgCard: '#FFFFFF',
        charcoal: '#020613',
        accentCoral: v('marca-400'),
        accentPeach: v('marca-300'),
        accentMint: v('marca-600'),
        accentSage: v('marca-500'),
        accentLilac: v('marca-400'),
        accentYellow: v('marca-300'),
        adminBlue: v('marca-600'),
      },
      // Raio de 12 px (manual da marca)
      borderRadius: {
        '2xl': '12px',
        '3xl': '12px',
        bento: '12px',
        'bento-lg': '16px',
        'bento-sm': '12px',
      },
      boxShadow: {
        'bento': '0 8px 30px rgba(2, 6, 19, 0.05)',
        'bento-hover': '0 14px 40px rgba(2, 6, 19, 0.09)',
      },
    },
  },
  plugins: [],
};
