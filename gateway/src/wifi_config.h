#ifndef WIFI_CONFIG_H
#define WIFI_CONFIG_H

//==============================================================
//  WIFI CONFIGURATION
//==============================================================

#define WIFI_SSID "BeeSafe_WiFi"
#define WIFI_PASSWORD "es!eaBeeMonit0r!ng"

//==============================================================
//  SERVER CONFIGURATION
//  Change this ONE line to migrate the entire system
//==============================================================

#define SERVER_HOST "10.8.179.120"

//==============================================================
//  MQTT CONFIGURATION
//==============================================================

#define MQTT_SERVER SERVER_HOST
#define MQTT_PORT 1883
#define MQTT_USER "beetrack"
#define MQTT_PASSWORD "beetrack2026"

//==============================================================
//  MQTT TOPICS
//==============================================================

#define MQTT_TOPIC_BASE "ruche"
#define MQTT_TOPIC_STATUS "ruche/gateway/status"

//==============================================================
//  RECONNECTION SETTINGS
//==============================================================

#define WIFI_RECONNECT_INTERVAL 30000
#define MQTT_RECONNECT_INTERVAL 60000

//==============================================================
//  BACKEND API CONFIGURATION
//==============================================================

#define BACKEND_HOST SERVER_HOST
#define BACKEND_PORT 3000
#define BACKEND_INGEST_PATH "/api/ingest/batch"
#define INGEST_API_KEY "beesafe-ingest-2026-secret"

#endif
