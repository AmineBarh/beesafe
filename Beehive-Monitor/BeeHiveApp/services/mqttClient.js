import mqtt from 'mqtt';

let client = null;
let onMessageCallback = null;

export function connectMqtt(brokerUrl, onMessage) {
    onMessageCallback = onMessage;

    if (client) return client;

    client = mqtt.connect(brokerUrl, {
        keepalive: 30,
        reconnectPeriod: 3000,
        connectTimeout: 10000,
    });

    client.on('message', (topic, payload) => {
        if (onMessageCallback) {
            onMessageCallback(topic, payload.toString());
        }
    });

    return client;
}

export function subscribe(topic) {
    if (client) {
        client.subscribe(topic, { qos: 1 });
    }
}

export function disconnectMqtt() {
    if (client) {
        client.end();
        client = null;
    }
}
