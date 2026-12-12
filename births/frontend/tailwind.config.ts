import type { Config } from 'tailwindcss'

const config: Config = {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // ── PDL-145T app identity (DESIGN.md) ─────────────────────────────
        // Orange accent: 600 is the only fill behind white text (4.84:1); 400 is decoration only.
        accent: {
          DEFAULT: '#C8460A',
          50: '#FFF1E8',
          100: '#FFE0CC',
          400: '#FF6A13',
          600: '#C8460A',
          700: '#A3380A',
        },
        peach: { 50: '#FCEBE0', 100: '#F9DCCB', 200: '#F3C7B0' },
        heading: '#1A1A1A',
        muted: '#6B6B6B',
        subtle: '#F5F5F5',
        line: '#ECE4DE',
        'line-strong': '#8E857E', // control borders: 3.62:1 on white (WCAG 1.4.11)
        // Legal / operational states — never replaced by the accent.
        warn: { bg: '#FEF3C7', fg: '#92400E', line: '#FCD34D' },
        ok: { bg: '#DCFCE7', fg: '#166534', line: '#86EFAC' },
        danger: { bg: '#FEE2E2', fg: '#B91C1C', line: '#FCA5A5' },

        // Pregnancy App Tokens (used by /tools)
        'brand-purple': '#6A0DAD',
        'app-surface': '#FFFFFF',
        'page-bg': '#F6F6F9',
        'primary-text': '#2B2B3A',
        'secondary-text': '#7A7A8C',
        'dark-card': '#3B4540',
        
        // Semantic operational colors from DESIGN.md (Kept for compatibility)
        'sovereign-navy': '#0C2340',
        'congo-azure': '#0077C8',
        'golden-yellow': '#FCD116',
        'republican-crimson': '#CE1126',
        'validation-jade': '#0E8A54',
        'canvas': '#F8FAFC',
        'ink': '#0F172A',
        'border-struct': '#CBD5E1',
        'surface-dark': '#06111E',

        // Material-style tokens
        primary: { DEFAULT: '#000d21', container: '#0c2340', 'on-container': '#778bad' },
        secondary: { DEFAULT: '#0061a5', container: '#57aafe', 'on-container': '#003d6b' },
        tertiary: { DEFAULT: '#715c00', container: '#cba700', 'on-container': '#4d3e00' },
        error: { DEFAULT: '#ba1a1a', container: '#ffdad6', 'on-container': '#93000a' },
        surface: {
          DEFAULT: '#f9f9ff',
          dim: '#cfdaf2',
          bright: '#f9f9ff',
          'container-low': '#f0f3ff',
          container: '#e7eeff',
          'container-high': '#dee8ff',
          'container-highest': '#d8e3fb',
        },
        'on-surface': { DEFAULT: '#111c2d', variant: '#44474d' },
        outline: { DEFAULT: '#74777e', variant: '#c4c6ce' },
      },
      fontFamily: {
        jakarta: ['"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
        sans: ['Nunito', 'Poppins', 'sans-serif'],
        inter: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      backgroundImage: {
        'app-canvas': 'linear-gradient(160deg, #F9DCCB 0%, #F3C7B0 100%)',
        'gradient-primary': 'linear-gradient(to right, #FF8A8A, #F96C7A)',
        'gradient-pink-red': 'linear-gradient(to bottom right, #FF7A8A, #F0506E)',
        'gradient-teal': 'linear-gradient(to bottom right, #4FD1C5, #2AA9B8)',
        'gradient-orange': 'linear-gradient(to bottom right, #FFB84D, #FF9224)',
        'gradient-blue': 'linear-gradient(to bottom right, #5AA9FF, #3B7DFF)',
        'gradient-purple': 'linear-gradient(to bottom right, #9B7BFF, #6C4BE0)',
        'gradient-crimson': 'linear-gradient(to bottom right, #E04B6A, #B8324F)',
        'gradient-plum': 'linear-gradient(to bottom right, #8E44AD, #5B2A86)',
      },
      fontSize: {
        kpi: ['40px', { lineHeight: '44px', letterSpacing: '-0.02em', fontWeight: '700' }],
        'kpi-sm': ['28px', { lineHeight: '32px', letterSpacing: '-0.01em', fontWeight: '700' }],
        'display-lg': ['40px', { lineHeight: '48px', letterSpacing: '-0.02em', fontWeight: '700' }],
        'display-lg-mobile': ['30px', { lineHeight: '38px', letterSpacing: '-0.01em', fontWeight: '700' }],
        'headline-lg': ['28px', { lineHeight: '36px', letterSpacing: '-0.01em', fontWeight: '700' }],
        'headline-lg-mobile': ['22px', { lineHeight: '28px', fontWeight: '700' }],
        'headline-md': ['20px', { lineHeight: '28px', fontWeight: '600' }],
        'headline-sm': ['18px', { lineHeight: '24px', fontWeight: '600' }],
        'body-lg': ['17px', { lineHeight: '26px', fontWeight: '500' }],
        'body-md': ['15px', { lineHeight: '22px', fontWeight: '400' }],
        'body-sm': ['13px', { lineHeight: '18px', letterSpacing: '0.01em', fontWeight: '400' }],
        'label-lg': ['14px', { lineHeight: '20px', letterSpacing: '0.04em', fontWeight: '600' }],
        'label-md': ['12px', { lineHeight: '16px', letterSpacing: '0.05em', fontWeight: '600' }],
        'label-sm': ['10px', { lineHeight: '14px', letterSpacing: '0.06em', fontWeight: '700' }],
      },
      borderRadius: {
        sm: '0.125rem',
        DEFAULT: '0.25rem',  
        md: '0.375rem',
        lg: '0.5rem',        
        xl: '0.75rem',
        '2xl': '16px', // Tiles
        '3xl': '20px', // Cards
        full: '9999px', // Pills
        card: '24px',
        tile: '20px',
        field: '16px',
        pill: '9999px',
      },
      boxShadow: {
        'soft': '0 8px 24px rgba(0, 0, 0, 0.08)',
        card: '0 8px 24px rgba(120, 60, 20, 0.08)',
        float: '0 12px 32px rgba(200, 70, 10, 0.18)',
      },
      spacing: {
        '1': '4px',
        '2': '8px',
        '3': '12px',
        '4': '16px',
        '6': '24px',
        'gutter': '1.25rem',
        'gutter-mobile': '0.75rem',
        'margin': '2rem',
        'margin-mobile': '1rem',
        'xs': '0.25rem',
        'sm-space': '0.5rem',
        'md-space': '1rem',
        'lg-space': '1.5rem',
        'xl-space': '2.5rem',
      },
      minHeight: {
        'touch': '52px',   // Min touch target
        'btn': '56px',     // Primary action buttons
        'dock': '76px',    // Bottom nav dock
        'topbar': '64px',  // Top bar
      },
      maxWidth: {
        'desktop': '1440px',
        'mobile-app': '420px',
      },
    },
  },
  plugins: [],
}

export default config
