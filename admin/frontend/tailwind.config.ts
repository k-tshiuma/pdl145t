import type { Config } from 'tailwindcss'

const config: Config = {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // Unified PDL-145T Deep Teal + Medium Blue + Pale Lavender + Mauve Palette
        'pdl-sidebar': '#06485A',
        'pdl-sidebar-dark': '#043644',
        'pdl-primary': '#06485A',
        'pdl-active': '#0879B9',
        'pdl-hover': '#0B647A',
        'pdl-bg': '#E9EAF7',
        'pdl-surface': '#FFFFFF',
        'pdl-surface-muted': '#F5F6FC',
        'pdl-table-head': '#EEF0FA',
        'pdl-border': '#D5D8EC',
        'pdl-accent': '#9566A8',
        'pdl-accent-deep': '#4A1D6B',
        'pdl-accent-bar': '#939ED8',
        'pdl-text': '#1B2432',
        'pdl-text-muted': '#5A647A',

        // Legacy token aliases mapped cleanly to the new palette for compatibility
        'brand-purple': '#9566A8',
        'app-surface': '#FFFFFF',
        'page-bg': '#E9EAF7',
        'primary-text': '#1B2432',
        'secondary-text': '#5A647A',
        'sovereign-navy': '#06485A',
        'congo-azure': '#0879B9',
        'golden-yellow': '#FCD116',
        'republican-crimson': '#DC2626',
        'validation-jade': '#0F766E',
        'canvas': '#E9EAF7',
        'ink': '#1B2432',
        'border-struct': '#D5D8EC',
        'surface-dark': '#043644',

        primary: { DEFAULT: '#06485A', container: '#043644', 'on-container': '#FFFFFF' },
        secondary: { DEFAULT: '#0879B9', container: '#E9EAF7', 'on-container': '#06485A' },
        error: { DEFAULT: '#DC2626', container: '#FEF2F2', 'on-container': '#991B1B' },
        surface: {
          DEFAULT: '#FFFFFF',
          'container-low': '#F5F6FC',
          container: '#EEF0FA',
          'container-high': '#E9EAF7',
        },
        'on-surface': { DEFAULT: '#1B2432', variant: '#5A647A' },
        outline: { DEFAULT: '#94A3B8', variant: '#D5D8EC' },
      },
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        inter: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'monospace'],
      },
      fontSize: {
        'display-lg': ['34px', { lineHeight: '42px', letterSpacing: '-0.025em', fontWeight: '800' }],
        'headline-lg': ['22px', { lineHeight: '28px', letterSpacing: '-0.015em', fontWeight: '700' }],
        'headline-md': ['18px', { lineHeight: '24px', fontWeight: '700' }],
        'headline-sm': ['16px', { lineHeight: '22px', fontWeight: '700' }],
        'body-lg': ['15px', { lineHeight: '22px', fontWeight: '500' }],
        'body-md': ['14px', { lineHeight: '20px', fontWeight: '400' }],
        'body-sm': ['12.5px', { lineHeight: '18px', fontWeight: '400' }],
        'label-lg': ['12.5px', { lineHeight: '18px', fontWeight: '600' }],
        'label-md': ['11.5px', { lineHeight: '16px', fontWeight: '600' }],
        'label-sm': ['10.5px', { lineHeight: '14px', letterSpacing: '0.05em', fontWeight: '700' }],
      },
      boxShadow: {
        soft: '0 2px 8px rgba(6, 72, 90, 0.06)',
        card: '0 1px 3px rgba(6, 72, 90, 0.06)',
      },
    },
  },
  plugins: [],
}

export default config
