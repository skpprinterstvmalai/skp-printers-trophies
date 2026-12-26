# SKP Printers & Trophies — Mobile App (`skptrophies.in`)

Full-stack **Android + Web preview** mobile e-commerce app built for **SKP Printers & Trophies** (`https://skptrophies.in`) with **English & Tamil (தமிழ்)** bilingual support, custom Golden/Silver sheet printing studio, logo upload, wholesale bulk pricing, WhatsApp ordering, shipment tracking, user accounts, and an Admin Panel with WooCommerce live sync.

## Project Structure

- `server/` — Node.js + Express + SQLite (`node:sqlite`) REST API
  - Serves product catalog, categories, testimonials, artwork uploads (`/api/uploads`), JWT auth, order checkout + GST/shipping calculation, public shipment tracking (`/api/orders/track/:orderNumber`), Admin CRUD, and optional live **WooCommerce Store API sync** (`POST /api/admin/sync-woocommerce`).
  - Pre-seeded with real products & SKUs from `skptrophies.in` (`1164-No.3`, `1547-No.7`, `1556-No.6`, `1820-No.5`, `210-No.1`, `1824-No.3`, `1824-No.1`), plus Trophies, Medals, Crystal/Acrylic Awards, Printing Services, Custom Gifts, and real testimonials.
- `app/` — React Native (Expo SDK 58 + TypeScript) Android app with Web export
  - **Bottom Tabs:** Home (`முகப்பு`), Products (`பொருட்கள்`), Cart (`கூடை`), Orders (`ஆர்டர்கள்`), Account (`சுயவிவரம்`).
  - Instant `EN | த` language toggle in the header persisted in `AsyncStorage`.
  - **Customization Studio** on every product: Golden/Silver sheet selection, Tamil/English engraving matter, logo/artwork upload, variant chips, and automatic bulk tier discounts.
  - **Checkout:** Courier vs Store Pickup, free shipping progress bar, GSTIN field for schools/companies, UPI (`skptrophies@upi`) / COD, and one-tap **Send Order on WhatsApp**.
  - **Orders & Tracking:** Visual 5-step progress timeline (`Order Placed → Design Proof → In Production → Ready / Shipped → Delivered`).
  - **Admin Panel:** Revenue/Orders/Pending/Low-Stock KPIs, order status & courier tracking editor, add/archive products & quick `-5 / +5` stock buttons, store settings, and **Sync from `skptrophies.in` (WooCommerce)**.

## Demo Login Credentials

- **Admin Panel:** `admin@skptrophies.in` / `skpadmin123`
- **Customer:** `lakshmi@school.in` / `demo1234`
- **Sample Tracking ID:** `SKP-2026-1001` (or courier code `STC88492014`)

## Run Locally

### 1. Start the Backend API (also serves the exported Web build)
```bash
cd server
npm install
npm start
# Runs at http://localhost:4000
```

### 2. Run the Expo Android App
```bash
cd app
npm install
npx expo start
# Press 'a' for Android Emulator, or scan the QR code with Expo Go.
# For physical Android phone on Wi-Fi, set the Backend API URL inside Account -> Backend API URL to http://<YOUR_PC_IP>:4000
```

### 3. Build an Installable Android APK (via EAS Build)
```bash
cd app
npx eas-cli build -p android --profile preview
```

### 4. Export Web Bundle (served by `server/`)
```bash
cd app
npx expo export -p web
```
