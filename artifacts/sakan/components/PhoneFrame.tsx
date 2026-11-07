/**
 * On phones (Android / iOS) the app already fills the screen, so there is no frame.
 * The web version lives in PhoneFrame.web.tsx.
 */
export const USE_PHONE_FRAME = false;

export function PhoneFrame() {
  return null;
}
