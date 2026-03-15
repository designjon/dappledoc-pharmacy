import type { Config } from "tailwindcss";

export default {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        'dappledoc': {
          'primary': '#00236A',
          'secondary': '#00509A', 
          'link': '#014D98',
          'heading': '#222222',
          'background': '#F5F4F4',
        },
      },
      fontFamily: {
        'sans': ['system-ui', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'Roboto', 'sans-serif'],
      },
      backgroundImage: {
        'dappledoc-gradient': 'linear-gradient(93deg, #00236A -8.24%, #00509A 100%)',
      },
      borderRadius: {
        'dappledoc': '12px',
      },
    },
  },
  plugins: [],
} satisfies Config;