const express = require('express');
const router = express.Router();

// Route ultra-légère pour le ping de l'application
router.get('/', (req, res) => {
    res.status(200).json({ status: 'ok', timestamp: new Date() });
});

module.exports = router;
