# KasaTrace — trace the cause, not the culprit

Prototype built by **Team Invictus** (Sahithya, Jayanth, Narendra, Anjana) for **HackBites 4.0**,
Dept. of ISE, Global Academy of Technology, RR Nagar, Bengaluru. Theme: Sustainability.

KasaTrace tackles Bengaluru's recurring garbage blackspots. Instead of trying to catch dumpers,
it finds out *why* a spot keeps coming back (missed autos, no bin, bulky waste with nowhere to go)
and fixes that cause.

## What's in the app

A phone-style web app for citizens, in **English, Hindi and Kannada**, designed to be easy for ages 18–75
(large text, read aloud, voice typing, light/dark mode).

1. **Report a blackspot** – photo complaint, AI photo check, status tracker, request a call-back,
   7-day "still clean?" check before a spot counts as fixed.
2. **Blackspot map (RR Nagar near GAT)** – green = give waste here, red = no dumping, yellow = watched.
3. **Book a pickup** – choose wet/dry, snap a photo, AI estimates the weight and suggests a vehicle.
   Free from 7 kg; ₹20 for each kg short of 7 kg. The driver confirms the weight.
4. **Daily Kasa** – collection schedule, simulated live garbage-auto route, App/SMS/Call alerts,
   and an "Auto didn't come" button.
5. **Sell recyclables** – sell dry waste such as paper, plastic and metal.
6. **KasaMitra chatbot** – AI assistant that knows the app's data and answers in all three languages.

## Run it

It's plain HTML, CSS and JavaScript with no build step and no dependencies.

```bash
# any static server works, e.g.
python3 -m http.server 8000
# then open http://localhost:8000
```

Or open `index.html` directly, or turn on **GitHub Pages** (Settings → Pages → deploy from `main`, root).

Demo login: any 10-digit phone number, OTP **1234**.

### About the AI features

The AI parts (chatbot, photo check, weight estimate, read aloud, voice typing) use the Claude artifact
runtime (`window.claude`). When the page runs anywhere else (GitHub Pages, localhost), the app detects
that and falls back automatically: the chatbot gives offline answers, pickup uses a small/medium/large
size picker instead of the photo estimate, and read aloud uses the browser's own speech.

The full AI version is hosted as a Claude artifact.

## Files

| File | What it is |
|---|---|
| `index.html` | Phone frame and page shell |
| `app.css` | Green-and-white theme plus dark mode |
| `app.js` | All screens, demo data, AI calls and fallbacks |
| `i18n.js` | About 300 interface strings in English, Hindi and Kannada |

Demo data is saved in the browser (`localStorage`), so nothing leaves the device.
