const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const {
  listChats,
  createChat,
  getChatById,
  deleteChat,
} = require('../controllers/chatController');

router.use(protect);
router.get('/', listChats);
router.post('/', createChat);
router.get('/:id', getChatById);
router.delete('/:id', deleteChat);

module.exports = router;
