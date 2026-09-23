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

// Render Web Service ke liye Health Check Server
const app = express();
app.get('/', (req, res) => res.send('WhatsApp-Telegram Sync is Active!'));
app.listen(PORT, () => console.log(`HTTP server running on port ${PORT}`));

const bot = new TelegramBot(TELEGRAM_BOT_TOKEN, { polling: true });

let sock = null;
let mongoClient = null;
let settingsCollection = null;
let sessionCollection = null;
let targetJid = null;
let authState = null;
let saveCredsHandler = null;
let clearSessionHandler = null;

function isOwner(msg) {
    return String(msg.chat.id) === OWNER_CHAT_ID;
}

function formatToJid(number) {
    const cleaned = number.replace(/\D/g, '');
    return `${cleaned}@s.whatsapp.net`;
}

// Telegram Menu / Commands
bot.onText(/\/start/, (msg) => {
    if (!isOwner(msg)) return;
    bot.sendMessage(
        OWNER_CHAT_ID,
        `🤖 *WhatsApp Backup Bot Active*\n\n` +
        `• \`/pair 91XXXXXXXXXX\` - WhatsApp Pairing Code generate karein\n` +
        `• \`/target 91XXXXXXXXXX\` - Target dost ka number set karein\n` +
        `• \`/untarget\` - Target hatayein\n` +
        `• \`/status\` - Status check karein\n` +
        `• \`/logout\` - Purana session delete karke naya login karein`,
        { parse_mode: 'Markdown' }
    );
});

// Pairing Code Command
bot.onText(/\/pair (.+)/, async (msg, match) => {
    if (!isOwner(msg)) return;

    const rawNumber = match[1].replace(/\D/g, '');
    if (!rawNumber || rawNumber.length < 10) {
        return bot.sendMessage(OWNER_CHAT_ID, '❌ Sahi number dalein country code ke sath (e.g. `/pair 919876543210`)', { parse_mode: 'Markdown' });
    }

    if (sock?.user) {
        return bot.sendMessage(
            OWNER_CHAT_ID,
            `⚠️ Aap pehle se \`${sock.user.id.split(':')[0]}\` se connected hain!\nNaya number link karne ke liye pehle \`/logout\` karein.`,
            { parse_mode: 'Markdown' }
        );
    }

    bot.sendMessage(OWNER_CHAT_ID, `⏳ Number \`${rawNumber}\` ke liye pairing code generate ho raha hai...`, { parse_mode: 'Markdown' });

    try {
        // Pairing code request karne se pehle fresh connection check
        if (!sock) {
            await connectWhatsApp();
        }

        setTimeout(async () => {
            try {
                let code = await sock.requestPairingCode(rawNumber);
                code = code?.match(/.{1,4}/g)?.join('-') || code;

                bot.sendMessage(
                    OWNER_CHAT_ID,
                    `🔢 *Aapka WhatsApp Pairing Code:*\n\n` +
                    `👉 \`${code}\` 👈\n\n` +
                    `*Steps to Link:*\n` +
                    `1. Phone me WhatsApp open karein\n` +
                    `2. Top Right 3 dots $\\rightarrow$ *Linked Devices*\n` +
                    `3. *Link a Device* par tap karein\n` +
                    `4. Niche *"Link with phone number instead"* chunein\n` +
                    `5. Upar diya gaya code enter karein.`,
                    { parse_mode: 'Markdown' }
                );
            } catch (err) {
                console.error('Pairing Code error:', err);
                bot.sendMessage(OWNER_CHAT_ID, `❌ Pairing code nahi ban paya: ${err.message}\nThodi der baad dobara koshish karein.`);
            }
        }, 3000);

    } catch (e) {
        bot.sendMessage(OWNER_CHAT_ID, `❌ Error: ${e.message}`);
    }
});

// Target set command
bot.onText(/\/target (.+)/, async (msg, match) => {
    if (!isOwner(msg)) return;
    const input = match[1].trim();
    targetJid = formatToJid(input);

    await settingsCollection.updateOne(
        { _id: 'target_setting' },
        { $set: { targetJid } },
        { upsert: true }
    );

    bot.sendMessage(OWNER_CHAT_ID, `✅ *Target Set:* \`${targetJid.replace('@s.whatsapp.net', '')}\``, { parse_mode: 'Markdown' });
});

bot.onText(/\/untarget/, async (msg) => {
    if (!isOwner(msg)) return;
    targetJid = null;
    await settingsCollection.deleteOne({ _id: 'target_setting' });
    bot.sendMessage(OWNER_CHAT_ID, `❌ *Target Removed.* Ab koi message forward nahi hoga.`);
});

bot.onText(/\/status/, (msg) => {
    if (!isOwner(msg)) return;
    const currentTarget = targetJid ? `\`${targetJid.replace('@s.whatsapp.net', '')}\`` : '_None (Use /target)_';
    const waStatus = sock?.user ? `Connected as \`${sock.user.id.split(':')[0]}\`` : 'Connecting / Disconnected';
    bot.sendMessage(OWNER_CHAT_ID, `📊 *Status:*\nWhatsApp: ${waStatus}\nTarget: ${currentTarget}`, { parse_mode: 'Markdown' });
});

bot.onText(/\/logout/, async (msg) => {
    if (!isOwner(msg)) return;
    bot.sendMessage(OWNER_CHAT_ID, 'Clearing session & logging out...');
    try {
        if (clearSessionHandler) await clearSessionHandler();
        if (sock) sock.logout();
        sock = null;
        setTimeout(connectWhatsApp, 2000);
    } catch (err) {
        console.error(err);
    }
});

// WhatsApp client connection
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

                if (isLoggedOut) {
                    await bot.sendMessage(
                        OWNER_CHAT_ID,
                        '⚠️ *WhatsApp se Log Out ho gaya!*\nPurana session delete ho gaya hai. Dobara link karne ke liye `/pair 91XXXXXXXXXX` bhejein.',
                        { parse_mode: 'Markdown' }
                    );
                    await clearSessionHandler();
                    sock = null;
                } else {
                    console.log('Reconnecting WhatsApp...');
                    setTimeout(connectWhatsApp, 5000);
                }
            } else if (connection === 'open') {
                await bot.sendMessage(
                    OWNER_CHAT_ID,
                    `✅ *WhatsApp Connected Successfully!*\nLogged in as: \`${sock.user.id.split(':')[0]}\`\n\nAb \`/target 91XXXXXXXXXX\` bhej kar dost ka number set kar lein.`,
                    { parse_mode: 'Markdown' }
                );
            }
        });

        // Messages forwarder
        sock.ev.on('messages.upsert', async ({ messages, type }) => {
            if (type !== 'notify') return;

            for (const msg of messages) {
                if (!msg.message) continue;

                const remoteJid = msg.key.remoteJid;
                if (!targetJid || remoteJid !== targetJid) continue;

                const isFromMe = msg.key.fromMe;
                const senderTag = isFromMe ? '👤 *You*' : `💬 *Friend*`;
                const m = msg.message;

                try {
                    // Plain text
                    const text = m.conversation || m.extendedTextMessage?.text;
                    if (text) {
                        await bot.sendMessage(OWNER_CHAT_ID, `${senderTag}:\n${text}`, { parse_mode: 'Markdown' });
                        continue;
                    }

                    // Photo
                    if (m.imageMessage) {
                        const buffer = await downloadMediaMessage(msg, 'buffer', {}, { logger: pino({ level: 'silent' }) });
                        const caption = m.imageMessage.caption ? `${senderTag}:\n${m.imageMessage.caption}` : `${senderTag} sent a photo`;
                        await bot.sendPhoto(OWNER_CHAT_ID, buffer, { caption, parse_mode: 'Markdown' });
                        continue;
                    }

                    // Video
                    if (m.videoMessage) {
                        const buffer = await downloadMediaMessage(msg, 'buffer', {}, { logger: pino({ level: 'silent' }) });
                        const caption = m.videoMessage.caption ? `${senderTag}:\n${m.videoMessage.caption}` : `${senderTag} sent a video`;
                        await bot.sendVideo(OWNER_CHAT_ID, buffer, { caption, parse_mode: 'Markdown' });
                        continue;
                    }

                    // Voice / Audio
                    if (m.audioMessage) {
                        const buffer = await downloadMediaMessage(msg, 'buffer', {}, { logger: pino({ level: 'silent' }) });
                        await bot.sendVoice(OWNER_CHAT_ID, buffer, { caption: `${senderTag} (Audio/Voice)` });
                        continue;
                    }

                    // Sticker
                    if (m.stickerMessage) {
                        const buffer = await downloadMediaMessage(msg, 'buffer', {}, { logger: pino({ level: 'silent' }) });
                        await bot.sendDocument(OWNER_CHAT_ID, buffer, {}, { filename: 'sticker.webp', contentType: 'image/webp' });
                        continue;
                    }

                    // Document
                    if (m.documentMessage) {
                        const buffer = await downloadMediaMessage(msg, 'buffer', {}, { logger: pino({ level: 'silent' }) });
                        const fileName = m.documentMessage.fileName || 'file';
                        await bot.sendDocument(OWNER_CHAT_ID, buffer, {}, { filename: fileName });
                        continue;
                    }
                } catch (err) {
                    console.error('Media download error:', err.message);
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
        if (savedTarget?.targetJid) {
            targetJid = savedTarget.targetJid;
            console.log(`Loaded saved target: ${targetJid}`);
        }

        console.log('Starting WhatsApp Client...');
        connectWhatsApp();
    } catch (e) {
        console.error('Database connection failed:', e);
    }
}

init();
