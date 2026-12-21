// Fill these in from Supabase → Project Settings → API Keys.
// The publishable key (sb_publishable_…) is meant to be public; Row Level Security protects the data.
// A legacy anon key also works here if your project still has one.
window.BARN_CONFIG = {
  SUPABASE_URL: 'https://bdaksgisyqxwclkqfimv.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_pGWm-JL58wG3QM5bMV1ceQ_Fv29DKiF',
  TIMEZONE: 'America/Chicago',
  CONTACT_EMAIL: 'hello@thejesusbarn.org',
  WEBSITE: 'https://thejesusbarn.org',
  PRIVACY_URL: 'https://thejesusbarn.org/privacy-policy.html',
  // App Store / Google Play reviewers can't receive email codes, so this one address signs in with a password.
  // Create it in Supabase → Authentication → Users → Add user (with a password). Leave '' to turn off.
  REVIEW_EMAIL: 'appreview@thejesusbarn.org'
};
