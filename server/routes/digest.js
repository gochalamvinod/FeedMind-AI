const express = require('express');
const router = express.Router();
const { getDailyDigest } = require('../controllers/digestController');
const { protect } = require('../middleware/auth');
const { aiRateLimiter } = require('../middleware/rateLimiter');

router.get('/', protect, aiRateLimiter, getDailyDigest);

module.exports = router;
