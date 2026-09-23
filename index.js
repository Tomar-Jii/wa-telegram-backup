require('dotenv').config();
process.env.NTBA_FIX_319 = 1;
process.env.NTBA_FIX_350 = 1;

const baileys = require('@whiskeysockets/baileys');
const makeWASocket = baileys.default || baileys;
const {
    DisconnectReason,
    fetchLatestBaileysVersion,
    downloadMediaMessage
} = baileys;

const { MongoClient } = require('mongodb');
const TelegramBot = require('node-telegram-bot-api');
const pino = require('pino');
const express = require('express');
const { useMongoAuthState } = require('./mongoAuth');

const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const OWNER_CHAT_ID = String(process.env.OWNER_CHAT_ID);
const MONGO_URI = process.env.MONGO_URI;
const PORT = process.env.PORT || 3000;

// Web service health-check server
const app = express();
app.get('/', (req, res) => res.send('WhatsApp-Telegram Sync is Active!'));
app.listen(PORT, () => console.log(`HTTP server running on port ${PORT}`));

// Telegram bot with polling error suppression
const bot = new TelegramBot(TELEGRAM_BOT_TOKEN, { polling: true });
bot.on('polling_error', (error) => {
    // Conflict error ignore karein agar restart ho raha ho
    if (!error.message.includes('409 Conflict')) {
        console.error('Telegram Polling Error:', error.message);
    }
});

let sock = null;
let mongoClient = null;
let settingsCollection = null;
let sessionCollection = null;
let targetNumber = null; // Clean numeric digits e.g. "917869851658"
let authState = null;
let saveCredsHandler = null;
let clearSessionHandler = null;

function isOwner(msg) {
    return String(msg.chat.id) === OWNER_CHAT_ID;
}

function cleanDigits(num) {
    return String(num || '').replace(/\D/g, '');
}

// Telegram commands
bot.onText(/\/start/, (msg) => {
    if (!isOwner(msg)) return;
    bot.sendMessage(
        OWNER_CHAT_ID,
        `🤖 *WhatsApp Sync Bot (Render 24/7)*\n\n` +
        `• \`/pair 91XXXXXXXXXX\` - WhatsApp Pairing Code lein\n` +
        `• \`/target 91XXXXXXXXXX\` - Target set karein\n` +
        `• \`/untarget\` - Target hatayein\n` +
        `• \`/status\` - Connection status check karein\n` +
        `• \`/logout\` - WhatsApp logout karein`,
        { parse_mode: 'Markdown' }
    );
});

bot.onText(/\/pair (.+)/, async (msg, match) => {
    if (!isOwner(msg)) return;
    const rawNumber = cleanDigits(match[1]);

    if (!rawNumber || rawNumber.length < 10) {
        return bot.sendMessage(OWNER_CHAT_ID, '❌ Sahi number dalein country code ke sath (e.g. `/pair 919876543210`)', { parse_mode: 'Markdown' });
    }

    if (sock?.user) {
        return bot.sendMessage(
            OWNER_CHAT_ID,
            `⚠️ Bot pehle se \`${sock.user.id.split(':')[0]}\` se connected hai!\nNaya link karne ke liye pehle \`/logout\` karein.`,
            { parse_mode: 'Markdown' }
        );
    }

    bot.sendMessage(OWNER_CHAT_ID, `⏳ Number \`${rawNumber}\` ke liye pairing code generate ho raha hai...`, { parse_mode: 'Markdown' });

    try {
        if (!sock) await connectWhatsApp();

        setTimeout(async () => {
            try {
                let code = await sock.requestPairingCode(rawNumber);
                code = code?.match(/.{1,4}/g)?.join('-') || code;

                bot.sendMessage(
                    OWNER_CHAT_ID,
                    `🔢 *Aapka Pairing Code:*\n\n` +
                    `👉 \`${code}\` 👈\n\n` +
                    `*Steps:*\n` +
                    `1. WhatsApp > 3 Dots > Linked Devices > Link a Device\n` +
                    `2. Niche *"Link with phone number instead"* chunein\n` +
                    `3. Code daalein.`,
                    { parse_mode: 'Markdown' }
                );
            } catch (err) {
                console.error('Pairing Error:', err);
                bot.sendMessage(OWNER_CHAT_ID, `❌ Pairing code error: ${err.message}`);
            }
        }, 3000);
    } catch (e) {
        bot.sendMessage(OWNER_CHAT_ID, `❌ Error: ${e.message}`);
    }
});

bot.onText(/\/target (.+)/, async (msg, match) => {
    if (!isOwner(msg)) return;
    targetNumber = cleanDigits(match[1]);

    await settingsCollection.updateOne(
        { _id: 'target_setting' },
        { $set: { targetNumber } },
        { upsert: true }
    );

    bot.sendMessage(OWNER_CHAT_ID, `✅ *Target Set:* \`${targetNumber}\``, { parse_mode: 'Markdown' });
});

bot.onText(/\/untarget/, async (msg) => {
    if (!isOwner(msg)) return;
    targetNumber = null;
    await settingsCollection.deleteOne({ _id: 'target_setting' });
    bot.sendMessage(OWNER_CHAT_ID, `❌ *Target Removed.* Message forwarding paused.`);
});

bot.onText(/\/status/, (msg) => {
    if (!isOwner(msg)) return;
    const currentTarget = targetNumber ? `\`${targetNumber}\`` : '_None (Use /target)_';
    const waStatus = sock?.user ? `Connected as \`${sock.user.id.split(':')[0]}\`` : 'Connecting / Disconnected';
    bot.sendMessage(OWNER_CHAT_ID, `📊 *Status:*\nWhatsApp: ${waStatus}\nTarget:${currentTarget}`, { parse_mode: 'Markdown' });
});

bot.onText(/\/logout/, async (msg) => {
    if (!isOwner(msg)) return;
    bot.sendMessage(OWNER_CHAT_ID, 'Logging out & wiping session...');
    try {
        if (clearSessionHandler) await clearSessionHandler();
        if (sock) sock.logout();
        sock = null;
        setTimeout(connectWhatsApp, 2000);
    } catch (err) {
        console.error(err);
    }
});

// Helper: check if JID matches target
function isTargetChat(jid) {
    if (!targetNumber || !jid) return false;
    const chatDigits = cleanDigits(jid.split('@')[0].split(':')[0]);
    return chatDigits === targetNumber;
}

// WhatsApp Connection Logic
async function connectWhatsApp() {
    try {
        const { state, saveCreds, clearSession } = await useMongoAuthState(sessionCollection);
        const { version } = await fetchLatestBaileysVersion();

        authState = state;
        saveCredsHandler = saveCreds;
        clearSessionHandler = clearSession;

        sock = makeWASocket({
            version,
            logger: pino({ level: 'silent' }),
            auth: authState,
            printQRInTerminal: false
        });

        sock.ev.on('creds.update', saveCredsHandler);

        sock.ev.on('connection.update', async (update) => {
            const { connection, lastDisconnect } = update;

            if (connection === 'close') {
                const statusCode = lastDisconnect?.error?.output?.statusCode;
                const isLoggedOut = statusCode === DisconnectReason.loggedOut;

                console.log(`WhatsApp disconnected. Code: ${statusCode}, LoggedOut:${isLoggedOut}`);

                if (isLoggedOut) {
                    await bot.sendMessage(
                        OWNER_CHAT_ID,
                        '⚠️ *WhatsApp Logged Out!*\nSession clear ho gaya hai. Dobara link karne ke liye `/pair <number>` bhejein.',
                        { parse_mode: 'Markdown' }
                    );
                    await clearSessionHandler();
                    sock = null;
                } else {
                    setTimeout(connectWhatsApp, 5000);
                }
            } else if (connection === 'open') {
                console.log('WhatsApp connection live!');
                await bot.sendMessage(
                    OWNER_CHAT_ID,
                    `✅ *WhatsApp Connected Successfully!*\nLogged in as: \`${sock.user.id.split(':')[0]}\``,
                    { parse_mode: 'Markdown' }
                );
            }
        });

        // Incoming aur Outgoing dono messages handle karein
        sock.ev.on('messages.upsert', async ({ messages }) => {
            for (const msg of messages) {
                if (!msg.message) continue;

                const remoteJid = msg.key.remoteJid;

                // Target number match check (handles normal JIDs, device JIDs, and group sub-IDs)
                if (!isTargetChat(remoteJid)) continue;

                const isFromMe = msg.key.fromMe;
                const senderTag = isFromMe ? '👤 *You*' : `💬 *Friend*`;

                // Unpack wrappers (Ephemeral, ViewOnce, etc.)
                const m =
                    msg.message?.ephemeralMessage?.message ||
                    msg.message?.viewOnceMessage?.message ||
                    msg.message?.viewOnceMessageV2?.message ||
                    msg.message?.documentWithCaptionMessage?.message ||
                    msg.message;

                try {
                    // 1. Text message
                    const text = m.conversation || m.extendedTextMessage?.text;
                    if (text) {
                        await bot.sendMessage(OWNER_CHAT_ID, `${senderTag}:\n${text}`);
                        continue;
                    }

                    // 2. Photo
                    if (m.imageMessage) {
                        const buffer = await downloadMediaMessage(msg, 'buffer', {}, { logger: pino({ level: 'silent' }) });
                        const caption = m.imageMessage.caption ? `${senderTag}:\n${m.imageMessage.caption}` : `${senderTag} sent a photo`;
                        await bot.sendPhoto(OWNER_CHAT_ID, buffer, { caption });
                        continue;
                    }

                    // 3. Video
                    if (m.videoMessage) {
                        const buffer = await downloadMediaMessage(msg, 'buffer', {}, { logger: pino({ level: 'silent' }) });
                        const caption = m.videoMessage.caption ? `${senderTag}:\n${m.videoMessage.caption}` : `${senderTag} sent a video`;
                        await bot.sendVideo(OWNER_CHAT_ID, buffer, { caption });
                        continue;
                    }

                    // 4. Voice note / Audio
                    if (m.audioMessage) {
                        const buffer = await downloadMediaMessage(msg, 'buffer', {}, { logger: pino({ level: 'silent' }) });
                        await bot.sendVoice(OWNER_CHAT_ID, buffer, { caption: `${senderTag} (Audio)` });
                        continue;
                    }

                    // 5. Sticker
                    if (m.stickerMessage) {
                        const buffer = await downloadMediaMessage(msg, 'buffer', {}, { logger: pino({ level: 'silent' }) });
                        await bot.sendDocument(OWNER_CHAT_ID, buffer, {}, { filename: 'sticker.webp', contentType: 'image/webp' });
                        continue;
                    }

                    // 6. Document
                    if (m.documentMessage) {
                        const buffer = await downloadMediaMessage(msg, 'buffer', {}, { logger: pino({ level: 'silent' }) });
                        const fileName = m.documentMessage.fileName || 'file';
                        await bot.sendDocument(OWNER_CHAT_ID, buffer, {}, { filename: fileName });
                        continue;
                    }
                } catch (err) {
                    console.error('Forwarding error:', err.message);
                }
            }
        });

    } catch (error) {
        console.error('Socket init error:', error);
        setTimeout(connectWhatsApp, 5000);
    }
}

// Database init
async function init() {
    try {
        console.log('Connecting to MongoDB...');
        mongoClient = new MongoClient(MONGO_URI);
        await mongoClient.connect();
        const db = mongoClient.db('wa_backup_db');

        sessionCollection = db.collection('baileys_auth');
        settingsCollection = db.collection('bot_settings');

        const savedTarget = await settingsCollection.findOne({ _id: 'target_setting' });
        if (savedTarget?.targetNumber) {
            targetNumber = savedTarget.targetNumber;
            console.log(`Loaded saved target: ${targetNumber}`);
        }

        console.log('Starting WhatsApp Client on Render...');
        connectWhatsApp();
    } catch (e) {
        console.error('Database connection failed:', e);
    }
}

init();
