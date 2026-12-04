const express = require('express');
const router = express.Router();
const {
  listSources,
  createSource,
  updateSource,
  deleteSource,
  triggerSourceFetch,
} = require('../controllers/sourceController');
const { protect, requireAdmin } = require('../middleware/auth');

router.use(protect);
router.get('/', listSources);
router.post('/', requireAdmin, createSource);
router.put('/:id', requireAdmin, updateSource);
router.delete('/:id', requireAdmin, deleteSource);
router.post('/:id/fetch', requireAdmin, triggerSourceFetch);

module.exports = router;
