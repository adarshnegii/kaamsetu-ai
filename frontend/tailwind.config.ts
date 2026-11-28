import type { Config } from 'tailwindcss'

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: '#F3EEE6',
        paper2: '#E6DFD2',
        ink: '#142033',
        muted: '#5C5348',
        line: '#D5CBBA',
        navy: '#102848',
        saffron: '#F0B429',
        grove: '#1E6B45',
        clay: '#8C2F2F',
      },
      fontFamily: {
        sans: ['"Segoe UI"', '"Noto Sans"', '"Noto Sans Devanagari"', '"Mukta"', 'sans-serif'],
        devanagari: ['"Noto Sans Devanagari"', '"Nirmala UI"', '"Mangal"', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 0 rgba(20, 32, 51, 0.06)',
      },
    },
  },
  plugins: [],
} satisfies Config
