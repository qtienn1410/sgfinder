/** Cấu hình Tailwind cho SGFinder (dịch sẵn thành app.css khi build) */
module.exports = {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['"Be Vietnam Pro"', 'system-ui', 'sans-serif'] },
      colors: { brand: '#ef3b3b' },
    },
  },
};
