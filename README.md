# The Jesus Barn — Community App

An installable phone app for The Jesus Barn community in Piedmont, Oklahoma. Members use it for gatherings and RSVPs, the BLESSing Fund (needs, meal trains, "I can help"), the Community Wall (prayer, praise, stories) and serve shifts. Cara runs everything from the built-in Admin screen.

It's plain HTML/CSS/JS with no build step and no npm. It talks to Supabase over REST, just like your other projects.

It's completely separate from the live website. thejesusbarn.org stays on Google Sheets until you decide to switch it over.

## Files

| File | What it is |
|---|---|
| `index.html` | App shell and all styles |
| `app.js` | All app logic: sign-in, screens, admin |
| `config.js` | Your Supabase URL and publishable key (the only file you edit) |
| `sw.js` | Service worker, network-first, so no cache version bumps |
| `manifest.webmanifest` | Install-to-home-screen settings |
| `img/` | Logo, barn photo, app icons |
| `supabase/schema.sql` | Database, security rules and functions (run once) |

## Setup

### 1. Create the Supabase project
Sign up for Supabase with **hello@thejesusbarn.org** and create the project there. That way the church owns its data, and it doesn't count against your own two free projects.

### 2. Run the schema
In Supabase, open **SQL Editor**, start a new query, paste all of `supabase/schema.sql` and click **Run**. Run it once, on the empty project. It ends with the table permissions (`grants.sql`) that projects created after May 30, 2026 need.

If you ran an older copy of the schema without them, run `supabase/grants.sql` on its own. It's safe to run more than once.

### 3. Turn on sign-in codes
Members sign in with a 6-digit code sent by email, so there are no passwords to forget.

- **Authentication → Providers → Email:** make sure it's enabled.
- **Authentication → Email Templates:** edit both **Magic Link** and **Confirm signup** so the email shows the code. For example:
  ```html
  <h2>Your Jesus Barn sign-in code</h2>
  <p style="font-size:28px;letter-spacing:6px"><b>{{ .Token }}</b></p>
  <p>Enter this code in the app. It expires in one hour.</p>
  ```
- **Authentication → SMTP Settings:** add custom SMTP. Supabase's built-in mailer only sends a few emails per hour. Resend works well, the same setup you used for Still Waters, with a sender like `noreply@thejesusbarn.org`.

### 4. Fill in `config.js`
Copy the **Project URL** and the **publishable key** (starts with `sb_publishable_`) from **Project Settings → API Keys** into `config.js`. The publishable key is meant to be public; the database security rules are what protect the data. (A legacy anon key also works, but new projects don't have one.)

### 5. Deploy
Create a new GitHub repo (for example `MBurleson33/barn-app`), add these files, and import it into Vercel as a static site with no build command. Pointing `app.thejesusbarn.org` at it works well.

### 6. Make Cara an admin
Have Cara sign in to the app once. Then run this in the SQL Editor:
```sql
update public.profiles set is_admin = true
where id = (select id from auth.users where email = 'hello@thejesusbarn.org');
```
Use her actual email, and do the same for yourself. An **ADMIN** button then appears at the top of the Home screen.

## What's in it

- **Home:** announcement banner, next gathering with RSVP, open serve shifts, recent prayer requests
- **Events:** upcoming gatherings, RSVP with guests and "bringing a dish", and a My RSVPs tab
- **Care:** BLESSing Fund needs with "I can help with this", meal-train nights people can claim, nominations, and Needs met
- **Wall:** posts (encouragement, prayer, praise, story), optional anonymous posting, an "I prayed" count, and "mark answered", which turns a prayer gold
- **Serve:** shift sign-ups capped at the number of spots, plus a short volunteer heart form
- **Profile:** name, town, phone, unblock, sign out, delete account
- **Admin:**
  - approve, feature or reject wall posts
  - review nominations, including the private details, and approve them, make them a meal train, or decline them
  - help offers, and who took each meal night
  - gatherings and shifts, with who's coming and who's serving
  - the banner
  - volunteers
  - reports

### Privacy and safety built into the database
- Every wall post and need is **pending until Cara approves it**.
- Anonymous posts never expose the real name to the public, even through the API. Only admins see it.
- Last names, phone numbers and situations for needs live in an admin-only table.
- Members can't approve their own posts, make themselves admin, or edit someone else's meal night.
- **Report, block and delete account** are included. Apple and Google require these for apps with user posts.

## Not in yet (planned)
- **Push notifications.** These are best added with native push when the app is wrapped for the App Store and Google Play. Web push would be throwaway work.
- **Email alerts to hello@thejesusbarn.org** for new posts, nominations and volunteers. The current site's Apps Script sends these. Set this up with a Supabase Database Webhook or Edge Function when you move the website over.
- **Website switchover.** The site's wall, needs, volunteer and contact forms can write to these same tables later. The schema already accepts submissions from people who aren't signed in.

## Google and Apple sign-in (optional)

The sign-in screen asks Supabase which providers are turned on and shows a button for each. Nothing changes in the code to add one. Email codes keep working either way.

Supabase callback URL (used in both setups below):
`https://bdaksgisyqxwclkqfimv.supabase.co/auth/v1/callback`

### Google
1. **console.cloud.google.com:** create a project called *Jesus Barn App*.
2. **APIs & Services → OAuth consent screen:** choose *External*, app name *The Jesus Barn*, support email hello@thejesusbarn.org, and authorized domain `thejesusbarn.org`. Then **Publish app**.
3. **Credentials → Create credentials → OAuth client ID:** choose *Web application*.
   - Authorized JavaScript origins: `https://app.thejesusbarn.org`
   - Authorized redirect URIs: the Supabase callback URL above
4. Copy the **Client ID** and **Client Secret** into **Supabase → Authentication → Sign In / Providers → Google**, and turn it on.

### Apple (Treetop Business Solutions developer account)
1. **developer.apple.com → Certificates, IDs & Profiles → Identifiers → +**, then **Services IDs**.
   - Description: *The Jesus Barn sign-in*. Identifier: `org.thejesusbarn.app.signin`.
   - Turn on **Sign in with Apple → Configure**. Primary App ID: any of your App IDs (create one if asked). Domain: `bdaksgisyqxwclkqfimv.supabase.co`. Return URL: the Supabase callback URL.
2. **Keys → +**, name *Barn Sign in with Apple*, and tick **Sign in with Apple** (Configure: the same App ID). Download the **.p8** file and keep it somewhere safe; you need it every 6 months.
3. Make the secret key:
   `node tools/apple-secret.mjs ~/Downloads/AuthKey_XXXX.p8 7QD66T6W9F <KEY_ID> org.thejesusbarn.app.signin`
4. **Supabase → Sign In / Providers → Apple:** turn it on.
   - Client IDs: `org.thejesusbarn.app.signin`
   - Secret Key (for OAuth): the output from step 3
5. **Set a calendar reminder for 5 months from now.** Apple's secret key lasts at most 6 months. When it expires, the Apple button stops working without any warning. Rerun step 3 and paste the new key.

Apple's web sign-in doesn't share people's names, so Apple users type their first name once, the same as email-code users. Google sign-ins fill in the name automatically.

## Testing done
Tested against a local copy of the schema, using real PostgreSQL and PostgREST:
- **Security rules**, checked as an anonymous visitor, a member and an admin.
- **A full browser run-through at phone size:**
  - signing in, including a wrong code
  - posting, approving and featuring wall posts
  - anonymous names staying hidden
  - prayer taps and marking a prayer answered
  - nominations, meal-train claims and "I can help"
  - RSVPs with a dish
  - shift sign-up until full
  - banner
  - report and block
  - account deletion

It hasn't been run against a live Supabase project yet. Steps 1–6 above are that first live test.

## Phone apps (App Store + Google Play)

The same app is wrapped with [Capacitor](https://capacitorjs.com) as `org.thejesusbarn.app`, published under Treetop Business Solutions, LLC.

- The apps load the live site **app.thejesusbarn.org**, so changes to `app.js`, `index.html` or `config.js` reach phones with a normal push: no store build. Only changes to `native/`, `capacitor.config.json`, plugins, icons or `android/`/`ios/` need new builds.
- `npm run build` makes `www/` (what Vercel serves): the app files, `native.js` (the plugin bridge from `native/native.js`) and `offline.html`, which the apps show with no connection.
- `npm run sync` = build + copy into `android/` and `ios/`.
- Sign-in with Google/Apple opens in the phone's browser sheet and comes back to `org.thejesusbarn.app://auth` (add that to Supabase → Authentication → URL Configuration → Redirect URLs).
- Notifications use Firebase Cloud Messaging topics: `gatherings`, `needs`, `news`, `review` (admins). `supabase/push.sql` makes the database call `https://thejesusbarn.org/api/push`; admins can also send one from admin.thejesusbarn.org → Announcement.
- Store reviewers sign in with `REVIEW_EMAIL` in `config.js` using a password (they can't get email codes).
- Builds run on GitHub (no Mac needed): Actions → **iOS build** (uploads to TestFlight) and **Android build** (uploads to Play internal testing). Secrets they need: `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8`, `GOOGLE_SERVICE_INFO_PLIST`, `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `GOOGLE_SERVICES_JSON`, `PLAY_SERVICE_ACCOUNT_JSON`.
- Firebase config files, keys and the upload keystore are never committed (see `.gitignore`).
