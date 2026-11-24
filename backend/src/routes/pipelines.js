const router = require('express').Router();
const { protect, authorize, preventViewerWrites } = require('../middleware/auth');
const c = require('../controllers/pipelineController');

router.use(protect, preventViewerWrites);
router.get('/', c.list);
router.post('/', authorize('superadmin', 'manager'), c.create);
router.patch('/:id/stages/order', authorize('superadmin', 'manager'), c.reorderStages);
router.patch('/:id/stages/configuration', authorize('superadmin', 'manager'), c.configureStages);
router.post('/:id/stages', authorize('superadmin', 'manager'), c.createStage);
router.patch('/:id/stages/:stageId', authorize('superadmin', 'manager'), c.updateStage);
module.exports = router;
