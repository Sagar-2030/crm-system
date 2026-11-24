const router = require('express').Router();
const { protect, authorize, preventViewerWrites } = require('../middleware/auth');
const c = require('../controllers/dealController');

router.use(protect, preventViewerWrites);
router.get('/board', c.board);
router.get('/analytics', authorize('superadmin', 'manager'), c.analytics);
router.get('/', c.list);
router.post('/', c.create);
router.post('/bulk/delete', authorize('superadmin', 'manager'), c.bulkRemove);
router.get('/:id', c.get);
router.patch('/:id', c.update);
router.patch('/:id/stage', c.setStage);
router.post('/:id/activities', c.addActivity);
router.delete('/:id', authorize('superadmin', 'manager'), c.remove);
module.exports = router;
