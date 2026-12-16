/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#fff8ed",
          100: "#ffefd4",
          200: "#ffdaa8",
          300: "#ffbf71",
          400: "#ff9a38",
          500: "#fe7d12",
          600: "#ef6108",
          700: "#c64809",
          800: "#9d390f",
          900: "#7e3110",
          950: "#441606"
        },
        ink: {
          50: "#f6f7f9",
          100: "#eceef2",
          200: "#d5dae2",
          300: "#b1bac8",
          400: "#8794a8",
          500: "#68778d",
          600: "#536074",
          700: "#444e5e",
          800: "#3b4350",
          900: "#343a45",
          950: "#0d1119"
        }
      },
      fontFamily: {
        sans: [
          "Inter",
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "Segoe UI",
          "Roboto",
          "Helvetica Neue",
          "Arial",
          "sans-serif"
        ],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "Menlo", "monospace"]
      },
      boxShadow: {
        card: "0 1px 2px rgba(13, 17, 25, 0.04), 0 8px 24px -12px rgba(13, 17, 25, 0.18)",
        float: "0 18px 50px -18px rgba(13, 17, 25, 0.35)"
      },
      keyframes: {
        "fade-in": {
          "0%": { opacity: "0", transform: "translateY(6px)" },
          "100%": { opacity: "1", transform: "translateY(0)" }
        },
        "scale-in": {
          "0%": { opacity: "0", transform: "scale(0.97)" },
          "100%": { opacity: "1", transform: "scale(1)" }
        }
      },
      animation: {
        "fade-in": "fade-in 180ms ease-out",
        "scale-in": "scale-in 160ms ease-out"
      }
    }
  },
  plugins: []
};
