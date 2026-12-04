const express = require('express');
const router = express.Router();
const { semanticSearch } = require('../controllers/searchController');
const { protect } = require('../middleware/auth');
const { aiRateLimiter } = require('../middleware/rateLimiter');

router.get('/', protect, aiRateLimiter, semanticSearch);

module.exports = router;
