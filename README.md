# Instant Print — QR Scan Karke Print

Customer dukaan ka QR scan karke document bhejta hai, UPI se payment karta hai, order dukaan ke dashboard mein aa jata hai. Dukaan wala file download karke print kar deta hai. Har dukaan ka apna QR, apni UPI, apne rates — aap ye service dusri dukaanon ko ₹149 registration fee par bech sakte hain.

Ye guide bina technical jaankari ke, free mein app ko internet par live karne ke liye hai. Kul kharcha: **₹0** (free tiers). Samay: lagbhag 20–30 minute, ek baar.

> ✅ **SQL ya code copy-paste karne ka koi step nahi hai.** Database ki tables server pehli baar chalte hi apne aap bana leta hai. Aapko sirf account banane hain aur ek connection string copy karke daalni hai.

---

## Pehle samajh lein — 3 free services lagegi

| Service | Kaam | Free plan |
|---|---|---|
| **GitHub** | App ka code rakhna | Free |
| **Supabase** | Dukaanon/orders ka data + customer files | Free (500MB database — files bhi isi mein rehti hain, print ke 48 ghante baad apne aap delete ho jaati hain) |
| **Render** | Website ko internet par chalana | Free (15 min khaali rehne par so jata hai — iska ilaaj step 4 mein hai) |

---

## Step 1 — GitHub par code upload karein

1. https://github.com par jaakar free account banayein (email se signup).
2. Upar right side **+** dabakar **New repository** chunein.
3. Naam rakhein `instant-print`, **Public** rakhein, **Create repository** dabayein.
4. Agle page par **uploading an existing file** link par click karein.
5. Is folder (`instant-print-app`) ki **saari files aur folders** drag karke upload karein — `server.js`, `package.json`, `public` folder, sab kuch.
   - Dhyaan dein: `node_modules`, `data` aur `uploads` folder upload **nahi** karne hain (ye apne aap bante hain).
6. Neeche **Commit changes** dabayein.

## Step 2 — Supabase (data aur files ke liye) — koi SQL nahi

1. https://supabase.com par **Start your project** → GitHub se login karke free account banayein.
2. Pehli baar **New organisation** aayega: naam `instant-print` likhein, plan **Free** chunein, **Create organisation** dabayein.
3. Phir **New project** banayein: naam `instant-print`, region **Mumbai (ap-south-1)** chunein, aur ek majboot **database password** rakhein — ye password kahin likh kar rakh lein, Step 2.5 mein lagega.
4. Project banne mein 1–2 minute lagenge. **SQL Editor mein kuch bhi paste karne ki zaroorat nahi hai** — tables apne aap banengi.
5. Project khulne ke baad upar **Connect** button dabayein.
6. Wahan **Transaction pooler** wala option chunein aur uski **connection string (URI)** copy kar lein. Wo kuch aisi dikhegi:
   `postgresql://postgres.xxxx:[YOUR-PASSWORD]@aws-0-ap-south-1.pooler.supabase.com:6543/postgres`
7. Us string mein `[YOUR-PASSWORD]` hata kar **apna database password** likh dein (jo step 2.3 mein rakha tha). Ye poori string hi aapka `DATABASE_URL` hai.
   - ⚠️ **Ye connection string secret hai** — ismein aapka password hai. Chat/WhatsApp par kisi ko **mat bhejein**, sirf Step 3 mein Render mein daalein.

## Step 3 — Render par website live karein

1. https://render.com par GitHub se login karke free account banayein.
2. **New +** → **Web Service** → apna `instant-print` GitHub repository chunein → **Connect**.
3. Settings aise rakhein:
   - Name: `instant-print`
   - Runtime: **Node**
   - Build Command: `npm install`
   - Start Command: `npm start`
   - Instance Type: **Free**
4. Neeche **Environment Variables** mein ye 3 cheezein add karein:

   | Naam | Value |
   |---|---|
   | `DATABASE_URL` | Step 2 wali connection string (password bhari hui) |
   | `ADMIN_PIN` | Apna secret admin PIN (jaise koi 6 digit number jo sirf aapko pata ho) |
   | `BASE_URL` | Abhi khaali chhod dein, deploy ke baad bhareinge |

5. **Create Web Service** dabayein. 3–5 minute mein deploy ho jayega aur upar aapka link dikhega, jaise `https://instant-print.onrender.com`.
   - Pehli baar chalte hi server database ki tables aur aapki dukaan (`INSTANTPRINT`) apne aap bana dega. Kuch aur karna nahi hai.
6. Ab **Environment** mein jaakar `BASE_URL` mein wahi link daalein (aakhir mein `/` na lagayein) aur **Save** karein. Service dobara deploy hogi.

🎉 Aapki website live hai. Link kholkar dekhein — Instant Print ka page aana chahiye.

## Step 4 — Website ko sone se rokein (UptimeRobot, free)

Render ka free plan 15 minute tak koi na aaye to website ko sula deta hai, phir pehla customer 30–50 second wait karega. Isse rokne ke liye:

1. https://uptimerobot.com par free account banayein.
2. **Add New Monitor** → Type: **HTTP(s)** → URL mein apna link + `/healthz` likhein (jaise `https://instant-print.onrender.com/healthz`) → Interval: **5 minutes** → Create.

Bas, website hamesha jaagi rahegi.

## Step 5 — Pehla login aur QR poster

1. Apna link kholein → **Shop login**.
2. Shop code mein `INSTANTPRINT` likhein aur apna naya PIN chunein — **pehle login par jo PIN daalenge wahi aapka PIN ban jayega**, sambhal kar rakhein.
3. Dashboard → **Settings** mein check karein: aapki dono UPI ID (`sachinpal1971-4@okicici`, `sachinpal1971@okhdfcbank`) aur rates (B&W ₹5, Colour ₹15) pehle se set hain. Badalna ho to yahin se badlein.
4. Dashboard → **QR Poster** → poster print karke counter par lagayein.
5. Khud phone se QR scan karke ek test order karein: file bhejein, payment screen dekhein, "Payment kar diya" dabayein, phir dashboard mein order aana chahiye. Payment confirm karke file download karke print test kar lein.

### Nayi dukaan bechna

- Dukaan wale ko apna link dein. Woh **Apni dukaan register karein** se details bharega, ₹149 aapki UPI (`sachinpal1971-4@okicici`) par pay karke UTR daalega.
- Aap apne link ke peeche `/admin` lagakar kholein (jaise `https://instant-print.onrender.com/admin`), apna `ADMIN_PIN` daalein.
- Pending dukaan dikhegi — apne UPI par ₹149 aaya hai ya nahi check karke **Approve** kar dein. Dukaan turant active ho jayegi.
- Koi dukaan band karni ho to admin panel se **Deactivate** kar dein.

### Phone mein app install karna

Link phone mein kholein → **App Install Karein** button dabayein (Android). iPhone par Share → **Add to Home Screen**. Dukaan walon ko bhi yahi batayein.

---

## Apne computer par test karna (bina deploy kiye)

Computer mein Node.js (https://nodejs.org) install ho to:

```
cd instant-print-app
npm install
npm start
```

Phir browser mein `http://localhost:3000` kholein. Bina `DATABASE_URL` ke data `data/db.json` aur files `uploads/` folder mein save hongi — sirf test ke liye theek hai, asli istemal ke liye Supabase ka `DATABASE_URL` zaroor lagayein (warna Render restart par data ud jayega).

## Dhyaan dein

- **Payment auto-verify nahi hota.** Customer "Payment kar diya" dabata hai, dukaan wala apne UPI par paisa aaya dekh kar dashboard mein "Payment mil gaya" dabata hai. Registration fee bhi aap UTR dekh kar approve karte hain. Aage chalke Razorpay jodne se ye auto ho sakta hai.
- **`DATABASE_URL` (connection string) aur `ADMIN_PIN` secret rakhein.** Connection string mein database password hota hai — chat/WhatsApp par kisi ko na bhejein.
- Customer files database mein rehti hain, sirf wahi dukaan dekh sakti hai jiska order hai. Order **Ready/Collected** hone ke **48 ghante baad files apne aap delete** ho jaati hain (order ka record rehta hai) — isse free database bharta nahi.
- Free limits: Supabase 500MB database (files auto-delete ki wajah se kaafi chalega), Render free par mahine ke 750 ghante (ek website ke liye kaafi).
- Baad mein apna domain (jaise `instantprint.in`, lagbhag ₹800–1,000/saal) Render ki Settings → Custom Domains se joda ja sakta hai. Domain badle to `BASE_URL` bhi badal dein aur QR poster dobara print karein.
