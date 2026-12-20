# WhatsApp to Telegram Backup Bot

Personal Node.js bot powered by Baileys, MongoDB Atlas, and the Telegram Bot API to back up messages and media from a selected WhatsApp chat to your private Telegram chat.

![Node.js](https://img.shields.io/badge/Node.js-v18+-68a063?style=flat&logo=node.js&logoColor=white)
![Baileys](https://img.shields.io/badge/Baileys-v6.7+-25D366?style=flat&logo=whatsapp&logoColor=white)
![Telegram](https://img.shields.io/badge/Telegram-Bot%20API-2CA5E0?style=flat&logo=telegram&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-Atlas-47A248?style=flat&logo=mongodb&logoColor=white)
![Render](https://img.shields.io/badge/Deploy-Render-46E3B7?style=flat&logo=render&logoColor=white)

## Overview

This personal utility syncs incoming and outgoing messages from a selected WhatsApp contact chat directly to your private Telegram chat in real time. It is designed for cloud hosting environments with ephemeral filesystems (such as Render's free tier) by keeping session credentials in MongoDB Atlas.

> Built as a personal learning prototype with AI assistance.

## Key Features

- **Pairing-code login:** Link WhatsApp without terminal QR scanning by requesting an 8-digit pairing code inside Telegram with `/pair <number>`.
- **Persistent cloud session:** Stores WhatsApp auth credentials in MongoDB Atlas so sessions survive server restarts.
- **Configurable backup chat:** Select or clear the contact chat to back up on the fly using `/target` and `/untarget`.
- **Media support:** Forwards plain text, photos, videos, voice notes/audio, documents, and stickers (`.webp`).
- **Auto-reconnect:** Handles transient network disconnects and detects logged-out sessions.
- **Health-check endpoint:** Includes a lightweight Express HTTP server for uptime checks.

## Bot Commands

*(Command names match the existing bot handlers.)*

| Command | Description |
| :--- | :--- |
| `/start` | Open the control panel and list available commands. |
| `/pair <number>` | Request an 8-digit WhatsApp pairing code (with country code, e.g. `/pair 919876543210`). |
| `/target <number>` | Select the contact chat phone number to back up (e.g. `/target 919876543210`). |
| `/untarget` | Clear the selected chat and pause backup sync. |
| `/status` | Check the WhatsApp connection state and currently selected chat. |
| `/logout` | Clear stored cloud session state to link a different number. |
| `/reconnect` | Manually trigger a socket reconnection. |

## Environment Variables

Set these variables in your `.env` file (local) or your hosting provider's dashboard:

| Variable | Description | Example |
| :--- | :--- | :--- |
| `TELEGRAM_BOT_TOKEN` | Bot token from Telegram's `@BotFather` | `123456789:ABCdefGhIJKlmNoPQRsTUVwxyZ` |
| `OWNER_CHAT_ID` | Your numeric Telegram user ID (from `@userinfobot`) | `1234567890` |
| `MONGO_URI` | MongoDB Atlas connection string | `mongodb+srv://user:pass@cluster.mongodb.net/?retryWrites=true&w=majority` |
| `PORT` | HTTP server port (set automatically on Render) | `3000` |

## Deployment on Render

1. Fork or push this repository to your GitHub account.
2. Open [Render.com](https://render.com) and click **New +** → **Web Service**.
3. Connect this GitHub repository and configure:
   - **Environment:** `Node`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** `Free`
4. Add `TELEGRAM_BOT_TOKEN`, `OWNER_CHAT_ID`, and `MONGO_URI` in the **Environment Variables** tab.
5. Click **Deploy Web Service**.

**Note on free-tier sleep:** Render free web services spin down after 15 minutes of inactivity. You can configure an external monitor such as [Cron-Job.org](https://cron-job.org) or [UptimeRobot](https://uptimerobot.com) to ping your service URL (`https://<your-service>.onrender.com/`) every 10 minutes.

## Security & Privacy

- Commands are restricted strictly to the Telegram account matching `OWNER_CHAT_ID`; commands from other users are ignored.
- Never commit `.env`, bot tokens, database credentials, or active WhatsApp auth files to version control.
- Use this tool only to back up chats where you have permission to store copies of the messages and media.

## Disclaimer

This project uses **Baileys**, an unofficial WhatsApp Web protocol library. Review and comply with WhatsApp's Terms of Service before using it—unofficial clients carry a risk of account restriction.
