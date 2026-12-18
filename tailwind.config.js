/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        // Accent corail de la charte AtelierPro (image de référence).
        brand: {
          50: "#2B1E1B",
          100: "#3A2521",
          200: "#5A312A",
          300: "#F2A79B",
          400: "#EE8676",
          500: "#E05A47",
          600: "#D14A38",
          700: "#B83D2E",
          800: "#963429",
          900: "#7A2E25",
          950: "#431713"
        },
        // Échelle « encre » adaptée au thème sombre : surfaces sombres pour
        // les valeurs basses, texte clair pour les valeurs hautes.
        ink: {
          50: "#20262E",
          100: "#2A323D",
          200: "#37414E",
          300: "#4B5665",
          400: "#8B97A8",
          500: "#A6B0BE",
          600: "#C0C8D3",
          700: "#D6DCE4",
          800: "#E8ECF1",
          900: "#F3F5F8",
          950: "#FFFFFF"
        },
        night: "#151A20",
        surface: {
          DEFAULT: "#262D37",
          2: "#1E242B",
          3: "#2C3540"
        }
      },
      fontFamily: {
        sans: [
          "Inter Variable",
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
        card: "0 1px 2px rgba(0, 0, 0, 0.22), 0 12px 30px -18px rgba(0, 0, 0, 0.55)",
        float: "0 22px 60px -20px rgba(0, 0, 0, 0.7)"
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
