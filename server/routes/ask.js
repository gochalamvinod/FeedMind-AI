const express = require('express');
const router = express.Router();
const { askAi, refinePrompt } = require('../controllers/askController');
const { protect } = require('../middleware/auth');
const { aiRateLimiter } = require('../middleware/rateLimiter');

router.post('/refine-prompt', protect, aiRateLimiter, refinePrompt);
router.post('/', protect, aiRateLimiter, askAi);

module.exports = router;
