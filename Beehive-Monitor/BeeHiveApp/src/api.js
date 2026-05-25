// BeeSafe — Manual server selection
const UNIVERSITY_PRIVATE_IP = '10.8.179.120';
const PUBLIC_IP = '185.235.207.46';

let SERVER_IP = null; // Not set until user picks

export const IP_OPTIONS = {
    private: UNIVERSITY_PRIVATE_IP,
    public: PUBLIC_IP,
};

export let BASE_URL = '';
export let MQTT_WS_URL = '';

export const setServerIP = (ip) => {
    SERVER_IP = ip;
    BASE_URL = `http://${ip}:3000/api`;
    MQTT_WS_URL = `ws://${ip}:9001/mqtt`;
    console.log(`[Network] Using server: ${ip}`);
};

export const getBaseURL = () => `http://${SERVER_IP}:3000`;
export const getApiURL = () => `http://${SERVER_IP}:3000/api`;
export const getMQTTURL = () => `ws://${SERVER_IP}:9001/mqtt`;
export const getCurrentIP = () => SERVER_IP;
