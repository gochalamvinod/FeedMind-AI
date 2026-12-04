const express = require('express');
const router = express.Router();
const { getPersonalizedFeed } = require('../controllers/feedController');
const { protect } = require('../middleware/auth');

router.get('/', protect, getPersonalizedFeed);

module.exports = router;
