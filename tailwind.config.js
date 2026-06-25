/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{vue,js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        'cream': '#FDF6E3',
        'eye-green': '#E8F5E9',
        'dark-bg': '#1E1E1E',
        'dark-text': '#D4D4D4'
      }
    },
  },
  plugins: [],
}