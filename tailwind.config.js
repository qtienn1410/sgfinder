/** Cấu hình Tailwind cho SGFinder (dịch sẵn thành app.css khi build) */
module.exports = {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['"Be Vietnam Pro"', 'system-ui', 'sans-serif'] },
      colors: { brand: 'rgb(var(--brand-rgb, 239 59 59) / <alpha-value>)' }, // đổi theo mùa qua biến --brand-rgb
    },
  },
};
