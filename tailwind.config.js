/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './admin.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        mahogany: {
          950: '#160A04',
          900: '#231107',
          800: '#3D1E0D',
          700: '#522914',
          600: '#6B361B',
        },
        brass: {
          900: '#5C4204',
          700: '#8B6508',
          600: '#B08518',
          500: '#C59B27',
          400: '#D4AF37',
          300: '#E8CC6C',
          200: '#F5E09B',
        },
        dial: {
          glow: '#FFBF46',
          cream: '#FFF3D1',
          ink: '#1A0F07',
          amber: '#D98218',
          needle: '#B91C1C',
        },
        jewel: {
          live: '#DC2626',
          bright: '#F87171',
          dim: '#3B0D0C',
        },
      },
      fontFamily: {
        calligraphy: ['"Aref Ruqaa"', '"Amiri"', 'serif'],
        kufi: ['"Reem Kufi"', '"Amiri"', 'sans-serif'],
        body: ['"Amiri"', 'Georgia', 'serif'],
      },
      boxShadow: {
        cabinet:
          '0 28px 65px -12px rgba(8, 3, 1, 0.88), 0 12px 24px -8px rgba(0, 0, 0, 0.72), inset 0 2px 3px rgba(255, 215, 140, 0.16), inset 0 -6px 14px rgba(10, 4, 1, 0.85)',
        'brass-bezel':
          '0 4px 10px rgba(0, 0, 0, 0.65), inset 0 1px 1px rgba(255, 245, 200, 0.75), inset 0 -2px 4px rgba(92, 66, 4, 0.85)',
        'dial-recess':
          'inset 0 6px 18px rgba(12, 5, 1, 0.92), inset 0 -3px 8px rgba(12, 5, 1, 0.7), 0 1px 0 rgba(232, 204, 108, 0.28)',
        knob:
          '0 10px 20px rgba(0, 0, 0, 0.75), 0 3px 6px rgba(0, 0, 0, 0.65), inset 0 2px 3px rgba(255, 243, 209, 0.5), inset 0 -3px 6px rgba(35, 17, 7, 0.9)',
      },
    },
  },
  plugins: [],
};
