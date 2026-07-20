const express = require('express');
const router = express.Router();

router.get('/forecast', async (req, res) => {
    try {
        const { latitude, longitude, current, current_weather, hourly, timezone } = req.query;
        if (!latitude || !longitude) {
            return res.status(400).json({ message: 'latitude and longitude are required' });
        }

        const params = new URLSearchParams();
        params.append('latitude', latitude);
        params.append('longitude', longitude);
        if (current) params.append('current', current);
        if (current_weather) params.append('current_weather', current_weather);
        if (hourly) params.append('hourly', hourly);
        if (timezone) params.append('timezone', timezone);

        const url = `https://api.open-meteo.com/v1/forecast?${params.toString()}`;
        console.log(`[Proxy] Fetching weather from: ${url}`);
        
        const response = await fetch(url);
        if (!response.ok) {
            const errText = await response.text();
            console.error(`[Proxy] Open-Meteo returned status ${response.status}: ${errText}`);
            return res.status(response.status).send(errText);
        }

        const data = await response.json();
        res.json(data);
    } catch (err) {
        console.error('[Proxy] Weather forecast error:', err);
        res.status(500).json({ message: err.message });
    }
});

router.get('/geocoding', async (req, res) => {
    try {
        const { name, count, language, format } = req.query;
        if (!name) {
            return res.status(400).json({ message: 'name is required' });
        }

        const params = new URLSearchParams();
        params.append('name', name);
        if (count) params.append('count', count);
        if (language) params.append('language', language);
        if (format) params.append('format', format);

        const url = `https://geocoding-api.open-meteo.com/v1/search?${params.toString()}`;
        console.log(`[Proxy] Fetching geocoding from: ${url}`);

        const response = await fetch(url);
        if (!response.ok) {
            const errText = await response.text();
            console.error(`[Proxy] Geocoding returned status ${response.status}: ${errText}`);
            return res.status(response.status).send(errText);
        }

        const data = await response.json();
        res.json(data);
    } catch (err) {
        console.error('[Proxy] Weather geocoding error:', err);
        res.status(500).json({ message: err.message });
    }
});

router.get('/air-quality', async (req, res) => {
    try {
        const { latitude, longitude, current, hourly, timezone } = req.query;
        if (!latitude || !longitude) {
            return res.status(400).json({ message: 'latitude and longitude are required' });
        }

        const params = new URLSearchParams();
        params.append('latitude', latitude);
        params.append('longitude', longitude);
        if (current) params.append('current', current);
        if (hourly) params.append('hourly', hourly);
        if (timezone) params.append('timezone', timezone);

        const url = `https://air-quality-api.open-meteo.com/v1/air-quality?${params.toString()}`;
        console.log(`[Proxy] Fetching air quality from: ${url}`);
        
        const response = await fetch(url);
        if (!response.ok) {
            const errText = await response.text();
            console.error(`[Proxy] Air Quality returned status ${response.status}: ${errText}`);
            return res.status(response.status).send(errText);
        }

        const data = await response.json();
        res.json(data);
    } catch (err) {
        console.error('[Proxy] Air Quality error:', err);
        res.status(500).json({ message: err.message });
    }
});

module.exports = router;
