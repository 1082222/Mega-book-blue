/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx,js,jsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          50: '#eef3fb',
          100: '#d9e4f5',
          200: '#b3c9eb',
          300: '#84a8dc',
          400: '#5583c9',
          500: '#3363b3',
          600: '#1f4c96',
          700: '#173c79',
          800: '#102c5c',
          900: '#0a1f42',
          950: '#06142c',
        },
        royal: {
          500: '#2456c8',
          600: '#1b44a8',
          700: '#153686',
        },
        back: {
          DEFAULT: '#cfe8fb',
          dark: '#8fc7f2',
          text: '#0b4a7a',
        },
        lay: {
          DEFAULT: '#fbd7e4',
          dark: '#f2a9c4',
          text: '#7a0b3a',
        },
      },
      fontFamily: {
        sans: ['Archivo', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 3px rgba(10, 31, 66, 0.08), 0 4px 14px rgba(10, 31, 66, 0.06)',
      },
    },
  },
  plugins: [],
};
