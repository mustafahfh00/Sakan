/**
 * THE APP'S COLOUR PALETTE: navy blue (primary), sand background, gold accent, red for danger.
 * Screens read these through useColors() (hooks/useColors.ts).
 *
 * Semantic design tokens for the mobile app.
 *
 * These tokens mirror the naming conventions used in web artifacts (index.css)
 * so that multi-artifact projects share a cohesive visual identity.
 *
 * Replace the placeholder values below with values that match the project's
 * brand. If a sibling web artifact exists, read its index.css and convert the
 * HSL values to hex so both artifacts use the same palette.
 *
 * To add dark mode, add a `dark` key with the same token names.
 * The useColors() hook will automatically pick it up.
 */

const colors = {
  light: {
    text: '#18344F',
    tint: '#163B60',

    background: '#F5F4EF',
    foreground: '#18344F',

    card: '#FFFFFF',
    cardForeground: '#18344F',

    primary: '#163B60',
    primaryForeground: '#FFFFFF',

    secondary: '#E9EEF1',
    secondaryForeground: '#18344F',

    muted: '#EEF1F3',
    mutedForeground: '#667786',

    accent: '#C99C48',
    accentForeground: '#18344F',

    destructive: '#B34F48',
    destructiveForeground: '#FFFFFF',

    border: '#DDE3E6',
    input: '#D5DDE1',
  },

  radius: 14,
};

export default colors;
