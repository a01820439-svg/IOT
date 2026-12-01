// Configuración del CDN de Tailwind: tema cálido "lamp"
tailwind.config = {
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
      },
      colors: {
        lamp: {
          bg: '#0d0b09',
          surface: '#16120f',
          card: '#1c1713',
          cardHover: '#241e18',
          border: '#2e251e',
          amber: '#f59e0b',
          amberSoft: 'rgba(245, 158, 11, 0.14)',
          gold: '#fbbf24',
          emerald: '#10b981',
          coral: '#f97316',
          rose: '#fb7185',
          text: '#f5efe6',
          muted: '#a89c8e',
        },
      },
    },
  },
};
