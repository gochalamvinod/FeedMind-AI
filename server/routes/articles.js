const express = require('express');
const router = express.Router();
const { getArticleById, getArticleSummary } = require('../controllers/articleController');
const { protect } = require('../middleware/auth');
const { aiRateLimiter } = require('../middleware/rateLimiter');

router.use(protect);
router.get('/:id/summary', aiRateLimiter, getArticleSummary);
router.get('/:id', getArticleById);

module.exports = router;
