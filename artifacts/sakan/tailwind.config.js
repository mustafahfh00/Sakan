/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./app/**/*.{js,jsx,ts,tsx}', './components/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        sand: '#F5F4EF',
        ink: '#18344F',
        harbor: '#163B60',
        brass: '#C99C48',
      },
    },
  },
  plugins: [],
};
