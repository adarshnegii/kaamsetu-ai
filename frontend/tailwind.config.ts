import type { Config } from 'tailwindcss'

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: '#F4EFE6',
        paper2: '#E6DDD0',
        surface: '#FFFCF7',
        ink: '#122033',
        muted: '#5C5348',
        line: '#D5CBBA',
        navy: '#102848',
        indigo: '#1E3A68',
        saffron: '#F0B429',
        grove: '#146B3A',
        clay: '#8E2F2F',
        amberInk: '#7A4E00',
      },
      fontFamily: {
        sans: ['"Segoe UI"', '"Noto Sans"', '"Noto Sans Devanagari"', '"Mukta"', 'sans-serif'],
        devanagari: ['"Noto Sans Devanagari"', '"Nirmala UI"', '"Mangal"', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(16, 40, 72, 0.06), 0 10px 24px rgba(16, 40, 72, 0.05)',
        panel: '0 -10px 30px rgba(16, 40, 72, 0.08)',
      },
    },
  },
  plugins: [],
} satisfies Config
