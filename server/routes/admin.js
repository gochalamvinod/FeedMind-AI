const express = require('express');
const router = express.Router();
const {
  getAdminHealth,
  getFetchLogs,
  getEmbeddingFailures,
  triggerRetryEmbeddings,
  listUsers,
  listPolicies,
  createPolicy,
  deletePolicy,
} = require('../controllers/adminController');
const { protect, requireAdmin } = require('../middleware/auth');

router.use(protect);
router.use(requireAdmin);
router.get('/health', getAdminHealth);
router.get('/fetch-logs', getFetchLogs);
router.get('/embedding-failures', getEmbeddingFailures);
router.post('/retry-embeddings', triggerRetryEmbeddings);
router.get('/users', listUsers);
router.get('/policies', listPolicies);
router.post('/policies', createPolicy);
router.delete('/policies/:id', deletePolicy);

module.exports = router;
