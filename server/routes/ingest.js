const express = require('express');
const multer = require('multer');
const router = express.Router();
const { protect } = require('../middleware/auth');
const { aiRateLimiter } = require('../middleware/rateLimiter');
const {
  uploadUrl,
  uploadDocument,
  uploadLongText,
  listMyUploads,
  deleteUpload,
} = require('../controllers/ingestController');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024, // 15 MB per file
    files: 5,
  },
});

router.use(protect);
router.get('/uploads', listMyUploads);
router.delete('/uploads/:id', deleteUpload);
router.post('/url', aiRateLimiter, uploadUrl);
router.post('/text', aiRateLimiter, uploadLongText);
router.post('/document', aiRateLimiter, upload.array('files', 5), uploadDocument);

module.exports = router;
