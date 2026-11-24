const router = require('express').Router();
const { protect, preventViewerWrites } = require('../middleware/auth');
const c = require('../controllers/contactController');

router.use(protect, preventViewerWrites);

router.get('/', c.list);
router.patch('/bulk/status', c.bulkUpdateStatus);
router.post('/bulk/delete', c.bulkRemove);
router.get('/:id', c.get);
router.post('/', c.create);
router.post('/import', c.importMany);
router.post('/:id/activities', c.addActivity);
router.post('/:id/purchases', c.addPurchase);
router.patch('/:id', c.update);
router.delete('/:id', c.remove);

module.exports = router;
