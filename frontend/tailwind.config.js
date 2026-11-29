/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        // CABAL Revolution inspired dark obsidian, warm charcoal, crimson blood & molten ember palette
        ink: { 950: '#040404', 900: '#070707', 800: '#11100f', 700: '#1b1816', 600: '#2d2825' },
        gold: { 400: '#f7b955', 500: '#e89b35', 600: '#c77a1b' },
        arcane: { 400: '#ff7138', 500: '#e64b22', 600: '#c23614' },
        blood: { 500: '#8b261d', 700: '#641d16', 900: '#350e0a' },
        bone: '#eeeae3',
        ash: '#8d8984'
      },
      fontFamily: {
        sans: ['Noto Sans Thai', 'Inter', 'system-ui', 'sans-serif'],
        display: ['Cinzel', 'Noto Sans Thai', 'serif']
      },
      keyframes: {
        fadeUp: { from: { opacity: 0, transform: 'translate3d(0, 12px, 0)' }, to: { opacity: 1, transform: 'translate3d(0, 0, 0)' } },
        fadeIn: { from: { opacity: 0 }, to: { opacity: 1 } },
        popIn: { from: { opacity: 0, transform: 'scale(.96) translate3d(0, 8px, 0)' }, to: { opacity: 1, transform: 'scale(1) translate3d(0, 0, 0)' } },
        slideIn: { from: { opacity: 0, transform: 'translate3d(16px, -6px, 0) scale(.97)' }, to: { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' } },
        shimmer: { '0%': { backgroundPosition: '-200% 0' }, '100%': { backgroundPosition: '200% 0' } },
        float: { '0%,100%': { transform: 'translate3d(0,0,0)' }, '50%': { transform: 'translate3d(0,-6px,0)' } },
        orb: { '0%,100%': { transform: 'translate3d(0,0,0) scale(1)' }, '50%': { transform: 'translate3d(30px,-20px,0) scale(1.12)' } },
        glow: { '0%,100%': { boxShadow: '0 0 0 0 rgba(255,113,56,.45)' }, '50%': { boxShadow: '0 0 0 8px rgba(255,113,56,0)' } },
        indeterminate: { '0%': { transform: 'translateX(-100%)' }, '100%': { transform: 'translateX(400%)' } },
        shake: { '0%,100%': { transform: 'none' }, '20%,60%': { transform: 'translateX(-5px)' }, '40%,80%': { transform: 'translateX(5px)' } }
      },
      animation: {
        'fade-up': 'fadeUp .42s cubic-bezier(.16,1,.3,1) both',
        'fade-in': 'fadeIn .26s cubic-bezier(.16,1,.3,1) both',
        'pop-in': 'popIn .26s cubic-bezier(.16,1,.3,1) both',
        'slide-in': 'slideIn .32s cubic-bezier(.16,1,.3,1) both',
        shimmer: 'shimmer 1.5s ease-in-out infinite',
        float: 'float 4s ease-in-out infinite',
        orb: 'orb 14s ease-in-out infinite',
        glow: 'glow 2s ease-out infinite',
        indeterminate: 'indeterminate 1.1s cubic-bezier(.65,0,.35,1) infinite',
        shake: 'shake .36s cubic-bezier(.36,.07,.19,.97)'
      }
    }
  },
  plugins: []
};
