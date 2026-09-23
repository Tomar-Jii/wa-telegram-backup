const { proto, initAuthCreds, BufferJSON } = require('@whiskeysockets/baileys');

async function useMongoAuthState(collection) {
    const writeData = async (data, id) => {
        return await collection.updateOne(
            { _id: id },
            { $set: { value: JSON.parse(JSON.stringify(data, BufferJSON.replacer)) } },
            { upsert: true }
        );
    };

    const readData = async (id) => {
        try {
            const data = await collection.findOne({ _id: id });
            if (!data?.value) return null;
            return JSON.parse(JSON.stringify(data.value), BufferJSON.reviver);
        } catch {
            return null;
        }
    };

    const removeData = async (id) => {
        try {
            await collection.deleteOne({ _id: id });
        } catch {}
    };

    const creds = (await readData('creds')) || initAuthCreds();

    return {
        state: {
            creds,
            keys: {
                get: async (type, ids) => {
                    const data = {};
                    await Promise.all(
                        ids.map(async (id) => {
                            let value = await readData(`${type}-${id}`);
                            if (type === 'app-state-sync-key' && value) {
                                value = proto.Message.AppStateSyncKeyData.fromObject(value);
                            }
                            data[id] = value;
                        })
                    );
                    return data;
                },
                set: async (data) => {
                    const tasks = [];
                    for (const category in data) {
                        for (const id in data[category]) {
                            const value = data[category][id];
                            const key = `${category}-${id}`;
                            tasks.push(value ? writeData(value, key) : removeData(key));
                        }
                    }
                    await Promise.all(tasks);
                }
            }
        },
        saveCreds: () => writeData(creds, 'creds'),
        clearSession: async () => {
            await collection.deleteMany({});
        }
    };
}

module.exports = { useMongoAuthState };
