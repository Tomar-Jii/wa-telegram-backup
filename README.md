<div align="center">

# ⚡ WhatsApp to Telegram Sync Bot

**Real-time, cloud-resilient WhatsApp message & media sync bot powered by Baileys, MongoDB, and Telegram Bot API.**

![Node.js](https://img.shields.io/badge/Node.js-v18+-68a063?style=for-the-badge&logo=node.js&logoColor=white)
![Baileys](https://img.shields.io/badge/Baileys-v6.7+-25D366?style=for-the-badge&logo=whatsapp&logoColor=white)
![Telegram](https://img.shields.io/badge/Telegram-Bot%20API-2CA5E0?style=for-the-badge&logo=telegram&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-Atlas-47A248?style=for-the-badge&logo=mongodb&logoColor=white)
![Render](https://img.shields.io/badge/Deploy-Render-46E3B7?style=for-the-badge&logo=render&logoColor=white)

</div>

---

## 🌟 Overview

This bot syncs incoming and outgoing conversations of a specific WhatsApp target contact directly to your private Telegram chat in real time. Designed specifically for cloud hosting environments with ephemeral filesystems (like Render free-tier).

### ✨ Key Features
- **Phone Number Pairing:** Zero QR-scanning required. Request an 8-digit pairing code directly inside Telegram using `/pair <number>`.
- **Persistent Cloud Auth:** WhatsApp session credentials are encrypted and stored in MongoDB Atlas, preventing session loss on server restarts.
- **Dynamic Targeting:** Set or remove monitored contacts on-the-fly via Telegram commands (`/target` / `/untarget`).
- **Complete Media Support:** Syncs Plain Text, Photos, Videos, Voice Notes / Audios, Documents, and Stickers (`.webp`).
- **Auto-Healing Connection:** Automatically handles network reconnects and detects forced logouts.
- **Built-in HTTP Server:** Includes an Express health-check ping server ready for 24/7 uptime monitors.

---

## 🛠️ Bot Commands

| Command | Description |
| :--- | :--- |
| `/start` | Open the control panel and display available commands. |
| `/pair <number>` | Request an official 8-digit WhatsApp linking code (with country code, e.g. `/pair 919876543210`). |
| `/target <number>` | Set target phone number to sync messages from (e.g. `/target 919876543210`). |
| `/untarget` | Remove active target and pause sync. |
| `/status` | Check live WhatsApp connection state and currently monitored target. |
| `/logout` | Wipe cloud session state to link a fresh number. |
| `/reconnect` | Manually trigger a socket reconnection. |

---

## ⚙️ Environment Variables

Configure these keys in your `.env` or cloud service provider dashboard:

| Variable | Description | Example |
| :--- | :--- | :--- |
| `TELEGRAM_BOT_TOKEN` | Token provided by Telegram's `@BotFather` | `123456789:ABCdefGhIJKlmNoPQRsTUVwxyZ` |
| `OWNER_CHAT_ID` | Your numeric Telegram User ID (from `@userinfobot`) | `1234567890` |
| `MONGO_URI` | MongoDB Atlas connection string | `mongodb+srv://user:pass@cluster.mongodb.net/?retryWrites=true&w=majority` |
| `PORT` | Web server port (auto-set on Render) | `3000` |

---

## 🚀 Deployment on Render

1. **Fork or Push** this repository to your GitHub account.
2. Log into [Render.com](https://render.com) and click **New +** $\rightarrow$ **Web Service**.
3. Connect your GitHub repository.
4. Set the build parameters:
   - **Environment:** `Node`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** `Free`
5. Go to the **Environment Variables** tab and enter `TELEGRAM_BOT_TOKEN`, `OWNER_CHAT_ID`, and `MONGO_URI`.
6. Click **Deploy Web Service**.

> **Keep Alive (Free Tier):** Render puts free web services to sleep after 15 minutes of silence. Set up a free monitor at [Cron-Job.org](https://cron-job.org) or [UptimeRobot](https://uptimerobot.com) to ping your Render URL (`https://<your-service>.onrender.com/`) every 10 minutes.

---

## 🔒 Security & Privacy

- Authorized strictly to the user matching `OWNER_CHAT_ID`. Other Telegram users attempting commands will be ignored.
- Never commit `.env` or active auth caches to public version control.

---

## ⚠️ Disclaimer

This project uses unofficial WhatsApp protocol wrappers. Use responsibly and in compliance with WhatsApp's Terms of Service.
